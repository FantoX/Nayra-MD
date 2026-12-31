import { CommandError } from "../../src/core/moderation.js";
import { displayName } from "../../src/core/identity.js";

const templates = {
  kid: ["SMALL LEGEND", "#9062d7"],
  simp: ["FAN CLUB", "#d7507b"],
  thuglife: ["TOO COOL", "#223047"],
  triggered: ["TRIGGERED", "#ed6535"],
  memebanner: ["THE BIG MOMENT", "#b69655"],
};
const xml = (text) =>
  text.replace(
    /[<>&"']/g,
    (char) =>
      ({
        "<": "&lt;",
        ">": "&gt;",
        "&": "&amp;",
        '"': "&quot;",
        "'": "&apos;",
      })[char],
  );
const svg = (markup, width, height) =>
  Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
      width +
      '" height="' +
      height +
      '">' +
      markup +
      "</svg>",
  );

import { botNameOf } from "../../src/core/bot-name.js";
export default {
  name: "meme-cards",
  commands: [
    { name: "kid", description: "Frame an image as a Small Legend meme" },
    { name: "simp", description: "Frame an image as a Fan Club meme" },
    { name: "thuglife", description: "Frame an image as a Too Cool meme" },
    {
      name: "triggered",
      description: "Turn an image into an animated reaction sticker",
    },
    {
      name: "memebanner",
      description: "Create a dramatic title card from an image",
    },
    {
      name: "tweet",
      aliases: ["mockpost"],
      description: "Make a clearly labelled fictional social post image",
    },
  ],
  async run(ctx) {
    const {
      command,
      text,
      quoted,
      senderName,
      reply,
      sendFile,
      prefix,
      signal,
    } = ctx;
    if (command === "tweet") {
      const post = displayName(text || quoted?.text);
      if (!post)
        return reply("Use " + prefix + "tweet <text>, or reply to a message.");
      const lines = post.match(/.{1,32}(?:\s|$)|.{1,32}/gu)?.slice(0, 6) ?? [];
      const bot = botNameOf(ctx.botName);
      const author = xml(
        displayName(senderName).slice(0, 33) || `${bot} player`,
      );
      const height = 156 + lines.length * 31;
      const art = svg(
        '<rect width="660" height="' +
          height +
          '" fill="#101926"/><rect x="26" y="26" width="608" height="' +
          (height - 52) +
          '" rx="20" fill="#192637"/><text x="54" y="78" fill="#92c8ed" font-family="sans-serif" font-size="23">' +
          author +
          '</text><text x="54" y="112" fill="#b8c7d7" font-family="sans-serif" font-size="16">FICTIONAL POST · ' +
          xml(bot.toUpperCase()) +
          '</text><text x="54" y="146" fill="#f6f8fc" font-family="sans-serif" font-size="25">' +
          lines
            .map(
              (line, i) =>
                '<tspan x="54" dy="' +
                (i ? 31 : 0) +
                '">' +
                xml(line.trim()) +
                "</tspan>",
            )
            .join("") +
          "</text>",
        660,
        height,
      );
      const { default: sharp } = await import("sharp");
      return sendFile({
        type: "image",
        data: await sharp(art).jpeg().toBuffer(),
        mimetype: "image/jpeg",
      });
    }
    const source = await ctx.media();
    if (source?.kind !== "image")
      throw new CommandError(
        "Send or reply to an image with " + prefix + command + ".",
      );
    const { default: sharp } = await import("sharp");
    const posterSize = 384;
    const [title, color] = templates[command];
    const titleText = xml(displayName(text).slice(0, 20) || title);
    const base = await sharp(source.data, { limitInputPixels: 100_000_000 })
      .rotate()
      .resize(posterSize, posterSize, { fit: "cover" })
      .flatten({ background: "#141414" })
      .toBuffer();
    const frame = (background) =>
      sharp(base)
        .composite([
          {
            input: svg(
              '<rect y="302" width="384" height="82" fill="' +
                background +
                '"/><text x="192" y="352" text-anchor="middle" fill="#fff" font-family="sans-serif" font-size="26" font-weight="bold">' +
                titleText +
                "</text>",
              posterSize,
              posterSize,
            ),
          },
        ])
        .removeAlpha();
    signal.throwIfAborted();
    if (command === "triggered") {
      const frames = await Promise.all([
        frame(color).raw().toBuffer(),
        frame("#a32333").raw().toBuffer(),
      ]);
      const data = await sharp(Buffer.concat(frames), {
        raw: {
          width: posterSize,
          height: posterSize * frames.length,
          channels: 3,
          pageHeight: posterSize,
        },
      })
        .gif({ delay: [180, 180], loop: 0 })
        .toBuffer();
      const { default: convert } = await import("./file-convert.js");
      return convert.run({
        ...ctx,
        command: "sticker",
        args: [],
        text: "",
        rawText: "",
        media: async () => ({
          kind: "image",
          data,
          size: data.length,
          mimetype: "image/gif",
        }),
      });
    }
    return sendFile({
      type: "image",
      data: await frame(color).jpeg().toBuffer(),
      mimetype: "image/jpeg",
    });
  },
};
