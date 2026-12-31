import { spawn } from "node:child_process";
import { botNameOf } from "../../src/core/bot-name.js";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import {
  mkdtemp,
  mkdtempDisposable,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { escapeXml, quoteSticker } from "../../src/core/quote-card.js";
import { ffmpegPath, ffmpegUnavailable } from "../../src/core/ffmpeg.js";
import { afterWords } from "../../src/core/typed-text.js";

const PIXEL_LIMIT = 50_000_000;
const STICKER_STEPS = [80, 60, 40, 25];
const TEXT_TYPES = new Set([
  "txt",
  "md",
  "csv",
  "tsv",
  "json",
  "xml",
  "html",
  "htm",
  "css",
  "js",
  "mjs",
  "ts",
  "py",
  "java",
  "c",
  "cpp",
  "h",
  "go",
  "rs",
  "php",
  "rb",
  "sh",
  "yml",
  "yaml",
  "ini",
  "log",
  "sql",
  "srt",
  "vtt",
]);
const MIME_TYPES = {
  txt: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  json: "application/json",
  html: "text/html",
  xml: "application/xml",
  js: "text/javascript",
  css: "text/css",
};

class ConvertError extends Error {}

async function loadSharp() {
  const { default: sharp } = await import("sharp");
  return sharp;
}

const baseName = (file, fallback) =>
  (file?.fileName ?? "")
    .replace(/\.[^.]*$/, "")
    .replace(/[^\p{L}\p{N} ._-]+/gu, "")
    .trim()
    .slice(0, 80) || fallback;

const isImage = (file) =>
  file?.kind === "image" ||
  file?.kind === "sticker" ||
  (file?.kind === "document" && file.mimetype.startsWith("image/"));

const isAudioVisual = (file) =>
  ["video", "audio"].includes(file?.kind) ||
  (file?.kind === "document" && /^(audio|video)\//.test(file.mimetype));

function isTextFile(file) {
  if (file?.kind !== "document") return false;
  const extension = extname(file.fileName ?? "")
    .slice(1)
    .toLowerCase();
  return (
    file.mimetype.startsWith("text/") ||
    /\/(json|xml|javascript|x-yaml|yaml|csv)/.test(file.mimetype) ||
    TEXT_TYPES.has(extension)
  );
}

function decodeText(data) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    throw new ConvertError("That file is not readable UTF-8 text.");
  }
}

const sizeLabel = (bytes) =>
  bytes < 1024
    ? `${bytes} ${bytes === 1 ? "byte" : "bytes"}`
    : bytes < 1024 * 1024
      ? `${(bytes / 1024).toFixed(1)} KB`
      : `${(bytes / 1024 / 1024).toFixed(2)} MB`;

async function image(sharp, file, options = {}) {
  try {
    const pipeline = sharp(file.path ? await readFile(file.path) : file.data, {
      limitInputPixels: PIXEL_LIMIT,
      animated: Boolean(options.animated),
    });
    if (!options.animated) pipeline.rotate();
    await pipeline.metadata();
    return pipeline;
  } catch {
    throw new ConvertError("That file is not a supported image.");
  }
}

async function sticker(sharp, file, crop, overlay) {
  const animated =
    !overlay && (file.kind === "sticker" || file.mimetype === "image/gif");
  const fit = { fit: crop ? "cover" : "contain", background: TRANSPARENT };
  const canvas =
    overlay &&
    (await (await image(sharp, file)).resize(512, 512, fit).png().toBuffer());
  let output;
  for (const quality of STICKER_STEPS) {
    const pipeline = overlay
      ? sharp(canvas).composite([{ input: Buffer.from(overlay) }])
      : (await image(sharp, file, { animated })).resize(512, 512, fit);
    output = await pipeline.webp({ quality, effort: 4 }).toBuffer();
    const pages = (await sharp(output).metadata()).pages ?? 1;
    if (output.length <= (pages > 1 ? 500_000 : 100_000)) return output;
  }
  return output;
}

const TRANSPARENT = { r: 0, g: 0, b: 0, alpha: 0 };

function stickerExif(pack, author) {
  const json = Buffer.from(
    JSON.stringify({
      "sticker-pack-id": `nayra-${randomUUID()}`,
      "sticker-pack-name": pack,
      "sticker-pack-publisher": author,
      emojis: ["✨"],
    }),
    "utf8",
  );
  const header = Buffer.from([
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57,
    0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00,
  ]);
  header.writeUInt32LE(json.length, 14);
  return Buffer.concat([header, json]);
}

function riffChunk(type, data) {
  const head = Buffer.alloc(8);
  head.write(type, 0, "latin1");
  head.writeUInt32LE(data.length, 4);
  return Buffer.concat([head, data, Buffer.alloc(data.length % 2)]);
}

function withExif(webp, exif, { width, height, hasAlpha }) {
  if (
    webp.toString("latin1", 0, 4) !== "RIFF" ||
    webp.toString("latin1", 8, 12) !== "WEBP"
  )
    throw new ConvertError("That sticker is not a valid WebP image.");
  const chunks = [];
  for (let offset = 12; offset + 8 <= webp.length;) {
    const size = webp.readUInt32LE(offset + 4);
    chunks.push({
      type: webp.toString("latin1", offset, offset + 4),
      data: webp.subarray(offset + 8, offset + 8 + size),
    });
    offset += 8 + size + (size % 2);
  }
  let extended = chunks.find((chunk) => chunk.type === "VP8X");
  if (extended) extended.data = Buffer.from(extended.data);
  else {
    extended = { type: "VP8X", data: Buffer.alloc(10) };
    extended.data[0] = hasAlpha ? 0x10 : 0;
    extended.data.writeUIntLE(width - 1, 4, 3);
    extended.data.writeUIntLE(height - 1, 7, 3);
    chunks.unshift(extended);
  }
  extended.data[0] |= 0x08;
  const body = Buffer.concat([
    Buffer.from("WEBP", "latin1"),
    ...chunks
      .filter((chunk) => chunk.type !== "EXIF")
      .map((chunk) => riffChunk(chunk.type, chunk.data)),
    riffChunk("EXIF", exif),
  ]);
  return Buffer.concat([riffChunk("RIFF", body).subarray(0, 8), body]);
}

async function packSticker(sharp, webp, pack, author) {
  const { width, height, hasAlpha, format } = await sharp(webp)
    .metadata()
    .catch(() => ({}));
  if (format !== "webp")
    throw new ConvertError("That sticker is not a valid WebP image.");
  return withExif(webp, stickerExif(pack.slice(0, 64), author.slice(0, 64)), {
    width,
    height,
    hasAlpha,
  });
}

function wrapText(text, width, maxLines) {
  const lines = [];
  let line = "";
  for (let word of text.replace(/\s+/g, " ").trim().split(" ")) {
    while (word.length > width) {
      if (line) lines.push(line);
      line = "";
      lines.push(word.slice(0, width));
      word = word.slice(width);
    }
    if (!word) continue;
    if (line && `${line} ${word}`.length > width) {
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    lines[maxLines - 1] = `${lines[maxLines - 1].slice(0, width - 1)}…`;
  }
  return lines;
}

const FONT =
  "font-family=\"Impact, Anton, 'Arial Black', 'DejaVu Sans', sans-serif\"";

function memeOverlay(top, bottom) {
  const block = (text, fromBottom) => {
    if (!text) return "";
    const lines = wrapText(text.toUpperCase(), 18, 3);
    const longest = Math.max(...lines.map((line) => line.length));
    const size = Math.max(
      26,
      Math.min(64, Math.floor(880 / Math.max(longest, 1))),
    );
    const step = size * 1.08;
    const first = fromBottom ? 500 - (lines.length - 1) * step : size + 6;
    return lines
      .map(
        (line, index) =>
          `<text x="256" y="${(first + index * step).toFixed(1)}" font-size="${size}">${escapeXml(line)}</text>`,
      )
      .join("");
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><g ${FONT} font-weight="900" text-anchor="middle" fill="#ffffff" stroke="#000000" stroke-width="5" paint-order="stroke" stroke-linejoin="round">${block(top, false)}${block(bottom, true)}</g></svg>`;
}

function imagePdf(jpeg, width, height, channels) {
  let pageWidth = 595.28;
  let pageHeight = (pageWidth * height) / width;
  if (pageHeight > 14_400) {
    pageWidth = (14_400 * width) / height;
    pageHeight = 14_400;
  }
  const [w, h] = [pageWidth, pageHeight].map((value) => value.toFixed(2));
  const colors =
    channels === 1 ? "DeviceGray" : channels === 4 ? "DeviceCMYK" : "DeviceRGB";
  const draw = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
  const objects = [
    ["<< /Type /Catalog /Pages 2 0 R >>"],
    ["<< /Type /Pages /Kids [3 0 R] /Count 1 >>"],
    [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`,
    ],
    [
      `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /${colors} /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`,
      jpeg,
      "\nendstream",
    ],
    [`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`],
  ];
  const parts = [Buffer.from("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n", "latin1")];
  let offset = parts[0].length;
  const offsets = [];
  objects.forEach((pieces, index) => {
    offsets.push(offset);
    for (const piece of [`${index + 1} 0 obj\n`, ...pieces, "\nendobj\n"]) {
      const chunk = Buffer.isBuffer(piece)
        ? piece
        : Buffer.from(piece, "latin1");
      parts.push(chunk);
      offset += chunk.length;
    }
  });
  const xref = [
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`,
    ...offsets.map((value) => `${String(value).padStart(10, "0")} 00000 n \n`),
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${offset}\n%%EOF\n`,
  ].join("");
  parts.push(Buffer.from(xref, "latin1"));
  return Buffer.concat(parts);
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  const delimiter =
    (text.split("\n", 1)[0].match(/\t/g)?.length ?? 0) >
    (text.split("\n", 1)[0].match(/,/g)?.length ?? 0)
      ? "\t"
      : ",";
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') field += text[++i];
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"' && !field) quoted = true;
    else if (char === delimiter) (row.push(field), (field = ""));
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += char;
  }
  if (field || row.length) rows.push([...row, field]);
  const [header, ...body] = rows.filter((cells) => cells.some(Boolean));
  if (!header || !body.length)
    throw new ConvertError(
      "The CSV needs a header row and at least one data row.",
    );
  return body.map((cells) =>
    Object.fromEntries(header.map((name, index) => [name, cells[index] ?? ""])),
  );
}

function toCsv(value) {
  const rows = Array.isArray(value) ? value : [value];
  if (!rows.length || !rows.every((row) => row && typeof row === "object"))
    throw new ConvertError(
      "The JSON must be an object or an array of objects.",
    );
  const headers = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const cell = (item) => {
    const text =
      item === null || item === undefined
        ? ""
        : typeof item === "object"
          ? JSON.stringify(item)
          : String(item);
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  return [headers, ...rows.map((row) => headers.map((name) => row[name]))]
    .map((cells) => cells.map(cell).join(","))
    .join("\n");
}

function runTool(binary, args, missing, signal) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const windows = process.platform === "win32";
    const child = spawn(binary, args, {
      stdio: ["ignore", "ignore", "pipe"],
      windowsHide: true,
      detached: !windows,
    });
    const stop = () => {
      try {
        if (windows)
          spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
            stdio: "ignore",
            windowsHide: true,
          });
        else process.kill(-child.pid, "SIGKILL");
      } catch {}
    };
    signal.addEventListener("abort", stop, { once: true });
    let errors = "";
    child.stderr.on("data", (chunk) => {
      errors = (errors + chunk).slice(-400);
    });
    child.on("error", (error) => {
      signal.removeEventListener("abort", stop);
      reject(error.code === "ENOENT" ? new ConvertError(missing) : error);
    });
    child.on("close", (code) => {
      signal.removeEventListener("abort", stop);
      if (signal.aborted) reject(signal.reason);
      else if (code === 0) resolve();
      else reject(new Error(`${binary} exited with ${code}: ${errors}`));
    });
  });
}

async function ffmpeg(
  input,
  args,
  extension,
  signal,
  deliver = readFile,
  inputArgs = [],
) {
  const directory = await mkdtemp(join(tmpdir(), "nayra-convert-"));
  try {
    const source = typeof input === "string" ? input : join(directory, "input");
    const target = join(directory, `output.${extension}`);
    if (Buffer.isBuffer(input)) await writeFile(source, input);
    await runTool(
      ffmpegPath,
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-nostdin",
        "-y",
        ...inputArgs,
        "-i",
        source,
        ...args,
        target,
      ],
      ffmpegUnavailable,
      signal,
    );
    return await deliver(target);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

const OFFICE_MIME = {
  "application/pdf": "pdf",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    "docx",
  "application/vnd.oasis.opendocument.text": "odt",
  "application/rtf": "rtf",
  "text/rtf": "rtf",
  "text/plain": "txt",
  "text/html": "html",
  "text/csv": "csv",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.oasis.opendocument.spreadsheet": "ods",
  "application/vnd.ms-powerpoint": "ppt",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation":
    "pptx",
  "application/vnd.oasis.opendocument.presentation": "odp",
};
const OFFICE_OUTPUT_MIME = Object.fromEntries(
  Object.entries(OFFICE_MIME).map(([mime, extension]) => [extension, mime]),
);
const WRITER = ["doc", "docx", "odt", "rtf", "txt", "html"];
const SHEETS = ["xls", "xlsx", "ods", "csv"];
const SLIDES = ["ppt", "pptx", "odp"];
const OFFICE_TARGETS = {
  pdf: { filter: "pdf", from: [...WRITER, ...SHEETS, ...SLIDES] },
  docx: {
    filter: "docx:MS Word 2007 XML",
    from: ["pdf", ...WRITER.filter((type) => type !== "docx")],
  },
  xlsx: {
    filter: "xlsx:Calc MS Excel 2007 XML",
    from: SHEETS.filter((type) => type !== "xlsx"),
  },
  pptx: {
    filter: "pptx:Impress MS PowerPoint 2007 XML",
    from: SLIDES.filter((type) => type !== "pptx"),
  },
  png: { filter: "png", from: ["pdf"] },
  txt: {
    filter: "txt:Text (encoded):UTF8",
    from: ["pdf", "doc", "docx", "odt", "rtf"],
  },
};

function officeType(file) {
  if (file?.kind !== "document") return null;
  const extension = extname(file.fileName ?? "")
    .slice(1)
    .toLowerCase();
  if (OFFICE_OUTPUT_MIME[extension]) return extension;
  return OFFICE_MIME[file.mimetype.split(";")[0].trim()] ?? null;
}

function libreOffice() {
  if (process.env.LIBREOFFICE_PATH) return process.env.LIBREOFFICE_PATH;
  const installed = {
    win32: "C:\\Program Files\\LibreOffice\\program\\soffice.exe",
    darwin: "/Applications/LibreOffice.app/Contents/MacOS/soffice",
  }[process.platform];
  return installed && existsSync(installed) ? installed : "soffice";
}

let officeBusy = false;

async function office(file, target, signal, tempFile) {
  const type = officeType(file);
  const { filter, from } = OFFICE_TARGETS[target];
  if (!from.includes(type)) return null;
  if (officeBusy)
    throw new ConvertError(
      "Another document is being converted. Try again in a moment.",
    );
  officeBusy = true;
  try {
    await using temporary = await mkdtempDisposable(
      join(tmpdir(), "nayra-office-"),
    );
    const directory = temporary.path;
    const source = join(directory, `input.${type}`);
    const output = join(directory, "out");
    if (file.path) await rename(file.path, source);
    else await writeFile(source, file.data);
    await runTool(
      libreOffice(),
      [
        `-env:UserInstallation=${pathToFileURL(join(tmpdir(), `nayra-libreoffice-${process.pid}`)).href}`,
        "--headless",
        "--norestore",
        "--nolockcheck",
        "--nodefault",
        "--nofirststartwizard",
        ...(type === "pdf" && target !== "png"
          ? ["--infilter=writer_pdf_import"]
          : []),
        "--convert-to",
        filter,
        "--outdir",
        output,
        source,
      ],
      "Document conversion needs LibreOffice on the server. Ask the bot owner to install it or set LIBREOFFICE_PATH.",
      signal,
    );
    try {
      const result = join(output, `input.${target}`);
      if (!tempFile) return { data: await readFile(result) };
      const path = await tempFile(target);
      await rename(result, path);
      return { path };
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      throw new ConvertError(
        "LibreOffice could not convert that file. Check that it opens correctly.",
      );
    }
  } finally {
    officeBusy = false;
  }
}

const officeHint = (target) =>
  `a ${OFFICE_TARGETS[target].from.map((type) => `.${type}`).join(", ")} file`;

// Sound stickers: WhatsApp plays an Ogg/Opus clip with an animated sticker.
const SOUND_SECONDS = 8;
const SOUND_WAIT_MS = 3 * 60_000;
const SOUND_ARGS = [
  "-t",
  String(SOUND_SECONDS),
  "-map",
  "0:a:0",
  "-vn",
  "-c:a",
  "libopus",
  "-b:a",
  "48k",
  "-ac",
  "1",
  "-ar",
  "48000",
  "-application",
  "audio",
  "-f",
  "ogg",
];
// Sounds saved from an audio or voice note, waiting for the sticker they go
// on, kept per chat and sender for a few minutes.
const pendingSounds = new Map();

function pendingSound(key) {
  const entry = pendingSounds.get(key);
  if (entry && entry.expires > Date.now()) return entry;
  pendingSounds.delete(key);
  return null;
}

function keepPendingSound(key, value) {
  const now = Date.now();
  for (const [id, entry] of pendingSounds)
    if (entry.expires <= now) pendingSounds.delete(id);
  pendingSounds.delete(key);
  while (pendingSounds.size >= 32)
    pendingSounds.delete(pendingSounds.keys().next().value);
  pendingSounds.set(key, { ...value, expires: now + SOUND_WAIT_MS });
}

const isAudioOnly = (file) =>
  file?.kind === "audio" ||
  (file?.kind === "document" && file.mimetype.startsWith("audio/"));

function oggSeconds(ogg) {
  const head = ogg.indexOf("OpusHead");
  const last = ogg.lastIndexOf("OggS");
  if (head < 0 || last < 0 || last + 14 > ogg.length) return 0;
  const samples =
    Number(ogg.readBigUInt64LE(last + 6)) - ogg.readUInt16LE(head + 10);
  return samples > 0
    ? Math.min(SOUND_SECONDS, Math.max(1, Math.round(samples / 48_000)))
    : 0;
}

// The sound inside a quoted sound sticker, or null for a silent one.
// Audio that isn't Ogg Opus is re-encoded, so the sound is never dropped.
async function keptSound(file, signal) {
  const sound = await file?.sound?.();
  if (!sound) return null;
  const ogg = sound.audio.subarray(0, 4).toString("latin1") === "OggS";
  const seconds = ogg ? sound.seconds || oggSeconds(sound.audio) : 0;
  if (seconds) return { audio: sound.audio, seconds };
  return stickerSound({ data: sound.audio }, signal);
}

async function stickerSound(file, signal) {
  let audio;
  try {
    audio = await ffmpeg(file.path ?? file.data, SOUND_ARGS, "ogg", signal);
  } catch (error) {
    signal.throwIfAborted();
    if (/matches no streams|does not contain any stream/i.test(error.message))
      return null;
    throw error;
  }
  const seconds = oggSeconds(audio);
  return seconds ? { audio, seconds } : null;
}

// WhatsApp sound stickers are animated. A still image becomes two frames
// that differ by one invisible pixel, so the encoder keeps the animation.
async function animatedSticker(sharp, webp) {
  if (((await sharp(webp).metadata()).pages ?? 1) > 1) return webp;
  const { data, info } = await sharp(webp)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const next = Buffer.from(data);
  next[3] = next[3] > 127 ? next[3] - 8 : next[3] + 8;
  const raw = { raw: { width: info.width, height: info.height, channels: 4 } };
  const frames = [
    await sharp(data, raw).png().toBuffer(),
    await sharp(next, raw).png().toBuffer(),
  ];
  for (const quality of STICKER_STEPS) {
    const output = await sharp(frames, { join: { animated: true } })
      .webp({ quality, effort: 4, loop: 0, delay: [1000, 1000] })
      .toBuffer();
    if (output.length <= 500_000 || quality === STICKER_STEPS.at(-1))
      return output;
  }
}

const VIDEO_STICKER = [
  "-t",
  "8",
  "-an",
  "-vf",
  "fps=12,scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:-1:-1:color=0x00000000",
  "-c:v",
  "libwebp",
  "-lossless",
  "0",
  "-q:v",
  "45",
  "-loop",
  "0",
];

export default {
  name: "file-convert",
  version: "1.0.0",
  commands: [
    {
      name: "sticker",
      aliases: ["s"],
      description:
        "Turn an image, GIF or short video into a sticker. Videos keep their sound; reply to an audio first to add one",
    },
    {
      name: "scrop",
      aliases: ["stickercrop"],
      description: "Make a sticker cropped to fill the square",
    },
    {
      name: "steal",
      aliases: ["take"],
      description: "Rename a sticker's pack: pack | author",
    },
    {
      name: "smeme",
      aliases: ["stickermeme"],
      description: "Make a meme sticker: top text | bottom text",
    },
    {
      name: "q",
      aliases: ["quote"],
      description: "Turn a message into a quote sticker",
    },
    {
      name: "toimg",
      aliases: ["toimage"],
      description: "Turn a sticker back into an image",
    },
    {
      name: "togif",
      description: "Turn an animated sticker into a GIF file",
    },
    {
      name: "tomp4",
      aliases: ["tovideo"],
      description: "Turn an animated sticker or GIF into a video",
    },
    {
      name: "circlevideo",
      aliases: ["alien", "ptv", "cvideo"],
      description: "Send a short video as a circular WhatsApp video note",
    },
    { name: "topng", description: "Convert an image to PNG" },
    {
      name: "tojpg",
      aliases: ["tojpeg"],
      description: "Convert an image to JPG",
    },
    { name: "towebp", description: "Convert an image to WebP" },
    {
      name: "topdf",
      aliases: ["imgtopdf"],
      description: "Convert an image, Word, Excel or PowerPoint file to PDF",
    },
    {
      name: "todocx",
      aliases: ["toword", "pdftoword"],
      description: "Convert a PDF, DOC, ODT, RTF or text file to Word",
    },
    {
      name: "toxlsx",
      aliases: ["toexcel"],
      description: "Convert a CSV, XLS or ODS file to Excel",
    },
    {
      name: "topptx",
      description: "Convert a PPT or ODP file to PowerPoint",
    },
    {
      name: "pdftoimg",
      aliases: ["pdf2img", "pdftopng"],
      description: "Turn the first page of a PDF into an image",
    },
    {
      name: "resize",
      description: "Resize an image, e.g. 800x600, 1080 or 50%",
    },
    {
      name: "compress",
      description: "Shrink an image's file size",
    },
    {
      name: "qr",
      aliases: ["qrcode", "toqr"],
      description: "Make a QR code image from text or a link",
    },
    {
      name: "tomp3",
      aliases: ["toaudio"],
      description: "Extract MP3 audio from a video or voice note",
    },
    {
      name: "tovn",
      aliases: ["toptt"],
      description: "Turn audio or video into a voice note",
    },
    {
      name: "tofile",
      aliases: ["todoc"],
      description: "Save text as a file, e.g. notes.txt",
    },
    {
      name: "totext",
      aliases: ["readfile"],
      description: "Show the text inside a text file",
    },
    { name: "csv2json", description: "Convert CSV data to JSON" },
    { name: "json2csv", description: "Convert JSON data to CSV" },
  ],
  async run({
    command,
    args,
    text,
    rawText = text,
    quoted,
    prefix,
    reply,
    media,
    sendFile,
    sender,
    chat,
    senderName,
    signal,
    log,
    tempFile,
    quoteProfile,
    botName,
  }) {
    signal.throwIfAborted();
    const need = (what) =>
      reply(
        `Send ${what} with ${prefix}${command} as the caption, or reply to it with ${prefix}${command}.`,
      );
    const bot = botNameOf(botName);
    const packName = process.env.STICKER_PACK?.trim() || bot;
    const authorName = process.env.STICKER_AUTHOR?.trim() || senderName || bot;
    const sendSticker = async (
      sharp,
      data,
      pack = packName,
      author = authorName,
      sound,
    ) =>
      sendFile({
        type: "sticker",
        data: await packSticker(sharp, data, pack, author),
        mimetype: "image/webp",
        ...(sound ? { audio: sound.audio, seconds: sound.seconds } : {}),
      });
    try {
      switch (command) {
        case "circlevideo": {
          const file = await media({ disk: true });
          if (file?.kind !== "video") return need("a video");
          if (file.seconds > 60)
            return reply("Use a video of 60 seconds or less.");
          return await ffmpeg(
            file.path ?? file.data,
            [
              "-t",
              "60",
              "-vf",
              "scale=480:480:force_original_aspect_ratio=increase,crop=480:480,setsar=1",
              "-c:v",
              "libx264",
              "-pix_fmt",
              "yuv420p",
              "-preset",
              "fast",
              "-c:a",
              "aac",
              "-movflags",
              "+faststart",
            ],
            "mp4",
            signal,
            (path) =>
              sendFile({
                type: "video",
                path,
                mimetype: "video/mp4",
                ptv: true,
              }),
          );
        }
        case "sticker":
        case "scrop": {
          // Videos keep their own sound. A sound saved from an audio or voice
          // note goes on the next sticker, replacing a video's sound.
          const key = `${chat ?? ""}:${sender ?? ""}`;
          const words = args.map((arg) => arg.toLowerCase());
          const file = await media({ disk: true });
          if (isAudioOnly(file)) {
            const sound = await stickerSound(file, signal);
            if (!sound)
              return reply(
                "That file has no sound I can use. Try another audio or voice note.",
              );
            keepPendingSound(key, { sound });
            return reply(
              `🔊 Sound saved (${sound.seconds}s). Within 3 minutes, reply to a sticker, image, GIF or video with ${prefix}${command} to add it.`,
            );
          }
          const sharp = await loadSharp();
          let visual;
          if (isAudioVisual(file)) {
            if (file.seconds > 10)
              return reply("Use a video of 10 seconds or less.");
            visual = await ffmpeg(
              file.path ?? file.data,
              VIDEO_STICKER,
              "webp",
              signal,
            );
          } else if (isImage(file))
            visual = await sticker(
              sharp,
              file,
              command === "scrop" || words.includes("crop"),
            );
          else
            return reply(
              `Send an image, GIF or short video with ${prefix}${command} as the caption, or reply to it with ${prefix}${command}.\nVideos keep their sound. To add a sound to any sticker, first reply to an audio or voice note with ${prefix}${command}. Add mute for a silent sticker.`,
            );
          const sound =
            words.includes("mute") || words.includes("nosound")
              ? null
              : (pendingSound(key)?.sound ??
                (isAudioVisual(file)
                  ? await stickerSound(file, signal)
                  : await keptSound(file, signal)));
          if (!sound) return await sendSticker(sharp, visual);
          pendingSounds.delete(key);
          return await sendSticker(
            sharp,
            await animatedSticker(sharp, visual),
            undefined,
            undefined,
            sound,
          );
        }
        case "steal": {
          const file = await media();
          if (!isImage(file)) return need("a sticker or image");
          const [pack, author] = text
            .split(/\s*[|,]\s*/)
            .map((part) => part.trim());
          const sharp = await loadSharp();
          const isWebp =
            file.kind === "sticker" || file.mimetype === "image/webp";
          const visual = isWebp ? file.data : await sticker(sharp, file, false);
          // A stolen sound sticker keeps its sound.
          const sound = await keptSound(file, signal);
          return await sendSticker(
            sharp,
            sound ? await animatedSticker(sharp, visual) : visual,
            pack || senderName || packName,
            author || senderName || authorName,
            sound ?? undefined,
          );
        }
        case "smeme": {
          if (!text)
            return reply(
              `Use ${prefix}smeme top text | bottom text with an image or sticker.\nExample: ${prefix}smeme when the code works | first try`,
            );
          const file = await media();
          if (!isImage(file)) return need("an image or sticker");
          const [top, bottom] = text.includes("|")
            ? text.split("|").map((part) => part.trim())
            : ["", text];
          const sharp = await loadSharp();
          return await sendSticker(
            sharp,
            await sticker(sharp, file, false, memeOverlay(top, bottom)),
          );
        }
        case "q": {
          const content = (text || quoted?.text || "").trim();
          if (!content)
            return reply(
              `Use ${prefix}q <text>, or reply to a message with ${prefix}q.`,
            );
          const useQuote = !text && Boolean(quoted);
          const profile = (await quoteProfile?.(useQuote)) ?? {
            name: useQuote ? "WhatsApp user" : senderName || "Me",
          };
          const sharp = await loadSharp();
          const data = await quoteSticker(sharp, { ...profile, text: content });
          return await sendSticker(sharp, data);
        }
        case "tomp4": {
          const file = await media();
          if (!isImage(file)) return need("an animated sticker or GIF");
          const sharp = await loadSharp();
          const pipeline = await image(sharp, file, { animated: true });
          const { pages = 1, delay = [] } = await pipeline.metadata();
          if (pages < 2)
            return reply(
              `That image is not animated. Use ${prefix}toimg instead.`,
            );
          // Plain frames are much quicker to pass on than a GIF.
          const { data: frames, info } = await pipeline
            .flatten({ background: "#ffffff" })
            .removeAlpha()
            .toColourspace("srgb")
            .raw()
            .toBuffer({ resolveWithObject: true });
          const total = delay.reduce((sum, value) => sum + (value || 100), 0);
          const rate = Math.min(60, Math.max(1, (1000 * pages) / total || 10));
          const video = await ffmpeg(
            frames,
            [
              "-movflags",
              "faststart",
              "-pix_fmt",
              "yuv420p",
              "-vf",
              "scale=trunc(iw/2)*2:trunc(ih/2)*2",
            ],
            "mp4",
            signal,
            readFile,
            [
              ...["-f", "rawvideo", "-pix_fmt", "rgb24"],
              ...["-s", `${info.width}x${info.height / pages}`],
              ...["-r", String(rate)],
            ],
          );
          return sendFile({
            type: "video",
            data: video,
            mimetype: "video/mp4",
            gifPlayback: true,
          });
        }
        case "toimg": {
          const file = await media();
          if (!isImage(file)) return need("a sticker");
          const sharp = await loadSharp();
          const data = await (await image(sharp, file)).png().toBuffer();
          return sendFile({ type: "image", data, mimetype: "image/png" });
        }
        case "togif": {
          const file = await media();
          if (!isImage(file)) return need("an animated sticker");
          const sharp = await loadSharp();
          const pipeline = await image(sharp, file, { animated: true });
          if (((await pipeline.metadata()).pages ?? 1) < 2)
            return reply(
              `That sticker is not animated. Use ${prefix}toimg instead.`,
            );
          return sendFile({
            type: "document",
            // Higher efforts take several times longer for the same picture.
            data: await pipeline.gif({ effort: 1 }).toBuffer(),
            mimetype: "image/gif",
            fileName: `${baseName(file, "sticker")}.gif`,
          });
        }
        case "topng":
        case "tojpg":
        case "towebp": {
          const file = await media();
          if (!isImage(file)) return need("an image or sticker");
          const sharp = await loadSharp();
          const pipeline = await image(sharp, file);
          const format = command.slice(2);
          const data = await (
            format === "png"
              ? pipeline.png({ compressionLevel: 9 })
              : format === "webp"
                ? pipeline.webp({ quality: 90 })
                : pipeline
                    .flatten({ background: "#ffffff" })
                    .jpeg({ quality: 92, mozjpeg: true })
          ).toBuffer();
          return sendFile({
            type: "document",
            data,
            mimetype: `image/${format === "jpg" ? "jpeg" : format}`,
            fileName: `${baseName(file, "image")}.${format}`,
          });
        }
        case "topdf": {
          const file = await media({ disk: true });
          if (!isImage(file)) {
            const result = await office(file, "pdf", signal, tempFile);
            if (!result) return need(`an image or ${officeHint("pdf")}`);
            return sendFile({
              type: "document",
              ...result,
              mimetype: "application/pdf",
              fileName: `${baseName(file, "document")}.pdf`,
            });
          }
          const sharp = await loadSharp();
          const jpeg = await (
            await image(sharp, file)
          )
            .flatten({ background: "#ffffff" })
            .jpeg({ quality: 90 })
            .toBuffer();
          const { width, height, channels } = await sharp(jpeg).metadata();
          return sendFile({
            type: "document",
            data: imagePdf(jpeg, width, height, channels),
            mimetype: "application/pdf",
            fileName: `${baseName(file, "image")}.pdf`,
          });
        }
        case "resize": {
          const size = /^(\d{1,5})(?:x(\d{1,5}))?$|^(\d{1,3})%$/i.exec(
            args[0] ?? "",
          );
          if (!size)
            return reply(
              `Use ${prefix}resize <width>x<height>, <width> or <percent>%\nExamples: ${prefix}resize 800x600 · ${prefix}resize 1080 · ${prefix}resize 50%`,
            );
          const file = await media();
          if (!isImage(file)) return need("an image");
          const sharp = await loadSharp();
          const pipeline = await image(sharp, file);
          const meta = await pipeline.metadata();
          const swap = (meta.orientation ?? 1) >= 5;
          const [sourceWidth, sourceHeight] = swap
            ? [meta.height, meta.width]
            : [meta.width, meta.height];
          const scale = size[3] ? Number(size[3]) / 100 : null;
          const width = scale
            ? Math.round(sourceWidth * scale)
            : Number(size[1]);
          const height = scale
            ? Math.round(sourceHeight * scale)
            : size[2]
              ? Number(size[2])
              : null;
          if (
            !(width >= 1 && width <= 8000) ||
            (height !== null && !(height >= 1 && height <= 8000))
          )
            return reply(
              "The new size must be between 1 and 8000 pixels per side.",
            );
          const data = await pipeline
            .resize(width, height, { fit: height ? "fill" : "inside" })
            .flatten({ background: "#ffffff" })
            .jpeg({ quality: 90, mozjpeg: true })
            .toBuffer();
          const result = await sharp(data).metadata();
          return sendFile({
            type: "document",
            data,
            mimetype: "image/jpeg",
            fileName: `${baseName(file, "image")}-${result.width}x${result.height}.jpg`,
            caption: `Resized to ${result.width} × ${result.height}`,
          });
        }
        case "compress": {
          const quality = args[0] ? Number(args[0]) : 60;
          if (!Number.isInteger(quality) || quality < 10 || quality > 95)
            return reply(
              `Use ${prefix}compress [quality], where quality is 10 to 95 (default 60).`,
            );
          const file = await media();
          if (!isImage(file)) return need("an image");
          const sharp = await loadSharp();
          const data = await (
            await image(sharp, file)
          )
            .resize(2560, 2560, { fit: "inside", withoutEnlargement: true })
            .flatten({ background: "#ffffff" })
            .jpeg({ quality, mozjpeg: true })
            .toBuffer();
          const saved = Math.round((1 - data.length / file.size) * 100);
          return sendFile({
            type: "document",
            data,
            mimetype: "image/jpeg",
            fileName: `${baseName(file, "image")}-compressed.jpg`,
            caption: `${sizeLabel(file.size)} → ${sizeLabel(data.length)}${saved > 0 ? ` (${saved}% smaller)` : ""}`,
          });
        }
        case "qr": {
          const content = text || quoted?.text;
          if (!content)
            return reply(
              `Use ${prefix}qr <text or link>, or reply to a message.`,
            );
          if (content.length > 1000)
            return reply("QR codes can hold up to 1,000 characters here.");
          const { default: QRCode } = await import("qrcode");
          const data = await QRCode.toBuffer(content, {
            type: "png",
            width: 640,
            margin: 2,
            errorCorrectionLevel: "M",
          });
          return sendFile({
            type: "image",
            data,
            mimetype: "image/png",
            caption: content.length > 200 ? undefined : content,
          });
        }
        case "tomp3": {
          const file = await media({ disk: true });
          if (!isAudioVisual(file))
            return need("a video, voice note or audio file");
          return await ffmpeg(
            file.path ?? file.data,
            ["-vn", "-c:a", "libmp3lame", "-b:a", "128k"],
            "mp3",
            signal,
            (path) => sendFile({ type: "audio", path, mimetype: "audio/mpeg" }),
          );
        }
        case "tovn": {
          const file = await media({ disk: true });
          if (!isAudioVisual(file)) return need("a video or audio file");
          return await ffmpeg(
            file.path ?? file.data,
            [
              "-vn",
              "-ac",
              "1",
              "-ar",
              "48000",
              "-c:a",
              "libopus",
              "-b:a",
              "64k",
            ],
            "ogg",
            signal,
            (path) =>
              sendFile({
                type: "audio",
                path,
                mimetype: "audio/ogg; codecs=opus",
                ptt: true,
              }),
          );
        }
        case "tofile": {
          const name = args[0] ?? "";
          const content = afterWords(rawText, 1) || quoted?.text;
          if (
            !/^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,79}\.[a-z0-9]{1,8}$/iu.test(
              name,
            ) ||
            !content
          )
            return reply(
              `Use ${prefix}tofile <name.ext> <text>, or reply to a message with ${prefix}tofile notes.txt`,
            );
          const extension = extname(name).slice(1).toLowerCase();
          return sendFile({
            type: "document",
            data: Buffer.from(content, "utf8"),
            mimetype: MIME_TYPES[extension] ?? "text/plain",
            fileName: name,
          });
        }
        case "todocx":
        case "toxlsx":
        case "topptx": {
          const target = command.slice(2);
          const file = await media({ disk: true });
          const result = await office(file, target, signal, tempFile);
          if (!result) return need(officeHint(target));
          return sendFile({
            type: "document",
            ...result,
            mimetype: OFFICE_OUTPUT_MIME[target],
            fileName: `${baseName(file, "document")}.${target}`,
            caption:
              officeType(file) === "pdf"
                ? "Converted from PDF: text is editable, but complex layouts may shift."
                : undefined,
          });
        }
        case "pdftoimg": {
          const file = await media({ disk: true });
          const result = await office(file, "png", signal, tempFile);
          if (!result) return need("a PDF file");
          return sendFile({
            type: "image",
            ...result,
            mimetype: "image/png",
            caption: "Page 1",
          });
        }
        case "totext": {
          const file = await media({ disk: true });
          const isDocument = OFFICE_TARGETS.txt.from.includes(officeType(file));
          if (!isTextFile(file) && !isDocument)
            return need("a text, PDF or Word file");
          const content = decodeText(
            isDocument
              ? (await office(file, "txt", signal)).data
              : file.path
                ? await readFile(file.path, { signal })
                : file.data,
          );
          if (!content.trim()) return reply("That file is empty.");
          const header = `📄 *${file.fileName ?? "Your file"}* · ${sizeLabel(file.size || Buffer.byteLength(content))}\n\n`;
          if (content.length <= 4000 - header.length)
            return reply(header + content);
          await reply(header + content.slice(0, 3900 - header.length));
          const rest = content.slice(3900 - header.length);
          return reply(
            rest.length > 3900
              ? `${rest.slice(0, 3800)}\n\n… ${(rest.length - 3800).toLocaleString("en-US")} more characters not shown.`
              : rest,
          );
        }
        case "csv2json":
        case "json2csv": {
          // Each row is on its own line.
          let input = rawText || quoted?.text;
          let file;
          if (!input) {
            file = await media();
            if (!isTextFile(file))
              return reply(
                `Use ${prefix}${command} <data>, or reply to a message or ${command === "csv2json" ? ".csv" : ".json"} file.`,
              );
            input = decodeText(file.data);
          }
          let output;
          if (command === "csv2json")
            output = JSON.stringify(parseCsv(input), null, 2);
          else {
            let value;
            try {
              value = JSON.parse(input);
            } catch {
              return reply("That is not valid JSON.");
            }
            output = toCsv(value);
          }
          const extension = command === "csv2json" ? "json" : "csv";
          if (output.length <= 3500) return reply(`\`\`\`${output}\`\`\``);
          return sendFile({
            type: "document",
            data: Buffer.from(output, "utf8"),
            mimetype: MIME_TYPES[extension],
            fileName: `${baseName(file, "data")}.${extension}`,
          });
        }
      }
    } catch (error) {
      if (error instanceof ConvertError) return reply(error.message);
      if (error.name === "CommandError") throw error;
      signal.throwIfAborted();
      log.warn({ err: error, command }, "file_convert_failed");
      return reply(
        "Could not convert that file. Check it is valid and try again.",
      );
    }
  },
};
