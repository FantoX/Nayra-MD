// Renders a deck, a page of a collection or a shop as one showcase image: a
// header with its name and rarity counts, then every numbered card in a grid.
// A deck also shows how full it is and its empty slots; a shop its prices.
import { escapeXml } from "../core/quote-card.js";

const TIERS = {
  S: { color: "#2dd4bf", label: "Special" },
  UR: { color: "#f43f5e", label: "UR" },
  SSR: { color: "#f59e0b", label: "SSR" },
  SR: { color: "#a855f7", label: "SR" },
  R: { color: "#3b82f6", label: "R" },
  C: { color: "#94a3b8", label: "C" },
};
const OTHER = { color: "#64748b", label: "?" };
const FONT = "DejaVu Sans, Segoe UI, Arial, sans-serif";

const COLUMNS = 4;
const TILE = { width: 176, height: 246 };
const LABEL = 36;
const NOTE = 24;
const GAP = 18;
const PAD = 24;
const HEADER = 124;
const FOOTER = 46;

const tierOf = (card) =>
  card.special ? "S" : Object.hasOwn(TIERS, card.tier) ? card.tier : null;
const style = (card) => TIERS[tierOf(card)] ?? OTHER;
export const clip = (text, max) => {
  const chars = [...(text ?? "").replace(/\s+/g, " ").trim()];
  return chars.length > max
    ? `${chars.slice(0, max - 1).join("")}…`
    : chars.join("");
};
export const svgText = (
  x,
  y,
  value,
  { size, weight = 400, fill = "#ffffff", anchor = "start", opacity = 1 },
) =>
  `<text x="${x}" y="${y}" font-family="${FONT}" font-size="${size}" font-weight="${weight}" fill="${fill}" fill-opacity="${opacity}" text-anchor="${anchor}" xml:space="preserve">${escapeXml(value)}</text>`;

export function showcaseLayout(
  count,
  limit = 0,
  { columns = COLUMNS, noted = false } = {},
) {
  const slots = Math.max(limit, Math.ceil(count / columns) * columns);
  const rows = Math.ceil(slots / columns);
  const tall = TILE.height + LABEL + (noted ? NOTE : 0);
  const width = PAD * 2 + columns * TILE.width + (columns - 1) * GAP;
  const height = HEADER + rows * tall + (rows - 1) * GAP + FOOTER + PAD;
  const position = (index) => ({
    left: PAD + (index % columns) * (TILE.width + GAP),
    top: HEADER + Math.floor(index / columns) * (tall + GAP),
  });
  return { slots, width, height, position };
}

function header({ title, subtitle, cards, limit, width, chips }) {
  const filled = Math.min(cards.length, limit ?? 0);
  const bar = 300;
  let markup =
    svgText(PAD, 52, clip(title, 26), { size: 32, weight: 700 }) +
    svgText(PAD, 84, subtitle, { size: 18, fill: "#cbd5e1" }) +
    (limit
      ? `<rect x="${PAD}" y="98" width="${bar}" height="8" rx="4" fill="#ffffff" fill-opacity="0.14"/>`
      : "") +
    (filled
      ? `<rect x="${PAD}" y="98" width="${Math.max(8, Math.round((bar * filled) / limit))}" height="8" rx="4" fill="${filled >= limit ? "#22c55e" : "#38bdf8"}"/>`
      : "");
  if (!chips) return markup;
  // Rarity chips, highest first, right-aligned.
  const counts = Object.keys(TIERS)
    .map((tier) => [tier, cards.filter((card) => tierOf(card) === tier).length])
    .filter(([, count]) => count);
  let right = width - PAD;
  for (const [tier, count] of counts.reverse()) {
    const label = `${TIERS[tier].label} ×${count}`;
    const chip = label.length * 10 + 22;
    right -= chip;
    markup +=
      `<rect x="${right}" y="34" width="${chip}" height="30" rx="15" fill="${TIERS[tier].color}" fill-opacity="0.92"/>` +
      svgText(right + chip / 2, 55, label, {
        size: 15,
        weight: 700,
        fill: "#0b1020",
        anchor: "middle",
      });
    right -= 8;
  }
  return markup;
}

function slotMarkup(card, number, { left, top }, hasArt) {
  const { width, height } = TILE;
  const digits = String(number);
  const wide = Math.max(30, digits.length * 10 + 12);
  const badge = `<rect x="${left + 7}" y="${top + 7}" width="${wide}" height="30" rx="15" fill="#0b1020" fill-opacity="0.85"/>${svgText(left + 7 + wide / 2, top + 28, digits, { size: 15, weight: 700, anchor: "middle" })}`;
  if (!card)
    return (
      `<rect x="${left + 1}" y="${top + 1}" width="${width - 2}" height="${height - 2}" rx="14" fill="#ffffff" fill-opacity="0.04" stroke="#ffffff" stroke-opacity="0.22" stroke-width="2" stroke-dasharray="8 7"/>` +
      svgText(left + width / 2, top + height / 2 + 6, "+", {
        size: 46,
        fill: "#ffffff",
        anchor: "middle",
        opacity: 0.28,
      }) +
      svgText(left + width / 2, top + height / 2 + 40, "Empty", {
        size: 15,
        anchor: "middle",
        opacity: 0.35,
      }) +
      badge
    );
  const { color } = style(card);
  // 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s own first-edition cards use numbered tiers.
  const label = tierOf(card)
    ? style(card).label
    : /^\d$/.test(card.tier ?? "")
      ? `T${card.tier}`
      : "?";
  const pill = label.length * 10 + 18;
  return (
    (hasArt
      ? ""
      : `<rect x="${left}" y="${top}" width="${width}" height="${height}" rx="14" fill="${color}" fill-opacity="0.18"/>` +
        svgText(left + width / 2, top + height / 2, clip(card.name, 14), {
          size: 16,
          weight: 700,
          anchor: "middle",
        })) +
    `<rect x="${left + 2}" y="${top + 2}" width="${width - 4}" height="${height - 4}" rx="13" fill="none" stroke="${color}" stroke-width="4"/>` +
    `<rect x="${left + width - pill - 8}" y="${top + 8}" width="${pill}" height="26" rx="13" fill="${color}"/>` +
    svgText(left + width - pill / 2 - 8, top + 26, label, {
      size: 14,
      weight: 700,
      fill: "#0b1020",
      anchor: "middle",
    }) +
    badge +
    svgText(left + width / 2, top + height + 25, clip(card.name, 17), {
      size: 16,
      weight: 600,
      anchor: "middle",
    }) +
    (card.note
      ? svgText(left + width / 2, top + height + 48, clip(card.note, 18), {
          size: 16,
          weight: 700,
          fill: "#fbbf24",
          anchor: "middle",
        })
      : "")
  );
}

export async function renderShowcase(
  sharp,
  // Without a `limit` there are no empty slots. Numbers begin after `start`,
  // unless a card has its own `number`. A card's `note` goes under its name.
  {
    cards,
    arts,
    background,
    title,
    subtitle,
    footer,
    limit,
    start = 0,
    columns = COLUMNS,
  },
) {
  const { slots, width, height, position } = showcaseLayout(
    cards.length,
    limit,
    { columns, noted: cards.some((card) => card.note) },
  );
  const mask = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${TILE.width}" height="${TILE.height}"><rect width="100%" height="100%" rx="14" fill="#fff"/></svg>`,
  );
  const tiles = (
    await Promise.all(
      cards.map(async (card, index) => {
        if (!arts[index]) return null;
        const input = await sharp(arts[index], {
          limitInputPixels: 16_000_000,
        })
          .resize(TILE.width, TILE.height, { fit: "cover", position: "top" })
          .composite([{ input: mask, blend: "dest-in" }])
          .png()
          .toBuffer()
          .catch(() => null);
        return input && { input, ...position(index), index };
      }),
    )
  ).filter(Boolean);
  const drawn = new Set(tiles.map((tile) => tile.index));
  const overlay = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
      header({
        title,
        subtitle,
        cards,
        limit,
        width,
        // A narrow picture has no room for them beside the title.
        chips: columns >= COLUMNS,
      }) +
      Array.from({ length: limit ? slots : cards.length }, (_, index) =>
        slotMarkup(
          cards[index],
          cards[index]?.number ?? start + index + 1,
          position(index),
          drawn.has(index),
        ),
      ).join("") +
      svgText(width / 2, height - PAD - 14, footer, {
        size: 16,
        fill: "#cbd5e1",
        anchor: "middle",
      }) +
      `</svg>`,
  );
  const base = background
    ? await sharp(background, { limitInputPixels: 16_000_000 })
        .resize(width, height, { fit: "cover" })
        .composite([
          {
            input: Buffer.from(
              `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#050a14" fill-opacity="0.62"/></svg>`,
            ),
          },
        ])
        .png()
        .toBuffer()
        .catch(() => null)
    : null;
  return sharp(
    base ??
      Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0f172a"/><stop offset="1" stop-color="#1e1b4b"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`,
      ),
  )
    .composite([
      ...tiles.map(({ input, left, top }) => ({ input, left, top })),
      { input: overlay, left: 0, top: 0 },
    ])
    .jpeg({ quality: 86 })
    .toBuffer();
}
