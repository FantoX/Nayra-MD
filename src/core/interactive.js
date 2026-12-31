import { createHmac, createHash, timingSafeEqual } from "node:crypto";
import {
  generateWAMessageFromContent,
  prepareWAMessageMedia,
  normalizeMessageContent,
} from "@whiskeysockets/baileys";
import { tag, userIds } from "./jid.js";
import { CommandError } from "./moderation.js";
import { withVideoThumbnail } from "./ffmpeg.js";
import { botNameOf } from "./bot-name.js";

const actorTag = (id) =>
  createHash("sha256").update(id).digest("hex").slice(0, 16);
const check = (value, max, name) => {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > max ||
    /[\p{Cc}\p{Bidi_Control}]/u.test(value)
  )
    throw new CommandError(`Invalid interactive ${name}.`);
  return value;
};
// A button code made by Interactions.token().
const TOKEN = /ny1\.[A-Za-z0-9_-]{1,228}\.[A-Za-z0-9_-]{22}(?![A-Za-z0-9_-])/;
const RESPONSES = [
  "interactiveResponseMessage",
  "buttonsResponseMessage",
  "listResponseMessage",
  "templateButtonReplyMessage",
];
// The tap on a button or list row in this message, or null.
export function buttonReply(message) {
  const m = normalizeMessageContent(message);
  const type = RESPONSES.find((name) => m?.[name]);
  return type ? { ...m[type], kind: type } : null;
}
// Some WhatsApp versions send a pick as plain text that quotes the menu. Finds
// the button or row with exactly that label in the quoted menu.
export function quotedChoice(message) {
  const reply = normalizeMessageContent(message)?.extendedTextMessage;
  const label = reply?.text?.trim();
  const menu = normalizeMessageContent(reply?.contextInfo?.quotedMessage)
    ?.interactiveMessage?.nativeFlowMessage;
  if (!label || label.length > 40 || !menu?.buttons?.length) return null;
  for (const button of menu.buttons.slice(0, 10)) {
    try {
      const params = JSON.parse(button.buttonParamsJson);
      const choices = [
        { title: params.display_text, id: params.id },
        ...(params.sections ?? []).flatMap((section) => section.rows ?? []),
      ];
      const picked = choices.find(
        (row) => row.title === label && TOKEN.test(row.id ?? ""),
      );
      if (picked) return picked.id;
    } catch {}
  }
  return null;
}
export function responseId(message) {
  const m = normalizeMessageContent(message);
  const native = m?.interactiveResponseMessage?.nativeFlowResponseMessage;
  if (native) {
    if (
      typeof native.paramsJson !== "string" ||
      native.paramsJson.length > 16_384
    )
      return null;
    // WhatsApp versions name and nest list picks differently, so look for the
    // signed button code itself. Its signature is checked before it is used.
    const code = TOKEN.exec(native.paramsJson)?.[0];
    if (code && code.length <= 256) return code;
    if (!["quick_reply", "single_select"].includes(native.name)) return null;
    try {
      const p = JSON.parse(native.paramsJson);
      return typeof p?.id === "string" && p.id.length <= 256 ? p.id : null;
    } catch {
      return null;
    }
  }
  const id =
    m?.buttonsResponseMessage?.selectedButtonId ??
    m?.listResponseMessage?.singleSelectReply?.selectedRowId ??
    m?.templateButtonReplyMessage?.selectedId;
  return typeof id === "string" && id.length <= 256 ? id : null;
}
export class Interactions {
  constructor(config, now = Date.now) {
    this.config = config;
    this.now = now;
    this.uploads = new WeakMap();
  }
  // WhatsApp keeps uploaded media for days, so a picture Nayra holds in memory,
  // such as its banner, is uploaded once an hour and not for every reply.
  async upload(data, prepare) {
    const saved = this.uploads.get(data);
    if (saved && this.now() - saved.at < 3_600_000) return saved.media;
    const media = await prepare();
    this.uploads.set(data, { media, at: this.now() });
    return media;
  }
  signature(body, chat) {
    return createHmac("sha256", Buffer.from(this.config.authKey, "hex"))
      .update(`nayra.buttons.v1:${this.config.sessionId}:${chat}:${body}`)
      .digest()
      .subarray(0, 16);
  }
  // `source` names a remembered message (one with media) that the tapped
  // command should run against, for example a mistyped sticker caption.
  token(command, chat, { user, guard, onlyActor = false, source } = {}) {
    check(command, 96, "command");
    if (!/^[a-z][a-z0-9-]{0,31}(?: [^\r\n]+)?$/.test(command))
      throw new CommandError(
        'Button commands omit the prefix, such as "menu" or "party 1".',
      );
    const p = { c: command, e: Math.floor(this.now() / 1000) + 900 };
    if (user) {
      if (!userIds(user).includes(user))
        throw new CommandError("Invalid button recipient.");
      p.u = actorTag(user);
    }
    if (onlyActor) {
      if (!p.u) throw new CommandError("Cannot identify the button recipient.");
      p.s = true;
    }
    if (guard !== undefined) {
      if (!Array.isArray(guard) || JSON.stringify(guard).length > 90)
        throw new CommandError("Invalid button state guard.");
      p.g = guard;
    }
    if (source !== undefined) {
      if (typeof source !== "string" || !/^[a-z0-9]{1,16}$/.test(source))
        throw new CommandError("Invalid button source.");
      p.m = source;
    }
    const body = Buffer.from(JSON.stringify(p)).toString("base64url");
    const id = `ny1.${body}.${this.signature(body, chat).toString("base64url")}`;
    if (id.length > 256)
      throw new CommandError(
        "Button action is too long. Use a shorter command.",
      );
    return id;
  }
  decode(id, chat) {
    if (typeof id !== "string" || id.length > 256) return null;
    const [version, body, mac, ...extra] = id.split(".");
    if (
      version !== "ny1" ||
      extra.length ||
      !body ||
      !/^[A-Za-z0-9_-]+$/.test(body) ||
      !mac
    )
      return null;
    const expected = this.signature(body, chat),
      given = Buffer.from(mac, "base64url");
    if (given.length !== expected.length || !timingSafeEqual(given, expected))
      return null;
    try {
      const p = JSON.parse(Buffer.from(body, "base64url"));
      if (typeof p.c !== "string" || !Number.isSafeInteger(p.e)) return null;
      return {
        command: p.c,
        user: p.u,
        onlyActor: p.s === true,
        guard: p.g,
        source: typeof p.m === "string" ? p.m : undefined,
        expired: p.e <= Math.floor(this.now() / 1000),
      };
    } catch {
      return null;
    }
  }
  allowed(interaction, ids) {
    return (
      !interaction.user || ids.some((id) => actorTag(id) === interaction.user)
    );
  }
  canUse(interaction, ids, isGroup) {
    return (
      !interaction ||
      (isGroup && !interaction.onlyActor) ||
      this.allowed(interaction, ids)
    );
  }
  async send(
    socket,
    chat,
    payload,
    {
      users = [],
      beforeSend,
      assertActive,
      quoted,
      logger,
      signal,
      isHelpMenu = false,
      // Looks up the names of tagged people: a Map from ID to name.
      namesOf,
    } = {},
  ) {
    const {
      text,
      fallbackText,
      buttons = [],
      sections = [],
      listTitle,
      carousel = [],
      quickChoices = false,
      image,
      video,
      public: shared = false,
      guard,
      compactList = false,
    } = payload;
    const limit = isHelpMenu ? 16_384 : 4000;
    if (typeof text !== "string" || !text.length || text.length > limit)
      throw new CommandError(
        `Interactive text must contain 1–${limit} characters.`,
      );
    if (
      !Array.isArray(buttons) ||
      !Array.isArray(sections) ||
      sections.length > 3 ||
      buttons.length > (quickChoices ? 10 : 3)
    )
      throw new CommandError("Use at most three buttons.");
    for (const media of [image, video])
      if (media !== undefined && (!Buffer.isBuffer(media) || !media.length))
        throw new CommandError("Interactive media must be non-empty buffers.");
    if (image && video)
      throw new CommandError("Choose one interactive image or video.");
    if (typeof shared !== "boolean")
      throw new CommandError("Interactive public must be a boolean.");
    if (
      payload.mentions &&
      (!Array.isArray(payload.mentions) || payload.mentions.length > 1024)
    )
      throw new CommandError("Mention limit exceeded.");
    const mentions = userIds(...(payload.mentions ?? []));
    if (mentions.length > 1024)
      throw new CommandError("Mention limit exceeded.");
    const fallback = [];
    const defaultUser = shared
      ? undefined
      : (users.find((id) => id.endsWith("@s.whatsapp.net")) ?? users[0]);
    const actionLabel = (item) => {
      if (
        !item ||
        typeof item !== "object" ||
        (item.public !== undefined && typeof item.public !== "boolean")
      )
        throw new CommandError("Invalid interactive action.");
      const title = check(item.text, 40, "label");
      check(item.command, 96, "command");
      if (!/^[a-z][a-z0-9-]{0,31}(?: [^\r\n]+)?$/.test(item.command))
        throw new CommandError(
          'Button commands omit the prefix, such as "menu" or "party 1".',
        );
      return title;
    };
    const action = (item) => {
      const title = actionLabel(item);
      const id = this.token(item.command, chat, {
        user:
          (chat.endsWith("@g.us") && !item.onlyActor) || item.public
            ? undefined
            : (item.user ?? defaultUser),
        guard: Object.hasOwn(item, "guard") ? item.guard : guard,
        onlyActor: item.onlyActor,
        source: item.source,
      });
      fallback.push(`${title}: ${this.config.prefix}${item.command}`);
      return {
        title,
        id,
        ...(item.description
          ? { description: check(item.description, 72, "description") }
          : {}),
      };
    };
    let rowCount = 0;
    for (const section of sections) {
      if (
        !Array.isArray(section?.rows) ||
        !section.rows.length ||
        (rowCount += section.rows.length) > 10
      )
        throw new CommandError("A selection list needs 1–10 rows.");
    }
    const lists = sections.map(
      (section) =>
        `*${check(section.title, 40, "section")}*\n${section.rows.map((item, i) => `${i + 1}. ${actionLabel(item)} — ${this.config.prefix}${item.command}${item.description ? `\n   ${check(item.description, 72, "description")}` : ""}`).join("\n")}`,
    );
    // What each link or copy button holds, for the ones a message can't carry.
    const typed = new Map();
    const native = buttons.map((button) => {
      if (
        !button ||
        ["command", "url", "copy"].filter((k) => Object.hasOwn(button, k))
          .length !== 1
      )
        throw new CommandError(
          "Each button needs exactly one command, URL or copy value.",
        );
      if (button.command) {
        const { title, id } = action(button);
        return {
          name: "quick_reply",
          buttonParamsJson: JSON.stringify({ display_text: title, id }),
        };
      }
      const title = check(button.text, 40, "label");
      const keep = (result, value) => {
        typed.set(result, { line: fallback.at(-1), value });
        return result;
      };
      if (button.url) {
        let url;
        try {
          url = new URL(check(button.url, 2048, "URL"));
        } catch {
          throw new CommandError("Use an HTTPS button URL.");
        }
        if (url.protocol !== "https:" || url.username || url.password)
          throw new CommandError(
            "Use an HTTPS button URL without credentials.",
          );
        fallback.push(`${title}: ${url.href}`);
        return keep(
          {
            name: "cta_url",
            buttonParamsJson: JSON.stringify({
              display_text: title,
              url: url.href,
              merchant_url: url.href,
            }),
          },
          url.href,
        );
      }
      const code = check(button.copy, 1024, "copy value");
      fallback.push(`${title}: ${code}`);
      return keep(
        {
          name: "cta_copy",
          buttonParamsJson: JSON.stringify({
            display_text: title,
            copy_code: code,
          }),
        },
        code,
      );
    });
    if (!native.length && !lists.length)
      throw new CommandError("Provide buttons or text choices.");
    const body = [text, ...lists].join("\n\n");
    // Beside its buttons a list only needs what neither the labels nor the
    // text say: what each row is for, and which page this is.
    const said = text.replace(/\*/g, "");
    const described = sections
      .map((section) =>
        [
          ...(compactList
            ? []
            : section.rows
                .filter((item) => item.description && !said.includes(item.text))
                .map((item) => `▸ *${item.text}*\n     ${item.description}`)),
          ...(/\d\/(?!1$)\d+$/.test(section.title)
            ? [`_${section.title}_`]
            : []),
        ].join("\n"),
      )
      .filter(Boolean);
    const plain = [body, fallbackText ?? fallback.join("\n")]
      .filter(Boolean)
      .join("\n\n");
    if (plain.length > limit)
      throw new CommandError(
        "This interactive menu is too long. Split it into pages.",
      );
    const sendPlain = async () => {
      const deliver = async (content) => {
        assertActive();
        await beforeSend();
        return socket.sendMessage(
          chat,
          content,
          quoted ? { quoted } : undefined,
        );
      };
      if (image || video) {
        try {
          return await deliver(
            image
              ? { image, caption: plain, mentions }
              : await withVideoThumbnail(
                  { video, gifPlayback: true, caption: plain, mentions },
                  signal,
                ),
          );
        } catch (error) {
          assertActive();
          if (payload.requireImage || error.code === "OUTBOUND_LIMIT")
            throw error;
          // The words matter more than the picture.
          logger?.warn({ err: error }, "interactive_media_skipped");
        }
      }
      return deliver({ text: plain, mentions });
    };
    // Every WhatsApp app must be able to show what is sent. One wrong part
    // hides the whole message, not just its buttons:
    // - WhatsApp's list sheet (single_select) only shows on Android, so rows
    //   are sent as quick replies.
    // - WhatsApp Web refuses quick replies mixed with link or copy buttons.
    // - iPhone hides copy buttons in groups.
    // Whatever is left out is typed in the text.
    // https://baileys.wiki/messaging/interactive-messages
    const suited = (list) => {
      const replies = list.filter(({ name }) => name === "quick_reply");
      if (replies.length) return replies.slice(0, 10);
      return list
        .filter(({ name }) => name !== "cta_copy" || !chat.endsWith("@g.us"))
        .slice(0, 3);
    };
    // Sends one native-flow message, with the image or video as its header.
    const sendNative = async (list, bodyText) => {
      const buttons = suited(list);
      const missing = list
        .filter((button) => !buttons.includes(button))
        .map((button) => typed.get(button))
        .filter((left) => left && !bodyText.includes(left.value))
        .map((left) => left.line);
      if (missing.length) bodyText = [bodyText, ...missing].join("\n");
      // WhatsApp Web shows "@number" as it is in messages with buttons, so
      // people are written by name. They are still notified.
      if (mentions.some((id) => bodyText.includes(tag(id))))
        for (const [id, name] of (await namesOf?.(mentions)) ?? [])
          bodyText = bodyText.replace(
            new RegExp(`(?<!\\w)${tag(id)}(?!\\d)`, "g"),
            () => `@${name}`,
          );
      // Nor does it know `code` there.
      bodyText = bodyText.replace(/(?<!`)`([^`\n]+)`(?!`)/g, "$1");
      let header = {
        title: botNameOf(this.config),
        hasMediaAttachment: false,
      };
      if (image || video) {
        try {
          const media = await this.upload(image ?? video, async () => {
            const content = image
              ? { image }
              : await withVideoThumbnail({ video, gifPlayback: true }, signal);
            assertActive();
            return prepareWAMessageMedia(content, {
              upload: socket.waUploadToServer,
              logger,
              // Well inside a command's 15 seconds, so the words still go out.
              mediaUploadTimeoutMs: image ? 5000 : 8000,
            });
          });
          assertActive();
          header = {
            ...header,
            hasMediaAttachment: true,
            ...(image
              ? { imageMessage: media.imageMessage }
              : { videoMessage: media.videoMessage }),
          };
        } catch (error) {
          assertActive();
          if (payload.requireImage) throw error;
          // The words and buttons matter more than the picture.
          logger?.warn({ err: error }, "interactive_media_skipped");
        }
      }
      assertActive();
      const message = generateWAMessageFromContent(
        chat,
        {
          interactiveMessage: {
            header,
            body: { text: bodyText },
            footer: { text: `${botNameOf(this.config)} · Tap an option` },
            // Without a version, WhatsApp Web shows "This message couldn't
            // load" instead of the message.
            nativeFlowMessage: { buttons, messageVersion: 1 },
            contextInfo: { mentionedJid: mentions },
          },
        },
        { userJid: socket.user?.id, quoted },
      );
      const nodes = [
        {
          tag: "biz",
          attrs: {},
          content: [
            {
              tag: "interactive",
              attrs: { type: "native_flow", v: "1" },
              content: [
                { tag: "native_flow", attrs: { v: "9", name: "mixed" } },
              ],
            },
          ],
        },
      ];
      if (!chat.endsWith("@g.us"))
        nodes.push({ tag: "bot", attrs: { biz_bot: "1" } });
      await beforeSend();
      return await socket.relayMessage(chat, message.message, {
        messageId: message.key.id,
        additionalNodes: nodes,
      });
    };
    // Pictures to swipe through come first, each with its own button.
    if (carousel.length > 1) {
      try {
        const cards = carousel.slice(0, 4).map((card) => {
          const { id, title } = action(card);
          return {
            header: { title, image: card.image },
            body: card.description,
            buttons: [{ type: "quick_reply", id, text: "View details" }],
          };
        });
        assertActive();
        await beforeSend();
        await socket.sendMessage(
          chat,
          {
            interactive: {
              body: listTitle ?? "Choose an option",
              carousel: { cards },
            },
          },
          quoted ? { quoted } : undefined,
        );
      } catch (error) {
        assertActive();
        logger?.warn({ err: error }, "interactive_carousel_fallback");
      }
    }
    if (listTitle && sections.length) {
      check(listTitle, 20, "list label");
      const rows = sections.flatMap((section) =>
        section.rows.map((item) => {
          const { title, id } = action(item);
          return {
            name: "quick_reply",
            buttonParamsJson: JSON.stringify({ display_text: title, id }),
          };
        }),
      );
      const navigationFits = rowCount + native.length <= 10;
      let sentList;
      try {
        if (typeof socket.relayMessage !== "function")
          throw new Error("Native interactive messages are unavailable");
        sentList = await sendNative(
          navigationFits ? [...rows, ...native] : rows,
          [text, ...described].join("\n\n"),
        );
      } catch (error) {
        assertActive();
        logger?.warn({ err: error }, "interactive_list_fallback");
        return sendPlain();
      }
      if (!navigationFits && native.length) {
        try {
          await beforeSend();
          await socket.sendMessage(
            chat,
            {
              interactive: {
                body: "Page controls",
                nativeFlow: { buttons: native },
              },
            },
            quoted ? { quoted } : undefined,
          );
        } catch (error) {
          assertActive();
          logger?.warn({ err: error }, "interactive_navigation_fallback");
        }
      }
      return sentList;
    }
    assertActive();
    if (!suited(native).length || typeof socket.relayMessage !== "function")
      return sendPlain();
    try {
      // The buttons speak for themselves; typed commands are only for the
      // plain message sent when buttons can't be.
      return await sendNative(native, body);
    } catch (error) {
      assertActive();
      logger?.warn({ err: error }, "interactive_fallback");
      if (image && payload.requireImage) return sendPlain();
      await beforeSend();
      return socket.sendMessage(
        chat,
        { text: plain, mentions },
        quoted ? { quoted } : undefined,
      );
    }
  }
}
