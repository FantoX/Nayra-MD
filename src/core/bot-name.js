export const DEFAULT_BOT_NAME = "Nayra";

export const isBotName = (value) =>
  typeof value === "string" &&
  value.trim().length >= 1 &&
  value.trim().length <= 40 &&
  !/[\p{Cc}]/u.test(value);

export function botNameOf(configOrName) {
  if (typeof configOrName === "string") {
    const trimmed = configOrName.trim();
    return trimmed || DEFAULT_BOT_NAME;
  }
  if (configOrName && typeof configOrName === "object") {
    const raw = configOrName.botName;
    if (typeof raw === "string" && raw.trim()) return raw.trim();
    return DEFAULT_BOT_NAME;
  }
  const envName = process.env.BOT_NAME;
  if (typeof envName === "string" && envName.trim()) return envName.trim();
  return DEFAULT_BOT_NAME;
}

export function botPossessive(name) {
  const n = botNameOf(name);
  return /s$/i.test(n) ? `${n}'` : `${n}'s`;
}

export function botFileSlug(name) {
  const slug = botNameOf(name)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  return slug || DEFAULT_BOT_NAME;
}

export const botCsvSlug = (name) => botFileSlug(name).toLowerCase();

export const botWords = (name) =>
  botNameOf(name)
    .toLowerCase()
    .split(/\s+/)
    .map((word) => word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
    .filter(Boolean);

// Preserve URLs, repository slugs, asset paths and plugin naming conventions
// while updating user-facing mentions of the default bot name.
const PROTECTED =
  /https?:\/\/\S+|FantoX\/Nayra-MD\b|\bNayra-MD\b|\bProject-Nayra\b|assets\/nayra-[\w.-]+|[\w*-]*\.nayra\.(?:m?js)\b|\bnayra[-_](?:logo|favicon|session|solitaire|player|kv|leases)\b/gi;

export function replaceBotName(text, name) {
  const n = botNameOf(name);
  if (n === DEFAULT_BOT_NAME || typeof text !== "string" || !text) return text;
  const saved = [];
  const shielded = text.replace(PROTECTED, (match) => {
    saved.push(match);
    return `\u0000N${saved.length - 1}\u0000`;
  });
  const poss = botPossessive(n);
  const replaced = shielded
    .replace(/PROJECT NAYRA/g, n.toUpperCase())
    .replace(/Project Nayra/g, n)
    .replace(/NAYRA['’]S/g, poss.toUpperCase())
    .replace(/NAYRA/g, n.toUpperCase())
    .replace(/Nayra['’]s/g, poss)
    .replace(/Nayra/g, n);
  if (!saved.length) return replaced;
  return replaced.replace(
    /\u0000N(\d+)\u0000/g,
    (_, index) => saved[Number(index)],
  );
}
