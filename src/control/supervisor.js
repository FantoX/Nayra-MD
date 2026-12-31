import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import qrcode from "qrcode";
import { isBotName, isCommandPrefix, readConfig } from "../config.js";
import { Moderation } from "../core/moderation.js";
import { Usage } from "../core/usage.js";
import { recordCodec as authCodec, sealedStore } from "../storage/crypto.js";
import { contactIds, userIds } from "../core/jid.js";
import { httpError } from "./access.js";

// How long a worker may stay over its memory limit before a restart: while
// idle, and while commands are still running.
const MEMORY_GRACE_MS = 10_000;
const MEMORY_BUSY_MS = 120_000;

// Downloads and media conversions briefly push memory up, so one reading
// over the limit isn't enough. Restart when memory stays over the limit while
// no command is running, after two minutes over it regardless, or at once
// past one and a half times the limit.
export function memoryRestartDue({
  rss,
  limit,
  activeCommands = 0,
  overSince,
  now,
}) {
  if (!(rss > limit)) return false;
  if (rss > limit * 1.5) return true;
  const over = overSince ? now - overSince : 0;
  return (!activeCommands && over >= MEMORY_GRACE_MS) || over >= MEMORY_BUSY_MS;
}

export class Supervisor {
  constructor({
    config,
    store,
    settings,
    logs,
    logger,
    pairingTerminal,
    operatorAlert = () => {},
    access,
  }) {
    Object.assign(this, {
      config,
      store,
      settings,
      logs,
      logger,
      pairingTerminal,
      operatorAlert,
      access,
    });
    this.workers = new Map();
    this.pending = new Map();
    this.actions = new Set();
    this.closing = false;
    this.groupRoutes = sealedStore(store, config, "control:group-routing");
    for (const id of config.sessions)
      this.workers.set(id, {
        id,
        child: null,
        lifecycle: "stopped",
        restarts: 0,
      });
  }
  entry(id) {
    const entry = this.workers.get(id);
    if (!entry) throw httpError(404, "Unknown session.");
    return entry;
  }
  workerConfig(id) {
    return readConfig(this.settings.workerEnv(id));
  }
  snapshot(id) {
    const entry = this.entry(id);
    const snapshot = {
      session: id,
      lifecycle: entry.lifecycle,
      state: "disconnected",
      database: this.config.dbDriver,
      prefix: this.workerConfig(id).prefix,
      plugins: [],
      stats: { processed: 0, dropped: 0, failed: 0 },
      uptime: 0,
      memory: null,
      ...entry.status,
      pid: entry.child?.pid ?? null,
      restarts: entry.restarts,
      busy: this.actions.has(id),
      lastSeen: entry.lastSeen ?? null,
      lastError: entry.lastError ?? null,
      desired: this.settings.profile(id).running,
    };
    delete snapshot.qr;
    delete snapshot.code;
    return snapshot;
  }
  list(ids = this.config.sessions) {
    return ids
      .filter((id) => this.workers.has(id))
      .map((id) => this.snapshot(id));
  }
  async addSession(id) {
    if (this.closing)
      throw httpError(
        409,
        "The panel is stopping. Try again after restarting it.",
      );
    await this.settings.addSession(id);
    this.workers.set(id, {
      id,
      child: null,
      lifecycle: "stopped",
      restarts: 0,
    });
    return { session: id, status: this.snapshot(id) };
  }
  async chatControl(source, action, name, chat) {
    if (this.closing) throw httpError(409, "The panel is stopping.");
    if (action === "list")
      return this.list().map(({ session, state, lifecycle }) => ({
        session,
        state,
        lifecycle,
      }));
    if (action === "route" || action === "clear-route") {
      if (!/^\d{1,30}(?:-\d{1,20})?@g\.us$/.test(chat ?? ""))
        throw httpError(400, "Choose a WhatsApp group.");
      if (action === "route") {
        const found = this.snapshot(name);
        if (found.state !== "connected")
          throw httpError(409, "Connect the target session first.");
        const result = await this.request(name, "groups", {});
        if (!result.groups.some((row) => row.id === chat))
          throw httpError(400, "Add the target bot to this group first.");
      }
      if (action === "route") await this.groupRoutes.set(chat, name);
      else await this.groupRoutes.delete(chat);
      return { session: action === "route" ? name : null };
    }
    if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(name ?? ""))
      throw httpError(
        400,
        "Choose a session name using letters, digits or hyphens.",
      );
    if (action === "add") {
      await this.addSession(name);
      return { session: name };
    }
    if (name === source)
      throw httpError(
        400,
        "Manage the current bot from the dashboard or with npm run cli.",
      );
    if (action === "start" || action === "stop") {
      const { status } = await this.action(name, action);
      return { session: name, lifecycle: status.lifecycle };
    }
    if (action === "retire") {
      this.entry(name);
      if (!(this.settings.data.addedSessions ?? []).includes(name))
        throw httpError(400, "This session is managed by .env.");
      return this.withAction(name, async () => {
        await this.settings.intent(name, { running: false, connect: false });
        await this.stop(name);
        await this.settings.retireSession(name);
        await this.access?.removeSession(name);
        this.workers.delete(name);
        return { session: name };
      });
    }
    throw httpError(400, "Unknown bot action.");
  }
  launchEnv(id) {
    const profile = this.settings.profile(id);
    const prefix = profile.overrides.PREFIX || this.settings.deploymentPrefix();
    const botName =
      profile.overrides.BOT_NAME?.trim() || this.settings.deploymentBotName();
    if (!isCommandPrefix(prefix))
      throw httpError(
        400,
        "Use 1 to 8 non-space characters for PREFIX in .env.",
      );
    if (!isBotName(botName))
      throw httpError(
        400,
        "Use 1 to 40 printable characters without control characters for BOT_NAME in .env.",
      );
    const env = this.settings.workerEnv(id, profile, prefix, botName);
    const terminal = this.pairingTerminal?.isTTY === true;
    if (terminal && !Object.hasOwn(this.settings.data.profiles, id))
      env.CONNECT_ON_START = "true";
    env.NAYRA_TERMINAL_QR = terminal ? "1" : "0";
    return env;
  }
  async printPairingQr(entry, child, { qr, expiresAt }) {
    if (
      !this.pairingTerminal?.isTTY ||
      this.closing ||
      entry.stopping ||
      typeof qr !== "string" ||
      !qr.length ||
      qr.length > 2048 ||
      !Number.isFinite(expiresAt) ||
      expiresAt <= Date.now()
    )
      return;
    try {
      const image = await qrcode.toString(qr, {
        type: "terminal",
        small: true,
      });
      if (
        this.pairingTerminal.isTTY &&
        !this.closing &&
        !entry.stopping &&
        entry.child === child &&
        expiresAt > Date.now()
      )
        this.pairingTerminal.write(
          `\n[${entry.id}] WhatsApp → Linked devices → Link a device\n${image}\n`,
        );
    } catch {
      this.logger.warn("terminal_qr_render_failed");
    }
  }
  async start(id, env) {
    const entry = this.entry(id);
    if (entry.child) return;
    env ??= this.launchEnv(id);
    clearTimeout(entry.retry);
    entry.lifecycle = "starting";
    entry.lastError = null;
    const child = fork(
      fileURLToPath(new URL("../worker.js", import.meta.url)),
      [],
      {
        env,
        cwd: process.cwd(),
        stdio: ["ignore", "pipe", "pipe", "ipc"],
        execArgv: [],
        windowsHide: true,
      },
    );
    entry.child = child;
    entry.startedAt = Date.now();
    this.logs.push(
      { msg: "session_worker_starting", workerPid: child.pid },
      id,
    );
    const ready = new Promise((resolve, reject) => {
      entry.ready = { resolve, reject };
    });
    const readyTimeout = setTimeout(
      () =>
        entry.ready?.reject(
          httpError(504, "Session worker startup timed out."),
        ),
      25_000,
    ).unref();
    let buffer = "";
    child.stdout.on("data", (chunk) => {
      buffer += chunk.toString();
      if (buffer.length > 131072) buffer = "";
      let index;
      while ((index = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 1);
        try {
          const record = JSON.parse(line);
          this.logs.push(record, id);
          if (
            record.msg === "session_disconnected" &&
            !entry.stopping &&
            !this.closing &&
            (entry.lastDisconnectAlert ?? 0) + 60_000 <= Date.now()
          ) {
            entry.lastDisconnectAlert = Date.now();
            this.operatorAlert("session_disconnected", id);
          }
          if (record.msg === "session_worker_failed")
            entry.lastError = record.err?.type ?? "WorkerError";
        } catch {
          this.logs.push({ msg: "worker_output_suppressed", level: 40 }, id);
        }
      }
    });
    child.stderr.on("data", () =>
      this.logs.push({ msg: "worker_stderr_suppressed", level: 40 }, id),
    );
    child.on("message", (message) => {
      if (entry.child !== child || !message || typeof message !== "object")
        return;
      if (message.type === "operator_alert") {
        if (
          message.event === "join_request_received" &&
          (entry.lastJoinAlert ?? 0) + 15_000 <= Date.now()
        ) {
          entry.lastJoinAlert = Date.now();
          this.operatorAlert(message.event, id);
        }
        if (
          message.event === "moderation_report_received" &&
          /^[a-f0-9]{12}$/.test(message.metadata?.report ?? "")
        )
          this.operatorAlert(message.event, id, {
            report: message.metadata.report,
          });
        if (
          message.event === "scheduled_job_failed" &&
          /^[a-f0-9]{12}$/.test(message.metadata?.job ?? "") &&
          ["personal", "announcement", "event"].includes(message.metadata?.kind)
        )
          this.operatorAlert(message.event, id, {
            job: message.metadata.job,
            kind: message.metadata.kind,
          });
      } else if (message.type === "terminal_qr") {
        void this.printPairingQr(entry, child, message);
      } else if (message.type === "status") {
        entry.status = message.status;
        entry.lastSeen = new Date().toISOString();
        entry.lifecycle = "running";
        entry.ready?.resolve();
        entry.ready = null;
        const max = /^([1-9]\d*)([MG])$/.exec(
          process.env.MAX_MEMORY_RESTART ?? "350M",
        );
        const bytes = max
          ? Number(max[1]) * (max[2] === "G" ? 1024 ** 3 : 1024 ** 2)
          : 350 * 1024 ** 2;
        const rss = message.status.memory?.rss ?? 0;
        entry.overMemorySince =
          rss > bytes ? (entry.overMemorySince ?? Date.now()) : null;
        const restart = memoryRestartDue({
          rss,
          limit: bytes,
          activeCommands: message.status.activeCommands,
          overSince: entry.overMemorySince,
          now: Date.now(),
        });
        if (restart && !this.actions.has(id)) {
          entry.overMemorySince = null;
          this.logs.push(
            {
              msg: "session_memory_restart",
              level: 40,
              workerPid: child.pid,
              rssMiB: Math.ceil(message.status.memory.rss / 1024 ** 2),
              heapMiB: Math.ceil(message.status.memory.heap / 1024 ** 2),
              limitMiB: bytes / 1024 ** 2,
              activeCommands: message.status.activeCommands,
            },
            id,
          );
          void this.action(id, "reboot", { reason: "memory_limit" }).catch(
            (err) => this.logger.error({ err }, "memory_restart_failed"),
          );
        }
      } else if (
        message.type === "restart_requested" &&
        !entry.stopping &&
        !this.actions.has(id)
      ) {
        void this.action(id, "reboot").catch((err) =>
          this.logger.error({ err }, "session_worker_restart_failed"),
        );
      } else if (
        message.type === "prefix_change" &&
        typeof message.id === "string"
      ) {
        const respond = (data) => {
          if (child.connected)
            child.send(
              { type: "prefix_result", id: message.id, ...data },
              (err) => {
                if (err) this.logger.warn({ err }, "prefix_response_failed");
              },
            );
        };
        void this.withAction(id, async () => {
          const { fields } = await this.settings.update(
            id,
            { PREFIX: message.value },
            this.settings.environment(id).revision,
          );
          return fields.find((field) => field.key === "PREFIX").value;
        }).then(
          (prefix) => respond({ prefix }),
          (err) => {
            this.logger.warn({ err }, "prefix_change_failed");
            respond({
              error:
                err.status === 400 || err.status === 409
                  ? err.message
                  : "Could not save the prefix. Check the control panel before trying again.",
            });
          },
        );
      } else if (
        message.type === "chat_control" &&
        typeof message.id === "string" &&
        !entry.stopping &&
        !this.closing
      ) {
        const respond = (data) => {
          if (child.connected)
            child.send(
              { type: "chat_control_result", id: message.id, ...data },
              () => {},
            );
        };
        void this.chatControl(
          id,
          message.action,
          message.name,
          message.chat,
        ).then(
          (result) => {
            if (message.action !== "list")
              this.logs.push(
                {
                  msg: "operator_action",
                  action: message.action,
                  actor: "WhatsApp owner",
                },
                id,
              );
            respond({ result });
          },
          (error) => {
            this.logger.warn({ err: error }, "chat_control_failed");
            respond({
              error:
                error.status && error.status < 500
                  ? error.message
                  : "Bot action failed. Check the bot's logs before retrying.",
            });
          },
        );
      } else if (message.type === "response") {
        const pending = this.pending.get(message.id);
        if (!pending || pending.worker !== child) return;
        this.pending.delete(message.id);
        clearTimeout(pending.timer);
        if (message.error)
          pending.reject(httpError(message.status ?? 500, message.error));
        else pending.resolve(message.result);
      }
    });
    child.once("error", (error) => {
      entry.lastError = "WorkerStartError";
      this.logger.error({ err: error }, "session_worker_spawn_failed");
      entry.ready?.reject(error);
    });
    child.once("exit", (code) => {
      clearTimeout(readyTimeout);
      if (entry.child !== child) return;
      entry.ready?.reject(
        httpError(
          503,
          "Session worker could not start. Check database, encryption key, and lease ownership.",
        ),
      );
      entry.ready = null;
      entry.child = null;
      entry.status = null;
      entry.lifecycle = code === 0 || entry.stopping ? "stopped" : "failed";
      this.logs.push(
        {
          msg: "session_worker_exited",
          level: entry.lifecycle === "failed" ? 50 : 30,
          workerPid: child.pid,
          exitCode: code,
          reason: entry.stopping ? "requested_stop" : "unexpected_exit",
        },
        id,
      );
      for (const [key, pending] of this.pending)
        if (pending.worker === child) {
          this.pending.delete(key);
          clearTimeout(pending.timer);
          pending.reject(
            httpError(
              503,
              "Session worker stopped during the action. Refresh its state.",
            ),
          );
        }
      if (
        !this.closing &&
        !entry.stopping &&
        this.settings.profile(id).running
      ) {
        entry.restarts =
          Date.now() - entry.startedAt > 60_000 ? 1 : entry.restarts + 1;
        if (entry.restarts <= 10) {
          const delayMs = Math.min(
            30_000,
            1000 * 2 ** Math.min(entry.restarts, 5),
          );
          this.logs.push(
            {
              msg: "session_restart_scheduled",
              level: 40,
              attempt: entry.restarts,
              delayMs,
            },
            id,
          );
          entry.retry = setTimeout(() => {
            void this.start(id).catch(() => {});
          }, delayMs).unref();
        } else {
          entry.lifecycle = "needs-attention";
          entry.lastError ??= "RepeatedWorkerFailure";
          this.logs.push(
            {
              msg: "session_restart_exhausted",
              level: 50,
              attempt: entry.restarts,
            },
            id,
          );
        }
      }
    });
    try {
      await ready;
    } catch (error) {
      child.kill();
      throw error;
    } finally {
      clearTimeout(readyTimeout);
    }
  }
  request(id, action, data = {}, timeout = 22_000) {
    const entry = this.entry(id);
    const child = entry.child;
    if (!child?.connected || entry.lifecycle !== "running")
      return Promise.reject(
        httpError(409, "Start this session worker before using this action."),
      );
    if (this.pending.size >= 128)
      return Promise.reject(
        httpError(429, "Too many pending session actions."),
      );
    return new Promise((resolve, reject) => {
      const requestId = randomUUID();
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        reject(
          httpError(504, "Session action timed out. Refresh before retrying."),
        );
      }, timeout).unref();
      this.pending.set(requestId, { resolve, reject, timer, worker: child });
      child.send({ type: "request", id: requestId, action, data }, (error) => {
        if (error && this.pending.delete(requestId)) {
          clearTimeout(timer);
          reject(httpError(503, "Session control channel closed."));
        }
      });
    });
  }
  async stop(id, reason = "worker_stopping") {
    const entry = this.entry(id);
    clearTimeout(entry.retry);
    if (!entry.child) {
      entry.lifecycle = "stopped";
      return;
    }
    const child = entry.child;
    entry.stopping = true;
    const exit = once(child, "exit");
    const forced = setTimeout(() => child.kill(), 12_000).unref();
    try {
      try {
        await this.request(id, "shutdown", { reason }, 11_000);
      } catch {
        child.kill();
      }
      await exit;
    } finally {
      clearTimeout(forced);
      entry.stopping = false;
      entry.lifecycle = "stopped";
    }
  }
  async withAction(id, run) {
    if (this.actions.has(id))
      throw httpError(409, "Another action is running for this session.");
    this.actions.add(id);
    try {
      return await run();
    } finally {
      this.actions.delete(id);
    }
  }
  async reboot(id, reason) {
    await this.settings.intent(id, { running: true });
    const env = this.launchEnv(id);
    await this.stop(id, reason === "memory_limit" ? reason : "worker_reboot");
    await this.start(id, env);
  }
  action(id, action, data = {}) {
    return this.withAction(id, async () => {
      if (action === "stop") {
        await this.settings.intent(id, { running: false });
        await this.stop(id);
      } else if (action === "start") {
        await this.settings.intent(id, { running: true });
        await this.start(id);
      } else if (action === "reboot") {
        await this.reboot(id, data.reason);
      } else if (action === "connect") {
        await this.settings.intent(id, { running: true, connect: true });
        if (!this.entry(id).child) await this.start(id);
        await this.request(id, "connect");
      } else if (action === "disconnect") {
        await this.settings.intent(id, { connect: false });
        if (this.entry(id).child) await this.request(id, "disconnect");
      } else if (action === "logout") {
        await this.settings.intent(id, { connect: false });
        await this.request(id, "logout");
      } else return await this.request(id, action, data);
      if (this.entry(id).child) {
        this.entry(id).status = await this.request(id, "status");
        this.entry(id).lastSeen = new Date().toISOString();
      }
      return { ok: true, status: this.snapshot(id) };
    });
  }
  async policy(id) {
    if (this.entry(id).lifecycle === "running")
      return this.request(id, "policy");
    return new Moderation(this.store, this.workerConfig(id)).read();
  }
  async moderate(id, input, owner) {
    const data = { ...input, owner };
    if (this.entry(id).lifecycle === "running")
      return this.action(id, "moderate", data);
    const config = this.workerConfig(id);
    const namespace = `${id}:auth`;
    const saved = (await this.store.getMany(namespace, ["creds"])).creds;
    const botIds =
      saved === null
        ? []
        : contactIds(
            authCodec(config.authKey, namespace).decode(saved, "creds").me,
          );
    const api = new Moderation(this.store, config).api({
      isModerator: true,
      canChangeMods: owner,
      botIds,
      signal: AbortSignal.timeout(15_000),
    });
    if (input.operation === "mode") await api.setMode(input.value);
    else if (input.operation === "pm") await api.setPm(input.value);
    else if (input.operation === "ban-group")
      await api.setGroup(input.target, input.enabled);
    else if (["ban-user", "moderator"].includes(input.operation))
      await api.setUser(
        input.operation === "moderator" ? "moderators" : "bannedUsers",
        userIds(input.target),
        input.enabled,
      );
    else throw httpError(400, "Unknown moderation action.");
    return this.policy(id);
  }
  async usage(id, day, after) {
    if (this.entry(id).lifecycle === "running")
      return this.request(id, "usage", { day, after });
    return new Usage(this.store, this.workerConfig(id)).read(day, after);
  }
  environment(id, values, revision) {
    return this.withAction(id, async () => {
      const running = Boolean(this.entry(id).child);
      await this.settings.update(id, values, revision);
      if (running) {
        try {
          await this.reboot(id);
        } catch {
          throw httpError(
            503,
            "Overrides were saved, but the worker could not restart. Check its logs before trying again.",
          );
        }
      }
      return this.settings.environment(id);
    });
  }
  async close() {
    this.closing = true;
    await Promise.allSettled(this.config.sessions.map((id) => this.stop(id)));
  }
}
