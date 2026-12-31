import { randomBytes, randomInt } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { isTransient, messageContext } from "./identity.js";
import { findMedia, readMedia } from "./media.js";
import { botNameOf } from "./bot-name.js";
import { CommandError } from "./moderation.js";

async function preparePhoto(download, photo, tempFile, signal) {
  try {
    const { path } = await readMedia(download, [photo], {
      signal,
      destination: await tempFile(),
    });
    const { default: sharp } = await import("sharp");
    const image = sharp(path, { limitInputPixels: 50_000_000 });
    const { format, pages } = await image.metadata();
    if (!["jpeg", "png", "webp"].includes(format) || pages > 1)
      throw new CommandError("Send a still JPEG, PNG or WebP photo.");
    const data = await image
      .rotate()
      .resize(2560, 2560, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 90 })
      .toBuffer();
    signal.throwIfAborted();
    return data;
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof CommandError) throw error;
    throw new CommandError(
      "Could not read the photo. Send it again as an image.",
    );
  }
}

export async function stageBroadcast({
  args,
  rawText,
  message,
  details = {},
  download,
  tempFile,
  chat,
  isGroup,
  drafts,
  send,
  members,
  pause = (ms, signal) => delay(ms, undefined, { signal }),
  takeOutbound,
  signal,
  log,
  prefix,
  botName,
}) {
  if (isGroup)
    throw new CommandError(
      `Prepare group announcements in a private chat with ${botNameOf(botName)}.`,
    );
  const groups = [
    ...new Set(
      (process.env.BROADCAST_GROUPS ?? "")
        .split(",")
        .map((id) => id.trim())
        .filter(Boolean),
    ),
  ];
  if (
    !groups.length ||
    groups.length > 10 ||
    groups.some((id) => !/^\d{10,24}@g\.us$/.test(id))
  )
    throw new CommandError(
      "Configure one to ten approved group IDs in BROADCAST_GROUPS to enable announcements.",
    );
  if (args[0] === "send" && args.length === 2) {
    const draft = drafts.get(args[1]);
    if (!draft || draft.chat !== chat || draft.groups.join() !== groups.join())
      throw new CommandError(
        "This preview expired or the recipient list changed. Create a fresh preview.",
      );
    drafts.del(args[1]);
    let content = { text: draft.text };
    let options;
    if (draft.image) {
      const path = await tempFile("jpg");
      await writeFile(path, draft.image, { flag: "wx", mode: 0o600, signal });
      content = { image: { url: path }, caption: draft.text };
      options = { mediaCache: new Map() };
    }
    let sent = 0;
    for (const [index, id] of groups.entries()) {
      signal.throwIfAborted();
      if (index) await pause(randomInt(1000, 4001), signal);
      let mentions = [];
      try {
        mentions = await members(id);
      } catch (err) {
        signal.throwIfAborted();
        log.warn({ err }, "broadcast_members_unavailable");
      }
      try {
        takeOutbound();
        await send(id, { ...content, mentions }, options);
        sent++;
      } catch (err) {
        signal.throwIfAborted();
        log.warn({ err }, "broadcast_delivery_failed");
      }
    }
    return {
      text: `Announcement accepted for ${sent}/${groups.length} configured groups.`,
    };
  }
  const usage = {
    text: `Use ${prefix}broadcast preview <announcement up to 800 characters>. Attach a photo or reply to one to include it.`,
  };
  if (args[0] !== "preview") return usage;
  const attached = findMedia(details.content);
  const quoted = details.quoted;
  const media = attached ?? findMedia(quoted?.content);
  if (!attached && !quoted && messageContext(details.content)?.quotedMessage)
    throw new CommandError(
      "Reply to a photo in this private chat or attach it again.",
    );
  if (media && media.kind !== "image")
    throw new CommandError("Broadcasts support text and photos only.");
  if (
    media &&
    (attached
      ? message?.key?.isViewOnce || isTransient(message?.message)
      : quoted.transient)
  )
    throw new CommandError(
      "Use a regular photo. View-once or disappearing photos cannot be broadcast.",
    );
  const caption = (rawText ?? args.join(" ")).slice("preview".length).trim();
  const text = (caption || (!attached && media && quoted.text) || "")
    .replace(/\r\n?/g, "\n")
    .replace(/[^\S\n]+/gu, " ")
    .replace(/(?!\n)[\p{Cc}\p{Bidi_Control}]/gu, "")
    .trim();
  if ((!text && !media) || text.length > 800) return usage;
  const image = media
    ? await preparePhoto(
        download,
        attached ? details.content : quoted.content,
        tempFile,
        signal,
      )
    : undefined;
  const id = randomBytes(6).toString("hex");
  drafts.set(id, { chat, groups, text, image });
  return {
    ...(image && { image, requireImage: true }),
    text: `📣 *${image ? "Photo" : "Announcement"} preview*\n${groups.length} configured group${groups.length === 1 ? "" : "s"}\n\n${text || "Photo only · no caption"}\n\nConfirm within two minutes.`,
    buttons: [{ text: "Send announcement", command: `broadcast send ${id}` }],
  };
}
