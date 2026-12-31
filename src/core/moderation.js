import { sealedStore } from "../storage/crypto.js";
import { botNameOf, botPossessive } from "./bot-name.js";
import { overlaps } from "./jid.js";
import { chatbotStyles, canAutoReply } from "./chatbot.js";

export class CommandError extends Error {
  name = "CommandError";
}
export const MODS_ONLY = "Only Nayra's mods can use this command.";
export const modsOnlyText = (botName) =>
  `Only ${botPossessive(botName)} mods can use this command.`;
// Commands that used to have a dash in their name. One that was disabled under
// its old name stays disabled.
const UNDASHED = [
  "ask-voice",
  "end-auction",
  "group-pick",
  "guess-pokemon",
  "meme-banner",
  "reset-bio",
  "reset-username",
  "set-bio",
  "set-icon",
  "t6-shop",
  "tech-news",
  "tele-sticker",
  "thug-life",
];
function withDefaults(saved) {
  const settings = {
    mode: "public",
    pmEnabled: true,
    moderators: [],
    bannedUsers: [],
    bannedGroups: [],
    ...saved,
  };
  if (settings.disabledCommands)
    settings.disabledCommands = Object.fromEntries(
      Object.entries(settings.disabledCommands).map(([name, reason]) => [
        UNDASHED.includes(name) ? name.replaceAll("-", "") : name,
        reason,
      ]),
    );
  return settings;
}

export class Moderation {
  constructor(store, config) {
    this.db = sealedStore(
      store,
      config,
      `${config.sessionId}:plugin:moderator`,
    );
    this.owners = [...config.owners];
    this.botName = botNameOf(config);
    this.pmChatbotAllowed = config.pmChatbotAllowed && canAutoReply(config);
    this.pending = Promise.resolve();
    // Moderator IDs from the latest settings read or change, for synchronous
    // checks such as the per-user rate limit. Every command reads settings,
    // so dashboard changes are picked up by the next command.
    this.moderatorIds = new Set();
  }
  remember(settings) {
    this.moderatorIds = new Set(settings.moderators ?? []);
    return settings;
  }
  // Nayra's mods: the numbers in OWNER_NUMBERS and everyone added with addmod.
  // Both can do the same things. Without `settings`, uses the latest read.
  isModerator(ids, settings) {
    const added = settings?.moderators ?? [...this.moderatorIds];
    return overlaps(ids, [...this.owners, ...added]);
  }
  async read() {
    await this.pending;
    return this.remember(withDefaults(await this.db.get("settings")));
  }
  change(update) {
    const task = this.pending.then(async () => {
      const settings = withDefaults(await this.db.get("settings"));
      const result = update(settings);
      await this.db.set("settings", settings);
      this.remember(settings);
      return result;
    });
    this.pending = task.catch(() => {});
    return task;
  }
  // `canChangeMods` is separate because the dashboard has accounts that may
  // manage bans but not decide who is a mod. In WhatsApp every mod can.
  api({ isModerator, canChangeMods = isModerator, botIds, signal }) {
    const guard = (allowed = isModerator) => {
      signal.throwIfAborted();
      if (!allowed) throw new CommandError(modsOnlyText(this.botName));
    };
    return Object.freeze({
      list: async () => {
        signal.throwIfAborted();
        const settings = await this.read();
        const mods = [...new Set([...this.owners, ...settings.moderators])];
        // The linked account can always manage its own bot, so it stands in
        // when nobody else is a mod yet.
        if (!mods.length)
          mods.push(
            ...[
              botIds.find((id) => id.endsWith("@s.whatsapp.net")) ?? botIds[0],
            ].filter(Boolean),
          );
        return { ...settings, mods };
      },
      setUser: (kind, ids, enabled) => {
        guard(kind === "moderators" ? canChangeMods : isModerator);
        if (
          !["moderators", "bannedUsers"].includes(kind) ||
          !Array.isArray(ids) ||
          !ids.length ||
          typeof enabled !== "boolean" ||
          ids.some((id) => !/^\d{1,20}@(?:s\.whatsapp\.net|lid)$/.test(id))
        )
          throw new CommandError(
            "Mention a user, reply to their message, or enter their international phone number.",
          );
        return this.change((settings) => {
          signal.throwIfAborted();
          if (overlaps(ids, botIds))
            throw new CommandError(
              `That's ${botPossessive(this.botName)} own account.`,
            );
          if (kind === "bannedUsers" && this.isModerator(ids, settings))
            throw new CommandError(
              `${botPossessive(this.botName)} mods are protected from bans. Remove them with delmod first.`,
            );
          if (kind === "moderators" && overlaps(ids, this.owners)) {
            if (enabled) return false;
            throw new CommandError(
              "This mod is set in OWNER_NUMBERS, so remove the number there.",
            );
          }
          const before = settings[kind];
          const present = overlaps(ids, before);
          if (enabled) {
            if (
              !present &&
              before.length >= (kind === "moderators" ? 128 : 512)
            )
              throw new CommandError(
                "User list limit reached. Remove unused entries first.",
              );
            settings[kind] = [
              ...before.filter((id) => !ids.includes(id)),
              ids.find((id) => id.endsWith("@s.whatsapp.net")) ?? ids[0],
            ];
          } else if (!enabled)
            settings[kind] = before.filter((id) => !ids.includes(id));
          if (kind === "moderators" && enabled)
            settings.bannedUsers = settings.bannedUsers.filter(
              (id) => !ids.includes(id),
            );
          return present !== enabled;
        });
      },
      setGroup: (chat, enabled) => {
        guard();
        if (
          !/^\d{1,30}(?:-\d{1,20})?@g\.us$/.test(chat) ||
          typeof enabled !== "boolean"
        )
          throw new CommandError(
            "Provide a valid group ID or use this command inside a group.",
          );
        return this.change((settings) => {
          signal.throwIfAborted();
          const present = settings.bannedGroups.includes(chat);
          if (enabled && !present) {
            if (settings.bannedGroups.length >= 256)
              throw new CommandError("Group ban limit reached.");
            settings.bannedGroups.push(chat);
          } else if (!enabled)
            settings.bannedGroups = settings.bannedGroups.filter(
              (id) => id !== chat,
            );
          return present !== enabled;
        });
      },
      setMode: (mode) => {
        guard();
        if (!["public", "private", "self"].includes(mode))
          throw new CommandError("Choose public, private, or self.");
        return this.change((settings) => {
          signal.throwIfAborted();
          settings.mode = mode;
        });
      },
      setPm: (enabled) => {
        guard();
        if (typeof enabled !== "boolean")
          throw new CommandError("Choose on or off.");
        return this.change((settings) => {
          signal.throwIfAborted();
          settings.pmEnabled = enabled;
        });
      },
      chatbotStyle: async () => {
        signal.throwIfAborted();
        return (await this.read()).chatbotStyle ?? "classic";
      },
      setChatbotStyle: (style) => {
        guard();
        if (!Object.hasOwn(chatbotStyles, style))
          throw new CommandError("Choose a style from charlist.");
        return this.change((settings) => {
          signal.throwIfAborted();
          settings.chatbotStyle = style;
        });
      },
      setPmChatbot: (enabled) => {
        guard();
        if (enabled && !this.pmChatbotAllowed)
          throw new CommandError(
            "AI replies in private chats aren't set up on this bot yet. The steps are in the deployment guide.",
          );
        return this.change((settings) => {
          signal.throwIfAborted();
          settings.pmChatbot = enabled === true;
        });
      },
    });
  }
}
