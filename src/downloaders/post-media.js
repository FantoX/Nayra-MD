import { appendFile, readFile, rm, stat } from "node:fs/promises";
import { extname } from "node:path";
import sharp from "sharp";
import { readHeader } from "../core/media.js";
import { CommandError } from "../core/moderation.js";
import { botFileSlug } from "../core/bot-name.js";
import { logText } from "../logger.js";
import { publicUrl } from "../plugins/download.js";
import { ffmpeg, playableVideo } from "./playable.js";

// WhatsApp takes files up to 2 GB, and plays videos up to 100 MB in the chat.
const MAX_FILE = 2_000_000_000;
const MAX_VIDEO = 100_000_000;
const FILE_TIME = 10 * 60_000;
const MAX_PIECES = 2_000;
const tooBig = () =>
  new CommandError("That file is over 2 GB, which is too big for WhatsApp.");

// Tells pictures and videos apart by their first bytes, because sites often
// name or label them wrongly.
export async function mediaType(path) {
  const data = await readHeader(path, 16);
  const text = data.toString("latin1");
  if (
    text.slice(4, 8) === "ftyp" &&
    !/^(?:hei|hev|mif|msf|avi)/.test(text.slice(8))
  )
    return { type: "video", mimetype: "video/mp4", extension: "mp4" };
  if (data.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])))
    return { type: "video", mimetype: "video/mp4", extension: "mp4" };
  const format = text.startsWith("\xff\xd8\xff")
    ? "jpeg"
    : text.startsWith("\x89PNG\r\n\x1a\n")
      ? "png"
      : text.startsWith("GIF8")
        ? "gif"
        : text.startsWith("RIFF") && text.slice(8, 12) === "WEBP"
          ? "webp"
          : undefined;
  if (!format) throw new Error("The site sent no picture or video");
  // Read first: Sharp keeps a file open, and Windows can't remove it then.
  const { pages } = await sharp(await readFile(path), {
    limitInputPixels: 50_000_000,
  }).metadata();
  return format === "gif" && pages > 1
    ? { type: "video", mimetype: "video/mp4", extension: "mp4", loop: true }
    : {
        type: "image",
        mimetype: `image/${format}`,
        extension: format === "jpeg" ? "jpg" : format,
      };
}

// Phones show only JPEG and PNG pictures reliably.
async function showablePicture(path, media, { tempFile }) {
  if (["jpg", "png"].includes(media.extension)) return { path, ...media };
  const output = await tempFile("jpg");
  await sharp(await readFile(path), { limitInputPixels: 50_000_000 })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 92 })
    .toFile(output);
  return {
    path: output,
    type: "image",
    mimetype: "image/jpeg",
    extension: "jpg",
  };
}

const details = (line) =>
  Object.fromEntries(
    [...line.matchAll(/([A-Z0-9-]+)=(?:"([^"]*)"|([^,]*))/g)].map(
      ([, name, quoted, plain]) => [name, quoted ?? plain],
    ),
  );

// A streaming video lists several sizes, with the sound beside them. This
// picks the best size phones play, and its sound.
function bestStream(lines, address) {
  const sizes = lines.flatMap((line, i) => {
    if (!line.startsWith("#EXT-X-STREAM-INF:")) return [];
    const info = details(line);
    const [width, height] = (info.RESOLUTION ?? "0x0").split("x").map(Number);
    const link = lines.slice(i + 1).find((next) => next && next[0] !== "#");
    return link
      ? [
          {
            link,
            sound: info.AUDIO,
            avc: /avc1/.test(info.CODECS ?? "avc1"),
            fits:
              Math.max(width, height) <= 1920 &&
              Math.min(width, height) <= 1088,
            area: width * height,
            rate: Number(info.BANDWIDTH) || 0,
          },
        ]
      : [];
  });
  const [best] = sizes.sort(
    (a, b) =>
      b.avc - a.avc ||
      b.fits - a.fits ||
      (a.fits ? b.area - a.area : a.area - b.area) ||
      b.rate - a.rate,
  );
  if (!best) throw new Error("Empty stream");
  const sound = lines
    .filter((line) => line.startsWith("#EXT-X-MEDIA:"))
    .map(details)
    .find(
      (item) =>
        item.TYPE === "AUDIO" && item["GROUP-ID"] === best.sound && item.URI,
    );
  return [best.link, sound?.URI]
    .filter(Boolean)
    .map((link) => new URL(link, address).href);
}

// Saves a stream that comes in pieces as one file.
async function savePieces(lines, address, { read, signal, tempFile }) {
  if (lines.some((line) => /^#EXT-X-KEY:(?!.*METHOD=NONE)/.test(line)))
    throw new Error("The stream is locked");
  const first = lines
    .map((line) => /^#EXT-X-MAP:.*URI="([^"]+)"/.exec(line)?.[1])
    .find(Boolean);
  const pieces = [first, ...lines.filter((line) => line && line[0] !== "#")]
    .filter(Boolean)
    .map((piece) => publicUrl(new URL(piece, address).href).href)
    // Some streams are one file that is played part by part.
    .filter((piece, i, all) => piece !== all[i - 1]);
  if (!pieces.length) throw new Error("Empty stream");
  if (pieces.length > MAX_PIECES)
    throw new CommandError("That one is too long to download.");
  const path = await tempFile("mp4");
  if (pieces.length === 1) {
    await read(pieces[0], {
      signal,
      destination: path,
      maxBytes: MAX_FILE,
      timeoutMs: FILE_TIME,
    });
    return path;
  }
  for (let at = 0; at < pieces.length; at += 6) {
    const parts = await Promise.all(
      pieces
        .slice(at, at + 6)
        .map((piece) =>
          read(piece, { signal, maxBytes: 20_000_000, timeoutMs: 30_000 }),
        ),
    );
    await appendFile(path, Buffer.concat(parts), { signal });
  }
  return path;
}

// Puts separately stored picture and sound in one file, without changing them.
async function combine(parts, sound, { signal, tempFile }) {
  const path = await tempFile(sound ? "m4a" : "mp4");
  await ffmpeg(
    [
      ...["-loglevel", "error", "-protocol_whitelist", "file"],
      ...parts.flatMap((part) => ["-i", part]),
      ...(sound
        ? ["-vn"]
        : ["-map", "0:v:0", "-map", parts[1] ? "1:a:0" : "0:a:0?"]),
      ...["-c", "copy", "-movflags", "+faststart", path],
    ],
    { signal },
  );
  return path;
}

async function saveStream(address, sound, context) {
  const lines = async (link) =>
    (
      await context.read(link, {
        signal: context.signal,
        maxBytes: 2_000_000,
        timeoutMs: 30_000,
      })
    )
      .toString("utf8")
      .split(/\r?\n/);
  const list = await lines(address);
  const saved = [];
  try {
    if (list.some((line) => line.startsWith("#EXT-X-STREAM-INF:")))
      for (const link of bestStream(list, address))
        saved.push(
          await savePieces(await lines(publicUrl(link).href), link, context),
        );
    else saved.push(await savePieces(list, address, context));
    return await combine(saved, sound, context);
  } finally {
    for (const path of saved) await rm(path, { force: true }).catch(() => {});
  }
}

const fileName = (name) =>
  (logText(name, 100) || "download.bin")
    .replace(/[^\p{L}\p{M}\p{N}_.() -]/gu, "_")
    .replace(/^\.+/, "") || "download.bin";

async function saveLink(link, item, context) {
  const { read, signal, tempFile } = context;
  const save = async (source) => {
    const path = await tempFile();
    const size = await read(publicUrl(source).href, {
      signal,
      destination: path,
      maxBytes: MAX_FILE,
      timeoutMs: FILE_TIME,
      headers: item.headers,
      transform: item.unlock,
    });
    if (!size) throw new Error("Empty download");
    return path;
  };
  // Picture and sound as two files.
  if (typeof link === "object") {
    const parts = [];
    try {
      for (const part of [link.video, link.audio])
        if (part) parts.push(await save(part));
      return await combine(parts, false, context);
    } finally {
      for (const path of parts) await rm(path, { force: true }).catch(() => {});
    }
  }
  const { href, pathname } = publicUrl(link);
  return item.playlist || pathname.endsWith(".m3u8")
    ? saveStream(href, item.playlist, context)
    : save(href);
}

// One picture, video, song or file of a post, ready to send. `context` has
// read, signal, tempFile and log.
export async function fetchItem(item, platform, context) {
  const { signal, log } = context;
  if (item.size > MAX_FILE) throw tooBig();
  let failure;
  for (const link of item.urls) {
    let path;
    try {
      path = await saveLink(link, item, context);
      if (item.playlist) return { type: "audio", path, mimetype: "audio/mp4" };
      if (platform.kind === "document") {
        const name = fileName(item.name);
        const start = (await readHeader(path, 32)).toString("latin1");
        if (
          /^\s*<(?:!DOCTYPE html|html)/i.test(start) &&
          !/^\.x?html?$/i.test(extname(name))
        )
          throw new Error("The site sent a page instead of the file");
        return {
          type: "document",
          path,
          mimetype: "application/octet-stream",
          fileName: name,
        };
      }
      if (platform.kind === "audio") {
        const start = await readHeader(path, 3);
        if (
          start.toString("latin1") !== "ID3" &&
          !(start[0] === 0xff && (start[1] & 0xe0) === 0xe0)
        )
          throw new Error("Invalid audio format");
        return { type: "audio", path, mimetype: "audio/mpeg" };
      }
      const media = await mediaType(path);
      if (media.type === "image") {
        // A cover picture is no answer to someone who wants the video.
        if (item.video) throw new Error("The site sent only the video's cover");
        return await showablePicture(path, media, context);
      }
      const { size } = await stat(path);
      const video =
        size > MAX_VIDEO ? path : await playableVideo(path, context);
      return {
        type: "video",
        path: video,
        mimetype: media.mimetype,
        extension: media.extension,
        ...(media.loop ? { gifPlayback: true } : {}),
        ...((await stat(video)).size > MAX_VIDEO
          ? {
              type: "document",
              fileName: `${botFileSlug(context.botName)}-${platform.name}.${media.extension}`,
            }
          : {}),
      };
    } catch (err) {
      if (path) await rm(path, { force: true }).catch(() => {});
      signal.throwIfAborted();
      if (err.message === "Download exceeds the size limit.") throw tooBig();
      log.warn({ err, provider: platform.name }, "social_media_failed");
      failure = err;
    }
  }
  throw failure ?? new Error("Nothing to download");
}
