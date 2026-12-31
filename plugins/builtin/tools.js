import { openAsBlob } from "node:fs";
import { downloadText } from "../../src/plugins/download.js";
import { httpBytes, twice } from "../../src/core/http.js";
import { runScript } from "../../src/core/script-runner.js";

export default {
  name: "tools",
  commands: [
    {
      name: "speedtest",
      moderatorOnly: true,
      description: "Measure the host’s download speed with a 1 MB probe",
    },
    {
      name: "upscale",
      aliases: ["hd", "upscalehd"],
      description: "Upscale an image locally up to 2× and 4096px",
    },
    {
      name: "gethtml",
      aliases: ["html"],
      description: "Download a public HTTPS page as HTML or text",
    },
    {
      name: "exec",
      aliases: ["run", "eval"],
      description: "Run JavaScript in an isolated Docker container (opt-in)",
      moderatorOnly: true,
    },
    {
      name: "emojimix",
      aliases: ["mixemoji"],
      description: "Combine two Emoji Kitchen emojis into a sticker",
    },
    {
      name: "tourl",
      requires: ["ENABLE_PUBLIC_FILE_UPLOAD=true"],
      description:
        "Publish your media as a public link when uploads are enabled",
    },
  ],
  async run(context) {
    const { command, text, prefix, media, sendFile, reply, signal, log } =
      context;
    try {
      if (command === "exec") return reply(await runScript(text, signal));
      if (command === "speedtest") {
        const start = performance.now();
        const data = await httpBytes(
          "https://speed.cloudflare.com/__down?bytes=1000000",
          { signal, max: 1_000_000 },
        );
        const elapsed = performance.now() - start;
        if (data.length !== 1_000_000 || elapsed <= 0)
          throw new Error("Incomplete network probe");
        const words = [
          "📶 *SPEED TEST*",
          "",
          `⬇️ *Download:* ${((data.length * 8) / (elapsed * 1000)).toFixed(2)} Mbps`,
          `⏱️ *Time:* ${(elapsed / 1000).toFixed(2)}s for 1 MB`,
          "",
          "_Measured from this bot's server to Cloudflare._",
        ].join("\n");
        return context.show ? context.show("tools", words) : reply(words);
      }
      if (command === "tourl") {
        if (process.env.ENABLE_PUBLIC_FILE_UPLOAD !== "true")
          return reply("Public file uploads are disabled on this bot.");
        if (text !== "upload")
          return reply(
            `Caption your own media with ${prefix}tourl upload, or reply to media you sent. Catbox will host it publicly without an automatic expiry.`,
          );
        if (context.quoted && context.quoted.sender !== context.sender)
          return reply("Only files you sent can be uploaded publicly.");
        const file = await media({ disk: true });
        if (!file?.size)
          return reply(
            "Send a file with the upload command or reply to one you sent.",
          );
        const name = (
          file.fileName ||
          `file.${{ image: "jpg", video: "mp4", audio: "mp3", sticker: "webp" }[file.kind] || "bin"}`
        )
          .replace(/[^\w.()-]/g, "-")
          .slice(0, 100);
        const form = new FormData();
        form.set("reqtype", "fileupload");
        form.set("fileToUpload", await openAsBlob(file.path), name);
        const result = (
          await httpBytes("https://catbox.moe/user/api.php", {
            signal,
            method: "POST",
            body: form,
            max: 1024,
          })
        )
          .toString("utf8")
          .trim();
        if (
          !/^https:\/\/files\.catbox\.moe\/[a-z0-9][a-z0-9_.-]{1,90}$/i.test(
            result,
          )
        )
          throw new Error("Invalid file upload response");
        return reply(`🔗 Public file link\n${result}`);
      }
      if (command === "gethtml") {
        const asText = text.startsWith("--txt ");
        const source = (asText ? text.slice(6) : text).trim();
        if (!source || source.length > 2000)
          return reply(`Use ${prefix}gethtml [--txt] <public HTTPS URL>`);
        const url = new URL(
          source.includes("://") ? source : `https://${source}`,
        );
        const html = await downloadText(url.href, {
          signal,
          maxBytes: Infinity,
        });
        return sendFile({
          type: "document",
          data: Buffer.from(html),
          mimetype: asText ? "text/plain" : "text/html",
          fileName: `page.${asText ? "txt" : "html"}`,
        });
      }
      if (command === "emojimix") {
        const segmenter = new Intl.Segmenter(undefined, {
          granularity: "grapheme",
        });
        // With a plus, a space or nothing between the two emoji.
        const pair = [...segmenter.segment(text.replace(/[\s+]+/g, ""))].map(
          (item) => item.segment,
        );
        if (
          pair.length !== 2 ||
          pair.some(
            (emoji) =>
              !/\p{Extended_Pictographic}/u.test(emoji) || emoji.length > 24,
          )
        )
          return reply(`Use ${prefix}emojimix 🦉+🤣`);
        const data = await twice(
          () =>
            httpBytes(
              `https://emojik.vercel.app/s/${encodeURIComponent(pair.join("_"))}?size=512`,
              { signal, timeout: 12_000 },
            ),
          signal,
        ).catch((error) => {
          if (error.status !== 404) throw error;
        });
        if (!data)
          return reply(
            `${pair.join(" and ")} don't have a mix. Try two others, for example ${prefix}emojimix 🦉🤣`,
          );
        if (
          !data
            .subarray(0, 8)
            .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
        )
          throw new Error("Emoji image unavailable");
        const { default: convert } = await import("./file-convert.js");
        return convert.run({
          ...context,
          command: "sticker",
          args: [],
          text: "",
          media: async () => ({
            kind: "image",
            data,
            size: data.length,
            mimetype: "image/png",
          }),
        });
      }
      const file = await media();
      if (!file || !["image", "sticker"].includes(file.kind))
        return reply(`Reply to an image with ${prefix}upscale.`);
      const { default: sharp } = await import("sharp");
      const image = sharp(file.data, { limitInputPixels: 100_000_000 });
      const metadata = await image.metadata();
      if ((metadata.pages ?? 1) > 1)
        return reply("Use a still image for upscaling.");
      const side = Math.min(
        4096,
        2 * Math.max(metadata.width, metadata.height),
      );
      const data = await image
        .rotate()
        .resize(side, side, { fit: "inside" })
        .sharpen()
        .jpeg({ quality: 90 })
        .toBuffer();
      return sendFile({
        type: "image",
        data,
        mimetype: "image/jpeg",
        caption: `${context.botName || "Nayra"} · local 2× upscale, capped at 4096px.`,
      });
    } catch (error) {
      signal.throwIfAborted();
      log.warn({ err: error, command }, "tool_failed");
      return reply(
        error.name === "CommandError" || error.name === "PluginError"
          ? error.message
          : "Could not complete this tool. Check the input or try again later.",
      );
    }
  },
};
