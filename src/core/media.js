import { createWriteStream } from "node:fs";
import { open, stat } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { pipeline } from "node:stream/promises";
import { CommandError } from "./moderation.js";
import { normalizeMessageContent } from "@whiskeysockets/baileys";
import { isViewOnce, messageContext, userIds, userJid } from "./identity.js";
import { messagePath } from "./revive-debug.js";

const KINDS = {
  imageMessage: "image",
  stickerMessage: "sticker",
  videoMessage: "video",
  audioMessage: "audio",
  documentMessage: "document",
};
const SEND_TYPES = new Set(["image", "sticker", "video", "audio", "document"]);
export const MAX_REPLY_LENGTH = 4000;

export function replyTextResult(
  { reply, sendFile },
  text,
  fileName,
  mimetype = "text/plain",
) {
  if (text.length <= MAX_REPLY_LENGTH) return reply(text);
  return sendFile({
    type: "document",
    data: Buffer.from(text, "utf8"),
    fileName,
    mimetype,
  });
}

export async function readHeader(path, length) {
  await using file = await open(path, "r");
  const data = Buffer.alloc(length);
  const { bytesRead } = await file.read(data);
  return data.subarray(0, bytesRead);
}

export function findMedia(content) {
  for (const [key, kind] of Object.entries(KINDS))
    if (content?.[key]) return { kind, node: content[key] };
  return null;
}

export const validPath = (path) =>
  typeof path === "string" && path.startsWith("/") && !path.startsWith("//");

export function reviveTrace(logger, details, chat, original) {
  const info = messageContext(details.content);
  const raw = info?.quotedMessage;
  const normalized = details.quoted?.content ?? normalizeMessageContent(raw);
  const node = findMedia(normalized)?.node;
  const snapshot = {
    original: original.flags,
    commandEnvelope: messagePath(details.content),
    raw: messagePath(raw),
    normalized: messagePath(normalized),
    context: Boolean(info),
    quotedMessage: Boolean(raw),
    stanzaId: Boolean(info?.stanzaId),
    participant: Boolean(userJid(info?.participant)),
    sameChat: Boolean(info && (!info.remoteJid || info.remoteJid === chat)),
    quoteAccepted: Boolean(details.quoted),
    viewOnce: isViewOnce(raw),
    mediaFlag: Boolean(node?.viewOnce),
    directPath: Boolean(node?.directPath),
    validPath: validPath(node?.directPath),
    mediaKey: Boolean(node?.mediaKey?.length),
    validKeyLength: node?.mediaKey?.length === 32,
    url: Boolean(node?.url),
    ptt: node?.ptt === true,
  };
  logger.info({ snapshot, reason: original.reason }, "revive_debug");
  return (reason, error) => {
    const status =
      error?.output?.statusCode ?? error?.response?.status ?? error?.status;
    logger.info(
      {
        reason,
        ...(error && {
          err: {
            name: error instanceof TypeError ? "TypeError" : "Error",
            code: error.code,
            status,
          },
        }),
      },
      "revive_debug",
    );
  };
}

export async function readMedia(
  download,
  contents,
  { signal, destination, allowViewOnce = false, maxBytes = Infinity },
) {
  const found = contents.map(findMedia).find(Boolean);
  if (!found) return null;
  const { kind, node } = found;
  if (node.viewOnce && !allowViewOnce)
    throw new CommandError("View-once media cannot be converted.");
  function checkSize(bytes) {
    if (bytes > maxBytes) {
      const limit =
        maxBytes >= 1048576
          ? maxBytes / 1048576 + " MiB"
          : maxBytes / 1024 + " KiB";
      throw new CommandError(
        `This attachment is too large. The limit is ${limit}.`,
      );
    }
  }
  if (Number.isFinite(maxBytes)) checkSize(Number(node.fileLength));
  if (!validPath(node.directPath))
    throw new CommandError(
      "This file is no longer downloadable. Send it again.",
    );
  const stream = await download({ ...node, url: undefined }, kind, {
    host: "mmg.whatsapp.net",
    options: { signal, redirect: "error" },
  });
  async function* limited() {
    let bytes = 0;
    for await (const chunk of stream) {
      bytes += chunk.length;
      checkSize(bytes);
      yield chunk;
    }
  }
  const source = Number.isFinite(maxBytes) ? limited() : stream;
  let file;
  if (destination) {
    await pipeline(
      source,
      createWriteStream(destination, { flags: "wx", mode: 0o600 }),
      { signal },
    );
    file = { path: destination, size: (await stat(destination)).size };
  } else {
    const chunks = [];
    try {
      for await (const chunk of source) {
        signal.throwIfAborted();
        chunks.push(chunk);
      }
    } finally {
      stream.destroy();
    }
    const data = Buffer.concat(chunks);
    file = { data, size: data.length };
  }
  // A sound sticker carries its audio as a separate audioMessage inside the
  // stickerMessage. It is downloaded only when a command asks for it.
  const embedded = kind === "sticker" ? node.audioMessage : null;
  const sound =
    embedded && validPath(embedded.directPath)
      ? async () => {
          if (Number.isFinite(maxBytes)) checkSize(Number(embedded.fileLength));
          const audioStream = await download(
            { ...embedded, url: undefined },
            "audio",
            {
              host: "mmg.whatsapp.net",
              options: { signal, redirect: "error" },
            },
          );
          const chunks = [];
          let bytes = 0;
          try {
            for await (const chunk of audioStream) {
              signal?.throwIfAborted();
              bytes += chunk.length;
              checkSize(bytes);
              chunks.push(chunk);
            }
          } finally {
            audioStream.destroy?.();
          }
          const audio = Buffer.concat(chunks);
          return audio.length
            ? { audio, seconds: Number(embedded.seconds) || null }
            : null;
        }
      : null;
  return Object.freeze({
    kind,
    ...file,
    mimetype: typeof node.mimetype === "string" ? node.mimetype : "",
    fileName: typeof node.fileName === "string" ? node.fileName : null,
    animated: Boolean(node.isAnimated || node.gifPlayback),
    seconds: Number(node.seconds) || null,
    ...(sound ? { sound } : {}),
  });
}

export async function reviveMedia(
  download,
  quoted,
  { signal, tempFile, trace, originalReason },
) {
  const media = findMedia(quoted?.content);
  if (!quoted?.viewOnce || !["image", "video", "audio"].includes(media?.kind)) {
    trace?.(
      !quoted
        ? "quote_rejected"
        : !quoted.viewOnce
          ? "not_view_once"
          : "unsupported_media",
    );
    throw new CommandError(
      "Reply to a view-once photo, video, or audio message.",
    );
  }
  const { directPath, mediaKey } = media.node;
  if (!directPath || !mediaKey?.length) {
    if (originalReason === "original_unavailable") {
      trace?.("view_once_marker_only");
      throw new CommandError(
        "WhatsApp sent 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ a view-once notice without the media. There’s no file to download.",
      );
    }
    const missing =
      !directPath && !mediaKey?.length
        ? "missing_path_and_key"
        : !directPath
          ? "missing_direct_path"
          : "missing_media_key";
    trace?.(missing);
    throw new CommandError(
      `I recognized the view-once ${media.kind}, but the download information is incomplete.`,
    );
  }
  if (!validPath(directPath)) {
    trace?.("invalid_direct_path");
    throw new CommandError("The quoted media has an invalid download path.");
  }
  let file;
  let failure = "temp_file_failed";
  try {
    const destination = await tempFile();
    failure = "download_failed";
    trace?.("download_started");
    file = await readMedia(download, [quoted.content], {
      signal,
      destination,
      allowViewOnce: quoted.viewOnce,
    });
  } catch (error) {
    trace?.(signal.aborted ? "download_aborted" : failure, error);
    signal.throwIfAborted();
    if (error.name === "CommandError") throw error;
    throw new CommandError(
      "Could not revive this media. It may have expired or been removed by WhatsApp.",
    );
  }
  if (!file?.size) {
    trace?.("empty_download");
    throw new CommandError("The quoted media is empty or no longer available.");
  }
  trace?.("download_completed");
  return fileContent({
    type: file.kind,
    path: file.path,
    mimetype:
      file.kind === "audio"
        ? /^audio\/[\w.+-]+(?:; ?[\w-]+=[\w.-]+)?$/.test(file.mimetype)
          ? file.mimetype
          : "audio/ogg; codecs=opus"
        : undefined,
    ptt: media.node.ptt === true,
    caption: (
      (typeof media.node.caption === "string" && media.node.caption) ||
      "View-once media revived · 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟"
    ).slice(0, 4000),
  });
}

export function fileContent({
  type,
  data,
  path,
  mimetype,
  fileName,
  caption,
  ptt,
  ptv,
  gifPlayback,
  audio,
  seconds,
  mentions,
} = {}) {
  const validInput =
    path === undefined
      ? Buffer.isBuffer(data) && data.length > 0
      : data === undefined && typeof path === "string" && isAbsolute(path);
  if (!SEND_TYPES.has(type) || !validInput) throw new Error("Invalid file");
  if (
    mimetype !== undefined &&
    !/^[\w.+-]+\/[\w.+-]+(?:; ?[\w-]+=[\w.-]+)?$/.test(mimetype)
  )
    throw new Error("Invalid file mimetype");
  if (
    fileName !== undefined &&
    (typeof fileName !== "string" ||
      !fileName.length ||
      fileName.length > 128 ||
      /[\\/\0]/.test(fileName))
  )
    throw new Error("Invalid file name");
  if (
    caption !== undefined &&
    (typeof caption !== "string" || caption.length > 4000)
  )
    throw new Error("Invalid file caption");
  // Sound stickers: an Ogg/Opus clip that plays with an animated sticker.
  if (
    audio !== undefined &&
    (type !== "sticker" ||
      !Buffer.isBuffer(audio) ||
      !audio.length ||
      audio.length > 1_000_000 ||
      !Number.isInteger(seconds) ||
      seconds < 1 ||
      seconds > 60)
  )
    throw new Error("Invalid sticker sound");
  return {
    [type]: path === undefined ? data : { url: path },
    ...(mentions?.length ? { mentions: userIds(...mentions) } : {}),
    ...(mimetype ? { mimetype } : {}),
    ...(type === "document" ? { fileName: fileName ?? "file" } : {}),
    ...(caption && ["image", "video", "document"].includes(type)
      ? { caption }
      : {}),
    ...(type === "audio" && ptt ? { ptt: true } : {}),
    ...(type === "video" && ptv ? { ptv: true } : {}),
    ...(type === "video" && gifPlayback ? { gifPlayback: true } : {}),
    ...(audio ? { soundSticker: { audio, seconds } } : {}),
  };
}
