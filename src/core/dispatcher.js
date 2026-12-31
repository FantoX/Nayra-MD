import {
  downloadContentFromMessage,
  normalizeMessageContent,
  jidNormalizedUser,
} from "@whiskeysockets/baileys";
import { BoundedCache } from "./cache.js";
import { ReviveHandler } from "./revive-handler.js";
import { RateLimiter } from "./limiter.js";
import { replyPresence } from "./reply-presence.js";
import { pluginStore } from "../storage/index.js";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { basename, join } from "node:path";
import { digest, modsOnly } from "../plugins/manifest.js";
import {
  contactIds,
  displayName,
  linkTags,
  messageDetails,
  overlaps,
  resolveIds,
  tag,
  userIds,
  userJid,
  messageText,
  isViewOnce,
  messageContext,
  messageExpiration,
} from "./identity.js";
import {
  AGENT_BLOCKED,
  agentSafe,
  findCommands,
  routeRequest,
} from "./agent-commands.js";
import { prefixCommands } from "./command-hints.js";
import { CommandError, Moderation, MODS_ONLY } from "./moderation.js";
import {
  botFileSlug,
  botNameOf,
  botPossessive,
  replaceBotName,
} from "./bot-name.js";
import { Groups, isGroupStatusNotice } from "./groups.js";
import { Away } from "./away.js";
import {
  fileContent,
  readMedia,
  reviveMedia,
  reviveTrace,
  findMedia,
  validPath,
  MAX_REPLY_LENGTH,
} from "./media.js";
import { menuMedia } from "./menu-media.js";
import { Pictures, sceneClip, whatsappPhoto } from "./pictures.js";
import { withVideoThumbnail } from "./ffmpeg.js";
import { sendSoundSticker } from "./sound-sticker.js";
import {
  buttonReply,
  Interactions,
  quotedChoice,
  responseId,
} from "./interactive.js";
import { commandContext } from "../logger.js";
import { sealedStore } from "../storage/crypto.js";
import {
  canAutoReply,
  chatbotReply,
  transcribe,
  whatsappText,
} from "./chatbot.js";
import { GroupSchedules } from "./group-schedules.js";
import { CommunityWorkflows } from "./community-workflows.js";
import {
  commandAvailable,
  unavailableText,
  usageText,
} from "../plugins/requirements.js";

// Without a time limit, a command running this long gives its place in the
// queue to the next one and carries on beside it.
const LONG_COMMAND_MS = 60_000;
// Group join/leave events handled per group each minute. Not a command limit.
const GROUP_EVENT_RATE = 15;
// Commands waiting for a free slot. Beyond this, regular users' commands get a
// busy notice; mods' commands always queue.
const MAX_WAITING = 200;
const SEARCHES_PER_MINUTE = 5;
const RENAME_NOTICE_MS = 86_400_000;
// A refused command always gets an answer. Repeats of the same answer to the
// same person wait this long, so nobody can make Nayra flood a chat.
const NOTICE_MS = 10_000;
const ACCESS_NOTICE_MS = 60_000;
// Commands sent while Nayra was offline, up to this old, get one "send it
// again" per chat.
const MISSED_COMMAND_MS = 15 * 60_000;
const NETWORK_ERRORS = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "EAI_AGAIN",
  "ENOTFOUND",
  "ETIMEDOUT",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_SOCKET",
]);
// Notices waiting at once, for a check or for a free outgoing-message slot.
const MAX_NOTICES = 50;
// Why a command can't be used here. Self mode is missing on purpose: the
// linked account is then a personal one and must not answer other people.
const accessNotices = (botName) => {
  const name = botNameOf(botName);
  const poss = botPossessive(name);
  return {
    private_mode: `🔒 ${name} is in private mode, so only ${poss} mods can use commands right now.`,
    pm_disabled: `🔒 Commands are turned off in private chats. Use them in a group where ${name} is a member.`,
    user_banned: `🚫 You're banned from using ${poss} commands. Ask one of ${poss} mods to lift the ban.`,
    group_banned: `🚫 ${poss} commands are turned off in this group. One of ${poss} mods can turn them back on.`,
  };
};
// Built-in plugins whose commands run through the shared economy game.
const ECONOMY_PLUGINS = new Set(["economy", "casino", "social", "puzzles"]);
// The longest message read as a command.
const MAX_COMMAND_TEXT = 8192;

function commandText(message) {
  const content = normalizeMessageContent(message);
  return (
    content?.conversation ??
    content?.extendedTextMessage?.text ??
    content?.imageMessage?.caption ??
    content?.videoMessage?.caption ??
    content?.documentMessage?.caption
  );
}

// The command name at the start of a message too long to run, or null.
export function oversizedCommand(message, prefix) {
  const text = commandText(message);
  if (
    typeof text !== "string" ||
    text.length <= MAX_COMMAND_TEXT ||
    !text.startsWith(prefix)
  )
    return null;
  return (
    /^\s{0,8}([a-z][a-z0-9-]{0,31})(?=\s)/i
      .exec(text.slice(prefix.length, prefix.length + 48))?.[1]
      .toLowerCase() ?? null
  );
}

// Whether a message is a command or a tap on a button.
export const isCommandMessage = (message, prefix) =>
  Boolean(
    parseCommand(message, prefix)?.name ||
    oversizedCommand(message, prefix) ||
    buttonReply(message) ||
    quotedChoice(message),
  );

export function parseCommand(message, prefix) {
  const text = commandText(message);
  if (
    typeof text !== "string" ||
    text.length > MAX_COMMAND_TEXT ||
    !text.startsWith(prefix)
  )
    return null;
  const input = text.slice(prefix.length).trimStart();
  const [name, ...args] = input.trimEnd().split(/\s+/);
  return {
    name: /^[a-z][a-z0-9-]{0,31}$/i.test(name) ? name.toLowerCase() : "",
    args,
    text: args.join(" "),
    rawText: input.slice(name.length).trimStart(),
  };
}

function commandBlockReason({
  settings,
  senderIds,
  isGroup,
  isSelf,
  isModerator,
  command,
}) {
  if (settings.mode === "self" && !isSelf) return "self_mode";
  if (settings.mode === "private" && !isModerator) return "private_mode";
  if (!isGroup && !settings.pmEnabled && !isModerator) return "pm_disabled";
  if (!isModerator && overlaps(senderIds, settings.bannedUsers))
    return "user_banned";
  if (modsOnly(command) && !isModerator) return "role_required";
  return null;
}

function allowPrivateReply(config, settings, senderIds) {
  if (
    !settings.pmEnabled ||
    senderIds.some((id) => config.pmAutoReplyException?.has(id))
  )
    return false;
  return (
    (config.pmChatbotAllowed && settings.pmChatbot) ||
    senderIds.some((id) => config.pmAutoReplyList?.has(id))
  );
}

export class Dispatcher {
  constructor({
    config,
    registry,
    pluginManager,
    store,
    logger,
    usage,
    groupName,
    requestRestart,
    setPrefix,
    chatControl,
    workflowAlert,
    now = Date.now,
  }) {
    Object.assign(this, {
      config,
      registry,
      pluginManager,
      store,
      logger,
      usage,
      groupName,
      requestRestart,
      setPrefix,
      chatControl,
      now,
    });
    this.botName = botNameOf(config);
    this.modsOnly = replaceBotName(MODS_ONLY, this.botName);
    this.accessNotices = accessNotices(this.botName);
    this.startedAt = now();
    // Running command count per chat, total running, and the waiting queue.
    this.active = new Map();
    this.running = 0;
    this.waiting = [];
    this.limitNoticeChats = new Set();
    // People owed a notice that is waiting for an outgoing-message slot.
    this.lateNotices = new Set();
    this.closing = new AbortController();
    // Whether each group addresses its members by hidden ID (@lid).
    this.lidChats = new BoundedCache(1024, 86_400_000, now);
    this.jobs = new Set();
    this.controllers = new Set();
    this.onPluginsChanged = () => {
      for (const controller of this.controllers) {
        if (!this.registry.isActive(controller.plugin))
          controller.abort(
            Object.assign(new Error("Plugin uninstalled"), {
              logReason: "plugin_uninstalled",
            }),
          );
      }
    };
    this.registry.on?.("change", this.onPluginsChanged);
    this.seen = new BoundedCache(4096, 120_000, now);
    this.reviveHandler = new ReviveHandler(now);
    this.contactNames = new BoundedCache(4096, 86_400_000, now);
    this.limiter = new RateLimiter({ now });
    this.moderation = new Moderation(store, config);
    // Load the mods early so their rate-limit exemption applies at once.
    this.moderation.read().catch(() => {});
    this.groups = new Groups(store, config, now);
    this.pictures = new Pictures(logger, now);
    this.away = new Away(now);
    this.workflows = new CommunityWorkflows(store, config, now, workflowAlert);
    this.routes = sealedStore(store, config, "control:group-routing");
    this.routeCache = new BoundedCache(128, 2000, now);
    // Messages with media behind a "did you mean" button, so the corrected
    // command still gets the photo, video or quoted media. Buttons last 15 min.
    this.retrySources = new BoundedCache(256, 900_000, now);
    // The audio of recent sound stickers, by chat and message ID. A reply's
    // quoted copy of a sound sticker can arrive without it, and -steal and
    // -sticker use this to keep the sound.
    this.stickerSounds = new BoundedCache(2048, 7 * 86_400_000, now);
    this.assistantMemory = new BoundedCache(128, 30 * 60_000, now);
    if (config.groupSchedules)
      this.schedules = new GroupSchedules(store, config, now);
    this.interactions = new Interactions(config, now);
    this.download = downloadContentFromMessage;
    this.stats = {
      received: 0,
      buttons: 0,
      ignored: {},
      processed: 0,
      dropped: 0,
      failed: 0,
    };
    this.stopped = false;
    this.sweep = setInterval(() => {
      this.seen.prune();
      this.reviveHandler.prune();
      this.contactNames.prune();
      this.limiter.prune();
      this.groups.prune();
      this.pictures.prune();
      this.away.users.prune();
      this.routeCache.prune();
      this.retrySources.prune();
      this.stickerSounds.prune();
      this.assistantMemory.prune();
      this.broadcastDrafts?.prune();
      this.youtubeDownloads?.prune();
      this.instagramDownloads?.prune();
      this.solitaireWeb?.prune();
      this.solitaire
        ?.prune()
        .catch((err) => this.logger.warn({ err }, "solitaire_cleanup_failed"));
    }, 30_000).unref();
  }
  // Live facts for -alive and -status: build, account, access mode, traffic
  // counters, limits and how long the triggering message took to reach us.
  async statusSnapshot(socket, message) {
    const { localBuild } = await import("./release.js");
    this.build ??= localBuild().catch(() => ({}));
    const [build, settings] = await Promise.all([
      this.build,
      this.moderation.read(),
    ]);
    const sent = Number(message?.messageTimestamp) * 1000;
    const plugins = this.registry.list?.() ?? [];
    return {
      version: build.version ?? null,
      commit: build.commit?.slice(0, 7) ?? null,
      session: this.config.sessionId,
      database: this.config.dbDriver ?? null,
      mode: settings.mode,
      pmEnabled: settings.pmEnabled,
      moderators: settings.moderators.length,
      bannedUsers: settings.bannedUsers.length,
      bannedGroups: settings.bannedGroups.length,
      plugins: plugins.length,
      externalPlugins: plugins.filter((plugin) => !plugin.builtin).length,
      stats: { ...this.stats, ignored: undefined },
      active: this.running,
      queued: this.waiting.length,
      maxConcurrent: this.config.maxConcurrent,
      userRate: this.config.userRate,
      outboundRate: this.config.outboundRate,
      latencyMs: Number.isFinite(sent) ? Math.max(0, this.now() - sent) : null,
      connected: Boolean(socket?.user?.id),
    };
  }
  // Runs a command for the chatbot on the user's behalf. Information-only
  // commands go through the normal pipeline straight away, as if the user had
  // typed them (same permissions, bans and limits). Anything that changes
  // something becomes a "Run it" button only that user can tap.
  async agentCommand({
    name,
    args,
    socket,
    message,
    interactive,
    botIds,
    isModerator,
  }) {
    const prefix = this.config.prefix;
    // Models sometimes send the whole command ("-remind in 2h water") as the
    // name; split off the prefix and any arguments.
    const [head = "", ...rest] = String(name ?? "")
      .trim()
      .split(/\s+/);
    const wanted = head.toLowerCase().replace(/^[^a-z0-9]+/, "");
    if (rest.length) args = [rest.join(" "), args].filter(Boolean).join(" ");
    const found = wanted && this.registry.find(wanted);
    if (!found?.command || found.command.name === "unknown")
      return {
        error: `There is no "${wanted}" command. Use find_commands to look it up.`,
      };
    const command = found.command.name;
    if (AGENT_BLOCKED.has(command))
      return {
        error: `${prefix}${command} can't be run from chat. Tell the user to type it themselves.`,
      };
    if (modsOnly(found.command) && !isModerator)
      return { error: "The user doesn't have permission for this command." };
    const extra = String(args ?? "")
      .replace(/[\r\n]+/g, " ")
      .trim()
      .slice(0, 400);
    const text = extra ? `${command} ${extra}` : command;
    if (agentSafe(command, extra)) {
      this.accept(this.agentMessage(message, text, botIds), socket);
      return { ran: `${prefix}${text}` };
    }
    if (text.length > 96)
      return {
        error: `This command is too long for a confirm button. Tell the user to type: ${prefix}${text}`,
      };
    await interactive({
      text: `I can do that for you with:\n\`${prefix}${text}\`\n\nTap *Run it* to confirm, or ignore this message.`,
      buttons: [{ text: "Run it", command: text, onlyActor: true }],
    });
    return { confirm: `${prefix}${text}` };
  }
  // A copy of the user's message carrying a command. It keeps their quoted
  // message and mentions (minus the bot), and replies quote the original.
  agentMessage(message, text, botIds = []) {
    const content = normalizeMessageContent(message.message);
    const context = messageContext(content) ?? {};
    const bots = new Set(botIds.map((id) => jidNormalizedUser(id)));
    return {
      key: {
        ...message.key,
        id: `${message.key.id}AI${(this.agentSequence = (this.agentSequence ?? 0) + 1)}`,
      },
      messageTimestamp: Math.floor(this.now() / 1000),
      pushName: message.pushName,
      agentOf: message.agentOf ?? message,
      message: {
        extendedTextMessage: {
          text: `${this.config.prefix}${text}`,
          contextInfo: {
            ...context,
            mentionedJid: (context.mentionedJid ?? []).filter(
              (id) => !bots.has(jidNormalizedUser(id)),
            ),
          },
        },
      },
    };
  }
  // Keeps the audio of a sound sticker so a later reply to it can reuse it.
  rememberStickerSound(chat, id, message) {
    if (typeof id !== "string" || !id) return;
    const audio =
      normalizeMessageContent(message)?.stickerMessage?.audioMessage;
    if (!validPath(audio?.directPath) || !audio.mediaKey?.length) return;
    try {
      this.stickerSounds.set(`${chat}:${id}`, structuredClone(audio));
    } catch {}
  }
  // A quoted sticker's content, with its remembered audio when the quote
  // arrived without it.
  withStickerSound(chat, quoted) {
    const content = quoted?.content;
    const sticker = content?.stickerMessage;
    if (!sticker || validPath(sticker.audioMessage?.directPath)) return content;
    const audio = this.stickerSounds.get(`${chat}:${quoted.id}`);
    return audio
      ? {
          ...content,
          stickerMessage: { ...sticker, audioMessage: structuredClone(audio) },
        }
      : content;
  }
  // The installed command (or alias) closest to a mistyped name, within two
  // edits, for the "did you mean" hint.
  closestCommand(name) {
    if (typeof name !== "string" || name.length < 2 || name.length > 32)
      return null;
    const distance = (a, b) => {
      let older;
      let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
      for (let i = 1; i <= a.length; i++) {
        const row = [i];
        for (let j = 1; j <= b.length; j++) {
          row[j] = Math.min(
            previous[j] + 1,
            row[j - 1] + 1,
            previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
          );
          // Two swapped letters are a likelier slip than a wrong one, so
          // "-hepl" suggests "-help" before "-heal".
          if (older && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
            row[j] = Math.min(row[j], older[j - 2] + 0.9);
        }
        older = previous;
        previous = row;
      }
      return previous[b.length];
    };
    let best = null;
    for (const plugin of this.registry.list?.() ?? [])
      for (const command of plugin.commands ?? []) {
        if (!commandAvailable(command, { config: this.config })) continue;
        for (const candidate of [command.name, ...(command.aliases ?? [])]) {
          const score = distance(name.toLowerCase(), candidate);
          if (
            score <= Math.min(2, Math.floor(candidate.length / 3)) &&
            (!best || score < best.score)
          )
            // The name or alias that matched, so "-searcj" suggests "-search".
            best = { score, name: candidate };
        }
      }
    return best?.name ?? null;
  }
  rememberContacts(contacts) {
    for (const contact of contacts) {
      const ids = contactIds(contact);
      if (!ids.length) continue;
      const previous = ids
        .map((id) => this.contactNames.get(id))
        .filter(Boolean);
      const names = {
        ids: userIds(...ids, ...previous.flatMap((entry) => entry.ids)).slice(
          0,
          3,
        ),
      };
      for (const field of ["name", "notify", "verifiedName", "username"])
        names[field] = Object.hasOwn(contact, field)
          ? displayName(contact[field])
          : previous.find((entry) => entry[field])?.[field] || "";
      if (
        previous.length ||
        names.name ||
        names.notify ||
        names.verifiedName ||
        names.username
      )
        for (const id of names.ids) this.contactNames.set(id, names);
    }
  }
  // The names people chose for themselves, by ID. Never the names they are
  // saved under on the bot's phone.
  async publicNames(socket, ids) {
    const names = new Map();
    await Promise.all(
      ids.slice(0, 100).map(async (id) => {
        const all = await resolveIds(socket, [id]).catch(() => [id]);
        const cached = all.map((value) => this.contactNames.get(value));
        let name = ["notify", "verifiedName", "username"]
          .map((field) => cached.find((entry) => entry?.[field])?.[field])
          .find(Boolean);
        const phone = all.find((value) => value.endsWith("@s.whatsapp.net"));
        if (!name && phone)
          name = await this.getEconomy()
            .then((game) => game.nameOf(phone))
            .catch(() => undefined);
        name = displayName(name)
          .replace(/[*_~`@\s]+/g, " ")
          .trim()
          .slice(0, 32);
        if (name) names.set(id, name);
      }),
    );
    return names;
  }
  async quoteProfile({
    socket,
    group,
    quoted,
    sender,
    senderIds,
    senderName,
    botIds,
    signal,
  }) {
    const jid = quoted?.sender ?? sender;
    const picture = () =>
      whatsappPhoto(socket, jid, { signal, type: "preview" });
    const name = async () => {
      const ids = quoted
        ? await resolveIds(socket, [jid]).catch(() => [jid])
        : senderIds;
      if (overlaps(botIds, ids))
        return displayName(socket.user?.name) || this.botName;
      const cached = ids.map((id) => this.contactNames.get(id)).filter(Boolean);
      const known =
        cached.find((entry) => entry.name)?.name ||
        senderName ||
        cached.find((entry) => entry.notify)?.notify ||
        cached.find((entry) => entry.verifiedName)?.verifiedName ||
        cached.find((entry) => entry.username)?.username;
      if (known || !group) return known;
      const metadata = await group.info();
      const member = metadata.participants.find((row) =>
        overlaps(contactIds(row), ids),
      );
      return [
        member?.name,
        member?.notify,
        member?.verifiedName,
        member?.username,
      ]
        .map(displayName)
        .find(Boolean);
    };
    const [label, avatar] = await Promise.all([
      name().catch(() => undefined),
      picture().catch(() => undefined),
    ]);
    signal.throwIfAborted();
    return { name: label || (quoted ? "WhatsApp user" : "Me"), avatar };
  }
  async getSolitaire() {
    if (!this.solitaire) {
      const { Solitaire } = await import("../games/solitaire.js");
      this.solitaire ??= new Solitaire(this.store, this.config, {
        now: this.now,
      });
    }
    return this.solitaire;
  }
  async getSolitaireWeb() {
    if (!this.solitaireWeb) {
      const { SolitaireWebAccess } = await import("../games/solitaire-web.js");
      this.solitaireWeb ??= new SolitaireWebAccess(this.config, {
        now: this.now,
      });
    }
    return this.solitaireWeb;
  }
  async getPlayerWeb() {
    if (!this.playerWeb) {
      const { SolitaireWebAccess } = await import("../games/solitaire-web.js");
      this.playerWeb ??= new SolitaireWebAccess(this.config, {
        now: this.now,
        player: true,
      });
    }
    return this.playerWeb;
  }
  async getBoardGames() {
    if (!this.boardGames) {
      const { BoardGames } = await import("../games/board.js");
      this.boardGames ??= new BoardGames(this.store, this.config, {
        now: this.now,
      });
    }
    return this.boardGames;
  }
  async getPokemonGame() {
    if (!this.pokemon) {
      const { PokemonGame } = await import("../pokemon/game.js");
      this.pokemon ??= new PokemonGame(this.store, this.config, {
        now: this.now,
      });
    }
    return this.pokemon;
  }
  // Draws the picture that goes with a Pokémon reply. When that fails, the
  // reply is sent as text.
  async pokemonPicture(scene, signal, log = this.logger) {
    if (!scene) return undefined;
    try {
      if (!this.pokemonArt) {
        const { PokemonArt } = await import("../pokemon/showcase.js");
        this.pokemonArt ??= new PokemonArt({ now: this.now });
      }
      return await this.pokemonArt.render(scene, signal);
    } catch (err) {
      signal?.throwIfAborted();
      log.warn({ err }, "pokemon_picture_failed");
      return undefined;
    }
  }
  async playerWebRequest(socket, data) {
    const { playerWebRequest } = await import("./player-web.js");
    return playerWebRequest(this, Boolean(socket?.user), data);
  }
  async solitaireWebRequest(socket, input) {
    if (this.stopped || !socket?.user)
      throw Object.assign(
        new CommandError("Connect the bot to WhatsApp before playing."),
        { status: 503 },
      );
    const target = this.registry.find("solitaire");
    if (!target?.plugin.builtin || target.plugin.manifest.id !== "board-games")
      throw Object.assign(
        new CommandError("Solitaire is not available for this bot."),
        { status: 404 },
      );
    const web = await this.getSolitaireWeb();
    if (input.operation === "claim") return web.claim(input.data?.ticket);
    const browser = web.get(
      input.token,
      input.csrf,
      input.operation !== "state",
    );
    if (input.operation === "logout") {
      web.revoke(input.token);
      return { ok: true };
    }
    if (!browser.approved) {
      if (input.operation !== "state")
        throw Object.assign(
          new CommandError("Confirm this browser in WhatsApp first."),
          { status: 403 },
        );
      return web.pending(browser);
    }
    const signal = AbortSignal.timeout(12_000),
      c = {
        ...browser.context,
        prefix: this.config.prefix,
        signal,
        sentAt: this.now(),
      };
    const settings = await this.moderation.read(),
      botIds = await resolveIds(socket, contactIds(socket.user));
    const senderIds = await resolveIds(socket, c.senderIds ?? [c.actor]);
    const mod = this.moderation.isModerator(senderIds, settings);
    if (
      (settings.mode === "self" && !overlaps(senderIds, botIds)) ||
      (settings.mode === "private" && !mod) ||
      (!c.isGroup && !settings.pmEnabled && !mod) ||
      (!mod &&
        (settings.bannedGroups.includes(c.chat) ||
          overlaps(senderIds, settings.bannedUsers)))
    )
      throw Object.assign(
        new CommandError(
          "This bot's usage policy no longer allows you to play here.",
        ),
        { status: 403 },
      );
    if (!this.limiter.take(`solitaire-web:${c.actor}`, 120, 60_000))
      throw Object.assign(
        new CommandError("Too many game requests. Wait one minute."),
        { status: 429 },
      );
    if (c.isGroup && (browser.membershipUntil ?? 0) <= this.now()) {
      const group = this.groups.context({
        socket,
        chat: c.chat,
        senderIds,
        botIds,
        isModerator: mod,
        mods: settings.moderators,
        signal,
      });
      if (
        !(await group.info()).participants.some((member) =>
          overlaps(contactIds(member), senderIds),
        )
      )
        throw Object.assign(
          new CommandError("Your group membership could not be verified."),
          { status: 403 },
        );
      browser.membershipUntil = this.now() + 30_000;
    }
    const game = await this.getSolitaire();
    let message;
    if (input.operation === "action") {
      const data = input.data;
      if (
        !data ||
        !Array.isArray(data.args) ||
        data.args.length > 4 ||
        data.args.some(
          (v) => typeof v !== "string" || !/^[a-z0-9]{1,32}$/i.test(v),
        ) ||
        ![
          "new",
          "draw",
          "recycle",
          "move",
          "undo",
          "redo",
          "hint",
          "auto",
          "restart",
          "quit",
          "confirm",
          "cancel",
          "stats",
          "top",
        ].includes(data.args[0]) ||
        !/^[a-f0-9-]{36}$/.test(data.requestId ?? "") ||
        !Object.hasOwn(data, "expected") ||
        (data.expected !== null &&
          (!/^[a-f0-9]{16}$/.test(data.expected?.id ?? "") ||
            !Number.isSafeInteger(data.expected?.revision) ||
            data.expected.revision < 0))
      )
        throw Object.assign(
          new CommandError("Invalid game action. Reload the board."),
          { status: 400 },
        );
      if (this.active.has(c.chat))
        throw Object.assign(
          new CommandError(
            "A WhatsApp command is running in this chat. Try again shortly.",
          ),
          { status: 409 },
        );
      this.active.set(c.chat, (this.active.get(c.chat) ?? 0) + 1);
      const started = this.now();
      try {
        const result = await game.handle({
          ...c,
          args: data.args,
          expected: data.expected,
          requestId: `web:${data.requestId}`,
          sentAt: data.sentAt,
        });
        message = ["hint", "top", "stats"].includes(data.args[0])
          ? result.text
          : result.board?.status === "won"
            ? "All 52 cards placed. Your win is saved."
            : (result.board?.last?.text ?? "Game saved.");
        this.logCommand(
          {
            target,
            chat: c.chat,
            sender: c.actor,
            senderIds,
            message: { pushName: c.senderName },
            isGroup: c.isGroup,
          },
          "command_completed",
          { durationMs: this.now() - started, replies: 0, via: "touch" },
        );
      } finally {
        const left = (this.active.get(c.chat) ?? 1) - 1;
        if (left > 0) this.active.set(c.chat, left);
        else this.active.delete(c.chat);
      }
    } else if (input.operation !== "state")
      throw Object.assign(new CommandError("Unknown game request."), {
        status: 404,
      });
    const state = await game.browserState(c);
    return {
      ...state,
      csrf: browser.csrf,
      pending: false,
      confirmation: state.pending,
      ...(message ? { message } : {}),
    };
  }
  ignore(reason) {
    this.stats.ignored[reason] = (this.stats.ignored[reason] ?? 0) + 1;
  }
  logCommand(context, event, details = {}) {
    const level =
      event === "command_failed"
        ? "error"
        : event === "command_completed" || event === "command_started"
          ? "info"
          : "warn";
    this.logger[level](
      {
        ...commandContext({
          ...context,
          prefix: this.config.prefix,
          chatName: context.chatName ?? this.groupName?.(context.chat),
        }),
        ...details,
      },
      event,
    );
  }
  accept(message, socket) {
    this.stats.received++;
    const { key } = message;
    if (
      this.stopped ||
      !key?.id ||
      !key.remoteJid ||
      !/@(?:s\.whatsapp\.net|lid|g\.us)$/.test(key.remoteJid)
    )
      return this.ignore("invalidMessage");
    const timestamp = Number(message.messageTimestamp) * 1000;
    const now = this.now();
    const fresh =
      timestamp >= this.startedAt - 5000 &&
      timestamp >= now - 120_000 &&
      timestamp <= now + 30_000;
    if (fresh) {
      this.reviveHandler.remember(message, socket.user);
      this.rememberStickerSound(key.remoteJid, key.id, message.message);
    } else if (this.config.reviveDebug && timestamp >= now - 120_000)
      this.reviveHandler.remember(message, socket.user, "stale");
    if (!key.fromMe && message.pushName) {
      const group = key.remoteJid.endsWith("@g.us");
      this.rememberContacts([
        {
          id: group ? key.participant : key.remoteJid,
          lid: group ? key.participantAlt : key.remoteJidAlt,
          notify: message.pushName,
          ...(message.verifiedBizName
            ? { verifiedName: message.verifiedBizName }
            : {}),
        },
      ]);
    }
    if (key.remoteJid.endsWith("@g.us") && key.participant)
      this.lidChats.set(key.remoteJid, key.participant.endsWith("@lid"));
    const selected = responseId(message.message);
    if (selected) this.stats.buttons++;
    const interaction = this.interactions.decode(
      selected ?? quotedChoice(message.message),
      key.remoteJid,
    );
    const tapped = !interaction && buttonReply(message.message);
    if (tapped) {
      if (fresh && !key.fromMe) this.unreadableTap(tapped, message, socket);
      return this.ignore("invalidButton");
    }
    const parsed = parseCommand(
      interaction
        ? { conversation: `${this.config.prefix}${interaction.command}` }
        : message.message,
      this.config.prefix,
    );
    let target = parsed && this.registry.find(parsed.name);
    // From here on it goes by the name it was found under.
    if (
      target &&
      ![target.command.name, ...(target.command.aliases ?? [])].includes(
        parsed.name,
      )
    )
      parsed.name = parsed.name.replaceAll("-", "");
    if (!target && parsed?.name === "hi" && !interaction)
      target = this.registry.find("greet");
    let unknown = false;
    if (parsed && !target && !interaction) {
      const menu = this.registry.find("menu");
      if (menu?.plugin.builtin && menu.plugin.manifest.id === "core") {
        target = { plugin: menu.plugin, command: { name: "unknown" } };
        unknown = true;
      }
    }
    const passive = !target;
    // A command with too much text can't run; its sender is told why.
    const oversizedName =
      passive && !interaction && !key.fromMe
        ? oversizedCommand(message.message, this.config.prefix)
        : null;
    const oversized = oversizedName && this.registry.find(oversizedName);
    const groupChat = key.remoteJid.endsWith("@g.us");
    const awayDetails =
      passive && this.away.users.size && groupChat && !key.fromMe
        ? messageDetails(message, key.remoteJid)
        : null;
    const notifyAway = Boolean(
      awayDetails &&
      (this.away.has(userIds(key.participant, key.participantAlt)) ||
        this.away.has(
          userIds(...awayDetails.mentions, awayDetails.quoted?.sender),
        )),
    );
    if (
      passive &&
      !oversized &&
      ((!key.remoteJid.endsWith("@g.us") &&
        !(
          (this.config.pmChatbotAllowed || this.config.pmAutoReplyList?.size) &&
          canAutoReply(this.config)
        )) ||
        key.fromMe ||
        (!notifyAway &&
          !isGroupStatusNotice(normalizeMessageContent(message.message)) &&
          !messageText(normalizeMessageContent(message.message))))
    )
      return this.ignore("notCommand");
    if (!Number.isFinite(timestamp)) return this.ignore("invalidTimestamp");
    const missed =
      !fresh &&
      target &&
      !unknown &&
      !key.fromMe &&
      timestamp <= now &&
      timestamp >= now - MISSED_COMMAND_MS;
    if (!fresh && !missed)
      return this.ignore(
        timestamp > now + 30_000 ? "futureMessage" : "oldMessage",
      );
    const chat = key.remoteJid;
    const isGroup = chat.endsWith("@g.us");
    const isSelf = Boolean(key.fromMe && socket.user?.id);
    if (key.fromMe && !isSelf) return this.ignore("missingBotIdentity");
    const sender = jidNormalizedUser(
      isSelf ? socket.user.id : isGroup ? (key.participant ?? "") : chat,
    );
    if (!/@(?:s\.whatsapp\.net|lid)$/.test(sender))
      return this.ignore("invalidSender");
    const alternate = jidNormalizedUser(
      isGroup ? (key.participantAlt ?? "") : (key.remoteJidAlt ?? ""),
    );
    const phoneJid = sender.endsWith("@s.whatsapp.net")
      ? sender
      : alternate.endsWith("@s.whatsapp.net")
        ? alternate
        : null;
    const id = `${chat}:${sender}:${key.id}`;
    if (this.seen.get(id)) return this.ignore("duplicate");
    this.seen.set(id, true);
    const actor = phoneJid ?? sender;
    if (missed) {
      this.queueLimitNotice({
        target,
        chat,
        isGroup,
        isSelf,
        interaction,
        message,
        socket,
        senderIds: userIds(sender, alternate),
        sender,
        actor,
        reason: "offline",
        noticeKey: `offline-notice:${chat}`,
        noticeMs: MISSED_COMMAND_MS,
      });
      return this.ignore("oldMessage");
    }
    // A "did you mean" tap on a mistyped caption runs the corrected command
    // against the original message, so it still has its media and quote.
    if (interaction?.source && !interaction.expired) {
      const source = this.retrySources.get(`${chat}:${interaction.source}`);
      // Separate copies: quoting a message strips its context in place, and
      // the same button can be tapped again.
      if (source && overlaps(source.senders, userIds(sender, alternate)))
        message = {
          key: message.key,
          messageTimestamp: message.messageTimestamp,
          pushName: message.pushName,
          agentOf: {
            key: source.key,
            pushName: source.pushName,
            message: structuredClone(source.content),
          },
          message: structuredClone(source.content),
        };
    }
    if (target?.command.name !== "afk")
      this.away.clear(userIds(sender, alternate));
    if (target?.command.groupOnly && !isGroup) {
      this.logCommand(
        {
          target,
          chat,
          sender,
          senderIds: [actor],
          message,
          isGroup,
          interaction,
        },
        "command_blocked",
        { reason: "group_only" },
      );
      if (!key.fromMe)
        this.queueLimitNotice({
          target,
          chat,
          isGroup,
          isSelf,
          interaction,
          message,
          socket,
          senderIds: userIds(sender, alternate),
          sender,
          actor,
          reason: "group_only",
          noticeKey: `group-only-notice:${actor}:${target.command.name}`,
        });
      return this.ignore("groupOnly");
    }
    const navigation =
      target?.plugin.builtin &&
      !interaction?.guard &&
      ((target.plugin.manifest.id === "core" &&
        target.command.name === "menu") ||
        (target.plugin.manifest.id === "pokemon" &&
          (target.command.name === "pokemon" ||
            (target.command.name === "startjourney" &&
              (!parsed.args.length || /^page [1-3]$/.test(parsed.text))))));
    const { userRate, rateWindowMs } = this.config;
    const userKey = `${navigation ? "navigate-" : ""}${passive ? "observe-user" : "user"}:${actor}`;
    const userLimit = passive
      ? userRate * 4
      : navigation
        ? userRate * 2
        : userRate;
    // Mods have no rate limits anywhere: no per-user limit, no
    // outgoing-message budget, and they go first in the command queue.
    // Commands never wait for another command in the same chat; when the
    // worker is at MAX_CONCURRENT_COMMANDS they queue instead of failing.
    const unlimited =
      isSelf || this.moderation.isModerator(userIds(sender, alternate));
    const userAllowed =
      unlimited || this.limiter.take(userKey, userLimit, rateWindowMs);
    const dropped = !userAllowed
      ? "userRate"
      : !unlimited && this.waiting.length >= MAX_WAITING
        ? "workerBusy"
        : null;
    if (dropped) {
      this.stats.dropped++;
      this.ignore(dropped);
      if (target) {
        this.usage?.record(chat, isGroup ? "group" : "pm", "dropped");
        const reason = {
          userRate: "user_rate",
          workerBusy: "worker_busy",
        }[dropped];
        this.logCommand(
          {
            target,
            chat,
            sender,
            senderIds: [actor],
            message,
            isGroup,
            interaction,
          },
          "command_dropped",
          { reason },
        );
        this.queueLimitNotice({
          target,
          chat,
          isGroup,
          isSelf,
          interaction,
          message,
          socket,
          senderIds: isSelf
            ? contactIds(socket.user)
            : userIds(sender, alternate),
          sender,
          actor,
          reason,
          userKey,
          userLimit,
          navigation,
        });
      }
      return;
    }
    this.enqueue({
      target: target ??
        this.registry.find("antilink") ?? {
          plugin: { builtin: true, manifest: { id: "chatbot" } },
          command: { name: "chatbot" },
        },
      parsed,
      message,
      socket,
      chat,
      sender,
      isGroup,
      isSelf,
      senderIds: isSelf ? contactIds(socket.user) : userIds(sender, alternate),
      passive,
      oversized,
      interaction,
      unknown,
      notifyAway,
      unlimited,
    });
  }
  queueLimitNotice(context) {
    const { chat, actor } = context;
    const key = context.noticeKey ?? `limit-notice:${chat}:${actor}`;
    if (
      this.limiter.retryAfter(key, 1) ||
      this.limitNoticeChats.has(key) ||
      this.limitNoticeChats.size >= MAX_NOTICES
    )
      return;
    this.limitNoticeChats.add(key);
    const job = this.sendLimitNotice(context, key)
      .catch((err) => this.logger.warn({ err }, "command_notice_failed"))
      .finally(() => {
        this.limitNoticeChats.delete(key);
        this.jobs.delete(job);
      });
    this.jobs.add(job);
  }
  async sendLimitNotice(context, key) {
    const {
      chat,
      isGroup,
      isSelf,
      reason,
      userKey,
      userLimit,
      navigation,
      target,
      socket,
    } = context;
    if (isGroup) {
      const route = await this.groupRoute(chat);
      if (route && route !== this.config.sessionId) return;
    }
    const settings = await this.moderation.read();
    const senderIds = await resolveIds(socket, context.senderIds);
    const isModerator =
      isSelf || this.moderation.isModerator(senderIds, settings);
    if (this.stopped || this.registry.isActive?.(target.plugin) === false)
      return;
    const blocked =
      !isModerator && settings.bannedGroups.includes(chat)
        ? "group_banned"
        : commandBlockReason({
            settings,
            senderIds,
            isGroup,
            isSelf,
            isModerator,
            command: target.command,
          });
    if (blocked === "self_mode" || (blocked && reason === "offline")) return;
    const name = `*${this.config.prefix}${target.command.name}*`;

    const wait = this.limiter.retryAfter(userKey, userLimit);
    const retry = (seconds) =>
      `Try again in ${seconds} ${seconds === 1 ? "second" : "seconds"}.`;
    const rateLimited = reason === "user_rate";
    let text;
    if (blocked) {
      text = this.accessNotices[blocked] ?? this.modsOnly;
    } else if (reason === "group_only") {
      text = `👥 ${name} works in groups. Send it in a group where ${this.botName} is a member.`;
    } else if (reason === "button") {
      text = `I couldn't read that choice. Send the command again for a fresh menu, or type the command yourself (${this.config.prefix}menu lists them all).`;
    } else if (reason === "offline") {
      text = `📴 I was offline when you sent ${name}. Please send it again.`;
    } else if (rateLimited && wait > 0) {
      const label = navigation ? "menu browsing limit" : "command limit";
      text = `⏳ You've reached the ${label} of ${userLimit} ${userLimit === 1 ? "command" : "commands"} per minute on this bot.\n${retry(Math.ceil(wait / 1000))}`;
    } else {
      const busy =
        reason === "chat_busy"
          ? `${this.botName} is still working on a command in this chat.`
          : `${this.botName} is busy processing commands.`;
      text = `⏳ ${busy}\n${retry(Math.max(3, Math.ceil(wait / 1000)))}`;
    }
    if (!this.limiter.take(key, 1, context.noticeMs ?? NOTICE_MS)) return;
    await this.tell({ ...context, unlimited: isModerator }, text);
  }
  // Tells the sender why their command didn't run or finish. This never counts
  // toward a command's own reply limit. When the outgoing-message budget is
  // spent, the notice waits for the next free slot instead of being lost.
  async tell(context, text) {
    const { socket, chat, message, sender, isGroup, isSelf } = context;
    if (this.stopped) return false;
    const person = isGroup && !isSelf ? userJid(sender) : null;
    const original = message?.agentOf ?? message;
    const expiration =
      messageExpiration(message) || messageExpiration(message?.agentOf);
    const deliver = async () => {
      try {
        await this.sendNotice(
          socket,
          chat,
          {
            text: person ? `${tag(person)} ${text}` : text,
            ...(person ? { mentions: [person] } : {}),
          },
          {
            ...(original ? { quoted: original } : {}),
            ...(expiration ? { ephemeralExpiration: expiration } : {}),
          },
        );
        return true;
      } catch (err) {
        this.logger.warn({ err }, "command_notice_failed");
        return false;
      }
    };
    const { outboundRate, outboundWindowMs } = this.config;
    const slot = () =>
      context.unlimited ||
      this.limiter.take("outbound", outboundRate, outboundWindowMs);
    if (slot()) return deliver();
    const key = `${chat}:${sender}`;
    if (this.lateNotices.has(key) || this.lateNotices.size >= MAX_NOTICES)
      return false;
    this.lateNotices.add(key);
    void (async () => {
      for (let tries = 0; tries < 10 && !this.stopped; tries++) {
        await delay(
          Math.max(250, this.limiter.retryAfter("outbound", outboundRate)),
          undefined,
          { signal: this.closing.signal, ref: false },
        );
        if (slot()) return deliver();
      }
    })()
      .catch(() => {})
      .finally(() => this.lateNotices.delete(key));
    return false;
  }
  // A tap on one of Nayra's own menus that can't be read or checked.
  unreadableTap(tapped, message, socket) {
    const chat = message.key.remoteJid;
    const isGroup = chat.endsWith("@g.us");
    const sender = userJid(isGroup ? message.key.participant : chat);
    const author = userJid(tapped.contextInfo?.participant);
    if (!sender || !author || !contactIds(socket.user).includes(author)) return;
    const flow = tapped.nativeFlowResponseMessage?.name ?? tapped.kind;
    this.logger.warn(
      {
        action: String(flow).replaceAll("_", "-").slice(0, 48),
        reason: responseId(message.message)
          ? "unknown_button"
          : "unreadable_button",
      },
      "button_tap_failed",
    );
    const menu = this.registry.find("menu");
    if (!menu) return;
    this.queueLimitNotice({
      target: menu,
      chat,
      isGroup,
      isSelf: false,
      message,
      socket,
      senderIds: [sender],
      sender,
      actor: sender,
      reason: "button",
      noticeKey: `button-notice:${chat}:${sender}`,
    });
  }
  async sendNotice(socket, chat, content, options, signal) {
    const presence = replyPresence(
      socket,
      chat,
      this.config.autoTyping,
      this.logger,
    );
    try {
      await presence.before(content, signal);
      signal?.throwIfAborted();
      if (this.stopped) return;
      return await socket.sendMessage(
        chat,
        await linkTags(socket, content, { lid: this.lidChats.get(chat) }),
        options,
      );
    } finally {
      await presence.stop();
    }
  }
  // How long a run may take in milliseconds, or 0 for no limit. Commands are
  // only limited when COMMAND_TIMEOUT_MS is set, and slow ones then get at
  // least the time listed here. Everything else, such as chatbot answers and
  // group events, always has a limit.
  timeLimit({ plugin, command }, isCommand) {
    const limit = this.config.commandTimeoutMs;
    if (!isCommand)
      return Math.max(
        limit || 15_000,
        // Chatbot answers may search the web first.
        this.config.chatbotWebSearch ? 60_000 : 0,
      );
    if (!limit) return 0;
    const id = plugin.builtin ? plugin.manifest.id : null;
    const least =
      id === "downloaders"
        ? 240_000
        : ({
            "moderator broadcast": 90_000,
            "search yts": 45_000,
            // These may fall back to AI research.
            "search google": 60_000,
            "legacy-tools brainly": 60_000,
          }[`${id} ${command.name}`] ?? 0);
    return Math.max(limit, least);
  }
  // Runs commands concurrently, including several from the same chat or user.
  // At most MAX_CONCURRENT_COMMANDS run at once; the rest wait in order, with
  // mods at the front.
  enqueue(context) {
    const { chat } = context;
    const start = () => {
      this.running++;
      this.active.set(chat, (this.active.get(chat) ?? 0) + 1);
    };
    // A slot frees when the command finishes or reaches its time limit, or
    // after LONG_COMMAND_MS without one, so stuck handlers never stall the
    // queue. A command stopped by its limit can't send anything later.
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      this.running--;
      const left = (this.active.get(chat) ?? 1) - 1;
      if (left > 0) this.active.set(chat, left);
      else this.active.delete(chat);
      this.waiting.shift()?.();
    };
    const launch = () =>
      this.stopped ? undefined : this.run({ ...context, onDeadline: release });
    let job;
    if (this.running < this.config.maxConcurrent) {
      // A free slot starts the command straight away.
      start();
      job = Promise.resolve(launch());
    } else
      job = new Promise((resolve) => {
        const entry = () => {
          start();
          resolve();
        };
        if (context.unlimited) this.waiting.unshift(entry);
        else this.waiting.push(entry);
      }).then(launch);
    this.jobs.add(job);
    void job
      .catch(() => {})
      .finally(() => {
        this.jobs.delete(job);
        release();
      });
  }
  async getYouTube() {
    if (!this.youtubeDownloads) {
      const { YouTubeDownloads } = await import("../downloaders/youtube.js");
      this.youtubeDownloads ??= new YouTubeDownloads({
        now: this.now,
      });
    }
    return this.youtubeDownloads;
  }
  async getEconomy() {
    if (!this.economy) {
      const { EconomyGame } = await import("../economy/game.js");
      this.economy ??= new EconomyGame(this.store, this.config, {
        now: this.now,
      });
    }
    return this.economy;
  }
  maintainEconomy(socket, isCurrent = () => Boolean(socket)) {
    if (this.stopped) return Promise.resolve();
    if (this.economyMaintenance) return this.economyMaintenance;
    const job = (async () => {
      const game = await this.getEconomy();
      const deliver = async (round, text) => {
        if (this.stopped || !socket) return false;
        const policy = await this.moderation.read();
        if (policy.bannedGroups.includes(round.chat)) return true;
        if (
          !this.limiter.take(
            "outbound",
            this.config.outboundRate,
            this.config.outboundWindowMs,
          )
        )
          return false;
        if (this.stopped) return false;
        try {
          const sent = await this.sendNotice(
            socket,
            round.chat,
            {
              text,
              mentions: round.players ?? (round.winner ? [round.winner] : []),
            },
            { messageId: round.id.toUpperCase().repeat(2) },
          );
          if (!sent?.key?.id)
            throw new Error("Lottery announcement was not acknowledged");
          return true;
        } catch (err) {
          this.logger.error({ err }, "economy_result_delivery_failed");
          return false;
        }
      };
      await game.recoverLotteries(deliver);
      await game.recoverCoinDuels(deliver);
      await game.recoverEscrow();
      await this.workflows.prune();
      if (socket && isCurrent()) {
        await this.workflows.deliver(async (row, messageId) => {
          if (this.stopped || !isCurrent()) return "deferred";
          const policy = await this.moderation.read();
          if (row.kind === "personal") {
            const ids = await resolveIds(socket, [row.chat]);
            const moderator =
              overlaps(ids, contactIds(socket.user)) ||
              this.moderation.isModerator(ids, policy);
            if (
              policy.mode === "self" &&
              !overlaps(ids, contactIds(socket.user))
            )
              return "blocked";
            if (
              (!moderator &&
                (!policy.pmEnabled || policy.mode === "private")) ||
              overlaps(ids, policy.bannedUsers)
            )
              return "blocked";
          } else {
            if (policy.bannedGroups.includes(row.chat)) return "blocked";
            const route = await this.groupRoute(row.chat);
            if (route && route !== this.config.sessionId) return "blocked";
            if (policy.mode !== "public") return "deferred";
          }
          if (
            !this.limiter.take(
              "outbound",
              this.config.outboundRate,
              this.config.outboundWindowMs,
            ) ||
            !isCurrent() ||
            this.stopped
          )
            return "deferred";
          const sent = await this.sendNotice(
            socket,
            row.chat,
            {
              text:
                row.kind === "personal" ? "Reminder · " + row.text : row.text,
            },
            { messageId },
          );
          return sent?.key?.id ? "submitted" : "failed";
        });
      }
      if (this.schedules && socket && isCurrent())
        await this.deliverSchedules(socket, isCurrent, game);
    })()
      .catch((err) => this.logger.error({ err }, "economy_recovery_failed"))
      .finally(() => {
        this.jobs.delete(job);
        this.economyMaintenance = null;
      });
    this.economyMaintenance = job;
    this.jobs.add(job);
    return job;
  }
  async deliverSchedules(socket, isCurrent, game) {
    const policy = await this.moderation.read();
    if (policy.mode !== "public") return;
    for (const row of await this.schedules.due()) {
      if (this.stopped || !isCurrent()) return;
      if (policy.bannedGroups.includes(row.chat)) continue;
      const route = await this.groupRoute(row.chat);
      if (route && route !== this.config.sessionId) continue;
      try {
        const features = await this.groups.settings(row.chat);
        const signal = AbortSignal.timeout(10_000);
        let text, image;
        if (row.kind === "cards" && features.cardSpawns)
          text = await game.scheduledDrop(row.chat, this.config.prefix, signal);
        if (row.kind === "pokemon" && features.pokemonSpawns) {
          const drop = await (
            await this.getPokemonGame()
          ).scheduledDrop(row.chat, this.config.prefix, signal);
          text = drop?.text;
          image = await this.pokemonPicture(drop?.scene, signal).catch(
            () => undefined,
          );
        }
        if (row.kind === "news") {
          const { animeNews } = await import("./news.js");
          text = await animeNews(signal);
        }
        if (
          text &&
          !this.stopped &&
          isCurrent() &&
          this.limiter.take(
            "outbound",
            this.config.outboundRate,
            this.config.outboundWindowMs,
          )
        )
          await this.sendNotice(
            socket,
            row.chat,
            image ? { image, caption: text } : { text },
          );
      } catch (err) {
        this.logger.warn({ err, schedule: row.kind }, "group_schedule_failed");
      }
    }
  }
  acceptGroupEvent(type, event, socket) {
    const chat = type === "participants" ? event.id : event.remoteJid;
    if (type === "revoke") this.reviveHandler.forget({ keys: [event] });
    const target = this.registry.find(
      type === "participants" ? "welcome" : "antidel",
    );
    if (this.stopped || !chat?.endsWith("@g.us") || !target?.plugin.builtin)
      return;
    if (type === "revoke" && !this.groups.messages.get(`${chat}:${event.id}`))
      return;
    if (!this.limiter.take(`events:${chat}`, GROUP_EVENT_RATE, 60_000)) return;
    this.enqueue({
      target,
      socket,
      chat,
      isGroup: true,
      senderIds: [],
      event: { type, data: event },
      passive: true,
    });
  }
  async run({
    target,
    parsed,
    message,
    socket,
    chat,
    sender,
    isGroup,
    isSelf = false,
    senderIds,
    passive = false,
    oversized,
    event,
    interaction,
    unknown = false,
    notifyAway = false,
    unlimited = false,
    onDeadline,
  }) {
    const controller = new AbortController();
    controller.plugin = target.plugin;
    this.controllers.add(controller);
    let replies = 0;
    let actions = 0;
    let commandStarted = false;
    let answering = false;
    let lateNotice;
    // Everyone a reply may name: the sender, and whoever they tagged or quoted.
    let people = [sender];
    const presence = replyPresence(
      socket,
      chat,
      this.config.autoTyping,
      this.logger,
    );
    const isCommand = !passive && !event;
    const began = performance.now();
    const traceId = isCommand ? randomBytes(6).toString("hex") : undefined;
    const invokedAs =
      isCommand && !unknown && parsed.name !== target.command.name
        ? parsed.name
        : undefined;
    const commandLog = this.logger.child({
      plugin: target.plugin.manifest.id,
      ...(isCommand ? { traceId, command: target.command.name } : {}),
    });
    let outcome = "blocked",
      reason = "access_policy",
      failure,
      commandGroup;
    const cachedGroupName =
      isCommand && isGroup ? this.groupName?.(chat) : undefined;
    const commandSource = () => ({
      target,
      chat,
      sender,
      senderIds,
      message,
      isGroup,
      interaction,
      chatName: commandGroup?.name ?? cachedGroupName,
    });
    const logOutcome = (event, details) =>
      this.logCommand(commandSource(), event, {
        traceId,
        invokedAs,
        ...details,
      });
    // Tells the sender what went wrong, outside this command's reply limit.
    const tellSender = async (text) => {
      if (
        await this.tell(
          { socket, chat, message, sender, isGroup, isSelf, unlimited },
          text,
        )
      )
        replies++;
    };
    // Why a command didn't finish. Games and group actions may already have
    // changed something, so those say what to check first.
    const failureNotice = (happened) => {
      const { prefix } = this.config;
      const id = target.plugin.builtin ? target.plugin.manifest.id : null;
      const again =
        id === "board-games"
          ? `Check ${prefix}${target.command.name} status before repeating it.`
          : ECONOMY_PLUGINS.has(id) || id === "collectibles"
            ? `Check ${prefix}wallet and ${prefix}transactions before repeating it.`
            : id === "pokemon"
              ? `Check ${prefix}party or ${prefix}bag before repeating it.`
              : ["group", "moderator"].includes(id)
                ? `Check ${botPossessive(this.botName)} WhatsApp permissions and try again.`
                : "Please try again.";
      return `⚠️ *${prefix}${invokedAs ?? target.command.name}* ${happened} ${again}`;
    };
    const assertActive = () => {
      controller.signal.throwIfAborted();
      if (this.stopped || this.registry.isActive?.(target.plugin) === false)
        throw new Error("Plugin inactive");
    };
    // Mods' replies count toward the outgoing budget but are never held back
    // by it.
    const takeOutbound = () => {
      assertActive();
      const allowed = this.limiter.take(
        "outbound",
        this.config.outboundRate,
        this.config.outboundWindowMs,
      );
      if (!allowed && !unlimited)
        throw Object.assign(new Error("Outbound rate exceeded"), {
          code: "OUTBOUND_LIMIT",
        });
    };
    const replyLimit =
      target.plugin.builtin &&
      (target.plugin.manifest.id === "downloaders" ||
        ["search", "collectibles", "board-games"].includes(
          target.plugin.manifest.id,
        ))
        ? 3
        : 2;
    const beforeSend = async (content) => {
      assertActive();
      if (++replies > replyLimit) throw new Error("Reply limit exceeded");
      takeOutbound();
      await presence.before(content, controller.signal);
      assertActive();
    };
    const linked = (content) =>
      linkTags(socket, content, {
        known: people,
        lid: isGroup && this.lidChats.get(chat),
      });
    const send = async (content, quote = true) => {
      await beforeSend(content);
      content = await linked(content);
      if (content.video) {
        content = await withVideoThumbnail(content, controller.signal);
        assertActive();
      }
      if (content.soundSticker) {
        const sent = await sendSoundSticker(socket, chat, content, {
          quoted: quote ? message : undefined,
          logger: commandLog,
          signal: controller.signal,
        });
        this.rememberStickerSound(chat, sent?.key?.id, sent?.message);
        return;
      }
      // In a chat with disappearing messages on, replies disappear too.
      const expiration =
        content.edit || content.delete || content.react
          ? 0
          : messageExpiration(message) || messageExpiration(message?.agentOf);
      const options = {
        ...(quote && message && !content.edit
          ? { quoted: message.agentOf ?? message }
          : {}),
        ...(expiration ? { ephemeralExpiration: expiration } : {}),
      };
      // Returned so a caller can edit the message later (e.g. web search).
      return socket.sendMessage(
        chat,
        content,
        Object.keys(options).length ? options : undefined,
      );
    };
    let tempDirectory,
      tempIndex = 0;
    const tempFile = async (extension = "bin") => {
      assertActive();
      tempDirectory ??= mkdtemp(join(tmpdir(), "nayra-media-"));
      return join(await tempDirectory, `${++tempIndex}.${extension}`);
    };
    const sendMedia = async (content, quote = true, trace) => {
      try {
        await send(content, quote);
      } catch (err) {
        trace?.("delivery_failed", err);
        assertActive();
        commandLog.warn({ err }, "media_delivery_failed");
        throw new CommandError(
          "WhatsApp could not send this file. Check its format and try again.",
        );
      }
    };
    const sendFile = (file) => {
      if (file?.path !== undefined && !target.plugin.builtin)
        throw new Error("Plugins must send file data as a Buffer");
      return sendMedia(fileContent(file));
    };
    // A reply never offers a button for the exact command that produced it
    // (for example a "Wallet" button under the wallet). Buttons for the same
    // command with different arguments, such as pages or answers, stay. So do
    // buttons tied to a new turn (`guard`) and retries (`again`): using the
    // same battle move twice is a new action.
    const normalize = (value) =>
      String(value ?? "")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim();
    const invoked = new Set(
      [target.command?.name, ...(target.command?.aliases ?? [])]
        .filter(Boolean)
        .map((name) => normalize(`${name} ${parsed?.text ?? ""}`)),
    );
    const repeats = (item, guard) =>
      typeof item?.command === "string" &&
      !item.again &&
      !(Object.hasOwn(item, "guard") ? item.guard : guard) &&
      invoked.has(normalize(item.command));
    // Sends text as the caption of its picture. If the picture can't be sent,
    // the words still are.
    const sendPictured = async ({ text, mentions, image, video }) => {
      const tags = mentions?.length ? { mentions } : {};
      if (image || video) {
        const media = image ? { image } : { video, gifPlayback: true };
        try {
          return await send({ ...media, caption: text, ...tags });
        } catch (err) {
          assertActive();
          if (err.code === "OUTBOUND_LIMIT") throw err;
          commandLog.warn({ err }, "reply_picture_skipped");
        }
      }
      return send({ text, ...tags });
    };
    // The WhatsApp photo of a person or group; this group's by default.
    const photo = (jid = isGroup ? chat : undefined) =>
      this.pictures.photo(socket, jid, controller.signal);
    // Nayra's own banner, as the picture part of a reply.
    const banner = async () => {
      try {
        const media = await menuMedia(this.config.menuMedia);
        return media ? { [media.type]: media.data } : {};
      } catch (err) {
        commandLog.warn({ err }, "menu_media_failed");
        return {};
      }
    };
    const interactive = async (input) => {
      const payload = {
        ...input,
        ...(input.buttons
          ? {
              buttons: input.buttons.filter(
                (item) => !repeats(item, input.guard),
              ),
            }
          : {}),
        ...(input.sections
          ? {
              sections: input.sections
                .map((section) => ({
                  ...section,
                  rows: section.rows.filter(
                    (item) => !repeats(item, input.guard),
                  ),
                }))
                .filter((section) => section.rows.length),
            }
          : {}),
      };
      if (
        !payload.buttons?.length &&
        !payload.sections?.length &&
        !payload.carousel?.length
      )
        return sendPictured(payload);
      return this.interactions.send(socket, chat, await linked(payload), {
        isHelpMenu:
          target?.plugin.builtin &&
          target.plugin.manifest.id === "core" &&
          target.command.name === "menu",
        users: senderIds ?? [],
        beforeSend,
        assertActive,
        quoted: message?.agentOf ?? message,
        logger: commandLog,
        signal: controller.signal,
        namesOf: (ids) => this.publicNames(socket, ids),
      });
    };
    // Sends text with a picture: the given image, or else a clip from
    // assets/scenes.
    const show = async (scene, text, { image, ...options } = {}) =>
      interactive({
        text,
        ...options,
        ...(image ? { image } : await sceneClip(scene, commandLog)),
      });
    const reply = async (text, options = {}) => {
      if (
        typeof text !== "string" ||
        !text.length ||
        text.length > MAX_REPLY_LENGTH
      )
        throw new Error("Reply limit exceeded");
      const mentions = userIds(...(options.mentions ?? []));
      if (mentions.length > 1024) throw new Error("Mention limit exceeded");
      await send({ text, ...(mentions.length ? { mentions } : {}) });
    };
    const timeLimit = this.timeLimit(target, isCommand);
    const deadline = timeLimit
      ? setTimeout(() => {
          controller.abort(
            Object.assign(new Error("Command deadline exceeded"), {
              logReason: "deadline_exceeded",
            }),
          );
          if (isCommand)
            logOutcome("command_deadline", {
              durationMs: Math.round(performance.now() - began),
            });
          if (isCommand)
            lateNotice = tellSender(
              failureNotice("took too long, so I stopped it."),
            );
          else if (answering)
            lateNotice = tellSender(
              "⚠️ That took too long to answer. Please ask me again.",
            );
          onDeadline?.();
        }, timeLimit).unref()
      : // It runs until it's done, but stops holding up the queue.
        setTimeout(() => onDeadline?.(), LONG_COMMAND_MS).unref();
    try {
      if (isGroup && chat.endsWith("@g.us")) {
        const route = await this.groupRoute(chat);
        if (
          route &&
          route !== this.config.sessionId &&
          !(
            target.command.name === "switchbot" &&
            (isSelf ||
              this.moderation.isModerator(
                senderIds ?? [],
                await this.moderation.read(),
              ))
          )
        ) {
          reason = "group_routed";
          return;
        }
      }
      if (isCommand) logOutcome("command_started");
      if (passive && isGroup && !event) {
        const features = await this.groups.settings(chat);
        if (
          !notifyAway &&
          !features.antilink &&
          !features.antidel &&
          !features.chatbotgc &&
          !features.antistatus
        )
          return;
      }
      if (
        event?.type === "participants" &&
        !(await this.groups.settings(chat)).welcome
      )
        return;
      const botIds = await resolveIds(socket, contactIds(socket.user));
      senderIds = await resolveIds(socket, senderIds ?? []);
      const settings = await this.moderation.read();
      const isModerator =
        isSelf || this.moderation.isModerator(senderIds, settings);
      // Says why a real command is refused. Self mode has no notice.
      const refuse = async (why) => {
        reason = why;
        const text = this.accessNotices[why];
        if (!isCommand || unknown || !text) return;
        const who = why === "group_banned" ? "" : `:${senderIds[0] ?? sender}`;
        if (
          this.limiter.take(
            `access-notice:${why}:${chat}${who}`,
            1,
            ACCESS_NOTICE_MS,
          )
        )
          await tellSender(text);
      };
      if (!isModerator && settings.bannedGroups.includes(chat)) {
        await refuse("group_banned");
        return;
      }
      const details = message
        ? messageDetails(message, chat)
        : { mentions: [] };
      // WhatsApp sends a tap as a reply to the menu it was on. That reply is
      // not a choice of person, text or file for the command.
      if (interaction && !message?.agentOf) details.quoted = null;
      people = [
        sender,
        ...details.mentions,
        details.quoted?.sender,
        ...(messageContext(details.quoted?.content)?.mentionedJid ?? []),
      ];
      const group = isGroup
        ? this.groups.context({
            socket,
            chat,
            senderIds,
            botIds,
            isModerator,
            mods: settings.moderators,
            signal: controller.signal,
            send,
            onPicture: () => this.pictures.forget(chat),
            details,
            args: parsed?.args,
            beforeAction: () => {
              if (++actions > 2) throw new Error("Action limit exceeded");
              takeOutbound();
            },
          })
        : null;
      commandGroup = group;
      // Logger with chat and sender details for group events and moderation.
      const groupLog = this.logger.child(
        commandContext({
          target: {
            command: { name: event?.type ?? "observe" },
            plugin: { manifest: { id: "group" } },
          },
          prefix: "",
          chat,
          sender,
          senderIds,
          message,
          isGroup,
          chatName: isGroup ? this.groupName?.(chat) : undefined,
        }),
      );
      if (event) {
        await this.groups[event.type]({
          event: event.data,
          chat,
          botIds,
          send,
          interactive,
          photo,
          log: groupLog,
        });
        return;
      }
      if (
        isGroup &&
        !isSelf &&
        (await this.groups.observe({
          group,
          details,
          message,
          chat,
          sender,
          isModerator,
          isCommand: isCommand && !unknown,
          send,
          log: groupLog,
        }))
      ) {
        reason = "anti_link";
        return;
      }
      if (passive && oversized) {
        // One reply every 10 seconds per person and chat, as for limits.
        if (
          !commandBlockReason({
            settings,
            senderIds,
            isGroup,
            isSelf,
            isModerator,
            command: oversized.command,
          }) &&
          this.limiter.take(`too-long-notice:${chat}:${sender}`, 1, 10_000)
        ) {
          await tellSender(
            `That message is too long for *${this.config.prefix}${oversized.command.name}*. Please shorten it and send it again.`,
          );
          this.logCommand(
            { ...commandSource(), target: oversized },
            "command_blocked",
            { reason: "message_too_long", replies },
          );
        }
        return;
      }
      if (passive) {
        if (
          !parsed &&
          !isSelf &&
          (isGroup || allowPrivateReply(this.config, settings, senderIds)) &&
          (settings.mode === "public" ||
            (settings.mode === "private" && isModerator)) &&
          !settings.bannedGroups.includes(chat) &&
          (isModerator || !overlaps(senderIds, settings.bannedUsers))
        ) {
          const notice =
            notifyAway && !isViewOnce(message.message)
              ? this.away.notice(
                  chat,
                  userIds(...details.mentions, details.quoted?.sender),
                )
              : null;
          if (notice) {
            await reply(notice);
            return;
          }
          await this.groups.chatbot({
            details,
            message,
            botIds,
            socket,
            send,
            signal: controller.signal,
            isGroup,
            style: settings.chatbotStyle,
            // Chat and sender details for every chatbot log line.
            log: this.logger.child({
              ...commandContext({
                target: {
                  command: { name: "chatbot" },
                  plugin: { manifest: { id: "chatbot" } },
                },
                prefix: "",
                chat,
                sender,
                senderIds,
                message,
                isGroup,
                chatName: isGroup ? this.groupName?.(chat) : undefined,
              }),
              traceId: randomBytes(6).toString("hex"),
            }),
            beforeAnswer: () => {
              answering = true;
              return presence.start();
            },
            // A web search can take as long as it needs.
            onSearchStart: () => clearTimeout(deadline),
            // Lets the chatbot look up and run commands as this user.
            agent: this.config.chatbotCommands
              ? {
                  prefix: this.config.prefix,
                  find: (query) =>
                    findCommands(this.registry, query, {
                      isModerator,
                      prefix: this.config.prefix,
                      available: (command) =>
                        commandAvailable(command, { config: this.config }),
                    }),
                  // Plain requests that name a command run it directly.
                  route: (text, { hasTarget } = {}) =>
                    routeRequest(text, {
                      registry: this.registry,
                      hasTarget,
                      botName: this.botName,
                      available: (command) =>
                        commandAvailable(command, { config: this.config }),
                    }),
                  run: (name, args) =>
                    this.agentCommand({
                      name,
                      args,
                      socket,
                      message,
                      interactive,
                      botIds,
                      isModerator,
                    }),
                }
              : undefined,
            // Web searches per user per minute; mods are exempt.
            allowSearch: () =>
              unlimited ||
              this.limiter.take(
                `chatbot-search:${sender}`,
                SEARCHES_PER_MINUTE,
                60_000,
              ),
            // Past that limit, "too long" replies drop to one a minute.
            allowNotice: () =>
              this.limiter.take(`chatbot-notice:${chat}:${sender}`, 1, 60_000),
            allow: () =>
              unlimited ||
              (this.limiter.take(
                `chatbot-user:${sender}`,
                this.config.userRate,
                this.config.rateWindowMs,
              ) &&
                this.limiter.take(
                  "chatbot-global",
                  Math.min(20, this.config.outboundRate),
                  this.config.outboundWindowMs,
                )),
          });
        }
        return;
      }
      const blocked = commandBlockReason({
        settings,
        senderIds,
        isGroup,
        isSelf,
        isModerator,
        command: target.command,
      });
      if (blocked) {
        if (blocked === "role_required") {
          reason = blocked;
          await reply(this.modsOnly).catch(() => tellSender(this.modsOnly));
        } else await refuse(blocked);
        return;
      }
      if (
        settings.disabledCommands?.[target.command.name] &&
        Object.hasOwn(settings.disabledCommands, target.command.name)
      )
        throw new CommandError(
          `This command is disabled. ${settings.disabledCommands[target.command.name]}`,
        );
      if (interaction?.expired)
        throw new CommandError(
          `These buttons expired. Send ${this.config.prefix}menu or repeat the original command for fresh controls.`,
        );
      if (!this.interactions.canUse(interaction, senderIds, isGroup))
        throw new CommandError(
          "These controls belong to another participant. Request your own menu or battle status.",
        );
      if (unknown) {
        // Suggest the closest real command with the user's own arguments, and
        // a button that runs the corrected command for the person who typed it.
        // The tap goes through the normal checks, exactly like typing it.
        const prefix = this.config.prefix;
        const guess = this.closestCommand(parsed?.name);
        const corrected = guess
          ? [guess, parsed?.text?.trim()].filter(Boolean).join(" ")
          : null;
        const runnable =
          corrected &&
          corrected.length <= 96 &&
          /^[a-z][a-z0-9-]{0,31}(?: [^\r\n]+)?$/.test(corrected);
        // Media, a reply or a tag sent with the typo goes with the corrected
        // command.
        let source;
        if (
          runnable &&
          message &&
          (findMedia(details.content) ||
            details.quoted ||
            details.mentions.length)
        ) {
          source = (this.retrySequence = (this.retrySequence ?? 0) + 1)
            .toString(36)
            .slice(-16);
          // A copy: quoting the original in the reply strips its context.
          const original = message.agentOf ?? message;
          this.retrySources.set(`${chat}:${source}`, {
            key: original.key,
            pushName: original.pushName,
            content: structuredClone(message.message),
            senders: senderIds,
          });
        }
        if (guess)
          await interactive({
            text: `There's no such command as *${prefix}${parsed.name}*.\nDid you mean *${prefix}${corrected}*?`,
            ...(await banner()),
            buttons: [
              runnable
                ? {
                    text: `Yes, run ${prefix}${guess}`.slice(0, 40),
                    command: corrected,
                    onlyActor: true,
                    ...(source ? { source } : {}),
                  }
                : {
                    text: `About ${prefix}${guess}`.slice(0, 40),
                    command: `menu ${guess}`,
                  },
              { text: "Menu", command: "menu" },
            ],
          });
        else
          await interactive({
            // Just the prefix is someone saying hello, not a mistake.
            text: `I'm ${this.botName} 👋\n${parsed?.name ? `*${prefix}${parsed.name}* isn't a valid command.\n` : ""}Send ${prefix}menu to see my commands, or try ${prefix}ping.`,
            fallbackText: "",
            ...(await banner()),
            buttons: [
              { text: "Help menu", command: "menu" },
              { text: "Ping", command: "ping" },
            ],
            public: true,
          });
        this.ignore("unknownCommand");
        outcome = "rejected";
        reason = "unknown_command";
        return;
      }
      const prefix = this.config.prefix;
      if (!commandAvailable(target.command, { config: this.config })) {
        await reply(unavailableText(prefix, invokedAs ?? target.command.name));
        outcome = "rejected";
        reason = "not_configured";
        return;
      }
      // Commands that need arguments answer with their usage instead of
      // treating the missing value as a wrong one ("listing not found").
      if (
        target.command.usage &&
        !parsed.args.length &&
        !interaction &&
        !(target.command.quoteInput && details.quoted)
      ) {
        await reply(usageText(target.command, prefix, invokedAs));
        outcome = "rejected";
        reason = "missing_arguments";
        return;
      }
      if (invokedAs && target.command.formerly?.includes(invokedAs)) {
        const notice = `rename-notice:${senderIds[0] ?? sender}:${invokedAs}`;
        if (
          this.limiter.take(notice, 1, RENAME_NOTICE_MS) &&
          this.limiter.take(
            "outbound",
            this.config.outboundRate,
            this.config.outboundWindowMs,
          )
        )
          await this.sendNotice(
            socket,
            chat,
            {
              text: `ℹ️ *${prefix}${invokedAs}* is now *${prefix}${target.command.name}*. The old name will stop working in a future update.`,
            },
            { quoted: message?.agentOf ?? message },
            controller.signal,
          ).catch((err) =>
            commandLog.debug?.({ err }, "command_rename_notice_failed"),
          );
      }
      // Everyone in this chat, by phone number and by the ID to tag them with.
      const members = async () => {
        if (!isGroup) {
          const phone = senderIds.find((id) => id.endsWith("@s.whatsapp.net"));
          return phone ? [{ phone, id: phone }] : [];
        }
        const people = (await group.info()).participants.map((member) => {
          const ids = contactIds(member);
          return {
            id: ids[0],
            phone: ids.find((id) => id.endsWith("@s.whatsapp.net")),
          };
        });
        // Groups can hide numbers; the session knows many of them anyway.
        const hidden = people.filter((person) => person.id && !person.phone);
        const known = hidden.length
          ? await socket.signalRepository?.lidMapping
              ?.getPNsForLIDs?.(hidden.map((person) => person.id))
              ?.catch(() => null)
          : null;
        const phones = new Map(
          (known ?? []).map(({ lid, pn }) => [userJid(lid), userJid(pn)]),
        );
        for (const person of hidden) person.phone = phones.get(person.id);
        return people.filter((person) => person.phone);
      };
      const gameContext = () => ({
        members,
        command: target.command.name,
        args: parsed.args,
        botName: this.botName,
        actor: senderIds.find((id) => id.endsWith("@s.whatsapp.net")),
        senderName: message?.pushName,
        target: async () => {
          const ids = await resolveIds(
            socket,
            [details.mentions[0] ?? details.quoted?.sender].filter(Boolean),
          );
          return ids.find((id) => id.endsWith("@s.whatsapp.net"));
        },
        chat,
        isGroup,
        isModerator,
        prefix: this.config.prefix,
        signal: controller.signal,
        withControls: true,
        guard: interaction?.guard,
        hasTarget: Boolean(details.mentions.length || details.quoted),
        requestId: `${chat}:${message.key.id}`,
        sentAt: Number(message.messageTimestamp) * 1000,
      });
      const handler = await this.registry.handler(target.plugin);
      if (isGroup && target.plugin.builtin) {
        const wager =
          target.plugin.manifest.id === "casino" &&
          (["gamble", "slot", "roulette"].includes(target.command.name) ||
            (target.command.name === "scratchcard" &&
              parsed.args[0] === "buy") ||
            (target.command.name === "coinflip" &&
              (/^\d+$/.test(parsed.args[0] ?? "") ||
                parsed.args[0] === "challenge")) ||
            (target.command.name === "poker" &&
              /^\d+$/.test(parsed.args[0] ?? "")));
        if (wager) {
          const { casinoHours } = await this.groups.settings(chat);
          if (casinoHours) {
            const { start, end } = casinoHours;
            const hour = new Date(this.now()).getUTCHours();
            const open =
              start < end
                ? hour >= start && hour < end
                : hour >= start || hour < end;
            if (!open)
              throw new CommandError(
                "New casino games open from " +
                  start +
                  ":00 to " +
                  end +
                  ":00 UTC in this group.",
              );
          }
        }
        const setting =
          ["spawnpokemon", "wilddrop", "wildclaim"].includes(
            target.command.name,
          ) && target.plugin.manifest.id === "pokemon"
            ? "pokemonSpawns"
            : ["spawncard", "spawnpack", "carddrop"].includes(
                  target.command.name,
                ) &&
                target.plugin.manifest.id === "collectibles" &&
                !(
                  target.command.name === "carddrop" &&
                  parsed.args[0] === "cancel"
                )
              ? "cardSpawns"
              : null;
        if (setting && !(await this.groups.settings(chat))[setting])
          throw new CommandError(
            "This spawn command is disabled in this group.",
          );
      }
      controller.signal.throwIfAborted();
      commandStarted = true;
      const audioCommand =
        ["tomp3", "tovn", "tts", "soundcloud", "spotifyplay"].includes(
          target.command.name,
        ) ||
        /^say(?:bengali|hindi|japanese|korean|chinese|indo)?$/.test(
          target.command.name,
        ) ||
        (target.command.name === "ytdl" &&
          parsed.args[1] === "audio" &&
          parsed.args.length === 4);
      await presence.start(audioCommand ? "recording" : "composing");
      assertActive();
      await handler(
        Object.freeze({
          command: target.command.name,
          interactive,
          args: parsed.args,
          text: parsed.text,
          rawText: parsed.rawText,
          sender,
          senderName:
            typeof message?.pushName === "string"
              ? message.pushName
                  .replace(/[\p{Cc}\p{Bidi_Control}]/gu, "")
                  .trim()
                  .slice(0, 64)
              : "",
          ...(target.plugin.builtin &&
          target.plugin.manifest.id === "file-convert" &&
          target.command.name === "q"
            ? {
                quoteProfile: (useQuote) =>
                  this.quoteProfile({
                    socket,
                    group,
                    quoted: useQuote ? details.quoted : null,
                    sender,
                    senderIds,
                    senderName: useQuote ? "" : displayName(message?.pushName),
                    botIds,
                    signal: controller.signal,
                  }),
              }
            : {}),
          chat,
          isGroup,
          isModerator,
          // The same as isModerator. Plugins written before the two roles
          // were merged still read it.
          isOwner: isModerator,
          isSelf,
          group,
          ...(target.plugin.builtin ? { photo, show, banner } : {}),
          ...(target.plugin.manifest.id === "direct-ai" &&
          ["chatgpt", "claude", "gemini"].includes(target.command.name) &&
          (findMedia(details.content) || findMedia(details.quoted?.content))
            ? {
                aiAttachment: async () => {
                  assertActive();
                  const { readAIAttachment } =
                    await import("./ai-attachment.js");
                  return readAIAttachment(
                    this.download,
                    details,
                    message,
                    controller.signal,
                  );
                },
              }
            : {}),
          ...(target.plugin.builtin && target.plugin.manifest.id === "assistant"
            ? {
                aiAvailable: Boolean(this.config.groqKey),
                aiVoice: Boolean(this.config.voiceAi && this.config.groqKey),
                aiTranscribe: (file) =>
                  transcribe(file, this.config, controller.signal),
                aiMemory: (mode) => {
                  const key = chat + ":" + (senderIds[0] ?? sender);
                  if (mode === "on") this.assistantMemory.set(key, []);
                  if (mode === "off") this.assistantMemory.del(key);
                  return this.assistantMemory.get(key) !== undefined;
                },
                aiReply: async (question) => {
                  assertActive();
                  const key = chat + ":" + (senderIds[0] ?? sender);
                  const history = this.assistantMemory.get(key);
                  const answer = await chatbotReply(
                    question,
                    this.config,
                    controller.signal,
                    settings.chatbotStyle,
                    history,
                  );
                  if (history && this.assistantMemory.get(key) === history)
                    this.assistantMemory.set(
                      key,
                      [
                        ...history,
                        { role: "user", content: question },
                        { role: "assistant", content: answer.slice(0, 1000) },
                      ].slice(-6),
                    );
                  return whatsappText(answer);
                },
              }
            : {}),
          ...(isModerator &&
          target.plugin.builtin &&
          target.plugin.manifest.id === "moderator"
            ? {
                joinGroup: async (code) => {
                  takeOutbound();
                  try {
                    await socket.groupAcceptInvite(code);
                  } catch (err) {
                    assertActive();
                    commandLog.warn({ err }, "group_invite_failed");
                    throw new CommandError(
                      "WhatsApp did not accept that invite. Check with the group admin.",
                    );
                  }
                },
                linkedId: botIds.find((value) => value.endsWith("@lid")),
                contactExists: async (number) => {
                  takeOutbound();
                  try {
                    const results = await socket.onWhatsApp(number);
                    return results?.some((row) => row.exists === true) ?? false;
                  } catch (err) {
                    assertActive();
                    commandLog.warn({ err }, "contact_check_failed");
                    throw new CommandError(
                      "WhatsApp could not check that number right now.",
                    );
                  }
                },
                setContactBlocked: async (ids, blocked) => {
                  if (
                    overlaps(ids, botIds) ||
                    this.moderation.isModerator(ids, settings)
                  )
                    throw new CommandError(
                      `${botPossessive(this.botName)} mods and ${botPossessive(this.botName)} own account can't be blocked.`,
                    );
                  const id = ids.find((value) =>
                    value.endsWith("@s.whatsapp.net"),
                  );
                  if (!id)
                    throw new CommandError(
                      "Provide the contact’s international phone number.",
                    );
                  takeOutbound();
                  try {
                    await socket.updateBlockStatus(
                      id,
                      blocked ? "block" : "unblock",
                    );
                  } catch (err) {
                    assertActive();
                    commandLog.warn({ err }, "contact_block_failed");
                    throw new CommandError(
                      "WhatsApp did not update this contact. Try again later.",
                    );
                  }
                },
              }
            : {}),
          ...(isModerator &&
          target.plugin.builtin &&
          target.plugin.manifest.id === "moderator" &&
          target.command.name === "broadcast"
            ? {
                broadcast: async (args) => {
                  assertActive();
                  const { stageBroadcast } = await import("./broadcast.js");
                  this.broadcastDrafts ??= new BoundedCache(
                    8,
                    120_000,
                    this.now,
                  );
                  return stageBroadcast({
                    args,
                    rawText: parsed.rawText,
                    message,
                    details,
                    download: this.download,
                    tempFile,
                    chat,
                    isGroup,
                    botName: this.botName,
                    drafts: this.broadcastDrafts,
                    send: (id, content, options) =>
                      this.sendNotice(
                        socket,
                        id,
                        content,
                        options,
                        controller.signal,
                      ),
                    members: async (id) => {
                      controller.signal.throwIfAborted();
                      const { participants = [] } =
                        await socket.groupMetadata(id);
                      return participants.map((member) => member.id);
                    },
                    pause: this.broadcastPause,
                    takeOutbound,
                    signal: controller.signal,
                    log: commandLog,
                    prefix: this.config.prefix,
                  });
                },
              }
            : {}),
          quoted: details.quoted
            ? Object.freeze({
                id: details.quoted.id,
                sender: details.quoted.sender,
                text: details.quoted.text,
                transient: details.quoted.transient,
                viewOnce: details.quoted.viewOnce,
              })
            : null,
          mentions: details.mentions,
          ...(target.plugin.builtin &&
          (target.plugin.manifest.id === "community-workflows" ||
            (target.plugin.manifest.id === "economy" &&
              target.command.name === "report" &&
              isGroup &&
              details.quoted))
            ? {
                communityWorkflow: async () => {
                  assertActive();
                  const actor = gameContext().actor ?? senderIds[0];
                  if (!actor)
                    throw new CommandError(
                      "Your WhatsApp identity could not be verified.",
                    );
                  if (
                    ["report", "modreport"].includes(target.command.name) &&
                    details.quoted &&
                    details.quoted.transient
                  )
                    throw new CommandError(
                      "Disappearing and view-once messages cannot be stored in reports.",
                    );
                  return this.workflows.handle({
                    command: target.command.name,
                    args: parsed.args,
                    rawText: parsed.rawText,
                    chat,
                    actor,
                    isGroup,
                    group,
                    quoted: details.quoted,
                    signal: controller.signal,
                    prefix: this.config.prefix,
                  });
                },
              }
            : {}),
          ...(target.plugin.builtin && target.plugin.manifest.id === "group"
            ? {
                groupSchedule: async (kind, mode, minutes) => {
                  assertActive();
                  if (!this.schedules)
                    throw new CommandError(
                      "Scheduled drops and news aren't set up on this bot.",
                    );
                  if (kind) await group.requireAdmin(false);
                  return this.schedules.update(chat, kind, mode, minutes);
                },
              }
            : {}),
          ...(target.plugin.builtin &&
          target.plugin.manifest.id === "bot-operator"
            ? {
                sessionName: this.config.sessionId,
                assignedBot: () => this.groupRoute(chat),
                botControl: async (action, name) => {
                  assertActive();
                  if (!isModerator || !this.chatControl)
                    throw new CommandError(
                      `Only ${botPossessive(this.botName)} mods can manage sessions.`,
                    );
                  const result = await this.chatControl(
                    action,
                    name,
                    chat,
                    controller.signal,
                  );
                  if (action === "route" || action === "clear-route")
                    this.routeCache.del(chat);
                  return result;
                },
              }
            : {}),
          ...(target.plugin.builtin && target.plugin.manifest.id === "community"
            ? {
                away: (reason) => {
                  assertActive();
                  return this.away.set(senderIds, reason);
                },
                back: () => {
                  assertActive();
                  this.away.clear(senderIds);
                },
                react: (value) => {
                  if (!details.quoted?.id)
                    throw new CommandError(
                      "Reply to the message you want to react to.",
                    );
                  return send(
                    {
                      react: {
                        text: value,
                        key: {
                          remoteJid: chat,
                          id: details.quoted.id,
                          fromMe: overlaps(botIds, [details.quoted.sender]),
                          ...(isGroup
                            ? { participant: details.quoted.sender }
                            : {}),
                        },
                      },
                    },
                    false,
                  );
                },
                commandRules: async (action, input, description) => {
                  assertActive();
                  if (!isModerator)
                    throw new CommandError(
                      `Only ${botPossessive(this.botName)} mods can change command access.`,
                    );
                  if (action === "list") return settings.disabledCommands ?? {};
                  const found = this.registry.find(input);
                  if (
                    !found ||
                    (found.plugin.manifest.id === "community" &&
                      ["cmdaccept", "cmddeny", "cmdrules"].includes(
                        found.command.name,
                      ))
                  )
                    throw new CommandError(
                      "Choose a command that can be managed.",
                    );
                  return this.moderation.change((stored) => {
                    const rules = { ...stored.disabledCommands };
                    if (action === "disable") {
                      if (
                        !Object.hasOwn(rules, found.command.name) &&
                        Object.keys(rules).length >= 128
                      )
                        throw new CommandError(
                          "The disabled command list is full.",
                        );
                      rules[found.command.name] = description;
                    } else delete rules[found.command.name];
                    stored.disabledCommands = rules;
                    return found.command.name;
                  });
                },
              }
            : {}),
          ...(target.plugin.builtin ? { tempFile } : {}),
          media: async ({ disk = false } = {}) => {
            assertActive();
            if (
              findMedia(details.content)
                ? isViewOnce(message.message)
                : details.quoted?.viewOnce
            )
              throw new CommandError(
                "View-once media requires the explicit revive command.",
              );
            return readMedia(
              this.download,
              [details.content, this.withStickerSound(chat, details.quoted)],
              {
                signal: controller.signal,
                destination:
                  disk && target.plugin.builtin ? await tempFile() : undefined,
              },
            );
          },
          sendFile,
          targetIds: async () => {
            assertActive();
            if (group) return group.targetIds();
            const number = parsed.args[0]?.replace(/^\+/, "");
            const id =
              details.quoted?.sender ??
              details.mentions[0] ??
              (/^[1-9]\d{6,14}$/.test(number ?? "")
                ? `${number}@s.whatsapp.net`
                : null);
            if (!id)
              throw new CommandError(
                "Mention a user, reply to their message, or enter their international phone number.",
              );
            return resolveIds(socket, [id]);
          },
          ...(target.plugin.builtin && target.plugin.manifest.id === "moderator"
            ? {
                moderation: this.moderation.api({
                  isModerator,
                  botIds,
                  signal: controller.signal,
                }),
                commandFile: async (name) => {
                  assertActive();
                  if (!isModerator) throw new CommandError(this.modsOnly);
                  if (isGroup)
                    throw new CommandError(
                      `Plugin files can contain private settings. Use this command in a private chat with ${this.botName}.`,
                    );
                  const found = this.registry.find(
                    name.toLowerCase().replace(this.config.prefix, ""),
                  );
                  if (!found)
                    throw new CommandError("That command is not installed.");
                  const content = await readFile(found.plugin.entry);
                  if (digest(content) !== found.plugin.hash)
                    throw new Error("Plugin integrity mismatch");
                  await send({
                    document: content,
                    fileName: basename(found.plugin.entry),
                    mimetype: "text/javascript",
                  });
                },
              }
            : {}),
          prefix: this.config.prefix,
          botName: this.botName,
          signal: controller.signal,
          getPlugins: () => this.registry.list(),
          commandAvailable: (command) =>
            commandAvailable(command, { config: this.config }),
          ...(target.plugin.builtin && target.plugin.manifest.id === "core"
            ? { botStatus: () => this.statusSnapshot(socket, message) }
            : {}),
          ...(target.plugin.builtin &&
          target.plugin.manifest.id === "downloaders"
            ? {
                instagramDownload: async () => {
                  assertActive();
                  if (!this.instagramDownloads) {
                    const { InstagramDownloads } =
                      await import("../downloaders/instagram.js");
                    this.instagramDownloads ??= new InstagramDownloads({
                      now: this.now,
                    });
                  }
                  return this.instagramDownloads.handle({
                    args: parsed.args,
                    quoted: details.quoted,
                    prefix: this.config.prefix,
                    botName: this.botName,
                    signal: controller.signal,
                    log: this.logger,
                    sendFile,
                    tempFile,
                    interactive,
                  });
                },
                youtubeDownload: async (
                  command = target.command.name,
                  args = parsed.args,
                ) => {
                  assertActive();
                  return (await this.getYouTube()).handle({
                    command,
                    guard: interaction?.guard,
                    args,
                    chat,
                    actor:
                      senderIds.find((id) => id.endsWith("@s.whatsapp.net")) ??
                      sender,
                    quoted: details.quoted,
                    prefix: this.config.prefix,
                    botName: this.botName,
                    signal: controller.signal,
                    reply,
                    sendFile: ({ type, path, mimetype, fileName, caption }) =>
                      sendMedia(
                        {
                          [type]: { url: path },
                          mimetype,
                          ...(caption ? { caption } : {}),
                          ...(type === "document" ? { fileName } : {}),
                        },
                        mimetype !== "audio/mpeg",
                      ),
                    log: commandLog,
                  });
                },
              }
            : {}),
          ...(target.plugin.builtin && target.plugin.manifest.id === "search"
            ? {
                youtubeSearch: async (query) => {
                  assertActive();
                  return (await this.getYouTube()).search(query, {
                    signal: controller.signal,
                    log: commandLog,
                  });
                },
              }
            : {}),
          ...(target.plugin.builtin && target.plugin.manifest.id === "pokemon"
            ? {
                pokemon: async () => {
                  assertActive();
                  const game = await this.getPokemonGame();
                  const { scene, ...result } = await game.handle(gameContext());
                  const image = await this.pokemonPicture(
                    scene,
                    controller.signal,
                    commandLog,
                  );
                  return image ? { ...result, image } : result;
                },
              }
            : {}),
          ...(target.plugin.builtin && target.plugin.manifest.id === "player"
            ? {
                playerLogin: async (code) => {
                  assertActive();
                  if (isGroup)
                    throw new CommandError(
                      "Open the Player Desk from a private chat.",
                    );
                  const web = await this.getPlayerWeb();
                  const context = { ...gameContext(), senderIds };
                  context.chat = context.actor;
                  return code ? web.approve(code, context) : web.issue(context);
                },
              }
            : {}),
          ...(target.plugin.builtin &&
          target.plugin.manifest.id === "party-games"
            ? {
                partyGames: async () => {
                  assertActive();
                  if (!this.partyGames) {
                    const { PartyGames } = await import("../games/party.js");
                    this.partyGames ??= new PartyGames(
                      this.store,
                      this.config,
                      this.now,
                    );
                  }
                  const context = gameContext();
                  if (
                    parsed.name === "startquiz" &&
                    context.args[0] !== "start"
                  )
                    context.args = ["start", ...context.args];
                  return this.partyGames.handle(context);
                },
              }
            : {}),
          ...(target.plugin.builtin &&
          (ECONOMY_PLUGINS.has(target.plugin.manifest.id) ||
            target.plugin.manifest.id === "collectibles")
            ? {
                economy: async (cardUpload) => {
                  assertActive();
                  const context = gameContext();
                  if (cardUpload) context.cardUpload = cardUpload;
                  if (
                    context.command === "leaderboard" &&
                    context.args.includes("--group")
                  ) {
                    if (!group)
                      throw new CommandError(
                        "Use the group leaderboard inside a group.",
                      );
                    context.groupMembers = (await members()).map(
                      (member) => member.phone,
                    );
                  }
                  if (context.command === "coinflip" && isGroup)
                    context.target = async () => {
                      const ids = await group.targetIds();
                      if (overlaps(ids, botIds))
                        throw new CommandError("Choose a human opponent.");
                      const members = (await group.info()).participants;
                      if (
                        !members.some((member) =>
                          overlaps(contactIds(member), ids),
                        )
                      )
                        throw new CommandError(
                          "Choose another current member of this group.",
                        );
                      return ids.find((id) => id.endsWith("@s.whatsapp.net"));
                    };
                  return (await this.getEconomy()).handle(context);
                },
              }
            : {}),
          ...(target.plugin.builtin &&
          target.plugin.manifest.id === "board-games"
            ? {
                solitaireGame: async () => {
                  assertActive();
                  if (
                    parsed.args.length === 1 &&
                    ["file", "html", "browser", "download"].includes(
                      parsed.args[0].toLowerCase(),
                    )
                  ) {
                    const { solitaireFile } =
                      await import("../games/solitaire-file.js");
                    return {
                      file: {
                        type: "document",
                        data: await solitaireFile(this.botName),
                        fileName: `${botFileSlug(this.botName)}-Solitaire.html`,
                        mimetype: "text/html",
                        caption: `🃏 *Solitaire for your browser*\n\n1. Download this file.\n2. Open it with Chrome, Safari or any other browser.\n3. Tap or drag the cards.\n\n_No internet needed. If your phone only shows a preview, use ${this.config.prefix}solitaire play to play with buttons._`,
                      },
                    };
                  }
                  if (isGroup) {
                    const members = (await group.info()).participants;
                    if (
                      !members.some((member) =>
                        overlaps(contactIds(member), senderIds),
                      )
                    )
                      throw new CommandError(
                        "Your current group membership could not be verified.",
                      );
                  }
                  const c = { ...gameContext(), senderIds };
                  if (!isGroup && chat.endsWith("@lid")) {
                    c.chat = (
                      await resolveIds(
                        socket,
                        userIds(chat, message.key.remoteJidAlt),
                      )
                    ).find((id) => id.endsWith("@s.whatsapp.net"));
                    if (!c.chat)
                      throw new CommandError(
                        "Your private chat identity is not available yet. Try after contacts sync.",
                      );
                  }
                  if (["web", "connect"].includes(c.args[0]?.toLowerCase())) {
                    const web = await this.getSolitaireWeb();
                    if (
                      c.args[0].toLowerCase() === "connect" &&
                      c.args.length === 2
                    )
                      return web.approve(c.args[1], c);
                    if (c.args.length !== 1)
                      throw new CommandError(
                        `Use ${this.config.prefix}solitaire web.`,
                      );
                    return web.issue(c);
                  }
                  return (await this.getSolitaire()).handle(c);
                },
                boardGames: async () => {
                  assertActive();
                  const members = (await group.info()).participants;
                  if (
                    !members.some((member) =>
                      overlaps(contactIds(member), senderIds),
                    )
                  )
                    throw new CommandError(
                      "Your current group membership could not be verified.",
                    );
                  return (await this.getBoardGames()).handle({
                    ...gameContext(),
                    target: async () => {
                      const ids = await group.targetIds();
                      if (overlaps(ids, botIds))
                        throw new CommandError("Choose a human opponent.");
                      if (
                        !members.some((member) =>
                          overlaps(contactIds(member), ids),
                        )
                      )
                        throw new CommandError(
                          "Choose another current member of this group.",
                        );
                      return ids.find((id) => id.endsWith("@s.whatsapp.net"));
                    },
                  });
                },
              }
            : {}),
          ...(target.plugin.builtin && target.plugin.manifest.id === "core"
            ? {
                menuButton: Boolean(interaction),
                ...(target.command.name === "setprefix" &&
                isModerator &&
                this.setPrefix
                  ? {
                      setPrefix: (value) => {
                        assertActive();
                        return this.setPrefix(value);
                      },
                    }
                  : {}),
                ...(isModerator && this.requestRestart
                  ? {
                      restartSession: () => {
                        assertActive();
                        return this.requestRestart();
                      },
                    }
                  : {}),
                reviveQuoted: async () => {
                  assertActive();
                  const original = await this.reviveHandler.resolve(
                    chat,
                    details.quoted,
                    senderIds,
                    controller.signal,
                    this.config.commandTimeoutMs,
                  );
                  assertActive();
                  const trace = this.config.reviveDebug
                    ? reviveTrace(commandLog, details, chat, original)
                    : undefined;
                  if (original.denied) {
                    trace?.("original_sender_required");
                    throw new CommandError(
                      "Only the original sender can reshare this view-once message.",
                    );
                  }
                  if (original.quoted) trace?.("using_original");
                  const media = await reviveMedia(
                    this.download,
                    original.quoted ?? details.quoted,
                    {
                      signal: controller.signal,
                      tempFile,
                      trace,
                      originalReason: original.reason,
                      botName: this.botName,
                    },
                  );
                  trace?.("delivery_started");
                  await sendMedia(media, true, trace);
                  trace?.("delivery_submitted");
                },
                menuMedia: () => menuMedia(this.config.menuMedia),
                getOfficialPlugins: () =>
                  this.pluginManager.official({ signal: controller.signal }),
                installPlugin: (source, sha256) => {
                  if (!isModerator) throw new Error("Mod access required");
                  return this.pluginManager.install(source, {
                    sha256,
                    signal: controller.signal,
                    allowLocal: false,
                  });
                },
                pluginRelease: (operation, id, source, sha256, base) => {
                  if (!isModerator) throw new Error("Mod access required");
                  const signal = controller.signal;
                  if (operation === "preview")
                    return this.pluginManager.preview(id, source, { signal });
                  if (operation === "update")
                    return this.pluginManager.update(id, source, {
                      sha256,
                      base,
                      signal,
                    });
                  if (operation === "rollback")
                    return this.pluginManager.rollback(id, { signal });
                  throw new CommandError("Choose preview, update or rollback.");
                },
                uninstallPlugin: (id) => {
                  if (!isModerator) throw new Error("Mod access required");
                  return this.pluginManager.uninstall(id, {
                    signal: controller.signal,
                  });
                },
              }
            : {}),
          db: pluginStore(
            this.store,
            this.config.sessionId,
            target.plugin.manifest.id,
            this.config.authKey,
          ),
          log: commandLog,
          reply,
        }),
      );
      controller.signal.throwIfAborted();
      outcome = "completed";
      reason = undefined;
      this.stats.processed++;
      this.stats.lastCommand = {
        plugin: target.plugin.manifest.id,
        command: target.command.name,
        button: Boolean(interaction),
        replies,
        ...(target.plugin.manifest.id === "pokemon" &&
        target.command.name === "startjourney" &&
        parsed.args[0] === "page" &&
        /^[1-3]$/.test(parsed.args[1] ?? "")
          ? { page: Number(parsed.args[1]) }
          : {}),
      };
      const rankActor =
        isCommand && isGroup
          ? senderIds.find((id) => id.endsWith("@s.whatsapp.net"))
          : undefined;
      if (rankActor && message?.pushName)
        this.rememberContacts([{ id: rankActor, notify: message.pushName }]);
      this.usage?.record(
        chat,
        isGroup ? "group" : "pm",
        "processed",
        rankActor,
      );
    } catch (err) {
      const aborted = controller.signal.aborted;
      outcome = aborted
        ? "cancelled"
        : err.name === "CommandError"
          ? "rejected"
          : "failed";
      failure = aborted ? undefined : err;
      reason = aborted
        ? (controller.signal.reason?.logReason ?? "cancelled")
        : err.name === "CommandError"
          ? "command_validation"
          : undefined;
      this.stats.failed++;
      if (commandStarted)
        this.usage?.record(chat, isGroup ? "group" : "pm", "failed");
      if (aborted) {
        if (isCommand && reason === "plugin_uninstalled")
          await tellSender(
            failureNotice("was updated or removed while it was running."),
          );
        return;
      }
      if (err.name === "CommandError") {
        const readable = (text) =>
          prefixCommands(text, this.config.prefix, (name) =>
            this.registry.find(name),
          );
        const text = readable(err.message);
        // Some refusals come with buttons for what to do instead.
        await (
          err.interactive
            ? interactive({
                ...err.interactive,
                text: readable(err.interactive.text),
              })
            : reply(text)
        ).catch(() => tellSender(text));
        return;
      }
      if (isCommand)
        await tellSender(
          failureNotice(
            err.code === "OUTBOUND_LIMIT"
              ? `was held back because ${this.botName} is sending too many messages right now.`
              : err.name === "TimeoutError" ||
                  err.message === "fetch failed" ||
                  NETWORK_ERRORS.has(err.code ?? err.cause?.code)
                ? "couldn't reach the service it needs."
                : "didn't finish because something went wrong on my side.",
          ),
        );
      else if (answering)
        await tellSender(
          "⚠️ I couldn't send my answer just now. Please ask me again.",
        );
      if (!isCommand)
        this.logger.error(
          {
            err,
            plugin: target.plugin.manifest.id,
          },
          "group_event_failed",
        );
    } finally {
      clearTimeout(deadline);
      controller.abort();
      if (tempDirectory) {
        try {
          await rm(await tempDirectory, {
            recursive: true,
            force: true,
            maxRetries: 3,
          });
        } catch (err) {
          commandLog.warn({ err }, "media_cleanup_failed");
        }
      }
      await presence.stop();
      await lateNotice;
      this.controllers.delete(controller);
      if (isCommand)
        logOutcome(`command_${outcome}`, {
          durationMs: Math.round(performance.now() - began),
          replies,
          ...(reason ? { reason } : {}),
          ...(failure ? { err: failure } : {}),
        });
    }
  }
  async groupRoute(chat) {
    const cached = this.routeCache.get(chat);
    if (cached !== undefined) return cached;
    return this.routeCache.set(chat, await this.routes.get(chat));
  }
  async close(reason = "worker_stopping") {
    this.stopped = true;
    this.closing.abort();
    this.registry.off?.("change", this.onPluginsChanged);
    clearInterval(this.sweep);
    for (const controller of this.controllers)
      controller.abort(
        Object.assign(new Error("Session stopping"), { logReason: reason }),
      );
    // Release queued commands; they see the stop and end without running.
    while (this.waiting.length) this.waiting.shift()();
    await Promise.all([...this.jobs]);
    await this.solitaire?.close();
    this.solitaireWeb?.close();
    this.playerWeb?.close();
    this.seen.clear();
    this.retrySources.clear();
    this.stickerSounds.clear();
    this.reviveHandler.clear();
    this.contactNames.clear();
    this.broadcastDrafts?.clear();
    this.limiter.clear();
    this.groups.clear();
    this.pictures.clear();
    this.youtubeDownloads?.clear();
    this.instagramDownloads?.clear();
  }
}
