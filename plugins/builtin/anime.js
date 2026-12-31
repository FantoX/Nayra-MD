import { httpBytes, httpJson } from "../../src/core/http.js";
import { artwork, card } from "../../src/core/pictures.js";
import { translateText } from "../../src/core/translate.js";
import { medal } from "../../src/economy/format.js";
import { logText } from "../../src/logger.js";

const title = (row) =>
  logText(
    row.title?.english ?? row.title?.romaji ?? row.name?.full ?? row.name,
    140,
  );

// AniList descriptions carry HTML, link marks and hidden ~!spoilers!~.
function plain(value, max) {
  const words = String(value ?? "")
    // A label whose value is a spoiler goes with it.
    .replace(/(?:__[^_\n]+__:?[ \t]*)?~!.*?!~/gs, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^__([^_\n]+?):?__:?[ \t]*/gm, "▸ $1: ")
    .replace(/[_*]{2,}|\(Source:[^)]*\)/g, "")
    .split("\n")
    .map((line) => logText(line, max + 1))
    .filter(Boolean)
    .join("\n");
  return words.length > max
    ? `${words.slice(0, max).replace(/\s+\S*$/, "")}…`
    : words;
}

async function catalogSearch(command, text, signal) {
  const characters = command === "animechar";
  const ranking = command === "topanime";
  const field = characters ? "characters" : "media";
  const query = characters
    ? "query ($search: String!) { Page(perPage: 5) { characters(search: $search) { id name { full } description(asHtml: false) image { large } } } }"
    : "query ($search: String, $type: MediaType!, $sort: [MediaSort!], $size: Int!) { Page(perPage: $size) { media(search: $search, type: $type, isAdult: false, sort: $sort) { id title { english romaji } description(asHtml: false) episodes chapters averageScore status seasonYear genres coverImage { extraLarge large } } } }";
  const variables = characters
    ? { search: text }
    : {
        search: ranking ? null : text,
        type: command === "manga" ? "MANGA" : "ANIME",
        sort: [ranking ? "SCORE_DESC" : "SEARCH_MATCH"],
        size: ranking ? 10 : 5,
      };
  const result = await httpJson("https://graphql.anilist.co", {
    signal,
    max: 262_144,
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  const rows = result.data?.Page?.[field];
  if (!Array.isArray(rows)) throw new Error("Invalid anime response");
  return rows.filter((row) => row && title(row));
}

// The Dragon Ball catalogue is written in Spanish.
async function inEnglish(text, signal) {
  if (!text) return text;
  try {
    return (await translateText(text.slice(0, 1000), "es", "en", signal)).text;
  } catch {
    signal.throwIfAborted();
    return undefined;
  }
}
async function characterDetails(command, text, signal) {
  const isDbz = command === "dbz";
  const url = new URL(
    isDbz
      ? "https://dragonball-api.com/api/characters"
      : "https://dattebayo-api.onrender.com/characters",
  );
  url.searchParams.set("name", text);
  url.searchParams.set("limit", "5");
  const result = await httpJson(url.href, { signal, max: 262_144 });
  const rows = Array.isArray(result)
    ? result
    : isDbz
      ? result.items
      : result.characters;
  if (!Array.isArray(rows)) throw new Error("Invalid character response");
  const row =
    rows.find((entry) => title(entry).toLowerCase() === text.toLowerCase()) ??
    rows[0];
  if (!row) return { text: "No matching character found." };
  const details = isDbz
    ? [
        ["Race", row.race],
        ["Ki", row.ki],
        ["Maximum Ki", row.maxKi],
        ["Affiliation", row.affiliation],
        ["", await inEnglish(row.description, signal)],
      ]
    : [
        ["Village", row.personal?.affiliation],
        ["Anime debut", row.debut?.anime],
        ["Jutsu", row.jutsu],
      ];
  const short = (list) =>
    list.length > 6
      ? `${list.slice(0, 6).join(", ")} and ${list.length - 6} more`
      : list.join(", ");
  return {
    found: true,
    // Dragon Ball's own server takes half a minute for a picture; this image
    // proxy keeps small copies.
    image: isDbz
      ? row.image &&
        `https://images.weserv.nl/?${new URLSearchParams({ url: row.image, w: "700", output: "jpg" })}`
      : row.images?.[0],
    text: `👤 *${title(row)}*\n\n${details
      .flatMap(([label, value]) => {
        const item = logText(Array.isArray(value) ? short(value) : value, 480);
        return item ? [label ? `▸ *${label}:* ${item}` : `\n${item}`] : [];
      })
      .join("\n")}`,
  };
}

export default {
  name: "anime",
  commands: [
    {
      name: "anime",
      aliases: ["animesearch"],
      description: "Look up an anime by title",
    },
    { name: "manga", description: "Look up a manga by title" },
    {
      name: "animechar",
      aliases: ["character"],
      description:
        "Look up an anime or manga character. Also: dbz, narutochar, kakashi, megumin, shinobu",
    },
    { name: "topanime", description: "Show ten top-ranked anime" },
    {
      name: "dbz",
      listed: false,
      aliases: ["dbzchar"],
      description: "Look up a Dragon Ball character’s details",
    },
    {
      name: "narutochar",
      listed: false,
      description: "Look up a Naruto character’s details",
    },
    {
      name: "animequote",
      aliases: ["aquote"],
      description: "Get an anime quote, optionally by title",
    },
    {
      name: "waifu",
      aliases: ["avatar"],
      description: "Get a general-audience anime portrait",
    },
    {
      name: "neko",
      description: "Get a general-audience cat-eared anime portrait",
    },
    {
      name: "husbando",
      description: "Get a general-audience male anime portrait",
    },
    {
      name: "kitsune",
      aliases: ["foxgirl"],
      description: "Get a fox-eared anime portrait",
    },
    {
      name: "kakashi",
      listed: false,
      description: "Look up Kakashi Hatake and show a portrait when available",
    },
    {
      name: "megumin",
      listed: false,
      description: "Look up Megumin and show a portrait when available",
    },
    {
      name: "shinobu",
      listed: false,
      description: "Look up Shinobu Kocho and show a portrait when available",
    },
  ],
  async run({
    command,
    text,
    prefix,
    botName,
    signal,
    reply,
    show: clip,
    sendFile,
    log,
  }) {
    const show = (words, image) =>
      clip
        ? clip("cinema", words, { image })
        : image
          ? sendFile({
              type: "image",
              data: image,
              mimetype: "image/jpeg",
              caption: words,
            })
          : reply(words);
    const characterShortcuts = {
      kakashi: "Kakashi Hatake",
      megumin: "Megumin",
      shinobu: "Shinobu Kochou",
    };
    if (Object.hasOwn(characterShortcuts, command)) {
      text = characterShortcuts[command];
      command = "animechar";
    }
    const character = command === "animechar";
    const top = command === "topanime";
    if (["waifu", "neko", "husbando", "kitsune"].includes(command)) {
      let data;
      try {
        const result = await httpJson(`https://nekos.best/api/v2/${command}`, {
          signal,
          max: 24_576,
        });
        const bytes = await httpBytes(result.results?.[0]?.url, {
          signal,
          hosts: ["nekos.best"],
        });
        const { default: sharp } = await import("sharp");
        data = await sharp(bytes, { limitInputPixels: 50_000_000 })
          .resize(800, 800, { fit: "inside", withoutEnlargement: true })
          .jpeg()
          .toBuffer();
      } catch (err) {
        signal.throwIfAborted();
        log.warn({ err }, "anime_image_failed");
        return reply("The anime image service is unavailable right now.");
      }
      return sendFile({
        type: "image",
        data,
        mimetype: "image/jpeg",
        caption: `🌸 *${command[0].toUpperCase()}${command.slice(1)}*\n_Art from nekos.best_`,
      });
    }
    if (command === "animequote") {
      if (text.length > 120)
        return reply(
          `Use ${prefix}animequote [anime title up to 120 characters].`,
        );
      let line, image;
      try {
        const url = new URL("https://api.animechan.io/v1/quotes/random");
        if (text) url.searchParams.set("anime", text);
        const result = await httpJson(url.href, { signal, max: 32_768 });
        const quote = result.data;
        const words = logText(quote?.content, 600);
        if (words) {
          line = `💬 _"${words}"_\n\n— *${logText(quote.character?.name, 100)}*, ${logText(quote.anime?.name, 120)}`;
          // Longer quotes would be too small to read on a picture.
          if (words.length <= 220)
            image = await card("promptCard", ["quote", words, botName], {
              signal,
              log,
            });
        }
      } catch (err) {
        signal.throwIfAborted();
        log.warn({ err }, "anime_quote_failed");
        return reply(
          "The quote provider is unavailable or rate-limited. Try again later.",
        );
      }
      return line ? show(line, image) : reply("No quote found.");
    }
    if (!top && (!text || text.length > 120))
      return reply(`Use ${prefix}${command} <name up to 120 characters>.`);
    let rows;
    try {
      if (["dbz", "narutochar"].includes(command)) {
        const details = await characterDetails(command, text, signal);
        return details.found
          ? await show(
              details.text,
              await artwork(details.image, { signal, log }),
            )
          : await reply(details.text);
      }
      rows = await catalogSearch(command, text, signal);
    } catch (err) {
      signal.throwIfAborted();
      log.warn({ err }, "anime_lookup_failed");
      return reply("The anime catalog is unavailable. Try again shortly.");
    }
    if (!rows.length) return reply("No matching entries found.");
    const cover = (row, options) =>
      artwork(
        row.image?.large ?? row.coverImage?.extraLarge ?? row.coverImage?.large,
        { signal, log, ...options },
      );
    if (top) {
      const best = rows.slice(0, 10);
      const covers = await Promise.all(
        best.map((row) =>
          cover({ coverImage: { large: row.coverImage?.large } }),
        ),
      );
      return show(
        `🏆 *TOP ANIME*\n_Highest rated on AniList_\n\n${best
          .map(
            (row, index) =>
              `${medal(index)} *${title(row)}*${Number.isFinite(row.averageScore) ? ` · ⭐ ${row.averageScore}` : ""}`,
          )
          .join("\n")}\n\n💡 \`${prefix}anime <title>\``,
        // The numbers on the posters are places, so they need every cover.
        covers.every(Boolean)
          ? await card("posterCard", [covers], { signal, log })
          : undefined,
      );
    }
    const row =
      rows.find((entry) => title(entry).toLowerCase() === text.toLowerCase()) ??
      rows[0];
    const count = (value, word) =>
      Number.isInteger(value) && `${value} ${word}${value === 1 ? "" : "s"}`;
    const status = logText(row.status, 40).toLowerCase().replaceAll("_", " ");
    const caption = [
      `${character ? "👤" : command === "manga" ? "📚" : "🎬"} *${title(row)}*`,
      [
        Number.isFinite(row.averageScore) &&
          `⭐ *Score:* ${row.averageScore}/100`,
        row.episodes && `🎞️ *Length:* ${count(row.episodes, "episode")}`,
        row.chapters && `📖 *Length:* ${count(row.chapters, "chapter")}`,
        (status || row.seasonYear) &&
          `📅 *Status:* ${[status, row.seasonYear].filter(Boolean).join(" · ")}`,
        Array.isArray(row.genres) &&
          row.genres.length &&
          `🎭 *Genres:* ${logText(row.genres.slice(0, 4).join(", "), 100)}`,
      ]
        .filter(Boolean)
        .join("\n"),
      plain(row.description, 600),
      Number.isSafeInteger(row.id) &&
        `🔗 https://anilist.co/${character ? "character" : command}/${row.id}`,
    ]
      .filter(Boolean)
      .join("\n\n");
    return show(caption, await cover(row));
  },
};
