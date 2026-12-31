import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import { createInterface } from "node:readline/promises";
import { loadEnvironment, readPanelConfig } from "./config.js";
import { localHost } from "./web/host.js";
import { botNameOf } from "./core/bot-name.js";
import {
  accessText,
  auditText,
  eventStream,
  groupsText,
  linkAccount,
  listText,
  phoneDigits,
  policyText,
  settingsText,
  statusText,
  usageText,
} from "./control/terminal.js";

loadEnvironment();
const botName = botNameOf();
const help = `${botName === "Nayra" ? "Project Nayra" : botName} CLI. Everything here works over SSH, without a browser.
Start ${botName} first with npm run start:pm2 (or npm start).

  npm run cli -- <command> [--session main]

Link WhatsApp
  qr                              Show a QR code, refresh it and wait until linked
  pair --phone 919876543210       Link with a code typed on the phone instead
  logout                          Unlink this account
  connect | disconnect            Go online or offline and stay linked

Bots
  list                            Every bot and its connection
  status                          One bot in detail
  add <name>                      Add another bot
  start | stop | reboot           Control one bot's process

Look inside
  logs [--follow] [--lines 40]    Recent or live logs
  usage [--day 2026-01-31]        Commands used that day (UTC)
  audit [--day 2026-01-31]        Changes made from the dashboard or terminal

Manage
  settings                        Show this bot's settings
  settings set KEY=value          Change settings and restart the bot
  settings reset KEY              Use the .env value again
  policy                          Access mode, moderators and bans
  policy mode public|private|self
  policy pm on|off
  policy ban|unban <phone or group ID>
  policy addmod|delmod <phone>
  groups                          Groups this bot is in
  groups leave <group ID>
  access                          Who can open the dashboard
  access create <name> --role operator|moderator|viewer [--days 30]
  access revoke <ID>
  migrate-policy                  Encrypt policies from old versions

Plugins
  plugin list | reload
  plugin install <file or URL> [--sha256 <hash>]
  plugin remove <name>
  plugin preview <name> <url>
  plugin update <name> <url> --sha256 <hash> --base <active-hash>
  plugin rollback <name>

--json prints the raw data for scripts. --yes skips the question before
logout and groups leave.

Install only reviewed code. Plugins run with the bot's OS permissions.
One JavaScript file per plugin. Running accounts refresh automatically after install/remove.`;

async function plugins([operation, source, url], values) {
  const { PluginManager } = await import("./plugins/install.js");
  const { PluginRegistry } = await import("./plugins/registry.js");
  const registry = new PluginRegistry([
    resolve("plugins/builtin"),
    resolve("plugins/installed"),
  ]);
  const manager = new PluginManager({
    registry,
    githubUser: process.env.PLUGIN_GITHUB_USER ?? "FantoX",
  });
  if (operation === "install" && source)
    console.log(
      `Installed ${await manager.install(source, { sha256: values.sha256 })}. Running accounts refresh automatically.`,
    );
  else if (operation === "remove" && source)
    console.log(
      `Uninstalled ${await manager.uninstall(source)}. Running accounts refresh automatically.`,
    );
  else if (operation === "preview" && source && url)
    console.log(JSON.stringify(await manager.preview(source, url), null, 2));
  else if (operation === "update" && source && url)
    console.log(
      JSON.stringify(await manager.update(source, url, values), null, 2),
    );
  else if (operation === "rollback" && source)
    console.log(JSON.stringify(await manager.rollback(source), null, 2));
  else if (operation === "list") {
    await registry.scan();
    console.log(JSON.stringify(registry.list(), null, 2));
  } else throw new Error("Unknown plugin command. Use --help.");
}

async function migrate(config, session) {
  const { openStore } = await import("./storage/index.js");
  const { migratePolicy } = await import("./storage/migrate.js");
  const { acquireLease } = await import("./storage/lease.js");
  const settings = { ...config, sessionId: session };
  const store = await openStore(settings);
  let lease;
  try {
    lease = await acquireLease(settings);
    console.log(
      `Encrypted ${await migratePolicy(store, settings)} legacy policy records for ${session}.`,
    );
  } finally {
    await lease?.close();
    await store.close();
  }
}

// Talks to the running supervisor over its local address.
async function client(config) {
  const host = await localHost(config.webHost);
  const address = `${host.includes(":") ? `[${host}]` : host}:${config.webPort}`;
  return async (path, data, { stream = false } = {}) => {
    let response;
    try {
      response = await fetch(`http://${address}${path}`, {
        method: data === undefined ? "GET" : "POST",
        headers: {
          Authorization: `Bearer ${config.adminToken}`,
          "Content-Type": "application/json",
        },
        body: data === undefined ? undefined : JSON.stringify(data),
        // Restarting a busy bot can take most of a minute.
        ...(stream ? {} : { signal: AbortSignal.timeout(60_000) }),
      });
    } catch (error) {
      throw new Error(
        error.name === "TimeoutError"
          ? `${botName} didn't answer in time. Check npm run cli -- logs, then try again.`
          : `${botName} isn't running at ${address}. Start it with npm run start:pm2 (or npm start), then try again.`,
      );
    }
    if (stream && response.ok) return response.body;
    const result = await response.json().catch(() => null);
    if (response.ok && result) return result;
    throw Object.assign(
      new Error(
        response.status === 401
          ? `${botName} didn't accept the ADMIN_TOKEN in .env. If you changed it, restart ${botName}.`
          : (result?.error ??
              `Something other than ${botName} answered at ${address}. Check WEB_PORT in .env.`),
      ),
      { status: response.status },
    );
  };
}

async function ask(question) {
  const terminal = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    return (await terminal.question(question)).trim();
  } finally {
    terminal.close();
  }
}
const interactive = () => process.stdin.isTTY && process.stdout.isTTY;
async function confirm(question, yes) {
  if (yes) return;
  if (!interactive()) throw new Error(`${question} Add --yes to confirm.`);
  if (!/^y(?:es)?$/i.test(await ask(`${question} Type yes to continue: `)))
    throw new Error("Nothing was changed.");
}

// Draws each new QR code over the last one, so the newest is the only one left.
function qrPrinter(session) {
  let lines = 0;
  return async (qr) => {
    const { default: qrcode } = await import("qrcode");
    const image = await qrcode.toString(qr, { type: "terminal", small: true });
    const { stdout } = process;
    const height = image.split("\n").length + 3;
    const width = image
      .split("\n")[0]
      .replace(new RegExp(String.raw`\u001b\[[0-9;]*m`, "g"), "").length;
    const text = [
      `[${session}] On your phone: WhatsApp → Linked devices → Link a device`,
      image,
      ...(stdout.isTTY && (stdout.columns < width || stdout.rows < height)
        ? [
            `This window is too small to show the whole code. Make it at least ${width} columns by ${height} rows, or use pair --phone.`,
          ]
        : []),
      "Waiting for you to scan it. The code refreshes by itself. Ctrl+C stops waiting.",
      "",
    ].join("\n");
    stdout.write(
      stdout.isTTY && lines ? `\u001b[${lines}A\u001b[0J${text}` : text,
    );
    lines = text.split("\n").length - 1;
  };
}

const phoneOf = (value) => {
  const digits = phoneDigits(value);
  if (!digits)
    throw new Error(
      "Use the full phone number with its country code, for example 919876543210.",
    );
  return digits;
};

async function run() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      session: { type: "string" },
      phone: { type: "string" },
      sha256: { type: "string" },
      base: { type: "string" },
      day: { type: "string" },
      role: { type: "string" },
      days: { type: "string", default: "30" },
      lines: { type: "string", default: "40" },
      follow: { type: "boolean", short: "f" },
      json: { type: "boolean" },
      yes: { type: "boolean", short: "y" },
      help: { type: "boolean", short: "h" },
    },
  });
  const [action, operation, ...rest] = positionals;
  if (!action || action === "help" || values.help) return console.log(help);
  if (action === "plugin" && operation !== "reload")
    return plugins(positionals.slice(1), values);

  const config = readPanelConfig(process.env);
  const session = values.session ?? process.env.SESSION_ID ?? config.sessionId;
  // Bots added while running aren't in .env, so the supervisor decides
  // whether the name exists.
  if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(session))
    throw new Error("Unknown bot name. See npm run cli -- list.");
  if (action === "migrate-policy") return migrate(config, session);

  const request = await client(config);
  const api = (path, data) => request(`/api/sessions/${session}/${path}`, data);
  const show = (data, text) =>
    console.log(
      values.json || !text ? JSON.stringify(data, null, 2) : text(data),
    );
  const day = values.day ? `?day=${encodeURIComponent(values.day)}` : "";

  switch (action) {
    case "list":
      return show(await request("/api/sessions"), listText);
    case "status":
      return show(await api("status"), statusText);
    case "add": {
      if (!operation) throw new Error("Use add <name>, for example add shop.");
      await request("/api/sessions", { name: operation });
      return console.log(
        `Added ${operation}. Link it with npm run cli -- qr --session ${operation}`,
      );
    }
    case "start":
    case "stop":
    case "reboot":
    case "connect":
    case "disconnect":
      await api(action, {});
      return show(await api("status"), statusText);
    case "logout":
      await confirm(
        `Unlink ${session} from WhatsApp? You'll need to link it again to use it.`,
        values.yes,
      );
      await api("logout", { confirmed: true });
      return console.log(
        `Unlinked ${session}. Link an account with npm run cli -- qr --session ${session}`,
      );
    case "qr":
    case "pair": {
      let phone;
      if (action === "pair") {
        const typed =
          values.phone ??
          operation ??
          (interactive()
            ? await ask("Phone number with country code: ")
            : undefined);
        phone = phoneOf(typed);
      }
      await linkAccount({
        api,
        session,
        phone,
        print: (text) => console.log(text),
        showQr: qrPrinter(session),
        sleep: delay,
      });
      return;
    }
    case "logs": {
      const lines = Number(values.lines);
      if (!Number.isInteger(lines) || lines < 1 || lines > 1500)
        throw new Error("Use --lines with a number from 1 to 1500.");
      const { terminalWriter } = await import("./logger.js");
      const write = terminalWriter(
        values.json ? { ...config, logFormat: "json" } : config,
      );
      const query = values.session ? `?session=${session}` : "";
      if (!values.follow) {
        const { rows } = await request(`/api/logs${query}`);
        return rows.slice(-lines).forEach(write);
      }
      const stream = await request(`/api/events${query}`, undefined, {
        stream: true,
      });
      try {
        for await (const { type, data } of eventStream(stream)) {
          if (type === "history") data.slice(-lines).forEach(write);
          else if (type === "log") write(data);
        }
      } catch {}
      throw new Error(
        `${botName} stopped or restarted, so the live logs ended.`,
      );
    }
    case "usage":
      return show(await api(`usage${day}`), usageText);
    case "audit":
      return show(await request(`/api/audit${day}`), auditText);
    case "settings": {
      const current = await api("environment");
      if (!operation)
        return show(current, (data) => settingsText(data, session));
      const reset = operation === "reset";
      if ((operation !== "set" && !reset) || !rest.length)
        throw new Error("Use settings set KEY=value, or settings reset KEY.");
      // "set KEY value" also works, for people who leave out the "=".
      const pairs =
        !reset && rest.length === 2 && !rest[0].includes("=")
          ? [rest.join("=")]
          : rest;
      const changes = Object.fromEntries(
        pairs.map((pair) => {
          const [key, ...value] = pair.split("=");
          if (!current.fields.some((field) => field.key === key.toUpperCase()))
            throw new Error(
              `${key} can't be changed here. See the list with npm run cli -- settings. Keys and secrets belong in .env.`,
            );
          if (!reset && !value.length)
            throw new Error(`Use settings set ${key}=value.`);
          return [key.toUpperCase(), reset ? null : value.join("=")];
        }),
      );
      const saved = await api("environment", {
        values: changes,
        revision: current.revision,
      });
      return show(saved, ({ fields }) =>
        [
          "Saved.",
          ...fields
            .filter((field) => Object.hasOwn(changes, field.key))
            .map((field) => `${field.key} = ${field.value || "(empty)"}`),
        ].join("\n"),
      );
    }
    case "policy": {
      const [value] = rest;
      const text = (data) => policyText(data, session);
      if (!operation) return show(await api("policy"), text);
      let change;
      if (operation === "mode" && value) change = { operation: "mode", value };
      else if (operation === "pm" && ["on", "off"].includes(value))
        change = { operation: "pm", value: value === "on" };
      else if (["ban", "unban"].includes(operation) && value)
        change = {
          operation: value.endsWith("@g.us") ? "ban-group" : "ban-user",
          target: value.endsWith("@g.us")
            ? value
            : `${phoneOf(value)}@s.whatsapp.net`,
          enabled: operation === "ban",
        };
      else if (["addmod", "delmod"].includes(operation) && value)
        change = {
          operation: "moderator",
          target: `${phoneOf(value)}@s.whatsapp.net`,
          enabled: operation === "addmod",
        };
      else throw new Error("Unknown policy command. Use --help.");
      await api("policy", change);
      return show(await api("policy"), text);
    }
    case "groups": {
      if (!operation) return show(await api("groups?refresh=true"), groupsText);
      const [group] = rest;
      if (operation !== "leave" || !group)
        throw new Error("Use groups, or groups leave <group ID>.");
      const { groups } = await api("groups");
      const found = groups.find((row) => row.id === group);
      if (!found)
        throw new Error(
          "This bot isn't in that group. See npm run cli -- groups.",
        );
      await confirm(`Leave "${found.name}"?`, values.yes);
      await api("groups/leave", { group, confirmed: true });
      return console.log(`Left "${found.name}".`);
    }
    case "access": {
      if (!operation) return show(await request("/api/access"), accessText);
      if (operation === "revoke" && rest[0]) {
        await request(`/api/access/${encodeURIComponent(rest[0])}/revoke`, {});
        return console.log("Access revoked.");
      }
      if (operation !== "create" || !rest.length || !values.role)
        throw new Error(
          "Use access create <name> --role operator|moderator|viewer [--days 30], or access revoke <ID>.",
        );
      const { token, account } = await request("/api/access", {
        label: rest.join(" "),
        role: values.role,
        sessions: [session],
        days: Number(values.days),
      });
      return show(
        { token, account },
        () =>
          `Access token for ${account.label} (${account.role} of ${session}, ${values.days} days):\n${token}\nIt is shown only once. Send it privately.`,
      );
    }
    case "plugin":
      await api("plugins/reload", {});
      return console.log("Plugins reloaded.");
    default:
      throw new Error("Unknown command. Use --help.");
  }
}

try {
  await run();
} catch (error) {
  // Closing the pipe or pressing Ctrl+C at a question isn't a failure.
  if (error.name !== "AbortError") console.error(error.message);
  process.exitCode = 1;
}
