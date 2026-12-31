import { execFile } from "node:child_process";
import { mkdtempDisposable, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { delimiter, dirname, isAbsolute, join } from "node:path";
import { promisify } from "node:util";

const require = createRequire(import.meta.url);
const exec = promisify(execFile);

export const ffmpegPath = join(
  dirname(require.resolve("ffmpeg-static")),
  process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg",
);
// Libraries that start plain "ffmpeg", as Baileys does for video previews, find
// this one first too, so nothing depends on FFmpeg being installed.
const folders = (process.env.PATH ?? "").split(delimiter).filter(Boolean);
if (folders[0] !== dirname(ffmpegPath))
  process.env.PATH = [dirname(ffmpegPath), ...folders].join(delimiter);
export const ffmpegUnavailable =
  "Bundled FFmpeg is unavailable. Ask the bot owner to run npm rebuild ffmpeg-static.";

// The first picture of a video as JPEG. The start of the file is enough.
export async function firstFrame(video, signal) {
  const job = exec(
    ffmpegPath,
    "-hide_banner -loglevel error -i pipe:0 -frames:v 1 -c:v mjpeg -q:v 3 -f image2pipe pipe:1".split(
      " ",
    ),
    {
      encoding: "buffer",
      maxBuffer: 20_000_000,
      timeout: 5_000,
      windowsHide: true,
      signal,
    },
  );
  // FFmpeg stops reading as soon as it has the picture.
  job.child.stdin.on("error", () => {});
  job.child.stdin.end(video);
  return (await job).stdout;
}

// Clips 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ sends often stay in memory, so their preview is made once.
const previews = new WeakMap();

export async function withVideoThumbnail(content, signal) {
  const { video, jpegThumbnail } = content;
  if (!video || jpegThumbnail !== undefined) return content;
  if (previews.has(video))
    return { ...content, jpegThumbnail: previews.get(video) };

  let thumbnail = null;
  try {
    await using directory = Buffer.isBuffer(video)
      ? await mkdtempDisposable(join(tmpdir(), "nayra-video-thumb-"))
      : undefined;
    const input = directory ? join(directory.path, "input") : video.url;
    if (typeof input === "string" && isAbsolute(input)) {
      if (directory) await writeFile(input, video, { signal });
      const { stdout } = await exec(
        ffmpegPath,
        [
          "-loglevel",
          "error",
          "-nostdin",
          "-protocol_whitelist",
          "file,pipe",
          // The key frames of the start are quick to read, and one of them
          // shows more than a video that opens in black.
          "-skip_frame",
          "nokey",
          "-t",
          "10",
          "-i",
          input,
          "-map",
          "0:v:0",
          "-frames:v",
          "1",
          // Sharp enough to look like the video before it is downloaded, at
          // around 3 KB.
          "-vf",
          "thumbnail=12,scale=160:160:force_original_aspect_ratio=decrease:force_divisible_by=2",
          "-q:v",
          "6",
          "-c:v",
          "mjpeg",
          "-f",
          "image2pipe",
          "pipe:1",
        ],
        {
          encoding: "buffer",
          maxBuffer: 64 * 1024,
          timeout: 5000,
          windowsHide: true,
          signal,
        },
      );
      if (stdout.length) {
        thumbnail = stdout;
        if (Buffer.isBuffer(video)) previews.set(video, thumbnail);
      }
    }
  } catch {
    signal?.throwIfAborted();
  }
  return { ...content, jpegThumbnail: thumbnail };
}
