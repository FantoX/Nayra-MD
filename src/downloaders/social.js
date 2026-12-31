import { setTimeout as delay } from "node:timers/promises";
import { CommandError } from "../core/moderation.js";
import { botNameOf } from "../core/bot-name.js";
import { downloadBytes, publicUrl } from "../plugins/download.js";
import { logText } from "../logger.js";
import { fetchItem } from "./post-media.js";
import { hasHost, missing, sites } from "./sites.js";

// The first link of a message that Nayra can download, and what follows it.
function linkIn(text, hosts) {
  for (const match of String(text ?? "").matchAll(/https?:\/\/[^\s<>]+/gi)) {
    let url;
    try {
      url = publicUrl(
        match[0].replace(/^http:/i, "https:").replace(/[)\],.!]+$/, ""),
      );
    } catch {
      continue;
    }
    if (url.port || !hasHost(url, hosts)) continue;
    if (url.pathname === "/" && !url.search && !url.hash) continue;
    return { url, rest: text.slice(match.index + match[0].length) };
  }
}

export function platformFor(input) {
  if (linkIn(input, ["instagram.com"])) return "igdl";
  return Object.keys(sites).find((name) => linkIn(input, sites[name].hosts));
}

export async function socialDownload(
  command,
  input,
  {
    prefix,
    signal,
    log,
    reply,
    sendFile,
    tempFile,
    interactive,
    youtubeDownload,
  },
  { read = downloadBytes } = {},
) {
  const platform = sites[command];
  const found = linkIn(input, platform.hosts);
  // `#2` or a number after the link picks a picture or video of the post.
  const chosen = found
    ? /^\s*#?(\d{1,2})\s*$/.exec(found.rest)?.[1]
    : /\s#(\d{1,2})$/.exec(input)?.[1];
  const words = input.replace(/\s#\d{1,2}$/, "").trim();
  const source =
    found?.url ??
    (platform.search && words && words.length <= 100 && !/:\/\//.test(words)
      ? words
      : undefined);
  if (!source)
    return reply(
      platform.search
        ? `Use ${prefix}${command} <${platform.name} link or search words>, or reply to a link.`
        : `Use ${prefix}${command} <${platform.name} link>, or reply to a link.`,
    );
  const index = chosen === undefined ? 1 : Number(chosen);
  let post, file;
  for (let attempt = 1; !file; attempt++)
    try {
      post = await platform.open(source, { hosts: platform.hosts, signal });
      if (post.song) break;
      if (!post.items.length)
        return reply(`This ${platform.name} post has no pictures or videos.`);
      if (index < 1 || index > post.items.length)
        return reply(
          post.items.length === 1
            ? "This post has only one picture or video."
            : `Choose a number from 1 to ${post.items.length}.`,
        );
      file = await fetchItem(post.items[index - 1], platform, {
        read,
        signal,
        tempFile,
        log,
      });
    } catch (err) {
      signal.throwIfAborted();
      if (err.name === "CommandError") throw err;
      if ([404, 410].includes(err.status)) throw missing(platform.name);
      log.warn({ err, provider: platform.name }, "social_media_lookup_failed");
      // Media links go stale quickly, so a fresh look at the post often helps.
      if (post && attempt === 1) {
        await delay(1_500, undefined, { signal });
        continue;
      }
      return reply(
        `I couldn't download that from ${platform.name}. Check that the link opens without signing in, then try again.`,
      );
    }
  if (post.song) {
    await reply(
      found
        ? `🎧 *${logText(post.song, 160)}*\nSpotify doesn't allow downloads, so I'm getting this song from YouTube.`
        : `🎧 Looking for *${logText(post.song, 160)}* on YouTube…`,
    );
    const menu = await youtubeDownload("mp3", [post.song.slice(0, 160)]);
    if (menu) await interactive(menu);
    return;
  }
  const total = post.items.length;
  const title = logText(post.items[index - 1].title || post.title, 160);
  await sendFile({
    ...file,
    ...(file.type === "audio"
      ? {}
      : {
          caption: [
            `⬇️ *${botNameOf(context.botName)} · ${platform.name}*${total > 1 ? ` · ${index}/${total}` : ""}`,
            title,
          ]
            .filter(Boolean)
            .join("\n"),
        }),
  });
  const link = found && (post.link ?? source.origin + source.pathname);
  // Buttons can only carry short commands.
  if (total > 1 && (link ?? words).length <= 80) {
    signal.throwIfAborted();
    const go = (number) =>
      found ? `${command} ${link} ${number}` : `${command} ${words} #${number}`;
    await interactive({
      text: `*${platform.name}* · ${index} of ${total}\n${found ? "This post has more pictures or videos." : "Want to see another one?"}`,
      public: true,
      buttons: [
        { text: "⬅️ Previous", command: go(index === 1 ? total : index - 1) },
        { text: "Next ➡️", command: go(index === total ? 1 : index + 1) },
      ],
    });
  }
}
