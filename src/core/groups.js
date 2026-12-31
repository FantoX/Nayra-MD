import { downloadContentFromMessage } from "@whiskeysockets/baileys";
import { BoundedCache } from "./cache.js";
import {
  contactIds,
  isTransient,
  isViewOnce,
  messageText,
  overlaps,
  resolveIds,
  userIds,
  userJid,
} from "./identity.js";
import { CommandError, modsOnlyText } from "./moderation.js";
import { botNameOf, botPossessive } from "./bot-name.js";
import { sealedStore } from "../storage/crypto.js";
import { automaticReply, canAutoReply, whatsappText } from "./chatbot.js";
import { aiPrompt, quotedAIText } from "./ai-persona.js";
import { readMedia } from "./media.js";
import { randomBytes } from "node:crypto";

// The longest message, quote or both together the chatbot will read.
const MAX_CHATBOT_TEXT = 2000;
const isAdmin = (member) =>
  member?.admin === "admin" || member?.admin === "superadmin";
const defaultSettings = () => ({
  welcome: false,
  antilink: false,
  // What anti-link does to a member's link: delete it, kick them, or both.
  antilinkAction: "delete",
  antidel: false,
  antistatus: false,
  chatbotgc: false,
  pokemonSpawns: true,
  cardSpawns: true,
  casinoHours: null,
});

export function isGroupStatusNotice(content) {
  return Boolean(
    content?.groupStatusMentionMessage ||
    content?.statusMentionMessage ||
    content?.protocolMessage?.type === 25,
  );
}

export class Groups {
  constructor(store, config, now = Date.now) {
    this.db = sealedStore(store, config, `${config.sessionId}:plugin:group`);
    this.owners = [...config.owners];
    this.config = config;
    this.botName = botNameOf(config);
    this.answer = automaticReply;
    this.downloadImage = downloadContentFromMessage;
    this.settingsCache = new BoundedCache(128, 30_000, now);
    this.messages = new BoundedCache(512, 120_000, now);
    this.deleted = new BoundedCache(512, 120_000, now);
    this.cleanups = new BoundedCache(64, 60_000, now);
  }
  async settings(chat) {
    const cached = this.settingsCache.get(chat);
    if (cached) return cached;
    const settings = {
      ...defaultSettings(),
      ...(await this.db.get(`settings:${chat}`)),
    };
    return this.settingsCache.set(chat, settings);
  }
  async setFeature(chat, name, enabled) {
    if (
      typeof defaultSettings()[name] !== "boolean" ||
      typeof enabled !== "boolean"
    )
      throw new CommandError("Invalid group setting.");
    if (name === "chatbotgc" && enabled && !canAutoReply(this.config))
      throw new CommandError(
        `The chatbot isn't set up on this bot yet. Ask one of ${botPossessive(this.botName)} mods to set it up.`,
      );
    const settings = { ...(await this.settings(chat)), [name]: enabled };
    await this.db.set(`settings:${chat}`, settings);
    this.settingsCache.set(chat, settings);
    if (name === "antidel" && !enabled) {
      for (const key of this.messages.entries.keys())
        if (key.startsWith(`${chat}:`)) this.messages.del(key);
    }
  }
  context({
    socket,
    chat,
    senderIds,
    botIds,
    isModerator,
    // Mods added with addmod; OWNER_NUMBERS are in this.owners.
    mods = [],
    signal,
    send,
    // Called after the group's picture changes.
    onPicture,
    beforeAction,
    details,
    args,
  }) {
    let metadata;
    const info = async () => {
      signal.throwIfAborted();
      metadata ??= await socket.groupMetadata(chat);
      signal.throwIfAborted();
      return metadata;
    };
    const memberFor = (data, ids) =>
      data.participants.find((member) => overlaps(contactIds(member), ids));
    // Group commands are for the group's admins. Nayra's mods can use them
    // too, wherever Nayra itself is an admin.
    const requireAdmin = async (bot = true) => {
      const data = await info();
      const admin = isAdmin(memberFor(data, senderIds));
      if (!admin && !isModerator)
        throw new CommandError(
          `Only group admins and ${botPossessive(this.botName)} mods can use this command.`,
        );
      if ((bot || !admin) && !isAdmin(memberFor(data, botIds)))
        throw new CommandError(`Make ${this.botName} a group admin first.`);
      return data;
    };
    const mutate = async (work) => {
      beforeAction();
      return work();
    };
    const targetIds = async () => {
      const number = args?.[0]?.replace(/^\+/, "");
      const selected =
        details.quoted?.sender ??
        details.mentions[0] ??
        (/^[1-9]\d{6,14}$/.test(number ?? "")
          ? `${number}@s.whatsapp.net`
          : null);
      if (!selected)
        throw new CommandError(
          "Mention a user, reply to their message, or enter their international phone number.",
        );
      const ids = await resolveIds(socket, [selected]);
      const member = memberFor(await info(), ids);
      return resolveIds(socket, [...ids, ...contactIds(member)]);
    };
    return Object.freeze({
      get name() {
        return metadata?.subject;
      },
      info: async () => structuredClone(await info()),
      requireAdmin: async (bot = true) =>
        structuredClone(await requireAdmin(bot)),
      targetIds,
      settings: () => this.settings(chat),
      setSpawns: async (flags, enabled) => {
        await requireAdmin(false);
        signal.throwIfAborted();
        if (
          !flags.length ||
          flags.some(
            (flag) => !["pokemonSpawns", "cardSpawns"].includes(flag),
          ) ||
          typeof enabled !== "boolean"
        )
          throw new CommandError("Choose Pokémon or card spawns.");
        const settings = { ...(await this.settings(chat)) };
        for (const flag of flags) settings[flag] = enabled;
        signal.throwIfAborted();
        await this.db.set(`settings:${chat}`, settings);
        this.settingsCache.set(chat, settings);
      },
      setFeature: async (name, enabled) => {
        await requireAdmin(name === "antilink" || name === "antistatus");
        signal.throwIfAborted();
        return this.setFeature(chat, name, enabled);
      },
      setAntilinkAction: async (action) => {
        await requireAdmin();
        signal.throwIfAborted();
        if (!["delete", "kick", "both"].includes(action))
          throw new CommandError("Choose kick, delete or both.");
        const settings = {
          ...(await this.settings(chat)),
          antilinkAction: action,
        };
        await this.db.set(`settings:${chat}`, settings);
        this.settingsCache.set(chat, settings);
      },
      setCasinoHours: async (hours) => {
        await requireAdmin(false);
        signal.throwIfAborted();
        const settings = { ...(await this.settings(chat)), casinoHours: hours };
        await this.db.set("settings:" + chat, settings);
        this.settingsCache.set(chat, settings);
      },
      cleanup: async (code) => {
        const data = await requireAdmin();
        const creator = memberFor(data, senderIds);
        if (
          !isModerator &&
          creator?.admin !== "superadmin" &&
          !overlaps(senderIds, userIds(data.owner, data.ownerPn))
        )
          throw new CommandError(
            `Only the group's creator and ${botPossessive(this.botName)} mods can review a group cleanup.`,
          );
        const protectedIds = [
          ...botIds,
          ...senderIds,
          ...this.owners,
          ...mods,
          ...userIds(data.owner, data.ownerPn),
        ];
        const eligible = (member) =>
          member?.id &&
          !isAdmin(member) &&
          !overlaps(contactIds(member), protectedIds);
        if (!code) {
          const picked = details.mentions.map((id) => memberFor(data, [id]));
          if (!picked.length || picked.length > 10 || !picked.every(eligible))
            throw new CommandError(
              "Mention 1–10 non-admin members to review removing them. Protected members cannot be selected.",
            );
          const session = {
            code: randomBytes(4).toString("hex"),
            ids: [...new Set(picked.map((member) => member.id))],
            actor: senderIds[0],
          };
          this.cleanups.set(chat, session);
          return { ...session, preview: true };
        }
        const job = this.cleanups.get(chat);
        if (!job || job.code !== code || !senderIds.includes(job.actor))
          throw new CommandError(
            "That cleanup confirmation expired. Review the members again.",
          );
        const current = job.ids.map((id) => memberFor(data, [id]));
        if (!current.every(eligible))
          throw new CommandError(
            "Group membership changed. Review the members again.",
          );
        this.cleanups.del(chat);
        const rows = await mutate(() =>
          socket.groupParticipantsUpdate(chat, job.ids, "remove"),
        );
        return {
          removed:
            rows?.filter((row) => String(row.status) === "200").length ?? 0,
          requested: job.ids.length,
        };
      },
      participants: async (action) => {
        if (!["promote", "demote", "remove"].includes(action))
          throw new CommandError("Invalid participant action.");
        const data = await requireAdmin();
        const ids = await targetIds();
        const member = memberFor(data, ids);
        if (!member)
          throw new CommandError(
            "That user is not a current member of this group.",
          );
        // Making someone an admin takes nothing from them, so mods can also
        // promote themselves and each other.
        if (
          action !== "promote" &&
          (overlaps(ids, [
            ...senderIds,
            ...botIds,
            ...this.owners,
            ...mods,
            ...userIds(data.owner, data.ownerPn),
          ]) ||
            member.admin === "superadmin")
        )
          throw new CommandError(
            `You, ${this.botName}, ${botPossessive(this.botName)} mods and the group's creator are protected from this.`,
          );
        if (action === "remove" && isAdmin(member))
          throw new CommandError("Demote that admin before removing them.");
        if ((action === "promote") === isAdmin(member) && action !== "remove")
          throw new CommandError(
            action === "promote"
              ? "That user is already an admin."
              : "That user is not an admin.",
          );
        const result = await mutate(() =>
          socket.groupParticipantsUpdate(chat, [member.id], action),
        );
        if (
          !result?.length ||
          result.some((entry) => String(entry.status) !== "200")
        )
          throw new CommandError(
            "WhatsApp did not approve the participant change. Check permissions and try again.",
          );
        metadata = undefined;
        return member.id;
      },
      // Removes whoever sent this message, for anti-link. Tells whether
      // WhatsApp did it.
      removeSender: async () => {
        const data = await info();
        const member = memberFor(data, senderIds);
        if (
          !member ||
          isAdmin(member) ||
          overlaps(
            [...senderIds, ...contactIds(member)],
            [
              ...botIds,
              ...this.owners,
              ...mods,
              ...userIds(data.owner, data.ownerPn),
            ],
          )
        )
          return false;
        try {
          const result = await mutate(() =>
            socket.groupParticipantsUpdate(chat, [member.id], "remove"),
          );
          metadata = undefined;
          return String(result?.[0]?.status) === "200";
        } catch {
          signal.throwIfAborted();
          return false;
        }
      },
      addParticipant: async () => {
        const data = await requireAdmin();
        const ids = await targetIds();
        if (memberFor(data, ids))
          throw new CommandError("That contact is already in this group.");
        const id = ids.find((value) => value.endsWith("@s.whatsapp.net"));
        if (!id)
          throw new CommandError(
            "Enter the contact's international phone number.",
          );
        const result = await mutate(() =>
          socket.groupParticipantsUpdate(chat, [id], "add"),
        );
        if (result?.length !== 1 || String(result[0].status) !== "200")
          throw new CommandError(
            "WhatsApp did not add this contact. Ask them to join through a group invite.",
          );
        metadata = undefined;
        return id;
      },
      subject: async (text) => {
        await requireAdmin();
        if (!text.trim() || [...text].length > 100)
          throw new CommandError(
            "Use a group name between 1 and 100 characters.",
          );
        await mutate(() => socket.groupUpdateSubject(chat, text));
      },
      description: async (text) => {
        await requireAdmin();
        if (!text.trim() || [...text].length > 2048)
          throw new CommandError(
            "Use a description between 1 and 2,048 characters.",
          );
        await mutate(() => socket.groupUpdateDescription(chat, text));
      },
      announcement: async (closed) => {
        await requireAdmin();
        await mutate(() =>
          socket.groupSettingUpdate(
            chat,
            closed ? "announcement" : "not_announcement",
          ),
        );
      },
      joinRequests: async () => {
        await requireAdmin();
        signal.throwIfAborted();
        const requests = await socket.groupRequestParticipantsList(chat);
        signal.throwIfAborted();
        return requests
          .filter((request) => userJid(request.jid))
          .map((request) => ({
            jid: userJid(request.jid),
            requestedAt: /^\d+$/.test(request.t ?? "")
              ? Number(request.t)
              : null,
          }));
      },
      joinRequest: async (action, selected, requestedAt) => {
        if (!["approve", "reject"].includes(action))
          throw new CommandError("Choose approve or reject.");
        await requireAdmin();
        const id = userJid(selected);
        if (!id)
          throw new CommandError(
            "Choose a user from the pending join requests.",
          );
        const ids = await resolveIds(socket, [id]);
        const requests = await socket.groupRequestParticipantsList(chat);
        const request = requests.find(
          (row) =>
            ids.includes(userJid(row.jid)) &&
            (requestedAt === undefined || String(row.t) === requestedAt),
        );
        if (!request)
          throw new CommandError(
            "That join request is no longer pending. Refresh joinrequests.",
          );
        const result = await mutate(() =>
          socket.groupRequestParticipantsUpdate(chat, [request.jid], action),
        );
        if (
          result?.length !== 1 ||
          userJid(result[0].jid) !== userJid(request.jid) ||
          String(result[0].status) !== "200"
        )
          throw new CommandError(
            "WhatsApp did not approve this request change. Refresh the list and check group permissions.",
          );
        metadata = undefined;
        return userJid(request.jid);
      },
      joinApproval: async (enabled) => {
        await requireAdmin();
        if (typeof enabled !== "boolean")
          throw new CommandError("Choose on or off.");
        await mutate(() =>
          socket.groupJoinApprovalMode(chat, enabled ? "on" : "off"),
        );
        metadata = undefined;
      },
      invite: async (revoke = false) => {
        await requireAdmin();
        const code = revoke
          ? await mutate(() => socket.groupRevokeInvite(chat))
          : await socket.groupInviteCode(chat);
        if (!code)
          throw new CommandError("WhatsApp did not return an invite link.");
        return `https://chat.whatsapp.com/${code}`;
      },
      ownInvites: async (links) => {
        let urls;
        try {
          urls = links.map(
            (link) =>
              new URL(link.startsWith("chat.") ? `https://${link}` : link),
          );
        } catch {
          return false;
        }
        if (
          !urls.length ||
          urls.some(
            (url) =>
              url.hostname !== "chat.whatsapp.com" ||
              url.username ||
              url.password ||
              url.port,
          )
        )
          return false;
        let code;
        try {
          code = await socket.groupInviteCode(chat);
        } catch {
          return false;
        }
        return (
          Boolean(code) && urls.every((url) => url.pathname === `/${code}`)
        );
      },
      deleteQuoted: async () => {
        const data = await requireAdmin(false);
        const quoted = details.quoted;
        if (!quoted)
          throw new CommandError(
            "Reply to a message in this group to delete it.",
          );
        const ids = await resolveIds(socket, [quoted.sender]);
        const own = overlaps(ids, botIds);
        if (!own && !isAdmin(memberFor(data, botIds)))
          throw new CommandError(
            `Make ${this.botName} a group admin to delete other members' messages.`,
          );
        await this.erase(
          chat,
          {
            remoteJid: chat,
            id: quoted.id,
            participant: quoted.sender,
            fromMe: own,
          },
          send,
        );
      },
      picture: async () => {
        await requireAdmin();
        const content = details.quoted?.content ?? details.content;
        const image = content?.imageMessage;
        if (!image || image.viewOnce)
          throw new CommandError(
            "Send an image with this command as its caption, or reply to an image.",
          );
        const file = await readMedia(
          this.downloadImage,
          [{ imageMessage: image }],
          {
            signal,
          },
        );
        let picture;
        try {
          const { default: sharp } = await import("sharp");
          picture = await sharp(file.data, {
            limitInputPixels: 100_000_000,
          })
            .rotate()
            .resize(640, 640, { fit: "cover" })
            .jpeg({ quality: 80 })
            .toBuffer();
        } catch {
          throw new CommandError(
            "I couldn't read that picture. Try a JPEG or PNG.",
          );
        }
        await mutate(() => socket.updateProfilePicture(chat, picture));
        onPicture?.();
        return picture;
      },
      leave: async () => {
        if (!isModerator) throw new CommandError(modsOnlyText(this.botName));
        await mutate(() => socket.groupLeave(chat));
      },
      isBotAdmin: async () => isAdmin(memberFor(await info(), botIds)),
      isSenderAdmin: async () => isAdmin(memberFor(await info(), senderIds)),
    });
  }
  async erase(chat, key, send) {
    this.deleted.set(`${chat}:${key.id}`, true);
    this.messages.del(`${chat}:${key.id}`);
    await send({ delete: key }, false);
  }
  async chatbot({
    beforeAnswer,
    details,
    message,
    botIds,
    socket,
    send,
    signal,
    allow,
    // One "too long" reply a minute for someone already over `allow`.
    allowNotice = () => false,
    allowSearch = () => true,
    // Called when a web search starts, to lift the reply's time limit.
    onSearchStart,
    agent,
    isGroup = true,
    style,
    log,
  }) {
    // Every chatbot decision is logged: skips with their reason, the safety
    // screen's verdict, the model that answered, timing and sizes. With
    // CHATBOT_LOG_TEXT=true the message, quote and reply text are included.
    const started = performance.now();
    const elapsed = () => Math.round(performance.now() - started);
    const clip = (value, max) =>
      typeof value === "string"
        ? value.replace(/\s+/g, " ").trim().slice(0, max)
        : undefined;
    const skip = (reason, level = "debug") =>
      log?.[level]?.({ reason }, "chatbot_skipped");
    if (isGroup && !(await this.settings(message.key.remoteJid)).chatbotgc)
      return skip("chatbot_off_in_group");
    // Without Groq Prompt Guard only plain command requests can be handled.
    if (!canAutoReply(this.config) && !agent?.route)
      return skip("no_guard_provider");
    // View-once messages stay private. Messages in a chat with disappearing
    // messages on are ordinary questions; the reply disappears with them.
    if (isViewOnce(message.message)) return skip("view_once_message", "info");
    const addressed = await resolveIds(socket, [
      ...details.mentions,
      ...userIds(details.quoted?.sender),
    ]);
    if (isGroup) {
      if (!overlaps(addressed, botIds)) return skip("not_addressed");
      // A mention of everyone isn't a question for Nayra, unless it also
      // replies to one of Nayra's messages.
      if (
        details.massMention &&
        !overlaps(
          await resolveIds(socket, userIds(details.quoted?.sender)),
          botIds,
        )
      )
        return skip("mass_mention");
    }
    const request = messageText(details.content)
      .replace(/@\d{1,20}/g, "")
      .trim();
    const limit = MAX_CHATBOT_TEXT.toLocaleString("en-US");
    // Messages too long to answer get a reply saying so, addressed to the
    // person who sent them, so nobody is left waiting. The log says whether
    // they were told.
    const tooLong = async (reason, text, charged = false) => {
      const told = charged || allow() || allowNotice();
      if (told) {
        const person = isGroup ? userJid(message.key.participant) : null;
        try {
          await send(
            person
              ? { text: `@${person.split("@")[0]} ${text}`, mentions: [person] }
              : { text },
          );
        } catch (err) {
          log?.warn?.({ reason, err }, "chatbot_notice_failed");
          return;
        }
      }
      log?.info?.({ reason, told }, "chatbot_skipped");
    };
    const quote = quotedAIText(details.quoted);
    const quoteTooLong = (charged) =>
      tooLong(
        "quote_too_long",
        `The message you replied to is too long for me to read (${quote.length.toLocaleString("en-US")} characters, and my limit is ${limit}). Copy just the part you mean and send it to me with your question.`,
        charged,
      );
    if (!request) {
      // Tagging Nayra on its own under a message too long to read.
      if (
        quote.length > MAX_CHATBOT_TEXT &&
        (!isGroup ||
          overlaps(await resolveIds(socket, details.mentions), botIds))
      )
        return quoteTooLong();
      return skip("empty_message");
    }
    if (request.length > MAX_CHATBOT_TEXT)
      return tooLong(
        "message_too_long",
        `Your message is too long for me to read (${request.length.toLocaleString("en-US")} characters, and my limit is ${limit}). Please shorten it, or send it in smaller parts.`,
      );
    if (!allow()) return skip("rate_limited", "info");
    // Plain command requests ("play heat waves", "weather of kolkata") run
    // the command straight away, without the AI.
    const route = agent?.route?.(request, {
      hasTarget: addressed.some((id) => !overlaps([id], botIds)),
    });
    if (route) {
      try {
        const outcome = await agent.run(route.command, route.args);
        if (outcome?.ran || outcome?.confirm) {
          log?.info?.(
            {
              agentCommand: outcome.ran ?? outcome.confirm,
              agentAction: outcome.ran ? "ran" : "confirm",
              agentRoute: "direct",
              inputChars: request.length,
              durationMs: elapsed(),
              ...(this.config.chatbotLogText
                ? { input: clip(request, 300) }
                : {}),
            },
            "chatbot_command",
          );
          return;
        }
      } catch (err) {
        log?.debug?.({ err }, "chatbot_route_failed");
      }
    }
    if (!canAutoReply(this.config)) return skip("no_guard_provider");
    if (quote.length > MAX_CHATBOT_TEXT) return quoteTooLong(true);
    const prompt = aiPrompt(request, quote);
    if (prompt.length > MAX_CHATBOT_TEXT)
      return tooLong(
        "prompt_too_long",
        `Your message and the one you replied to are too long together (my limit is ${limit} characters). Shorten your question, or reply to a shorter message.`,
        true,
      );
    // A quote of Nayra's own earlier reply is text the bot wrote, so only the
    // user's words are screened. Prompt Guard often misreads long non-English
    // replies (for example a translation request about one) as injections.
    const quotesBot =
      Boolean(quote) &&
      overlaps(
        await resolveIds(socket, userIds(details.quoted?.sender)),
        botIds,
      );
    const trace = {};
    const texts = (output) =>
      this.config.chatbotLogText
        ? {
            input: clip(request, 300),
            ...(quote ? { quote: clip(quote, 200) } : {}),
            ...(output ? { output: clip(output, 500) } : {}),
          }
        : {};
    const facts = () => ({
      model: trace.model,
      guard: trace.guard,
      verdict: trace.verdict,
      quoted: Boolean(quote),
      ...(quote ? { screenedQuote: !quotesBot } : {}),
      inputChars: request.length,
      style,
      ...(trace.search
        ? { webSearch: trace.search, searchModel: trace.searchModel }
        : {}),
      durationMs: elapsed(),
    });
    // With web search on, the model may decide to search. Nayra then posts
    // "Searching the web…" and later edits that message into the answer.
    let searching = null;
    const web = this.config.chatbotWebSearch
      ? {
          onSearch: async () => {
            if (!allowSearch()) return false;
            onSearchStart?.();
            searching = await send({ text: "🔎 Searching the web…" });
            return true;
          },
        }
      : undefined;
    const deliver = (text) =>
      searching?.key
        ? send({ text, edit: searching.key }, false)
        : send({ text });
    try {
      await beforeAnswer?.();
      signal.throwIfAborted();
      const text = await this.answer(
        prompt,
        this.config,
        signal,
        style,
        isGroup,
        quotesBot ? request : prompt,
        trace,
        web,
        agent,
      );
      signal.throwIfAborted();
      // The assistant ran a command (its output is the answer) or offered a
      // Run it button for one that changes something.
      if (text?.handled) {
        log?.info?.(
          {
            ...facts(),
            agentCommand: trace.command,
            agentAction: trace.commandAction,
            ...texts(),
          },
          "chatbot_command",
        );
        if (searching?.key)
          await send(
            { text: "✅ Done. See the reply below.", edit: searching.key },
            false,
          );
        return;
      }
      if (!text) {
        log?.warn?.({ ...facts(), ...texts() }, "chatbot_blocked");
        // Blocked by the safety screen: say so instead of staying silent.
        await send({
          text: "I can't answer that message. Try rephrasing your question.",
        });
        return;
      }
      log?.info?.(
        { ...facts(), outputChars: text.length, ...texts(text) },
        "chatbot_replied",
      );
      await deliver(whatsappText(text));
    } catch (err) {
      signal.throwIfAborted();
      log?.warn?.(
        {
          ...facts(),
          ...texts(),
          err,
        },
        "chatbot_failed",
      );
      await deliver(
        searching
          ? "I couldn't finish the web search. Try again in a moment."
          : isGroup
            ? "The group chatbot is unavailable right now. Try again later."
            : `${botPossessive(this.botName)} chatbot is unavailable right now. Try again later.`,
      );
    }
  }
  async observe({
    group,
    details,
    message,
    chat,
    sender,
    isModerator,
    isCommand = false,
    send,
    log,
  }) {
    const settings = await this.settings(chat);
    const text = messageText(details.content);
    if (
      settings.antistatus &&
      isGroupStatusNotice(details.content) &&
      !isModerator &&
      !(await group.isSenderAdmin()) &&
      (await group.isBotAdmin())
    ) {
      await this.erase(chat, message.key, send);
      await send({ text: "Status mentions are disabled in this group." });
      log?.info?.({ action: "deleted_status_mention" }, "moderation_action");
      return true;
    }
    if (
      settings.antilink &&
      !isModerator &&
      /(?:https?:\/\/|www\.|chat\.whatsapp\.com\/)/i.test(text)
    ) {
      if (!(await group.isSenderAdmin()) && (await group.isBotAdmin())) {
        const links =
          text.match(/(?:https?:\/\/|www\.|chat\.whatsapp\.com\/)[^\s]+/gi) ??
          [];
        const ownLinks = await group.ownInvites(links);
        if (!ownLinks) {
          // Nobody is removed for giving Nayra a link to download from.
          const kick = settings.antilinkAction !== "delete" && !isCommand;
          const removed = kick && (await group.removeSender());
          const deleted = settings.antilinkAction !== "kick" || !removed;
          if (deleted) await this.erase(chat, message.key, send);
          const who = `@${sender.split("@")[0]}`;
          await send({
            text: `🔗 Links are disabled in this group. ${
              removed
                ? `${who} was removed${deleted ? " and their message deleted" : ""} for sending one.`
                : `I deleted the message from ${who}.${kick ? " I couldn't remove them." : ""}`
            }`,
            mentions: [sender],
          });
          log?.info?.(
            {
              action: removed ? "removed_for_link" : "deleted_link",
              count: links.length,
            },
            "moderation_action",
          );
          return true;
        }
      }
    }
    if (
      settings.antidel &&
      text &&
      text.length <= 2048 &&
      !isTransient(message.message)
    )
      this.messages.set(`${chat}:${message.key.id}`, { text, sender });
    return false;
  }
  async participants({ event, chat, botIds, send, interactive, photo, log }) {
    if (
      !["add", "remove"].includes(event.action) ||
      !(await this.settings(chat)).welcome
    )
      return;
    const ids = event.participants
      .slice(0, 1024)
      .map((participant) =>
        typeof participant === "string"
          ? userJid(participant)
          : userJid(participant.id),
      )
      .filter((id) => id && !botIds.includes(id));
    if (!ids.length) return;
    const visible = ids
      .slice(0, 40)
      .map((id) => `@${id.split("@")[0]}`)
      .join(", ");
    log?.info?.(
      {
        action: event.action === "add" ? "welcome" : "goodbye",
        count: ids.length,
      },
      "group_greeting",
    );
    const text = `${event.action === "add" ? "Welcome" : "Goodbye"}, ${visible}${ids.length > 40 ? ` and ${ids.length - 40} others` : ""}!`;
    if (event.action === "add" && interactive) {
      // One newcomer is welcomed with their own photo, several with the
      // group's.
      const image =
        (ids.length === 1 && (await photo?.(ids[0]))) || (await photo?.());
      return interactive({
        text,
        ...(image ? { image } : {}),
        mentions: ids,
        public: true,
        buttons: [
          { text: "Bot menu", command: "menu" },
          { text: "Group info", command: "groupinfo" },
          { text: "Pokémon guide", command: "pokemon" },
        ],
      });
    }
    await send({
      text,
      mentions: ids,
    });
  }
  async revoke({ event, chat, send, log }) {
    const key = `${chat}:${event.id}`;
    const saved = this.messages.get(key);
    this.messages.del(key);
    if (!saved || this.deleted.get(key) || !(await this.settings(chat)).antidel)
      return;
    log?.info?.({ action: "reposted_deleted_message" }, "moderation_action");
    await send({
      text: `Deleted message from @${saved.sender.split("@")[0]}:\n\n${saved.text}`,
      mentions: [saved.sender],
    });
  }
  prune() {
    for (const cache of [
      this.settingsCache,
      this.messages,
      this.deleted,
      this.cleanups,
    ])
      cache.prune();
  }
  clear() {
    for (const cache of [
      this.settingsCache,
      this.messages,
      this.deleted,
      this.cleanups,
    ])
      cache.clear();
  }
}
