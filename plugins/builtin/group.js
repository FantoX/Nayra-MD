import { scheduleDefaults } from "../../src/core/group-schedules.js";
import { tag, userJid } from "../../src/core/jid.js";
import { afterWords } from "../../src/core/typed-text.js";
import { panel, row } from "../../src/economy/format.js";

function memberPage(members, requested, heading, message = "") {
  const pages = Math.max(1, Math.ceil(members.length / 60));
  const page = requested === undefined ? 1 : Number(requested);
  if (!Number.isSafeInteger(page) || page < 1 || page > pages)
    return { text: `Choose a page from 1 to ${pages}.`, mentions: [] };
  const mentions = members
    .slice((page - 1) * 60, page * 60)
    .map((member) => member.id);
  return {
    text: panel(
      heading,
      message.slice(0, 1000),
      mentions.map((id) => `▸ ${tag(id)}`),
      pages > 1 && `_Page ${page}/${pages}_`,
    ),
    mentions,
  };
}

const toggles = {
  cards: "cardSpawns",
  wild: "pokemonSpawns",
  events: "welcome",
  antilink: "antilink",
  antidel: "antidel",
  antistatus: "antistatus",
  chatbot: "chatbotgc",
};

// The same switches as a person sees them.
const FEATURES = {
  cards: ["🎴", "Card drops"],
  wild: ["🐾", "Wild Pokémon"],
  events: ["👋", "Welcome and goodbye messages"],
  chatbot: ["💬", "AI replies when Nayra is mentioned"],
  antilink: ["🔗", "Block links from members"],
  antidel: ["🗑️", "Bring back deleted messages"],
  antistatus: ["📵", "Delete group status mentions"],
};
const SWITCHES = {
  antilink: [
    "🔗",
    "ANTI-LINK",
    "Group admins, Nayra's mods and this group's own invite link are never affected.",
  ],
  antistatus: [
    "📵",
    "ANTI-STATUS",
    "Status posts that mention this group are deleted.",
  ],
  welcome: [
    "👋",
    "WELCOME MESSAGES",
    "Nayra greets new members and says goodbye to those who leave.",
  ],
  chatbotgc: [
    "💬",
    "GROUP CHATBOT",
    "Nayra answers when someone mentions them or replies to them.",
  ],
  antidel: [
    "🗑️",
    "ANTI-DELETE",
    "Text and captions deleted within two minutes are posted again.",
  ],
};
// What anti-link can do when a member sends a link.
const LINK_ACTIONS = {
  delete: "delete the message",
  kick: "remove the member",
  both: "delete the message and remove the member",
};
const state = (on) => (on ? "🟢 on" : "⚪ off");

const chatbotOn =
  "💬 Group chatbot is on. Mention me or reply to one of my messages to chat. Only those messages go to the AI, and no chat history is kept.";

import { botNameOf, replaceBotName } from "../../src/core/bot-name.js";
export default {
  name: "group",
  groupOnly: true,
  commands: [
    {
      name: "groupschedule",
      requires: ["@groupSchedules"],
      aliases: ["drops"],
      description:
        "Schedule card drops, Pokémon sightings or anime news in this group",
    },
    {
      name: "groupcleanup",
      aliases: ["purge"],
      description:
        "Review and confirm removal of up to 10 selected non-admin members",
    },
    {
      name: "casinotime",
      description:
        "Configure when new casino wagers can begin in this group, in UTC",
    },
    {
      name: "enable",
      description: "Enable a group feature such as cards, wild or events",
    },
    {
      name: "disable",
      description: "Disable a group feature such as cards, wild or events",
    },
    {
      name: "groupfeatures",
      description: "List group feature switches and their current state",
    },
    {
      name: "antistatus",
      description: "Moderate group status mentions: antistatus on|off",
    },
    {
      name: "allow",
      moderatorOnly: true,
      description:
        "Set whether this group can spawn Pokémon or collectible cards",
    },
    {
      name: "resetspawns",
      aliases: ["spawnreset"],
      moderatorOnly: true,
      description: "Restore the spawn defaults in this group",
    },
    {
      name: "admins",
      aliases: ["admin"],
      description: "List or mention group admins",
    },
    {
      name: "groupinfo",
      aliases: ["gcinfo"],
      description: "Show group details",
    },
    { name: "setgcname", description: "Change the group name" },
    {
      name: "setgcdesc",
      aliases: ["setdesc"],
      description: "Change the group description",
    },
    {
      name: "setppgc",
      aliases: ["setgcpp"],
      description: "Use a sent or replied image as the group picture",
    },
    {
      name: "delete",
      aliases: ["del"],
      description: "Delete a replied group message",
    },
    { name: "promote", description: "Promote a group member" },
    { name: "demote", description: "Demote a group admin" },
    { name: "remove", aliases: ["kick"], description: "Remove a group member" },
    { name: "add", description: "Add a contact by international phone number" },
    {
      name: "gclink",
      aliases: ["grouplink", "invite", "linkgc"],
      description: "Get the group invite link",
    },
    { name: "revoke", description: "Replace the group invite link" },
    {
      name: "joinrequests",
      aliases: ["requests"],
      description: "List pending group join requests: joinrequests [page]",
    },
    {
      name: "joinapprove",
      aliases: ["approvejoin"],
      description:
        "Approve a pending applicant: joinapprove <number|JID> or mention",
    },
    {
      name: "joinreject",
      aliases: ["rejectjoin"],
      description:
        "Reject a pending applicant: joinreject <number|JID> or mention",
    },
    {
      name: "joinapproval",
      description:
        "Require admin approval for group joins: joinapproval on|off",
    },
    {
      name: "group",
      aliases: ["gc"],
      description: "Open or close group messages",
    },
    { name: "open", description: "Allow all members to send messages" },
    { name: "close", description: "Allow only admins to send messages" },
    { name: "tagall", description: "Mention members: [page] [message]" },
    {
      name: "hidetag",
      aliases: ["htag"],
      description: "Mention everyone with a message",
    },
    {
      name: "leave",
      description: "Ask Nayra to leave this group",
      moderatorOnly: true,
    },
    {
      name: "antilink",
      description:
        "Block links from non-admins: antilink on/off, or antilink set <kick|delete|both>",
    },
    {
      name: "welcome",
      description: "Welcome/goodbye messages: on/off",
    },
    {
      name: "chatbotgc",
      aliases: ["gcchatbot", "chatbot"],
      description: "Group AI replies to mentions and replies: on/off/status",
    },
    {
      name: "antidel",
      aliases: ["antidelete"],
      description: "Restore recent deleted text: on/off",
    },
  ],
  async run({
    command,
    args,
    text,
    rawText = text,
    prefix,
    botName,
    group,
    quoted,
    reply,
    mentions,
    groupSchedule,
    photo,
    show,
  }) {
    // Every reply has a picture: the given photo, or else a matching clip.
    const controls = (
      text,
      buttons,
      { mentions = [], fallbackText, image, scene = "group" } = {},
    ) =>
      show
        ? show(scene, text, {
            buttons,
            mentions,
            image,
            ...(fallbackText === undefined ? {} : { fallbackText }),
          })
        : reply(fallbackText ? `${text}\n\n${fallbackText}` : text, {
            mentions,
          });
    // A member's photo, or this group's when they have none Nayra can see.
    const pictured = async (text, { person, mentions = [], scene } = {}) =>
      controls(text, [], {
        mentions,
        scene,
        image: (person && (await photo?.(person))) || (await photo?.()),
      });
    switch (command) {
      case "groupcleanup": {
        const result = await group.cleanup(
          args[0] === "confirm" ? args[1] : undefined,
        );
        return result.preview
          ? reply(
              "Review removal of " +
                result.ids.map((id) => "@" + id.split("@")[0]).join(", ") +
                "\nGroup creator, confirm within one minute with " +
                prefix +
                "groupcleanup confirm " +
                result.code +
                ".",
              { mentions: result.ids },
            )
          : reply(
              "WhatsApp removed " +
                result.removed +
                " of " +
                result.requested +
                " selected members.",
            );
      }
      case "casinotime": {
        if (!args.length) {
          const { casinoHours } = await group.settings();
          return controls(
            panel("🎰 *CASINO HOURS*", [
              row(
                "🕐",
                "Open",
                casinoHours
                  ? `${casinoHours.start}:00 to ${casinoHours.end}:00 UTC`
                  : "all day",
              ),
              `💡 \`${prefix}casinotime <start hour> <end hour>\` · \`${prefix}casinotime off\``,
            ]),
            [],
            { scene: "casino" },
          );
        }
        if (args[0] === "off" && args.length === 1) {
          await group.setCasinoHours(null);
          return reply("Casino hours removed.");
        }
        const [start, end] = args.map(Number);
        if (
          args.length !== 2 ||
          !args.every((value) => /^(?:[01]?\d|2[0-3])$/.test(value)) ||
          start === end
        )
          return reply(
            "Use " +
              prefix +
              "casinotime <start hour> <end hour> UTC, or casinotime off.",
          );
        await group.setCasinoHours({ start, end });
        return reply(
          "Casino hours saved · " + start + ":00–" + end + ":00 UTC.",
        );
      }
      case "groupschedule": {
        const [kind, mode = "on", raw] = args;
        if (!kind) return reply(await groupSchedule());
        const minutes =
          raw === undefined ? scheduleDefaults[kind] : Number(raw);
        if (
          !Object.hasOwn(scheduleDefaults, kind) ||
          !["on", "off"].includes(mode) ||
          !Number.isInteger(minutes) ||
          minutes < (kind === "news" ? 360 : 30) ||
          minutes > 10080 ||
          args.length > 3
        )
          return reply(
            "Use " +
              prefix +
              "groupschedule <cards|pokemon|news> on [minutes] or off. Minimum 30 minutes for drops and 360 for news.",
          );
        return reply(await groupSchedule(kind, mode, minutes));
      }
      case "enable":
      case "disable":
      case "groupfeatures": {
        const option = args[0]?.toLowerCase();
        if (!option || command === "groupfeatures") {
          const settings = await group.settings();
          const lines = (on) =>
            Object.entries(FEATURES)
              .filter(([name]) => Boolean(settings[toggles[name]]) === on)
              .map(
                ([name, [icon, label]]) =>
                  `${icon} *${name}* · ${replaceBotName(label, botName)}`,
              );
          const [on, off] = [lines(true), lines(false)];
          return controls(
            panel(
              "🏮 *GROUP FEATURES*",
              on.length && ["🟢 *On*", ...on],
              off.length && ["⚪ *Off*", ...off],
              `💡 \`${prefix}enable <name>\` · \`${prefix}disable <name>\``,
            ),
            [],
            { scene: "shield" },
          );
        }
        if (option === "news" && args.length === 1) {
          return reply(
            await groupSchedule(
              "news",
              command === "enable" ? "on" : "off",
              scheduleDefaults.news,
            ),
          );
        }
        if (!Object.hasOwn(toggles, option) || args.length !== 1)
          return reply("Choose a feature from " + prefix + "groupfeatures.");
        const key = toggles[option];
        const enabled = command === "enable";
        if (key.endsWith("Spawns")) await group.setSpawns([key], enabled);
        else await group.setFeature(key, enabled);
        if (enabled && key === "chatbotgc") return reply(chatbotOn);
        return reply(option + (enabled ? " enabled." : " disabled."));
      }
      case "allow": {
        const type = args[0];
        const mode = args[1] ?? "on";
        const flags = ["pokemonSpawns", "cardSpawns"].filter(
          (flag) =>
            type === "--both" || `--${flag.replace("Spawns", "")}` === type,
        );
        if (!flags.length || !["on", "off"].includes(mode) || args.length > 2) {
          const current = await group.settings();
          return reply(
            `Use ${prefix}allow --pokemon|--card|--both on|off.\nPokémon spawns · ${current.pokemonSpawns ? "on" : "off"}\nCard spawns · ${current.cardSpawns ? "on" : "off"}`,
          );
        }
        await group.setSpawns(flags, mode === "on");
        return reply(`Selected spawns are ${mode} in this group.`);
      }
      case "resetspawns":
        if (args.length !== 1 || args[0] !== "confirm")
          return reply(
            `Use ${prefix}resetspawns confirm to restore spawn defaults in this group.`,
          );
        await group.setSpawns(["pokemonSpawns", "cardSpawns"], true);
        return reply("Pokémon and card spawns are enabled in this group.");
      case "joinrequests": {
        const rows = await group.joinRequests();
        if (args[0] === "show" && args.length === 2) {
          const row = rows.find((request) => request.jid === args[1]);
          if (!row) return reply("That join request is no longer pending.");
          const request =
            row.requestedAt === null
              ? row.jid
              : `${row.jid} ${row.requestedAt}`;
          return controls(
            `🚪 *JOIN REQUEST*\n\n👤 *Applicant:* ${tag(row.jid)}`,
            [
              { text: "Approve", command: `joinapprove ${request}` },
              { text: "Reject", command: `joinreject ${request}` },
              { text: "Pending requests", command: "joinrequests" },
            ],
            {
              mentions: [row.jid],
              image: await photo?.(row.jid),
              // These need the applicant's raw ID, so they are only typed out
              // when WhatsApp can't show the buttons.
              fallbackText: [
                `Approve: ${prefix}joinapprove ${request}`,
                `Reject: ${prefix}joinreject ${request}`,
                `Pending requests: ${prefix}joinrequests`,
              ].join("\n"),
            },
          );
        }
        const size = 8;
        const pages = Math.max(1, Math.ceil(rows.length / size));
        const page = args[0] === undefined ? 1 : Number(args[0]);
        if (
          args.length > 1 ||
          !Number.isSafeInteger(page) ||
          page < 1 ||
          page > pages
        )
          return reply(`Choose a page from 1 to ${pages}.`);
        if (!rows.length)
          return controls(
            "🚪 *JOIN REQUESTS*\n\nNobody is waiting to join right now.",
            [{ text: "Join approval", command: "joinapproval" }],
          );
        // Buttons can't hold tags, so the message numbers the tagged applicants
        // and each row uses the same number.
        const start = (page - 1) * size;
        const applicants = rows.slice(start, start + size);
        const people = applicants.map((row) => row.jid);
        const choices = applicants.map((row, i) => ({
          text: `Applicant ${start + i + 1}`,
          command: `joinrequests show ${row.jid}`,
        }));
        const text = `🚪 *JOIN REQUESTS · ${rows.length}*\n_${pages > 1 ? `Page ${page}/${pages} · ` : ""}Choose an applicant to review._\n\n${people.map((id, i) => `${start + i + 1}. ${tag(id)}`).join("\n")}`;
        const buttons = [
          ...(page > 1
            ? [{ text: "Previous", command: `joinrequests ${page - 1}` }]
            : []),
          ...(page < pages
            ? [{ text: "Next", command: `joinrequests ${page + 1}` }]
            : []),
        ];
        return show
          ? show("group", text, {
              mentions: people,
              listTitle: "Choose applicant",
              compactList: true,
              sections: [{ title: "Pending applicants", rows: choices }],
              buttons,
            })
          : reply(
              `${text}\n\n${choices.map(({ text, command }) => `${text} · ${prefix}${command}`).join("\n")}`,
              { mentions: people },
            );
      }
      case "joinapprove":
      case "joinreject": {
        if (
          args.length > 2 ||
          (args[1] !== undefined && !/^\d+$/.test(args[1]))
        )
          return reply(
            `Use ${prefix}joinrequests to review a pending applicant.`,
          );
        const selected =
          mentions?.[0] ??
          (/^\+?[1-9]\d{6,14}$/.test(args[0] ?? "")
            ? `${args[0].replace(/^\+/, "")}@s.whatsapp.net`
            : args[0]);
        const id = await group.joinRequest(
          command === "joinapprove" ? "approve" : "reject",
          selected,
          args[1],
        );
        return reply(
          `${command === "joinapprove" ? "Approved" : "Rejected"} join request from ${tag(id)}.`,
          { mentions: [id] },
        );
      }
      case "joinapproval":
        if (!args.length) {
          const data = await group.requireAdmin();
          return controls(
            panel("🚪 *JOIN APPROVAL*", [
              row("🚦", "Now", state(data.joinApprovalMode)),
              "_When it's on, an admin has to accept each new member._",
            ]),
            [
              data.joinApprovalMode
                ? { text: "Turn off", command: "joinapproval off" }
                : { text: "Turn on", command: "joinapproval on" },
              { text: "Pending requests", command: "joinrequests" },
            ],
            { scene: "shield" },
          );
        }
        if (args.length !== 1 || !/^(on|off)$/i.test(args[0]))
          return reply(`Use ${prefix}joinapproval on|off`);
        await group.joinApproval(args[0].toLowerCase() === "on");
        return reply(`Group join approval: ${args[0].toLowerCase()}.`);
      case "groupinfo": {
        const data = await group.info();
        const admins = data.participants.filter(
          (member) => member.admin === "admin" || member.admin === "superadmin",
        );
        const creator = userJid(data.owner);
        return controls(
          panel(
            `🏮 *${data.subject}*`,
            [
              row("👥", "Members", data.participants.length),
              row("🛡️", "Admins", admins.length),
              creator && row("👑", "Creator", tag(creator)),
              row(
                "💬",
                "Who can write",
                data.announce ? "admins only" : "everyone",
              ),
              data.creation &&
                row(
                  "📅",
                  "Created",
                  new Date(data.creation * 1000).toLocaleDateString("en-GB", {
                    day: "numeric",
                    month: "long",
                    year: "numeric",
                    timeZone: "UTC",
                  }),
                ),
              row("🆔", "Group ID", data.id),
            ],
            data.desc && ["📝 *Description*", data.desc.slice(0, 2300)],
          ),
          [
            { text: "Group admins", command: "admins" },
            { text: "Group commands", command: "menu category group" },
          ],
          { mentions: creator ? [creator] : [], image: await photo?.() },
        );
      }
      case "admins": {
        const data = await group.info();
        const page = memberPage(
          data.participants.filter(
            (member) =>
              member.admin === "admin" || member.admin === "superadmin",
          ),
          /^\d+$/.test(args[0] ?? "") ? args[0] : undefined,
          "🛡️ *GROUP ADMINS*",
          /^\d+$/.test(args[0] ?? "")
            ? args.slice(1).join(" ")
            : text || quoted?.text,
        );
        return page.mentions.length
          ? pictured(page.text, { mentions: page.mentions })
          : reply(page.text);
      }
      case "tagall":
      case "hidetag": {
        const data = await group.requireAdmin(false);
        if (command === "hidetag")
          return reply(
            (rawText || quoted?.text || "Attention everyone.").slice(0, 4000),
            { mentions: data.participants.map((member) => member.id) },
          );
        const numbered = /^\d+$/.test(args[0] ?? "");
        const page = memberPage(
          data.participants,
          numbered ? args[0] : undefined,
          "📢 *ATTENTION EVERYONE*",
          numbered ? afterWords(rawText, 1) : rawText || quoted?.text,
        );
        return page.mentions.length
          ? pictured(page.text, { mentions: page.mentions })
          : reply(page.text);
      }
      case "antilink":
      case "antistatus":
      case "welcome":
      case "chatbotgc":
      case "antidel": {
        await group.requireAdmin(command === "antilink");
        if (command === "antilink" && (!args[0] || /^set$/i.test(args[0]))) {
          const { antilink: on, antilinkAction } = await group.settings();
          const chosen = args[1]?.toLowerCase();
          if (
            args[0] &&
            (args.length !== 2 || !Object.hasOwn(LINK_ACTIONS, chosen))
          )
            return reply(
              `Choose what happens when a member sends a link:\n\n${Object.entries(
                LINK_ACTIONS,
              )
                .map(
                  ([name, does]) =>
                    `\`${prefix}antilink set ${name}\`\n     ${does}`,
                )
                .join("\n\n")}`,
            );
          if (chosen) await group.setAntilinkAction(chosen);
          const now = chosen ?? antilinkAction;
          const others = Object.keys(LINK_ACTIONS).filter(
            (name) => name !== now,
          );
          return controls(
            panel(
              chosen ? "🔗 *ANTI-LINK UPDATED*" : "🔗 *ANTI-LINK*",
              row("🚦", "Now", state(on)),
              row("🔨", "When a member sends a link", LINK_ACTIONS[now]),
              !chosen && [
                "🛠️ *Change it*",
                ...others.map(
                  (name) =>
                    `\`${prefix}antilink set ${name}\` · ${LINK_ACTIONS[name]}`,
                ),
              ],
              chosen && !on
                ? "_Anti-link is still off. Turn it on to start blocking links._"
                : `_${replaceBotName(SWITCHES.antilink[2], botName)}_`,
            ),
            [
              on
                ? { text: "Turn off", command: "antilink off" }
                : { text: "Turn on", command: "antilink on" },
              ...(chosen
                ? [{ text: "All features", command: "groupfeatures" }]
                : others.map((name) => ({
                    text: {
                      delete: "Only delete",
                      kick: "Only kick",
                      both: "Delete and kick",
                    }[name],
                    command: `antilink set ${name}`,
                  }))),
            ],
            { scene: "shield" },
          );
        }
        if (
          !args[0] ||
          (command === "chatbotgc" &&
            args.length === 1 &&
            args[0].toLowerCase() === "status")
        ) {
          const on = Boolean((await group.settings())[command]);
          const [icon, title, about] = SWITCHES[command];
          return controls(
            panel(`${icon} *${title}*`, [
              row("🚦", "Now", state(on)),
              `_${replaceBotName(about, botName)}_`,
            ]),
            [
              on
                ? { text: "Turn off", command: `${command} off` }
                : { text: "Turn on", command: `${command} on` },
              { text: "All features", command: "groupfeatures" },
            ],
            { scene: command === "welcome" ? "group" : "shield" },
          );
        }
        if (args.length !== 1 || !/^(on|off)$/i.test(args[0]))
          return reply(
            `Use ${prefix}${command} on|off${command === "antilink" ? `, or ${prefix}antilink set <kick|delete|both>` : ""}`,
          );
        const enabled = args[0].toLowerCase() === "on";
        await group.setFeature(command, enabled);
        if (enabled && command === "antilink")
          return reply(
            `antilink: on. When a member sends a link, ${botNameOf(botName)} will ${LINK_ACTIONS[(await group.settings()).antilinkAction]}.`,
          );
        if (enabled && command === "chatbotgc") return reply(chatbotOn);
        return reply(
          `${command}: ${enabled ? "on" : "off"}.${enabled && command === "antidel" ? " Recent text and captions are kept in memory for two minutes; media and disappearing/view-once messages are excluded." : ""}`,
        );
      }
      case "delete":
        return group.deleteQuoted();
      case "promote":
      case "demote":
      case "remove": {
        const id = await group.participants(command);
        if (command === "remove")
          return reply(`Removed ${tag(id)}.`, { mentions: [id] });
        return pictured(
          command === "promote"
            ? `👑 Promoted ${tag(id)} to group admin.`
            : `🔻 Demoted ${tag(id)}. They're no longer a group admin.`,
          { person: id, mentions: [id] },
        );
      }
      case "setgcname": {
        const { subject } = await group.requireAdmin();
        await group.subject(text);
        return pictured(
          panel("✏️ *GROUP NAME UPDATED*", [
            row("⬅️", "Before", subject),
            row("➡️", "Now", text),
          ]),
        );
      }
      case "setgcdesc":
        await group.description(rawText || quoted?.text || "");
        return pictured("📝 Group description updated.");
      case "setppgc": {
        const image = await group.picture();
        return controls("🖼️ Group picture updated.", [], { image });
      }
      case "add": {
        const id = await group.addParticipant();
        return pictured(`👋 Added ${tag(id)}.`, {
          person: id,
          mentions: [id],
        });
      }
      case "open":
      case "close":
        if (args.length)
          return reply(`Use ${prefix}${command} without arguments.`);
        await group.announcement(command === "close");
        return pictured(
          command === "close"
            ? "🔒 Only admins can send messages now."
            : "🔓 Everyone can send messages now.",
        );
      case "group":
        if (!args.length) {
          const data = await group.requireAdmin();
          return controls(
            panel("💬 *GROUP MESSAGES*", [
              row(
                "🚦",
                "Who can write",
                data.announce ? "admins only" : "everyone",
              ),
            ]),
            [
              data.announce
                ? { text: "Open group", command: "group open" }
                : { text: "Close group", command: "group close" },
            ],
            { image: await photo?.() },
          );
        }
        if (args.length !== 1 || !/^(open|close)$/i.test(args[0]))
          return reply(`Use ${prefix}group open|close`);
        await group.announcement(args[0].toLowerCase() === "close");
        return pictured(
          args[0].toLowerCase() === "close"
            ? "🔒 Group messages closed to members."
            : "🔓 Group messages opened to everyone.",
        );
      case "gclink":
      case "revoke": {
        const url = await group.invite(command === "revoke");
        return controls(
          `🔗 *${command === "revoke" ? "NEW GROUP INVITE" : "GROUP INVITE"}*\n\n${url}${command === "revoke" ? "\n\n_The old link no longer works._" : ""}`,
          [
            { text: "Open invite", url },
            { text: "Copy invite", copy: url },
          ],
          { image: await photo?.() },
        );
      }
      case "leave":
        await reply("Leaving this group as requested.");
        return group.leave();
    }
  },
};
