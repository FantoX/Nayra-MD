import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import qrcode from "qrcode";
import { RateLimiter } from "../core/limiter.js";
import { utcDay } from "../core/usage.js";
import { rankingGroup, rankingWeeks } from "../core/group-rankings.js";
import { Access, httpError } from "../control/access.js";
import { Audit, LogBuffer } from "../control/logs.js";
import { solitaireStatic, solitaireApi } from "./solitaire.js";
import { panelTransport } from "./proxy.js";
import {
  DEFAULT_BOT_NAME,
  botNameOf,
  replaceBotName,
} from "../core/bot-name.js";

const htmlAttr = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

const staticFiles = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/favicon.svg", ["favicon.svg", "image/svg+xml"]],
  ["/nayra-logo.webp", ["nayra-logo.webp", "image/webp"]],
  ["/nayra-favicon.png", ["nayra-favicon.png", "image/png"]],
  ["/app.js", ["app.js", "text/javascript; charset=utf-8"]],
  ["/styles.css", ["styles.css", "text/css; charset=utf-8"]],
  ...solitaireStatic,
]);
async function body(req, limit = 16384, empty = false) {
  if (!(req.headers["content-type"] ?? "").startsWith("application/json")) {
    if (
      empty &&
      !req.headers["content-length"] &&
      !req.headers["transfer-encoding"]
    )
      return {};
    throw httpError(415, "Use a JSON request.");
  }
  let text = "";
  for await (const chunk of req) {
    text += chunk;
    if (Buffer.byteLength(text) > limit)
      throw httpError(413, "Request too large.");
  }
  if (!text && empty) return {};
  try {
    const data = JSON.parse(text);
    if (!data || typeof data !== "object" || Array.isArray(data))
      throw new Error();
    return data;
  } catch {
    throw httpError(400, "Enter valid JSON fields.");
  }
}
const cookieValue = (value, secure, clear = false) =>
  `nayra_session=${value}; HttpOnly; SameSite=Strict; Path=/${secure ? "; Secure" : ""}${clear ? "; Max-Age=0" : ""}`;

export function createWebServer({
  config,
  manager,
  store,
  logger,
  access = new Access(store, config),
  logs = new LogBuffer(),
  audit = new Audit(store, config),
}) {
  const botName = botNameOf(config);
  const productName = botName === DEFAULT_BOT_NAME ? "Project Nayra" : botName;
  if (config.allowInsecureHttp) logger.warn("insecure_http_enabled");
  const limiter = new RateLimiter({ maxKeys: 4096 });
  const locks = new Set();
  const streams = new Set();
  const qrCache = new Map();
  const mutate = async (actor, session, action, target, run) => {
    const lock = session ?? "deployment";
    if (locks.has(lock))
      throw httpError(
        409,
        "An action is already running here. Wait for it to finish.",
      );
    locks.add(lock);
    try {
      await audit.record(
        actor,
        action,
        session ?? "panel",
        "requested",
        target,
      );
      try {
        const result = await run();
        await audit.record(
          actor,
          action,
          session ?? "panel",
          "completed",
          target,
        );
        logger.info({ action, actor: actor.id }, "operator_action");
        return result;
      } catch (error) {
        await audit
          .record(actor, action, session ?? "panel", "failed", target)
          .catch(() => {});
        throw error;
      }
    } finally {
      locks.delete(lock);
    }
  };
  const server = createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    );
    const json = (status, data) => {
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
      });
      res.end(JSON.stringify(data));
    };
    try {
      const url = new URL(req.url, "http://localhost");
      const { secure, loopback, clientIp } = panelTransport(req, config);
      if (!limiter.take("all:" + clientIp, 300, 60_000))
        throw httpError(429, "Too many requests. Wait one minute.");
      if (req.method === "GET" && staticFiles.has(url.pathname)) {
        const [file, mime] = staticFiles.get(url.pathname);
        let content = await readFile(
          new URL(`../../web/${file}`, import.meta.url),
        );
        if (
          file === "index.html" ||
          file === "player/index.html" ||
          file === "solitaire/index.html"
        ) {
          let html = replaceBotName(
            content.toString("utf8"),
            htmlAttr(botName),
          );
          html = html.replace(
            "<html ",
            `<html data-bot-name="${htmlAttr(botName)}" `,
          );
          if (file === "solitaire/index.html") {
            const initial = htmlAttr(
              botName === DEFAULT_BOT_NAME
                ? "N"
                : botName.trim()[0].toUpperCase(),
            );
            html = html.replace(
              '>N<span aria-hidden="true">♠</span>',
              `>${initial}<span aria-hidden="true">♠</span>`,
            );
          }
          if (file === "index.html") {
            const assets = await Promise.all(
              ["app.js", "styles.css"].map((name) =>
                readFile(new URL(`../../web/${name}`, import.meta.url)),
              ),
            );
            const version = createHash("sha256")
              .update(assets[0])
              .update(assets[1])
              .digest("hex")
              .slice(0, 12);
            html = html
              .replace('src="/app.js"', `src="/app.js?v=${version}"`)
              .replace('href="/styles.css"', `href="/styles.css?v=${version}"`);
          }
          content = html;
        }
        res.writeHead(200, { "Content-Type": mime });
        return res.end(content);
      }
      const playRequest = /^\/play\/(?:solitaire|player)\/api\//.test(
        url.pathname,
      );
      if (!url.pathname.startsWith("/api/") && !playRequest)
        throw httpError(404, "Page not found.");
      if (!secure && !loopback && !config.allowInsecureHttp)
        throw httpError(403, "Use HTTPS for remote panel access.");
      const origin = req.headers.origin;
      const expectedOrigin =
        (secure ? "https://" : "http://") + req.headers.host;
      if (
        (origin && origin !== expectedOrigin) ||
        req.headers["sec-fetch-site"] === "cross-site"
      )
        throw httpError(403, "Use this panel from its own address.");
      if (playRequest)
        return await solitaireApi({
          req,
          res,
          url,
          manager,
          body,
          json,
          secure,
          loopback,
          limiter,
          clientIp,
        });
      if (req.method === "POST" && url.pathname === "/api/login") {
        if (!limiter.take("login:" + clientIp, 10, 60_000))
          throw httpError(429, "Too many sign-in attempts. Wait one minute.");
        const data = await body(req, 1024);
        const result = access.login(data.token);
        res.setHeader("Set-Cookie", cookieValue(result.cookie, secure));
        return json(200, { actor: result.actor, csrf: result.csrf });
      }
      let auth;
      try {
        auth = access.authenticate(req);
      } catch (error) {
        if (!limiter.take("auth:" + clientIp, 10, 60_000))
          throw httpError(429, "Too many sign-in attempts. Wait one minute.");
        throw error;
      }
      const { actor } = auth;
      if (req.method === "GET" && url.pathname === "/api/me")
        return json(200, {
          actor: access.public(actor),
          csrf: auth.csrf ?? null,
          product: productName,
          botName,
          timezone: "UTC",
        });
      if (req.method === "POST") {
        access.csrf(auth, req);
        if (!limiter.take(`mutations:${actor.id}`, 60, 60_000))
          throw httpError(429, "Too many actions. Wait one minute.");
      }
      if (req.method === "POST" && url.pathname === "/api/logout") {
        if (auth.cookie) access.browsers.delete(auth.cookie);
        res.setHeader("Set-Cookie", cookieValue("", secure, true));
        return json(200, { ok: true });
      }
      if (req.method === "GET" && url.pathname === "/api/sessions") {
        access.require(actor, "read");
        return json(200, {
          sessions: manager.list(actor.sessions),
          database: config.dbDriver,
          timezone: "UTC",
        });
      }
      if (req.method === "POST" && url.pathname === "/api/sessions") {
        access.require(actor, "sessions");
        const data = await body(req, 1024);
        if (
          typeof data.name !== "string" ||
          !/^[a-z0-9][a-z0-9-]{0,31}$/.test(data.name) ||
          Object.keys(data).some((key) => key !== "name")
        )
          throw httpError(
            400,
            "Use 1–32 lowercase letters, digits or hyphens, starting with a letter or digit.",
          );
        return json(
          201,
          await mutate(actor, null, "session_create", data.name, () =>
            manager.addSession(data.name),
          ),
        );
      }
      if (req.method === "GET" && url.pathname === "/api/logs") {
        access.require(actor, "logs");
        const selected = url.searchParams.get("session");
        if (selected) access.require(actor, "logs", selected);
        return json(200, {
          rows: logs.list([
            ...(selected ? [selected] : actor.sessions),
            ...(actor.role === "owner" ? ["panel"] : []),
          ]),
        });
      }
      if (req.method === "GET" && url.pathname === "/api/events") {
        access.require(actor, "logs");
        const selected = url.searchParams.get("session");
        if (selected) access.require(actor, "logs", selected);
        if (
          streams.size >= 64 ||
          [...streams].filter((stream) => stream.actor === actor.id).length >= 3
        )
          throw httpError(429, "Too many live panel connections.");
        res.writeHead(200, {
          "Content-Type": "text/event-stream",
          Connection: "keep-alive",
          "X-Accel-Buffering": "no",
        });
        const stream = { actor: actor.id, res };
        streams.add(stream);
        const allowed = [
          ...(selected ? [selected] : actor.sessions),
          ...(actor.role === "owner" ? ["panel"] : []),
        ];
        const emit = (type, data) => {
          if (res.writableLength > 65536) return res.end();
          res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
        };
        emit("history", logs.list(allowed));
        const onEntry = (row) => {
          try {
            access.authenticate(req);
            if (allowed.includes(row.session)) emit("log", row);
          } catch {
            res.end();
          }
        };
        logs.on("entry", onEntry);
        const pulse = setInterval(() => {
          try {
            const current = access.authenticate(req);
            emit("sessions", manager.list(current.actor.sessions));
          } catch {
            emit("expired", {});
            res.end();
          }
        }, 5000).unref();
        res.once("close", () => {
          clearInterval(pulse);
          logs.off("entry", onEntry);
          streams.delete(stream);
        });
        return;
      }
      if (url.pathname === "/api/access") {
        access.require(actor, "accounts");
        if (req.method === "GET") return json(200, { accounts: access.list() });
        if (req.method === "POST") {
          const data = await body(req);
          return json(
            201,
            await mutate(actor, null, "access_create", data.role, () =>
              access.create(data),
            ),
          );
        }
      }
      const revoke = /^\/api\/access\/([a-f0-9-]+)\/revoke$/.exec(url.pathname);
      if (revoke && req.method === "POST") {
        access.require(actor, "accounts");
        await mutate(actor, null, "access_revoke", revoke[1], () =>
          access.revoke(revoke[1]),
        );
        return json(200, { ok: true });
      }
      if (url.pathname === "/api/audit" && req.method === "GET") {
        access.require(actor, "read");
        return json(
          200,
          await audit.list(
            url.searchParams.get("day") ?? utcDay(),
            url.searchParams.get("after") ?? "",
            [...actor.sessions, ...(actor.role === "owner" ? ["panel"] : [])],
          ),
        );
      }
      const match = /^\/api\/sessions\/([a-z0-9-]{1,32})\/([a-z/-]+)$/.exec(
        url.pathname,
      );
      const legacy =
        /^\/api\/(status|qr|connect|disconnect|pair|plugins\/reload)$/.exec(
          url.pathname,
        );
      const id =
        match?.[1] ??
        (legacy
          ? (url.searchParams.get("session") ?? actor.sessions[0])
          : null);
      const operation = match?.[2] ?? legacy?.[1];
      if (!id || !operation) throw httpError(404, "Action not found.");
      access.require(actor, "read", id);
      if (req.method === "GET") {
        if (operation === "status") {
          const snapshot = manager.snapshot(id);
          if (
            (actor.role === "owner" || actor.role === "operator") &&
            snapshot.lifecycle === "running"
          ) {
            const privateStatus = await manager.request(id, "status");
            snapshot.code = privateStatus.code;
            snapshot.expiresAt = privateStatus.expiresAt;
            if (privateStatus.qr) {
              if (qrCache.get(id)?.value !== privateStatus.qr)
                qrCache.set(id, {
                  value: privateStatus.qr,
                  image: await qrcode.toDataURL(privateStatus.qr, {
                    width: 280,
                    margin: 2,
                  }),
                });
              snapshot.qr = qrCache.get(id).image;
            } else {
              snapshot.qr = null;
              qrCache.delete(id);
            }
          }
          return json(200, snapshot);
        }
        if (operation === "qr") {
          access.require(actor, "pair", id);
          const result = await manager.request(id, "qr");
          if (!result.qr) throw httpError(409, "No fresh QR available.");
          return json(200, result);
        }
        if (operation === "policy") return json(200, await manager.policy(id));
        if (operation === "groups") {
          const result = await manager.request(id, "groups", {
            refresh: url.searchParams.get("refresh") === "true",
          });
          const policy = await manager.policy(id);
          return json(200, {
            ...result,
            groups: result.groups.map((group) => ({
              ...group,
              banned: policy.bannedGroups.includes(group.id),
            })),
          });
        }
        if (operation === "games") {
          access.require(actor, "groups", id);
          const chat = url.searchParams.get("group");
          const value = url.searchParams.get("week") ?? "0";
          if (
            !/^\d$/.test(value) ||
            Number(value) >= rankingWeeks ||
            !rankingGroup(chat)
          )
            throw httpError(
              400,
              "Choose a WhatsApp group and one of the available weeks.",
            );
          return json(
            200,
            await manager.request(id, "game-dashboard", {
              chat,
              week: Number(value),
            }),
          );
        }
        if (operation === "gallery") {
          const query = url.searchParams.get("q")?.trim() ?? "";
          const creator = url.searchParams.get("creator")?.trim() ?? "";
          const tier = url.searchParams.get("tier") ?? "";
          const page = url.searchParams.get("page") ?? "1";
          if (
            query.length > 80 ||
            creator.length > 80 ||
            (tier && !/^[1-6]$/.test(tier)) ||
            !/^[1-8]$/.test(page)
          )
            throw httpError(
              400,
              "Use a shorter search or choose a valid tier and page.",
            );
          return json(
            200,
            await manager.request(id, "approved-gallery", {
              query,
              creator,
              tier: Number(tier),
              page: Number(page),
            }),
          );
        }
        if (operation === "workflows") {
          access.require(actor, "moderate", id);
          const kind = url.searchParams.get("kind") ?? "schedules";
          if (!["schedules", "reports", "requests", "answer"].includes(kind))
            throw httpError(400, "Unknown workflow action.");
          return json(
            200,
            await manager.request(id, "workflows", {
              operation: kind,
              chat: url.searchParams.get("chat"),
              kind: url.searchParams.get("type"),
              key: url.searchParams.get("key"),
            }),
          );
        }
        if (operation === "usage-week") {
          const last = url.searchParams.get("day") ?? utcDay();
          const end = new Date(last + "T00:00:00Z");
          if (!Number.isFinite(+end) || utcDay(end) !== last)
            throw httpError(400, "Choose a valid UTC date.");
          const rows = [];
          for (let offset = 6; offset >= 0; offset--) {
            const day = utcDay(new Date(+end - offset * 86_400_000));
            const { summary } = await manager.usage(id, day, "");
            rows.push({ day, group: summary.group, pm: summary.pm });
          }
          return json(200, { rows });
        }
        if (operation === "usage")
          return json(
            200,
            await manager.usage(
              id,
              url.searchParams.get("day") ?? utcDay(),
              url.searchParams.get("after") ?? "",
            ),
          );
        if (operation === "environment") {
          access.require(actor, "environment", id);
          return json(200, manager.settings.environment(id));
        }
      }
      if (req.method !== "POST") throw httpError(405, "Method not allowed.");
      const data = await body(req, operation === "pair" ? 1024 : 16384, true);
      let permission,
        action = operation;
      if (operation === "workflows") permission = "moderate";
      else if (operation === "policy")
        permission = data.operation === "moderator" ? "roles" : "moderate";
      else if (operation === "environment") permission = "environment";
      else if (operation === "groups/leave") permission = "groups";
      else if (operation === "logout") permission = "logout";
      else if (["pair", "connect"].includes(operation)) permission = "pair";
      else if (
        [
          "start",
          "stop",
          "reboot",
          "disconnect",
          "reload",
          "plugins/reload",
        ].includes(operation)
      )
        permission = "lifecycle";
      else throw httpError(404, "Action not found.");
      access.require(actor, permission, id);
      if (
        ["logout", "groups/leave"].includes(operation) &&
        data.confirmed !== true
      )
        throw httpError(
          400,
          "Confirm this action after reviewing its consequence.",
        );
      if (operation === "pair" && !/^[1-9]\d{6,14}$/.test(data.phone ?? ""))
        throw httpError(
          400,
          "Enter 7–15 international digits without + or spaces.",
        );
      if (operation === "workflows") {
        if (
          ![
            "schedule",
            "schedule-preview",
            "cancel",
            "assign",
            "resolve",
            "approve",
            "reject",
            "answer",
          ].includes(data.operation)
        )
          throw httpError(400, "Unknown workflow action.");
        if (
          ["approve", "reject"].includes(data.operation) &&
          data.confirmed !== true
        )
          throw httpError(400, "Confirm the join-request decision.");
        return json(
          200,
          await mutate(
            actor,
            id,
            "workflow-" + data.operation,
            data.id ?? data.chat,
            () =>
              manager.request(id, "workflows", { ...data, actor: actor.id }),
          ),
        );
      }
      if (operation === "plugins/reload") action = "reload";
      const result = await mutate(
        actor,
        id,
        action.replaceAll("/", "-"),
        data.target ?? data.group,
        async () => {
          if (operation === "policy")
            return manager.moderate(id, data, actor.role === "owner");
          if (operation === "environment")
            return manager.environment(id, data.values, data.revision);
          if (operation === "groups/leave")
            return manager.action(id, "leave-group", { group: data.group });
          return manager.action(id, action, data);
        },
      );
      return json(200, result ?? { ok: true });
    } catch (error) {
      const status =
        Number.isInteger(error.status) &&
        error.status >= 400 &&
        error.status <= 599
          ? error.status
          : 500;
      logger[status >= 500 ? "error" : "warn"](
        { err: error, httpStatus: status, method: req.method },
        "api_request_failed",
      );
      if (!res.headersSent)
        json(status, {
          error:
            error.status === status
              ? error.message
              : "Action failed. Check the session logs and refresh before retrying.",
        });
      else res.end();
    }
  });
  server.requestTimeout = 25000;
  server.headersTimeout = 10000;
  server.keepAliveTimeout = 5000;
  const sweep = setInterval(() => {
    limiter.prune();
    access.prune();
  }, 30000).unref();
  server.on("close", () => {
    clearInterval(sweep);
    for (const stream of streams) stream.res.end();
  });
  server.access = access;
  return server;
}
