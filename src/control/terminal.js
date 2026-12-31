// Terminal versions of what the dashboard shows, used by src/cli.js so a bot
// can be linked and run on a server without a browser.
const RETRY_MS = 10_000;
const cli = (session, command) =>
  `npm run cli -- ${command} --session ${session}`;
const numberOf = (jid) => `+${jid.split("@")[0].split(":")[0]}`;

// "+91 98765-43210" → "919876543210", or null when it isn't a phone number.
export function phoneDigits(value) {
  const digits = String(value ?? "")
    .replace(/[\s().-]/g, "")
    .replace(/^\+/, "");
  return /^[1-9]\d{6,14}$/.test(digits) ? digits : null;
}

// Links an account from start to finish: connects if needed, shows each new QR
// code (or a phone code) and waits until WhatsApp confirms. `api(operation,
// data)` reads when data is missing and acts otherwise.
export async function linkAccount({
  api,
  session,
  phone,
  print,
  showQr,
  sleep,
  now = Date.now,
  timeoutMs = 300_000,
}) {
  const deadline = now() + timeoutMs;
  let shown,
    linking = false,
    codes = 0,
    connects = 0,
    nextConnect = 0;
  const busy = (error) => [409, 504].includes(error.status);
  while (now() < deadline) {
    const status = await api("status");
    if (status.state === "connected") {
      const who = status.identity ? ` as ${numberOf(status.identity)}` : "";
      print(
        linking
          ? `✅ Linked. ${session} is connected${who}.`
          : `${session} is already connected${who}. To link another account, run ${cli(session, "logout")} first.`,
      );
      return true;
    }
    if (status.state === "awaiting-pairing") {
      linking = true;
      if (!phone && status.qr && status.qr !== shown) {
        const { qr } = await api("qr").catch((error) => {
          if (busy(error)) return {};
          throw error;
        });
        if (qr) {
          shown = status.qr;
          await showQr(qr);
        }
      } else if (phone && !status.code && status.qr) {
        if (codes >= 3)
          throw new Error(
            `Three codes expired. Run ${cli(session, `pair --phone ${phone}`)} when you're ready to enter one.`,
          );
        const result = await api("pair", { phone }).catch((error) => {
          if (busy(error)) return null;
          throw error;
        });
        if (result?.code) {
          codes++;
          shown = result.code;
          print(
            `${codes > 1 ? "That code expired. New pairing code" : "Pairing code"}: ${result.code.replace(/^(.{4})(.{4})$/, "$1-$2")}` +
              (codes > 1
                ? ""
                : "\nOn your phone: WhatsApp → Linked devices → Link a device → Link with phone number instead.\nWaiting for you to enter it…"),
          );
        }
      } else if (phone && status.code && status.code !== shown) {
        // A code requested elsewhere, for example in the dashboard.
        shown = status.code;
        codes ||= 1;
        print(
          `Pairing code: ${status.code.replace(/^(.{4})(.{4})$/, "$1-$2")}`,
        );
      }
    } else if (
      ["disconnected", "needs-attention", "error"].includes(status.state) &&
      now() >= nextConnect
    ) {
      if (connects >= 4)
        throw new Error(
          `WhatsApp keeps closing the connection. Check ${cli(session, "logs")}, then try again.`,
        );
      if (!connects) print(`Connecting ${session} to WhatsApp…`);
      connects++;
      nextConnect = now() + RETRY_MS;
      await api("connect", {}).catch((error) => {
        if (!busy(error)) throw error;
      });
    } else if (status.state === "reconnecting" && linking && shown) {
      print("Finishing the link…");
      shown = undefined;
      codes = 0;
    }
    await sleep(1500);
  }
  throw new Error(
    `Not linked yet. Run ${cli(session, phone ? `pair --phone ${phone}` : "qr")} to try again.`,
  );
}

const duration = (seconds) => {
  const [d, h, m] = [
    Math.floor(seconds / 86_400),
    Math.floor(seconds / 3600) % 24,
    Math.floor(seconds / 60) % 60,
  ];
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m ${seconds % 60}s`;
};
export function table(rows, headings) {
  const all = headings ? [headings, ...rows] : rows;
  const widths = all.reduce(
    (max, row) => row.map((cell, i) => Math.max(max[i] ?? 0, `${cell}`.length)),
    [],
  );
  return all
    .map((row) =>
      row
        .map((cell, i) => `${cell}`.padEnd(i < row.length - 1 ? widths[i] : 0))
        .join("  ")
        .trimEnd(),
    )
    .join("\n");
}
const connection = (status) =>
  status.state === "connected" && status.identity
    ? `connected as ${numberOf(status.identity)}`
    : status.state.replaceAll("-", " ");

export function statusText(status) {
  const { session, stats } = status;
  const next =
    status.lifecycle !== "running"
      ? `Start it with ${cli(session, "start")}`
      : status.state === "awaiting-pairing" || status.state === "disconnected"
        ? `Link it with ${cli(session, "qr")}, or ${cli(session, "pair --phone <number>")}`
        : status.state === "connected"
          ? null
          : `See what happened with ${cli(session, "logs")}`;
  return [
    session,
    table(
      [
        ["  WhatsApp", connection(status)],
        ["  Worker", `${status.lifecycle}, ${status.restarts} restarts`],
        ["  Prefix", status.prefix],
        [
          "  Commands",
          `${stats.processed} done, ${stats.failed} failed, ${stats.dropped} not run`,
        ],
        ...(status.memory
          ? [["  Memory", `${Math.round(status.memory.rss / 1024 ** 2)} MiB`]]
          : []),
        ...(status.uptime ? [["  Uptime", duration(status.uptime)]] : []),
        ...(status.lastError ? [["  Last error", status.lastError]] : []),
      ],
      null,
    ),
    ...(next ? ["", next] : []),
  ].join("\n");
}
export const listText = ({ sessions }) =>
  table(
    sessions.map((row) => [row.session, row.lifecycle, connection(row)]),
    ["BOT", "WORKER", "WHATSAPP"],
  );

export function settingsText({ fields, protected: hostOnly }, session) {
  return [
    table(
      fields.map((field) => [
        field.overridden ? "*" : " ",
        field.key,
        field.value === "" ? "(empty)" : field.value,
      ]),
    ),
    "",
    `* changed for ${session}. Change one: ${cli(session, "settings set KEY=value")}`,
    `Use the .env value again: ${cli(session, "settings reset KEY")}`,
    "",
    `Set in .env: ${
      hostOnly
        .filter((row) => row.configured)
        .map((row) => row.key)
        .join(", ") || "none"
    }`,
    `Not set: ${
      hostOnly
        .filter((row) => !row.configured)
        .map((row) => row.key)
        .join(", ") || "none"
    }`,
    "Keys and secrets are only read from .env. Edit the file, then restart 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟.",
  ].join("\n");
}

export const groupsText = ({ groups }) =>
  groups.length
    ? table(
        groups.map((group) => [
          group.id,
          group.members ?? "",
          `${group.name}${group.banned ? " (banned)" : ""}`,
        ]),
        ["GROUP ID", "MEMBERS", "NAME"],
      )
    : "This bot isn't in any groups.";

export function policyText(policy, session) {
  const list = (ids) =>
    ids.length
      ? ids
          .map((id) => (id.endsWith("@s.whatsapp.net") ? numberOf(id) : id))
          .join(", ")
      : "none";
  return [
    table([
      ["Mode", policy.mode],
      ["Private chats", policy.pmEnabled ? "on" : "off"],
      ["Moderators", list(policy.moderators)],
      ["Banned people", list(policy.bannedUsers)],
      ["Banned groups", list(policy.bannedGroups)],
    ]),
    "",
    `Change it: ${cli(session, "policy mode public|private|self")}`,
    "Also: policy pm on|off, policy ban|unban <phone or group ID>, policy addmod|delmod <phone>",
  ].join("\n");
}

export const usageText = ({ day, summary }) =>
  `${day} (UTC)\n${table(
    ["group", "pm"].map((kind) => [
      kind === "pm" ? "Private chats" : "Groups",
      summary[kind].processed,
      summary[kind].failed,
      summary[kind].dropped,
    ]),
    ["", "DONE", "FAILED", "NOT RUN"],
  )}`;

export const auditText = ({ rows }) =>
  rows.length
    ? table(
        rows.map((row) => [
          row.time.slice(11, 19),
          row.session,
          row.actor === "owner" ? "owner" : `${row.role} ${row.actor}`,
          row.action,
          `${row.outcome}${row.target ? ` · ${row.target}` : ""}`,
        ]),
        ["TIME", "BOT", "WHO", "ACTION", "RESULT"],
      )
    : "Nothing recorded that day.";

export const accessText = ({ accounts }, now = Date.now()) =>
  accounts.length
    ? table(
        accounts.map((account) => [
          account.id,
          account.label,
          account.role,
          account.sessions.join(",") || "-",
          account.revoked
            ? "revoked"
            : account.expires <= now
              ? "expired"
              : `until ${new Date(account.expires).toISOString().slice(0, 10)}`,
        ]),
        ["ID", "NAME", "ROLE", "BOTS", "ACCESS"],
      )
    : "Nobody else has dashboard access.";

// Reads a server-sent event stream and yields { type, data }.
export async function* eventStream(body) {
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true });
    let end;
    while ((end = buffer.indexOf("\n\n")) >= 0) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const type = /^event: (.*)$/m.exec(block)?.[1];
      const data = /^data: (.*)$/m.exec(block)?.[1];
      if (type && data) yield { type, data: JSON.parse(data) };
    }
  }
}
