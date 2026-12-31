import { createHash } from "node:crypto";
import { replyTextResult } from "../../src/core/media.js";

const MORSE = {
  a: ".-",
  b: "-...",
  c: "-.-.",
  d: "-..",
  e: ".",
  f: "..-.",
  g: "--.",
  h: "....",
  i: "..",
  j: ".---",
  k: "-.-",
  l: ".-..",
  m: "--",
  n: "-.",
  o: "---",
  p: ".--.",
  q: "--.-",
  r: ".-.",
  s: "...",
  t: "-",
  u: "..-",
  v: "...-",
  w: ".--",
  x: "-..-",
  y: "-.--",
  z: "--..",
  0: "-----",
  1: ".----",
  2: "..---",
  3: "...--",
  4: "....-",
  5: ".....",
  6: "-....",
  7: "--...",
  8: "---..",
  9: "----.",
  ".": ".-.-.-",
  ",": "--..--",
  "?": "..--..",
  "!": "-.-.--",
  "'": ".----.",
  "/": "-..-.",
  "(": "-.--.",
  ")": "-.--.-",
  "&": ".-...",
  ":": "---...",
  ";": "-.-.-.",
  "=": "-...-",
  "+": ".-.-.",
  "-": "-....-",
  '"': ".-..-.",
  "@": ".--.-.",
};
const FROM_MORSE = Object.fromEntries(
  Object.entries(MORSE).map(([key, value]) => [value, key]),
);

class InputError extends Error {}

const CODECS = {
  base64: {
    encode: (text) => Buffer.from(text, "utf8").toString("base64"),
    decode: (text) => {
      const clean = text.replace(/\s+/g, "");
      const normalized = clean.replaceAll("-", "+").replaceAll("_", "/");
      if (
        !/^[A-Za-z0-9+/]+={0,2}$/.test(normalized) ||
        (normalized.includes("=") && normalized.length % 4 !== 0)
      )
        throw new InputError("That is not valid Base64.");
      const bytes = Buffer.from(normalized, "base64");
      if (
        bytes.toString("base64").replace(/=+$/, "") !==
        normalized.replace(/=+$/, "")
      )
        throw new InputError("That is not valid Base64.");
      return bytes.toString("utf8");
    },
  },
  url: {
    encode: (text) => encodeURIComponent(text),
    decode: (text) => {
      try {
        return decodeURIComponent(text.replaceAll("+", " "));
      } catch {
        throw new InputError("That is not valid URL encoding.");
      }
    },
  },
  hex: {
    encode: (text) => Buffer.from(text, "utf8").toString("hex"),
    decode: (text) => {
      const clean = text.trim().replace(/^0x/i, "").replace(/\s+/g, "");
      if (!/^(?:[0-9a-f]{2})*$/i.test(clean))
        throw new InputError("That is not valid hex.");
      return Buffer.from(clean, "hex").toString("utf8");
    },
  },
  binary: {
    encode: (text) =>
      [...Buffer.from(text, "utf8")]
        .map((byte) => byte.toString(2).padStart(8, "0"))
        .join(" "),
    decode: (text) => {
      const clean = text.replace(/\s+/g, "");
      if (!/^(?:[01]{8})*$/.test(clean))
        throw new InputError("Binary must be groups of 8 bits.");
      return Buffer.from(
        clean.match(/.{8}/g)?.map((bits) => parseInt(bits, 2)) ?? [],
      ).toString("utf8");
    },
  },
  morse: {
    encode: (text) =>
      text
        .toLowerCase()
        .split(/\s+/)
        .map((word) =>
          [...word]
            .map((char) => MORSE[char])
            .filter(Boolean)
            .join(" "),
        )
        .filter(Boolean)
        .join(" / "),
    decode: (text) =>
      text
        .trim()
        .split(/\s*\/\s*|\s{3,}/)
        .map((word) =>
          word
            .split(/\s+/)
            .map((code) => FROM_MORSE[code] ?? "?")
            .join(""),
        )
        .join(" "),
  },
  rot13: {
    encode: (text) =>
      text.replace(/[a-z]/gi, (char) => {
        const start = char <= "Z" ? 65 : 97;
        return String.fromCharCode(
          ((char.charCodeAt(0) - start + 13) % 26) + start,
        );
      }),
  },
};
CODECS.rot13.decode = CODECS.rot13.encode;
const CODEC_ALIASES = {
  b64: "base64",
  bin: "binary",
  uri: "url",
  rot: "rot13",
};

const words = (text) =>
  text
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
const capitalize = (word) =>
  word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();

const CASES = {
  upper: (text) => text.toUpperCase(),
  lower: (text) => text.toLowerCase(),
  title: (text) => text.toLowerCase().replace(/\p{L}+/gu, capitalize),
  sentence: (text) =>
    text
      .toLowerCase()
      .replace(
        /(^\s*|[.!?]\s+)(\p{L})/gu,
        (_, gap, char) => gap + char.toUpperCase(),
      ),
  camel: (text) =>
    words(text)
      .map((word, index) => (index ? capitalize(word) : word.toLowerCase()))
      .join(""),
  pascal: (text) => words(text).map(capitalize).join(""),
  snake: (text) =>
    words(text)
      .map((word) => word.toLowerCase())
      .join("_"),
  kebab: (text) =>
    words(text)
      .map((word) => word.toLowerCase())
      .join("-"),
  constant: (text) =>
    words(text)
      .map((word) => word.toUpperCase())
      .join("_"),
  alternate: (text) => {
    let index = 0;
    return text.replace(/\p{L}/gu, (char) =>
      index++ % 2 ? char.toUpperCase() : char.toLowerCase(),
    );
  },
};

const MATH_STYLES = {
  bold: [0x1d400, 0x1d41a, 0x1d7ce],
  italic: [0x1d434, 0x1d44e, null],
  bolditalic: [0x1d468, 0x1d482, null],
  sans: [0x1d5a0, 0x1d5ba, 0x1d7e2],
  sansbold: [0x1d5d4, 0x1d5ee, 0x1d7ec],
  mono: [0x1d670, 0x1d68a, 0x1d7f6],
  double: [0x1d538, 0x1d552, 0x1d7d8],
};
const MATH_HOLES = {
  italic: { h: "ℎ" },
  double: { C: "ℂ", H: "ℍ", N: "ℕ", P: "ℙ", Q: "ℚ", R: "ℝ", Z: "ℤ" },
};
const SMALL_CAPS = "ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀsᴛᴜᴠᴡxʏᴢ";

function stylize(text, style) {
  if (style === "smallcaps")
    return text.replace(
      /[a-z]/gi,
      (char) => SMALL_CAPS[char.toLowerCase().charCodeAt(0) - 97],
    );
  if (style === "bubble")
    return text.replace(/[a-z0-9]/gi, (char) => {
      if (char === "0") return "⓪";
      if (/\d/.test(char))
        return String.fromCodePoint(0x2460 + Number(char) - 1);
      return String.fromCodePoint(
        char <= "Z"
          ? 0x24b6 + char.charCodeAt(0) - 65
          : 0x24d0 + char.charCodeAt(0) - 97,
      );
    });
  if (style === "wide")
    return text.replace(/[!-~ ]/g, (char) =>
      char === " "
        ? String.fromCodePoint(0x3000)
        : String.fromCodePoint(char.charCodeAt(0) + 0xfee0),
    );
  const [upper, lower, digit] = MATH_STYLES[style];
  return text.replace(/[A-Za-z0-9]/g, (char) => {
    const hole = MATH_HOLES[style]?.[char];
    if (hole) return hole;
    const code = char.charCodeAt(0);
    if (code <= 57)
      return digit ? String.fromCodePoint(digit + code - 48) : char;
    return String.fromCodePoint(
      code <= 90 ? upper + code - 65 : lower + code - 97,
    );
  });
}
const STYLES = [...Object.keys(MATH_STYLES), "smallcaps", "bubble", "wide"];

const HASHES = ["md5", "sha1", "sha256", "sha512"];
const graphemes = new Intl.Segmenter();
const wordSegments = new Intl.Segmenter(undefined, { granularity: "word" });

function formatJson(input, compact) {
  JSON.parse(input);
  const tokens = input.match(/"(?:\\.|[^"\\])*"|[{}[\]:,]|[^\s{}[\]:,]+/g);
  if (compact) return tokens.join("");
  let output = "";
  let depth = 0;
  for (const [index, token] of tokens.entries()) {
    const previous = tokens[index - 1];
    const closing = token === "}" || token === "]";
    const opening = previous === "{" || previous === "[";
    if (closing) depth--;
    if (previous === "," || (opening && !closing) || (closing && !opening))
      output += "\n" + "  ".repeat(depth);
    output += token === ":" ? ": " : token;
    if ((token === "{" || token === "[") && ++depth > 64)
      throw new InputError(
        "This JSON is nested too deeply for pretty formatting. Use compact mode.",
      );
  }
  return output;
}

function stats(text) {
  let characters = 0;
  let withoutSpaces = 0;
  let wordCount = 0;
  for (const { segment } of graphemes.segment(text)) {
    characters++;
    if (!/^\s+$/u.test(segment)) withoutSpaces++;
  }
  for (const { isWordLike } of wordSegments.segment(text)) {
    if (isWordLike) wordCount++;
  }
  return [
    `*Characters:* ${characters}`,
    `*Without spaces:* ${withoutSpaces}`,
    `*Words:* ${wordCount}`,
    `*Sentences:* ${text.split(/[.!?]+(?:\s|$)/).filter((part) => part.trim()).length}`,
    `*Lines:* ${text.split(/\r?\n/).length}`,
    `*Reading time:* ~${Math.max(1, Math.round(wordCount / 200))} min`,
  ].join("\n");
}

export default {
  name: "text-tools",
  version: "1.0.0",
  commands: [
    {
      name: "encode",
      aliases: ["enc"],
      description: "Encode text: base64, url, hex, binary, morse, rot13",
    },
    {
      name: "decode",
      aliases: ["dec"],
      description: "Decode base64, url, hex, binary, morse or rot13 text",
    },
    {
      name: "case",
      description: "Change text case: upper, lower, title, camel, snake…",
    },
    {
      name: "style",
      aliases: ["fancy", "font"],
      description: "Write text in fancy Unicode styles",
    },
    { name: "reverse", aliases: ["rev"], description: "Reverse text" },
    {
      name: "count",
      aliases: ["wc"],
      description: "Count characters, words and lines",
    },
    {
      name: "hash",
      description: "Hash text with md5, sha1, sha256 or sha512",
    },
    {
      name: "json",
      aliases: ["jsonfmt"],
      description: "Validate, format or minify JSON text",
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
    reply,
    sendFile,
    signal,
  }) {
    signal.throwIfAborted();
    const quotedText = quoted?.text ?? "";
    const inputText = rawText || quotedText;
    const optionBody = () => rawText.replace(/^\S+\s*/u, "") || quotedText;
    const sendText = (value) =>
      replyTextResult({ reply, sendFile }, value, `${command}.txt`);
    const option = args[0]?.toLowerCase();
    switch (command) {
      case "encode":
      case "decode": {
        const name = Object.hasOwn(CODEC_ALIASES, option)
          ? CODEC_ALIASES[option]
          : option;
        const input = optionBody();
        if (!Object.hasOwn(CODECS, name) || !input)
          return reply(
            `Use ${prefix}${command} <format> <text>, or reply to a message.\nFormats: ${Object.keys(CODECS).join(", ")}\nExample: ${prefix}${command} base64 ${command === "encode" ? "hello" : "aGVsbG8="}`,
          );
        try {
          const output = CODECS[name][command](input);
          return sendText(output || "The result is empty.");
        } catch (error) {
          if (error instanceof InputError) return reply(error.message);
          throw error;
        }
      }
      case "case": {
        const input = optionBody();
        if (!Object.hasOwn(CASES, option) || !input)
          return reply(
            `Use ${prefix}case <style> <text>, or reply to a message.\nStyles: ${Object.keys(CASES).join(", ")}`,
          );
        return sendText(CASES[option](input) || "The result is empty.");
      }
      case "style": {
        if (STYLES.includes(option)) {
          const input = optionBody();
          if (!input) return reply(`Add text after ${prefix}style ${option}.`);
          return sendText(stylize(input, option));
        }
        const input = inputText.slice(0, 200) || botName || "Nayra";
        return reply(
          `${STYLES.map((style) => `*${style}:* ${stylize(input, style)}`).join("\n")}\n\nUse ${prefix}style <name> <text>`,
        );
      }
      case "reverse": {
        const input = inputText;
        if (!input)
          return reply(`Use ${prefix}reverse <text>, or reply to a message.`);
        return sendText(
          [...graphemes.segment(input)]
            .map((part) => part.segment)
            .reverse()
            .join(""),
        );
      }
      case "count": {
        const input = inputText;
        if (!input)
          return reply(`Use ${prefix}count <text>, or reply to a message.`);
        return reply(stats(input));
      }
      case "hash": {
        const algorithm = HASHES.includes(option) ? option : null;
        const input = algorithm ? optionBody() : inputText;
        if (!input)
          return reply(
            `Use ${prefix}hash [${HASHES.join("|")}] <text>, or reply to a message.`,
          );
        return reply(
          (algorithm ? [algorithm] : HASHES)
            .map(
              (name) =>
                `*${name}:* ${createHash(name).update(input, "utf8").digest("hex")}`,
            )
            .join("\n"),
        );
      }
      case "json": {
        const input = (
          ["compact", "pretty"].includes(option) ? optionBody() : inputText
        ).trim();
        if (!input)
          return reply(
            `Use ${prefix}json [pretty|compact] <JSON>, or reply to JSON text.`,
          );
        if (input.length > 8192)
          return reply("Use up to 8,192 characters of JSON.");
        try {
          return replyTextResult(
            { reply, sendFile },
            formatJson(input, option === "compact"),
            "formatted.json",
            "application/json",
          );
        } catch (error) {
          if (error instanceof SyntaxError)
            return reply("That is not valid JSON.");
          if (error instanceof InputError) return reply(error.message);
          throw error;
        }
      }
    }
  },
};
