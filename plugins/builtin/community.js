import { createHash, randomInt } from "node:crypto";
import { CommandError } from "../../src/core/moderation.js";
import { contactIds, overlaps } from "../../src/core/jid.js";
import { displayName } from "../../src/core/identity.js";
import { card } from "../../src/core/pictures.js";
import { bar } from "../../src/economy/format.js";

const prompts = {
  advice: [
    "Ask for the context before trying to solve the problem.",
    "Make the next step small enough to start today.",
    "Write down what you want to remember before opening another tab.",
  ],
  joke: [
    "I named my playlist Backup. Now it has great recovery time.",
    "Why did the developer carry a pencil? For sketchy code.",
    "My calendar tried to take a day off. I had to block it.",
  ],
  why: [
    "Why do we become more focused when a timer is running?",
    "Why do certain songs remind us of a place?",
    "Why do unfinished stories stick with us?",
  ],
};
const tag = (id) => "@" + id.split("@")[0];
const emoji =
  /^(?:\p{Regional_Indicator}{2}|[#*0-9]\uFE0F?\u20E3|\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)$/u;

async function selectedMembers(ctx) {
  const { participants } = await ctx.group.info();
  const requested = ctx.mentions.slice(0, 2);
  if (ctx.quoted?.sender && requested.length < 2)
    requested.push(ctx.quoted.sender);
  const matches = requested.map(
    (id) => participants.find((member) => contactIds(member).includes(id))?.id,
  );
  if (matches.some((id) => !id))
    throw new CommandError("Choose people who are still in this group.");
  return [...new Set(matches)];
}

import { botNameOf, botPossessive } from "../../src/core/bot-name.js";
export default {
  name: "community",
  commands: [
    { name: "afk", description: "Mark yourself away with an optional reason" },
    { name: "back", description: "Clear your away status" },
    {
      name: "react",
      description: "Reply to a message to add an emoji reaction",
    },
    { name: "advice", description: "Get a short piece of advice" },
    { name: "joke", description: "Get a short joke" },
    {
      name: "why",
      aliases: ["questions"],
      description: "Get a conversation question",
    },
    {
      name: "friendship",
      groupOnly: true,
      description: "Get a playful friendship score for two members",
    },
    {
      name: "ship",
      groupOnly: true,
      description: "Get a playful pairing score for two members",
    },
    {
      name: "grouppick",
      groupOnly: true,
      description: "Pick a random participant from this group",
    },
    {
      name: "nudge",
      groupOnly: true,
      description: "Send a single group-admin nudge to a member",
    },
    {
      name: "cmddeny",
      moderatorOnly: true,
      description: "Disable a command on this bot: cmddeny <name> [reason]",
    },
    {
      name: "cmdaccept",
      moderatorOnly: true,
      description: "Restore a disabled command: cmdaccept <name>",
    },
    {
      name: "cmdrules",
      moderatorOnly: true,
      description: "Show disabled commands and their reasons",
    },
  ],
  async run(ctx) {
    const { command, args, text, reply, prefix } = ctx;
    if (command === "afk") {
      if (text.length > 120)
        throw new CommandError(
          "Use up to 120 characters for your away reason.",
        );
      if (!ctx.isGroup)
        throw new CommandError(
          "Set an away status from a group so members can see it.",
        );
      return reply(ctx.away(text));
    }
    if (command === "back") {
      ctx.back();
      return reply("You're back.");
    }
    if (command === "react") {
      if (text !== "clear" && !emoji.test(text))
        throw new CommandError(
          "Reply to a message with " +
            prefix +
            "react <one emoji>, or " +
            prefix +
            "react clear.",
        );
      return ctx.react(text === "clear" ? "" : text);
    }
    // A picture with the words: the given one, or else a matching clip.
    const show = ctx.show ?? ((scene, words, options) => reply(words, options));
    if (Object.hasOwn(prompts, command)) {
      const line = prompts[command][randomInt(prompts[command].length)];
      const heading = {
        advice: "💡 *Advice*",
        joke: "😄 *Joke*",
        why: "🤔 *Ever wonder?*",
      }[command];
      return show("quiz", `${heading}\n\n${line}`, {
        image: await card("promptCard", [command, line, ctx.botName], ctx),
      });
    }
    if (command === "cmdrules") {
      const entries = Object.entries(await ctx.commandRules("list"));
      const page = Number(args[0] || "1");
      const pages = Math.max(1, Math.ceil(entries.length / 12));
      if (!Number.isInteger(page) || page < 1 || page > pages)
        throw new CommandError("Choose a page from 1 to " + pages + ".");
      return show(
        "shield",
        entries.length
          ? `🚫 *DISABLED COMMANDS · ${entries.length}*${pages > 1 ? `\n_Page ${page}/${pages}_` : ""}\n\n${entries
              .sort(([a], [b]) => a.localeCompare(b, "en"))
              .slice((page - 1) * 12, page * 12)
              .map(
                ([name, reason]) => `▸ *${prefix}${name}*\n      _${reason}_`,
              )
              .join("\n")}`
          : "✅ *COMMAND RULES*\n\nAll commands are enabled.",
      );
    }
    if (command === "cmddeny" || command === "cmdaccept") {
      const disabled = command === "cmddeny";
      const input = (
        args[0]?.startsWith(prefix) ? args[0].slice(prefix.length) : args[0]
      )?.toLowerCase();
      if (
        !/^[a-z][a-z0-9-]{0,31}$/.test(input ?? "") ||
        (!disabled && args.length !== 1)
      )
        throw new CommandError(
          "Use " +
            prefix +
            command +
            " <command name>" +
            (disabled ? " [reason]." : "."),
        );
      const reason = displayName(args.slice(1).join(" ")).slice(0, 100);
      const name = await ctx.commandRules(
        disabled ? "disable" : "enable",
        input,
        reason || `Disabled by one of ${botPossessive(ctx.botName)} mods.`,
      );
      return reply(
        prefix + name + (disabled ? " is disabled." : " is enabled."),
      );
    }
    if (command === "grouppick") {
      const { participants } = await ctx.group.info();
      if (!participants.length)
        throw new CommandError("No members are available.");
      const { id } = participants[randomInt(participants.length)];
      return show("quiz", `🎲 *PICKED*\n\n👉 ${tag(id)}`, {
        mentions: [id],
        image: await ctx.photo?.(id),
      });
    }
    if (command === "nudge") {
      await ctx.group.requireAdmin(false);
      const [id] = await selectedMembers(ctx);
      if (!id)
        throw new CommandError("Mention the member or reply to their message.");
      return show(
        "clock",
        `🔔 *ATTENTION*\n\n${tag(id)}, an admin is asking for your attention.`,
        { mentions: [id] },
      );
    }
    const members = await selectedMembers(ctx);
    if (members.length === 1 && !overlaps(members, [ctx.sender])) {
      const current = (await ctx.group.info()).participants.find((member) =>
        contactIds(member).includes(ctx.sender),
      );
      if (current) members.push(current.id);
    }
    if (members.length !== 2)
      throw new CommandError(
        "Mention two group members, or reply to another member.",
      );
    const score =
      createHash("sha256")
        .update(ctx.chat + ":" + [...members].sort().join(":"))
        .digest()
        .readUInt16BE() % 101;
    const love = command === "ship";
    const result = `${love ? "💞 *PAIRING*" : "🤝 *FRIENDSHIP*"}\n\n${members.map(tag).join(" + ")}\n${bar(score, 100)}\n_Just for fun._`;
    const photos = await Promise.all(members.map((id) => ctx.photo?.(id)));
    const image = await card(
      "pairCard",
      [{ photos, score, title: love ? "Pairing" : "Friendship", love }],
      ctx,
    );
    return show("love", result, { mentions: members, image });
  },
};
