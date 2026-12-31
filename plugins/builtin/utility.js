import { randomInt, randomUUID } from "node:crypto";
import { httpBytes } from "../../src/core/http.js";
import { replyTextResult } from "../../src/core/media.js";
import { card } from "../../src/core/pictures.js";

class CalcError extends Error {}

const FUNCTIONS = {
  sqrt: Math.sqrt,
  cbrt: Math.cbrt,
  abs: Math.abs,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  ln: Math.log,
  log: Math.log10,
  log2: Math.log2,
  exp: Math.exp,
  round: Math.round,
  floor: Math.floor,
  ceil: Math.ceil,
  min: Math.min,
  max: Math.max,
  pow: Math.pow,
};
const CONSTANTS = { pi: Math.PI, e: Math.E, tau: 2 * Math.PI };

function tokenize(source) {
  const tokens = [];
  const pattern =
    /\s*(?:(\d+(?:\.\d*)?(?:e[-+]?\d+)?|\.\d+(?:e[-+]?\d+)?)|([a-z][a-z0-9]*)|(\*\*|[-+*/%^(),!]))/giy;
  const normalized = source
    .replaceAll("×", "*")
    .replaceAll("÷", "/")
    .replaceAll("−", "-")
    .replaceAll("π", "pi")
    .replace(/(\d),(?=\d{3}\b)/g, "$1");
  while (pattern.lastIndex < normalized.length) {
    const start = pattern.lastIndex;
    const match = pattern.exec(normalized);
    if (!match) {
      if (!normalized.slice(start).trim()) break;
      throw new CalcError(`Unexpected "${normalized.slice(start).trim()[0]}".`);
    }
    if (match[1]) tokens.push({ type: "number", value: Number(match[1]) });
    else if (match[2])
      tokens.push({ type: "name", value: match[2].toLowerCase() });
    else if (match[3])
      tokens.push({ type: "op", value: match[3] === "**" ? "^" : match[3] });
  }
  return tokens;
}

function evaluate(source) {
  const tokens = tokenize(source);
  let index = 0;
  const peek = () => tokens[index];
  const isOp = (value) => peek()?.type === "op" && peek().value === value;
  const expect = (value) => {
    if (!isOp(value)) throw new CalcError(`Expected "${value}".`);
    index++;
  };
  function expression() {
    let value = term();
    while (isOp("+") || isOp("-"))
      value = tokens[index++].value === "+" ? value + term() : value - term();
    return value;
  }
  function term() {
    let value = unary();
    while (isOp("*") || isOp("/") || isOp("%")) {
      const op = tokens[index++].value;
      const right = unary();
      value =
        op === "*" ? value * right : op === "/" ? value / right : value % right;
    }
    return value;
  }
  function unary() {
    if (isOp("-")) return (index++, -unary());
    if (isOp("+")) return (index++, unary());
    return power();
  }
  function power() {
    const base = postfix();
    if (isOp("^")) return (index++, base ** unary());
    return base;
  }
  function postfix() {
    let value = primary();
    while (isOp("!")) {
      index++;
      if (!Number.isInteger(value) || value < 0 || value > 170)
        throw new CalcError("Factorial needs a whole number from 0 to 170.");
      let result = 1;
      for (let n = 2; n <= value; n++) result *= n;
      value = result;
    }
    return value;
  }
  function primary() {
    const token = tokens[index++];
    if (!token) throw new CalcError("The expression ends too early.");
    if (token.type === "number") return token.value;
    if (token.type === "op" && token.value === "(") {
      const value = expression();
      expect(")");
      return value;
    }
    if (token.type === "name") {
      if (Object.hasOwn(CONSTANTS, token.value)) return CONSTANTS[token.value];
      const fn =
        Object.hasOwn(FUNCTIONS, token.value) && FUNCTIONS[token.value];
      if (!fn) throw new CalcError(`Unknown name "${token.value}".`);
      expect("(");
      const values = [expression()];
      while (isOp(",")) (index++, values.push(expression()));
      expect(")");
      return fn(...values);
    }
    throw new CalcError(`Unexpected "${token.value}".`);
  }
  if (!tokens.length) throw new CalcError("Enter an expression.");
  const result = expression();
  if (index < tokens.length)
    throw new CalcError(`Unexpected "${tokens[index].value}".`);
  return result;
}

function format(value) {
  if (value !== 0 && (Math.abs(value) >= 1e15 || Math.abs(value) < 1e-9))
    return value.toExponential(10).replace(/\.?0+e/, "e");
  return Number(value.toPrecision(12)).toLocaleString("en-US", {
    maximumFractionDigits: 12,
  });
}

const ZONE_ALIASES = {
  utc: "UTC",
  gmt: "UTC",
  ist: "Asia/Kolkata",
  india: "Asia/Kolkata",
  pkt: "Asia/Karachi",
  bst: "Europe/London",
  uk: "Europe/London",
  cet: "Europe/Paris",
  est: "America/New_York",
  edt: "America/New_York",
  cst: "America/Chicago",
  mst: "America/Denver",
  pst: "America/Los_Angeles",
  pdt: "America/Los_Angeles",
  jst: "Asia/Tokyo",
  kst: "Asia/Seoul",
  aest: "Australia/Sydney",
  gst: "Asia/Dubai",
  sgt: "Asia/Singapore",
  wib: "Asia/Jakarta",
};

const REGIONS = [
  "Asia",
  "Europe",
  "America",
  "Africa",
  "Australia",
  "Pacific",
  "Atlantic",
  "Indian",
];

const isZone = (zone) => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
};

function findZone(query) {
  const clean = query.trim().toLowerCase().replace(/\s+/g, "_");
  if (!clean) return "UTC";
  if (Object.hasOwn(ZONE_ALIASES, clean)) return ZONE_ALIASES[clean];
  const titled = clean.replace(
    /(^|[/_-])([a-z])/g,
    (_, gap, char) => gap + char.toUpperCase(),
  );
  const direct = [titled, ...REGIONS.map((region) => `${region}/${titled}`)]
    .filter((zone) => /^[A-Za-z0-9/_+-]+$/.test(zone))
    .find(isZone);
  if (direct) return direct;
  const zones = Intl.supportedValuesOf("timeZone");
  return (
    zones.find((zone) => zone.toLowerCase().split("/").at(-1) === clean) ??
    zones.find((zone) => zone.toLowerCase().includes(clean))
  );
}

const DAY_MS = 86_400_000;

function utcDate(year, month, day) {
  return new Date(0).setUTCFullYear(year, month, day);
}

function parseDate(raw) {
  if (!raw || raw.toLowerCase() === "today") {
    const now = new Date();
    return utcDate(now.getFullYear(), now.getMonth(), now.getDate());
  }
  let year, month, day, match;
  if ((match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(raw)))
    [, year, month, day] = match.map(Number);
  else if ((match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(raw)))
    [, day, month, year] = match.map(Number);
  else return null;
  if (year === 0) return null;
  const time = utcDate(year, month - 1, day);
  const date = new Date(time);
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? time
    : null;
}

function addMonths(time, months) {
  const date = new Date(time);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + months;
  const lastDay = new Date(utcDate(year, month + 1, 0)).getUTCDate();
  return utcDate(year, month, Math.min(date.getUTCDate(), lastDay));
}

function calendarDiff(fromTime, toTime) {
  const from = new Date(fromTime);
  const to = new Date(toTime);
  let months =
    (to.getUTCFullYear() - from.getUTCFullYear()) * 12 +
    to.getUTCMonth() -
    from.getUTCMonth();
  if (addMonths(fromTime, months) > toTime) months--;
  return {
    years: Math.floor(months / 12),
    months: months % 12,
    days: (toTime - addMonths(fromTime, months)) / DAY_MS,
  };
}

const showDate = (time) =>
  new Date(time).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

const PASSWORD_SETS = [
  "ABCDEFGHJKLMNPQRSTUVWXYZ",
  "abcdefghijkmnopqrstuvwxyz",
  "23456789",
  "!@#$%^&*-_=+?",
];

function shuffle(items) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

function password(length) {
  const all = PASSWORD_SETS.join("");
  const chars = PASSWORD_SETS.map((set) => set[randomInt(set.length)]);
  while (chars.length < length) chars.push(all[randomInt(all.length)]);
  return shuffle(chars).join("");
}

const listItems = (input) =>
  input
    .split(/[|,\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
const decimal = (input) =>
  /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(input) ? Number(input) : NaN;

const TTS_LANGUAGES = {
  en: "en",
  hi: "hi",
  bn: "bn",
  ta: "ta",
  te: "te",
  mr: "mr",
  gu: "gu",
  kn: "kn",
  ml: "ml",
  pa: "pa",
  ur: "ur",
  ja: "ja",
  ko: "ko",
  zh: "zh-CN",
  id: "id",
  ar: "ar",
  es: "es",
  fr: "fr",
  de: "de",
  it: "it",
  pt: "pt",
  ru: "ru",
  tr: "tr",
};
const SPEECH_COMMANDS = {
  saybengali: "bn",
  sayhindi: "hi",
  sayjapanese: "ja",
  saykorean: "ko",
  saychinese: "zh-TW",
  sayindo: "id",
};

async function speak(text, language, signal) {
  const params = new URLSearchParams({
    ie: "UTF-8",
    client: "tw-ob",
    tl: language,
    q: text,
  });
  const data = await httpBytes(
    `https://translate.google.com/translate_tts?${params}`,
    {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; Nayra-MD)" },
      signal,
    },
  );
  if (
    data.subarray(0, 3).toString() !== "ID3" &&
    !(data[0] === 255 && (data[1] & 224) === 224)
  )
    throw new Error("Speech did not return MP3 audio");
  return data;
}

export default {
  name: "utility",
  version: "1.0.0",
  commands: [
    {
      name: "calc",
      aliases: ["calculate", "math"],
      description: "Calculate a maths expression",
    },
    {
      name: "time",
      aliases: ["clock", "tz"],
      description: "Show the time in a city or time zone",
    },
    {
      name: "date",
      aliases: ["today"],
      description: "Show today's date, optionally in a city or time zone",
    },
    {
      name: "age",
      description: "Work out an age and the next birthday from a date",
    },
    {
      name: "days",
      aliases: ["datediff"],
      description: "Count the days between two dates",
    },
    {
      name: "percent",
      description: "Calculate percentages, discounts, and percentage change",
    },
    {
      name: "random",
      aliases: ["rand"],
      description: "Pick a random whole number",
    },
    {
      name: "pick",
      aliases: ["choose"],
      description: "Pick one option from a list",
    },
    {
      name: "flip",
      aliases: ["coin"],
      description: "Flip a coin",
    },
    {
      name: "roll",
      aliases: ["dice"],
      description: "Roll dice, e.g. 2d6",
    },
    {
      name: "password",
      aliases: ["genpass"],
      description: "Generate a strong random password in a private chat",
    },
    { name: "uuid", description: "Generate a random UUID" },
    {
      name: "say",
      aliases: ["speak"],
      description: "Read text aloud as an English voice clip",
    },
    {
      name: "tts",
      description:
        "Read text aloud in another language, e.g. hi, bn, ja. Shortcuts: sayhindi, saybengali, sayjapanese, saykorean, saychinese, sayindo",
    },
    {
      name: "saybengali",
      listed: false,
      quoteInput: true,
      usage: "<text>, or reply to a message",
      aliases: ["saybangla"],
      description: "Read Bengali text aloud",
    },
    {
      name: "sayhindi",
      listed: false,
      quoteInput: true,
      usage: "<text>, or reply to a message",
      description: "Read Hindi text aloud",
    },
    {
      name: "sayjapanese",
      listed: false,
      quoteInput: true,
      usage: "<text>, or reply to a message",
      aliases: ["sayja"],
      description: "Read Japanese text aloud",
    },
    {
      name: "saykorean",
      listed: false,
      quoteInput: true,
      usage: "<text>, or reply to a message",
      description: "Read Korean text aloud",
    },
    {
      name: "saychinese",
      listed: false,
      quoteInput: true,
      usage: "<text>, or reply to a message",
      description: "Read Traditional Chinese text aloud",
    },
    {
      name: "sayindo",
      listed: false,
      quoteInput: true,
      usage: "<text>, or reply to a message",
      aliases: ["sayindonesian"],
      description: "Read Indonesian text aloud",
    },
  ],
  async run({
    command,
    args,
    text,
    rawText = text,
    quoted,
    prefix,
    botName,
    isGroup,
    reply,
    show = (scene, words, options) => reply(words, options),
    sendFile,
    signal,
    log,
  }) {
    signal.throwIfAborted();
    const input = rawText || quoted?.text || "";
    const sendText = (value) =>
      replyTextResult({ reply, sendFile }, value, `${command}.txt`);
    switch (command) {
      case "calc": {
        const expression = input.trim();
        if (!expression)
          return reply(
            `Use ${prefix}calc <expression>, or reply to an expression.\nExample: ${prefix}calc (2+3)^2 * sqrt(16)\nSupports + - * / % ^ !, pi, e and functions such as ${Object.keys(FUNCTIONS).slice(0, 8).join(", ")}…\nAngles are in radians.`,
          );
        if (expression.length > 300)
          return reply("That expression is too long.");
        try {
          const result = evaluate(expression);
          if (!Number.isFinite(result))
            return reply("The result is undefined or too large.");
          return reply(`${expression} = *${format(result)}*`);
        } catch (error) {
          if (error instanceof CalcError || error instanceof RangeError)
            return reply(
              error instanceof RangeError
                ? "That expression is nested too deeply."
                : error.message,
            );
          throw error;
        }
      }
      case "time": {
        const zone = findZone(text);
        if (!zone)
          return reply(
            `Unknown time zone. Try a city (${prefix}time tokyo), an abbreviation (${prefix}time ist) or a zone (${prefix}time Europe/Berlin).`,
          );
        const now = new Date();
        const parts = new Intl.DateTimeFormat("en-GB", {
          timeZone: zone,
          dateStyle: "full",
          timeStyle: "short",
        }).format(now);
        const offset = new Intl.DateTimeFormat("en-US", {
          timeZone: zone,
          timeZoneName: "longOffset",
        })
          .formatToParts(now)
          .find((part) => part.type === "timeZoneName")?.value;
        const [day, clock] = parts.split(" at ");
        return show(
          "clock",
          `🕒 *${zone.replaceAll("_", " ")}*\n\n⏰ *${clock ?? parts}*\n📅 ${day}\n🌍 ${offset}`,
        );
      }
      case "date": {
        const zone = findZone(text);
        if (!zone)
          return reply(
            `Unknown time zone. Try a city (${prefix}date tokyo) or a zone (${prefix}date Asia/Kolkata).`,
          );
        const now = new Date();
        const day = new Intl.DateTimeFormat("en-GB", {
          timeZone: zone,
          dateStyle: "full",
        }).format(now);
        const local = Object.fromEntries(
          new Intl.DateTimeFormat("en-US", {
            timeZone: zone,
            year: "numeric",
            month: "numeric",
            day: "numeric",
          })
            .formatToParts(now)
            .map((part) => [part.type, Number(part.value)]),
        );
        const dayOfYear =
          (Date.UTC(local.year, local.month - 1, local.day) -
            Date.UTC(local.year, 0, 1)) /
            DAY_MS +
          1;
        return show(
          "clock",
          `📅 *${day}*
${zone.replaceAll("_", " ")} · day ${dayOfYear} of the year

_Looking for the dating story? It's now ${prefix}dating._`,
        );
      }
      case "age": {
        const birth = parseDate(args[0]);
        const today = parseDate();
        if (!args[0] || args.length !== 1 || birth === null)
          return reply(
            `Use ${prefix}age <YYYY-MM-DD> or ${prefix}age <DD/MM/YYYY>`,
          );
        if (birth > today) return reply("That date is in the future.");
        const { years, months, days } = calendarDiff(birth, today);
        const birthday = addMonths(birth, years * 12);
        const next =
          birthday < today ? addMonths(birth, (years + 1) * 12) : birthday;
        const until = Math.round((next - today) / DAY_MS);
        return show(
          until === 0 ? "shop" : "clock",
          [
            "🎂 *AGE*",
            "",
            `🎈 *Age:* ${years} years, ${months} months, ${days} days`,
            `☀️ *Days lived:* ${Math.round((today - birth) / DAY_MS).toLocaleString("en-US")}`,
            `👶 *Born on:* ${showDate(birth)}`,
            until === 0
              ? "🎉 *Happy birthday!*"
              : `🎁 *Next birthday:* in ${until} ${until === 1 ? "day" : "days"} (${showDate(next)})`,
          ].join("\n"),
        );
      }
      case "days": {
        const from = parseDate(args[0]);
        const to = parseDate(args[1]);
        if (!args[0] || from === null || to === null || args.length > 2)
          return reply(
            `Use ${prefix}days <date> [date]\nDates are YYYY-MM-DD or DD/MM/YYYY; the second defaults to today.`,
          );
        const first = Math.min(from, to),
          last = Math.max(from, to);
        const total = Math.round((last - first) / DAY_MS);
        const { years, months, days } = calendarDiff(first, last);
        // With one date, say on which side of today it is.
        const when = args[1] || !total ? "" : from > to ? " from now" : " ago";
        return show(
          "clock",
          [
            "📆 *DAYS BETWEEN*",
            `_${showDate(first)} → ${showDate(last)}_`,
            "",
            `☀️ *Days:* ${total.toLocaleString("en-US")}${when}`,
            `🗓️ *Weeks:* ${(total / 7).toFixed(1)}`,
            `⏳ *Calendar:* ${years}y ${months}m ${days}d`,
          ].join("\n"),
        );
      }
      case "percent": {
        const [first, operator, last] = args;
        const right = decimal(last);
        const mode =
          first?.toLowerCase() === "change"
            ? "change"
            : operator?.toLowerCase();
        const left = decimal(
          mode === "change" ? operator : first?.replace(/%$/, ""),
        );
        if (
          args.length !== 3 ||
          !["of", "off", "change"].includes(mode) ||
          !Number.isFinite(left) ||
          !Number.isFinite(right)
        )
          return reply(
            `Examples: ${prefix}percent 15 of 250 · ${prefix}percent 20 off 1500 · ${prefix}percent change 80 100`,
          );
        if (mode === "change" && left === 0)
          return reply("Percentage change needs a nonzero starting value.");
        if (mode === "off" && (left < 0 || left > 100 || right < 0))
          return reply("Use a discount from 0 to 100 and a nonnegative price.");
        const portion = (left / 100) * right;
        const value =
          mode === "change"
            ? (right / Math.abs(left) - Math.sign(left)) * 100
            : mode === "off"
              ? right - portion
              : portion;
        if (!Number.isFinite(value)) return reply("The result is too large.");
        if (mode === "change")
          return reply(
            `${format(left)} → ${format(right)} = *${format(value)}% change*`,
          );
        if (mode === "off")
          return reply(
            `*${format(value)}* after ${format(left)}% off ${format(right)}\nYou save ${format(portion)}.`,
          );
        return reply(
          `${format(left)}% of ${format(right)} = *${format(value)}*`,
        );
      }
      case "random": {
        const numbers = args.map(Number);
        const [min, max] =
          numbers.length >= 2 ? numbers : [1, numbers[0] ?? 100];
        if (
          args.length > 2 ||
          ![min, max].every(Number.isSafeInteger) ||
          min > max ||
          max - min + 1 >= 2 ** 48
        )
          return reply(
            `Use ${prefix}random [min] <max>\nExample: ${prefix}random 1 50`,
          );
        return show(
          "casino",
          `🎲 *${min + randomInt(max - min + 1)}*\n_Between ${min} and ${max}_`,
        );
      }
      case "pick": {
        const options = listItems(input).slice(0, 100);
        if (options.length < 2)
          return reply(
            `Use ${prefix}pick option one, option two, option three, or reply to a list.`,
          );
        const choice = options[randomInt(options.length)];
        if (choice.length > 200) return sendText(`I pick: *${choice}*`);
        return show("quiz", `🎯 I pick: *${choice}*`, {
          image: await card("promptCard", ["pick", choice, botName], {
            signal,
            log,
          }),
        });
      }
      case "flip":
        return show("economy", randomInt(2) ? "🪙 *Heads*" : "🪙 *Tails*");
      case "roll": {
        const match = /^(\d*)d(\d+)$/i.exec(args[0] ?? "d6");
        const count = Number(match?.[1] || 1);
        const sides = Number(match?.[2]);
        if (
          !match ||
          args.length > 1 ||
          count < 1 ||
          count > 20 ||
          sides < 2 ||
          sides > 1000
        )
          return reply(
            `Use ${prefix}roll [count]d<sides>, e.g. ${prefix}roll 2d6 (up to 20 dice, 1000 sides).`,
          );
        const rolls = Array.from({ length: count }, () =>
          randomInt(1, sides + 1),
        );
        const total = rolls.reduce((sum, roll) => sum + roll, 0);
        return show(
          "casino",
          count === 1
            ? `🎲 *${total}*`
            : `🎲 ${rolls.join(" + ")} = *${total}*`,
        );
      }
      case "password": {
        if (isGroup)
          return reply(
            `Passwords are only generated in private chats, so other members can't see them. Message ${botName || "Nayra"} directly with ${prefix}password.`,
          );
        const length = args[0] ? Number(args[0]) : 16;
        if (!Number.isInteger(length) || length < 8 || length > 128)
          return reply(
            `Use ${prefix}password [length]. The length must be 8 to 128.`,
          );
        return reply(
          `${password(length)}\n\nGenerated randomly for you. Delete this message after you save it.`,
        );
      }
      case "uuid":
        return reply(randomUUID());
      case "say":
      case "saybengali":
      case "sayhindi":
      case "sayjapanese":
      case "saykorean":
      case "saychinese":
      case "sayindo":
      case "tts": {
        const language =
          SPEECH_COMMANDS[command] ??
          (command === "tts"
            ? (TTS_LANGUAGES[args[0]?.toLowerCase()] ??
              (/^[a-z]{2}$/i.test(args[0] ?? "") ? null : "en"))
            : "en");
        const speech = (
          (command === "tts" && TTS_LANGUAGES[args[0]?.toLowerCase()]
            ? args.slice(1).join(" ")
            : text) ||
          quoted?.text ||
          ""
        ).trim();
        if (!language || !speech)
          return reply(
            command === "say"
              ? `Use ${prefix}say <text>, or reply to a message. For other languages use ${prefix}tts <language> <text>.`
              : `Use ${prefix}tts <language> <text>\nLanguages: ${Object.keys(TTS_LANGUAGES).join(", ")}\nExample: ${prefix}tts hi नमस्ते`,
          );
        if (speech.length > 200)
          return reply("Text to speech is limited to 200 characters.");
        try {
          return sendFile({
            type: "audio",
            data: await speak(speech, language, signal),
            mimetype: "audio/mpeg",
          });
        } catch (error) {
          signal.throwIfAborted();
          log.warn({ err: error }, "tts_failed");
          return reply(
            "Text to speech is unavailable right now. Try again later.",
          );
        }
      }
    }
  },
};
