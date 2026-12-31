import { setTimeout as delay } from "node:timers/promises";
import { httpBytes, httpJson } from "../../src/core/http.js";
import { artwork } from "../../src/core/pictures.js";
import { youtubeThumbnail } from "../../src/downloaders/youtube-preview.js";
import { researchSearch, scrapeSearch } from "../../src/core/web-search.js";

const clip = (value, max = 250) =>
  String(value ?? "")
    .replace(/<[^>]*>/g, "")
    .slice(0, max);
const key = (name) => {
  const value = process.env[name]?.trim();
  if (!value)
    throw Object.assign(new Error("This search isn't set up on this bot."), {
      setup: true,
    });
  return value;
};
const endpoint = (base, params) => `${base}?${new URLSearchParams(params)}`;
const noResults = (query) => `No results found for "${query}".`;
const giphyHosts = [
  "media.giphy.com",
  "i.giphy.com",
  ...Array.from({ length: 5 }, (_, i) => `media${i}.giphy.com`),
];

// Asks Wikipedia or Wikimedia Commons, once more when they are busy.
async function wikimedia(host, params, signal) {
  const url = endpoint(`https://${host}/w/api.php`, {
    action: "query",
    format: "json",
    ...params,
  });
  for (let attempt = 0; ; attempt++) {
    let failure;
    try {
      const result = await httpJson(url, { signal });
      if (!result.error) return Object.values(result.query?.pages ?? {});
      failure = new Error(result.error.info ?? "Wikimedia search failed");
    } catch (error) {
      failure = error;
    }
    signal.throwIfAborted();
    if (attempt) throw Object.assign(failure, { busy: true });
    await delay(1_500, undefined, { signal });
  }
}
// Scrapes search engines first, then falls back to AI web research, and to
// Wikipedia when there is no AI.
async function web(query, { signal, log, reply, show }) {
  const { engine, results } = await scrapeSearch(query, { signal, log });
  if (results.length)
    return show(
      "search",
      `🔎 *WEB SEARCH*\n_${clip(query, 160)} · ${engine}_\n\n${results.map((row, i) => `*${i + 1}. ${clip(row.title, 160)}*${row.snippet ? `\n${clip(row.snippet, 300)}` : ""}\n🔗 ${clip(row.url, 350)}`).join("\n\n")}`,
    );
  const notes = await researchSearch(query, signal).catch((err) => {
    signal.throwIfAborted();
    log.warn({ err }, "web_research_failed");
  });
  if (notes)
    return show(
      "search",
      `🔎 *WEB SEARCH*\n_${clip(query, 160)}_\n\n${clip(notes, 3500)}`,
    );
  const pages = await wikimedia(
    "en.wikipedia.org",
    {
      generator: "search",
      gsrsearch: query,
      gsrlimit: "4",
      prop: "extracts|info",
      exintro: "1",
      explaintext: "1",
      exsentences: "2",
      inprop: "url",
    },
    signal,
  );
  return pages.length
    ? show(
        "search",
        `🔎 *WEB SEARCH*\n_${clip(query, 160)} · Wikipedia_\n\n${pages
          .sort((a, b) => a.index - b.index)
          .map(
            (page, i) =>
              `*${i + 1}. ${clip(page.title, 160)}*${page.extract ? `\n${clip(page.extract, 300)}` : ""}\n🔗 ${clip(page.fullurl, 350)}`,
          )
          .join("\n\n")}`,
      )
    : reply(noResults(query));
}
import { botNameOf } from "../../src/core/bot-name.js";
async function youtube(query, context) {
  const rows = (await context.youtubeSearch(query)).slice(0, 5);
  if (!rows.length) return context.reply(noResults(query));
  const image = await youtubeThumbnail(rows[0].thumbnail, context);
  return context.interactive({
    text: `🔎 *${botNameOf(context.botName)} · YouTube Search*\n\n*${clip(query, 160)}* · ${rows.length} ${rows.length === 1 ? "result" : "results"}\n\n${rows.map((row, i) => `${i + 1}. *${clip(row.title, 180)}*\n${[row.channel && `👤 ${clip(row.channel, 100)}`, row.duration && `⏱️ ${clip(row.duration, 32)}`].filter(Boolean).join(" · ")}\n🔗 ${row.url}`).join("\n\n")}`,
    fallbackText: `Send *${context.prefix}play <link>* with any video link above.`,
    ...(image ? { image } : {}),
    listTitle: "Choose video",
    compactList: true,
    sections: [
      {
        title: "YouTube results",
        rows: rows.map((row, i) => ({
          text: `${i + 1}. ${clip(row.title, 36)}`,
          command: `play ${row.url}`,
        })),
      },
    ],
  });
}
async function wallpaper(query, signal, sendFile, reply) {
  const pages = await wikimedia(
    "commons.wikimedia.org",
    {
      generator: "search",
      gsrnamespace: "6",
      gsrlimit: "5",
      gsrsearch: `${query} filetype:bitmap`,
      prop: "imageinfo",
      iiprop: "url|mime|extmetadata",
      iiurlwidth: "1600",
    },
    signal,
  );
  const page = pages
    .sort((a, b) => a.index - b.index)
    .find((row) => /^image\/(?:jpeg|png|webp)$/.test(row.imageinfo?.[0]?.mime));
  if (!page) return reply(noResults(query));
  const info = page.imageinfo[0];
  const data = await httpBytes(info.thumburl ?? info.url, {
    signal,
    hosts: ["upload.wikimedia.org", "thumb.wikimedia.org"],
  });
  const { default: sharp } = await import("sharp");
  const image = await sharp(data, { limitInputPixels: 16_000_000 })
    .rotate()
    .resize(1600, 1600, { fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 85 })
    .toBuffer();
  return sendFile({
    type: "image",
    data: image,
    mimetype: "image/jpeg",
    caption: `${clip(page.title, 180)}\n${clip(info.extmetadata?.Artist?.value, 180)} · ${clip(info.extmetadata?.LicenseShortName?.value, 80)}\n${clip(info.descriptionurl, 500)}\nSource: Wikimedia Commons`,
  });
}
// Wikipedia describes a film as "2010 film by Christopher Nolan". Starting with
// a year leaves out people, studios and film series.
const FILM = /^(?:19|20)\d\d\b.*\b(?:film|movie)\b/i;
const NOT_A_FILM = /festival|soundtrack|album|score|ceremony|awards?\b/i;
async function movie(query, { signal, log, reply, show }) {
  const pages = await wikimedia(
    "en.wikipedia.org",
    {
      generator: "search",
      gsrsearch: `${query} film`,
      gsrlimit: "10",
      prop: "pageimages|description|extracts|info",
      piprop: "thumbnail",
      pithumbsize: "500",
      pilicense: "any",
      exintro: "1",
      explaintext: "1",
      exsentences: "3",
      inprop: "url",
    },
    signal,
  );
  const films = pages
    .filter(
      (page) =>
        FILM.test(page.description ?? "") &&
        !NOT_A_FILM.test(page.description) &&
        /^https:\/\/en\.wikipedia\.org\//.test(page.fullurl ?? ""),
    )
    .sort((a, b) => a.index - b.index);
  const [best, ...others] = films;
  if (!best) return reply(noResults(query));
  const title = (page) => clip(page.title.replace(/ \([^)]*film\)$/, ""), 140);
  const text = [
    `🎬 *${title(best)}*`,
    `_${clip(best.description, 160)}_`,
    ...(best.extract
      ? ["", clip(best.extract.replace(/\s+/g, " ").trim(), 1200)]
      : []),
    "",
    `🔗 ${clip(best.fullurl, 400)}`,
    ...(others.length
      ? [
          "",
          "*Other matches*",
          ...others
            .slice(0, 3)
            .map((page) => `• ${title(page)} · ${clip(page.description, 90)}`),
        ]
      : []),
    "",
    "Source: Wikipedia",
  ].join("\n");
  const image = await artwork(best.thumbnail?.source, { signal, log });
  return show("cinema", text, { image });
}
async function ringtone(query, { signal, sendFile, reply }) {
  const result = await httpJson(
    endpoint("https://freesound.org/apiv2/search/", {
      query,
      filter: "duration:[0.1 TO 30]",
      page_size: "5",
      fields: "id,name,username,license,url,previews,duration",
    }),
    { signal, headers: { Authorization: `Token ${key("FREESOUND_API_KEY")}` } },
  );
  const row = result.results?.find(
    (row) =>
      row.previews?.["preview-hq-mp3"] || row.previews?.["preview-lq-mp3"],
  );
  if (!row) return reply(noResults(query));
  const data = await httpBytes(
    row.previews["preview-hq-mp3"] || row.previews["preview-lq-mp3"],
    {
      signal,
      hosts: ["cdn.freesound.org", "freesound.org"],
    },
  );
  await reply(
    `🔔 *${clip(row.name, 180)}*\n⏱️ ${clip(row.duration, 20)}s · 👤 ${clip(row.username, 80)} · Freesound\n📜 ${clip(row.license, 250)}\n🔗 ${clip(row.url, 300)}`,
  );
  return sendFile({ type: "audio", data, mimetype: "audio/mpeg" });
}
async function sticker(query, context) {
  const result = await httpJson(
    endpoint("https://api.giphy.com/v1/stickers/search", {
      api_key: key("GIPHY_API_KEY"),
      q: query,
      limit: "5",
      rating: "g",
    }),
    { signal: context.signal },
  );
  const row = result.data?.find((row) => row.images?.fixed_width?.url);
  if (!row) return context.reply(noResults(query));
  const data = await httpBytes(row.images.fixed_width.url, {
    signal: context.signal,
    hosts: giphyHosts,
  });
  await context.reply(
    `${clip(row.title, 140)}\nPowered by GIPHY\n${clip(row.url, 350)}`,
  );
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
      mimetype: "image/gif",
    }),
  });
}

export default {
  name: "search",
  commands: [
    {
      name: "google",
      aliases: ["search"],
      description: "Search the web",
    },
    {
      name: "yts",
      aliases: ["ytsearch", "youtubesearch"],
      description: "Search YouTube videos",
    },
    {
      name: "ringtone",
      requires: ["FREESOUND_API_KEY"],
      description: "Find a short Freesound audio preview",
    },
    {
      name: "stickers",
      requires: ["GIPHY_API_KEY"],
      aliases: ["stickerpack", "spack"],
      description: "Browse matching GIPHY stickers and tap an item",
    },
    {
      name: "movie",
      description: "Show a movie's poster and what it's about",
    },
    {
      name: "stickersearch",
      requires: ["GIPHY_API_KEY"],
      aliases: ["getsticker"],
      description: "Find a GIPHY sticker",
    },
    {
      name: "wallpaper",
      aliases: ["wall", "image", "gimage", "googleimage"],
      description: "Find a Wikimedia Commons image",
    },
    {
      name: "gif",
      requires: ["GIPHY_API_KEY"],
      aliases: ["gifsearch"],
      description: "Find a GIPHY animation",
    },
  ],
  async run(ctx) {
    const { command, text, prefix, reply, signal, sendFile, log } = ctx;
    const context = {
      ...ctx,
      show: ctx.show ?? ((scene, words, options) => reply(words, options)),
    };
    const query = text.trim();
    if (!query || query.length > 160)
      return reply(
        `Use ${prefix}${command} <search terms up to 160 characters>`,
      );
    try {
      if (command === "google") return await web(query, context);
      if (command === "yts") return await youtube(query, context);
      if (command === "wallpaper")
        return await wallpaper(query, signal, sendFile, reply);
      if (command === "ringtone") return await ringtone(query, context);
      if (command === "movie") return await movie(query, context);
      if (command === "stickers") {
        const picked = /^item ([a-zA-Z0-9]{4,40})$/.exec(query)?.[1];
        if (picked) {
          const result = await httpJson(
            endpoint(`https://api.giphy.com/v1/stickers/${picked}`, {
              api_key: key("GIPHY_API_KEY"),
            }),
            { signal, max: 65_536 },
          );
          const row = result.data;
          if (row?.id !== picked || row.rating !== "g")
            return reply("That sticker is unavailable.");
          const data = await httpBytes(row.images?.fixed_width?.url, {
            signal,
            hosts: giphyHosts,
          });
          const { default: convert } = await import("./file-convert.js");
          return convert.run({
            ...context,
            command: "sticker",
            args: [],
            text: "",
            media: async () => ({ kind: "image", data, mimetype: "image/gif" }),
          });
        }
        const result = await httpJson(
          endpoint("https://api.giphy.com/v1/stickers/search", {
            api_key: key("GIPHY_API_KEY"),
            q: query,
            limit: "3",
            rating: "g",
          }),
          { signal, max: 131_072 },
        );
        const items = (Array.isArray(result.data) ? result.data : [])
          .slice(0, 3)
          .filter((row) => /^[a-zA-Z0-9]{4,40}$/.test(row?.id ?? ""));
        if (!items.length) return reply(noResults(query));
        return context.interactive({
          text: `🎞️ *GIPHY STICKERS*\n\n${items.map((item, i) => `${i + 1}. ${clip(item.title, 120)}`).join("\n")}`,
          buttons: items.map((item, i) => ({
            text: `Send sticker ${i + 1}`,
            command: `stickers item ${item.id}`,
          })),
        });
      }
      if (command === "gif") {
        const result = await httpJson(
          endpoint("https://api.giphy.com/v1/gifs/search", {
            api_key: key("GIPHY_API_KEY"),
            q: query,
            rating: "g",
            limit: "5",
          }),
          { signal },
        );
        const item = result.data?.find((row) => row.images?.fixed_width?.mp4);
        if (!item) return reply(noResults(query));
        const data = await httpBytes(item.images.fixed_width.mp4, {
          signal,
          hosts: giphyHosts,
        });
        if (data.toString("ascii", 4, 8) !== "ftyp")
          throw new Error("Invalid animation file");
        return await sendFile({
          type: "video",
          data,
          mimetype: "video/mp4",
          gifPlayback: true,
          caption: `🎞️ ${clip(item.title, 140)}\nPowered by GIPHY`,
        });
      }
      return await sticker(query, context);
    } catch (error) {
      signal.throwIfAborted();
      log.warn({ err: error, command }, "search_failed");
      return reply(
        error.setup
          ? error.message
          : error.busy
            ? "The site I search is busy right now. Try again in a minute."
            : "Search is unavailable right now. Try again later.",
      );
    }
  },
};
