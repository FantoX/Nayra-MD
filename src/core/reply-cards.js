// Pictures Nayra draws itself to go with a reply: truth, dare, joke and quote
// cards, the weather, crypto quotes, pairing scores and rows of posters. The words are always in the
// caption too, so a card never holds anything that can only be read there.
import { escapeXml } from "./quote-card.js";

const WIDTH = 1080;
const PAD = 72;
const FONT = "Segoe UI, DejaVu Sans, Arial, sans-serif";
const INK = "#0b1020";

let sharpModule;
const load = async () => (sharpModule ??= (await import("sharp")).default);

// Draws text no wider than `width`, wrapped, and shrinks it from `size` until
// it is at most `height` tall.
async function words(
  text,
  { size, width, height = Infinity, color = "#ffffff", weight = "Bold" },
) {
  const sharp = await load();
  for (let points = size; ; points = Math.floor(points * 0.88)) {
    const { data, info } = await sharp({
      text: {
        text: `<span foreground="${color}">${escapeXml(text)}</span>`,
        font: `${FONT} ${weight} ${points}`,
        width,
        dpi: 72,
        rgba: true,
        wrap: "word-char",
      },
    })
      .png()
      .toBuffer({ resolveWithObject: true });
    if (points <= 18 || (info.height <= height && info.width <= width))
      return { input: data, width: info.width, height: info.height };
  }
}

const place = ({ input }, left, top) => ({
  input,
  left: Math.round(left),
  top: Math.round(top),
});
const svg = (width, height, body) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`,
  );
const backdrop = (height, from, to, body = "") =>
  svg(
    WIDTH,
    height,
    `<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#bg)"/>${body}`,
  );
async function draw(base, layers) {
  const sharp = await load();
  return sharp(base).composite(layers).jpeg({ quality: 88 }).toBuffer();
}

const PROMPTS = {
  truth: { title: "TRUTH", mark: "?", from: "#1d4ed8", to: "#0b1a4a" },
  dare: { title: "DARE", mark: "!", from: "#e11d48", to: "#4c0519" },
  fact: { title: "DID YOU KNOW?", mark: "i", from: "#0f766e", to: "#042f2e" },
  advice: { title: "ADVICE", mark: "i", from: "#4338ca", to: "#1e1b4b" },
  joke: { title: "JOKE", mark: "!", from: "#c2410c", to: "#431407" },
  why: { title: "EVER WONDER?", mark: "?", from: "#7e22ce", to: "#2e1065" },
  quote: { title: "QUOTE", mark: "“", from: "#be185d", to: "#2e0a1f" },
  pick: { title: "MY PICK", mark: "!", from: "#047857", to: "#022c22" },
};

// A truth question, a dare, a fun fact or another short line.
export async function promptCard(kind, text, botName = "Nayra") {
  const { title, mark, from, to } = PROMPTS[kind];
  const height = 600;
  const label = String(botName || "Nayra").toUpperCase();
  const [chip, body, sign, big] = await Promise.all([
    words(title, { size: 30, width: 500, color: INK }),
    words(text, { size: 66, width: WIDTH - PAD * 2 - 40, height: 300 }),
    words(label, { size: 24, width: 420, color: "#ffffff" }),
    words(mark, { size: 620, width: 700, color: "#ffffff" }),
  ]);
  const sharp = await load();
  // The big mark is only a hint of a shape behind the words.
  const faint = await sharp(big.input)
    .extract({
      left: 0,
      top: 0,
      width: big.width,
      height: Math.min(big.height, height - 40),
    })
    .linear([1, 1, 1, 0.1], [0, 0, 0, 0])
    .toBuffer();
  const area = { top: 170, height: 320 };
  return draw(
    backdrop(
      height,
      from,
      to,
      `<rect x="${PAD}" y="64" width="${chip.width + 44}" height="${chip.height + 28}" rx="${(chip.height + 28) / 2}" fill="#ffffff"/>`,
    ),
    [
      place({ input: faint }, WIDTH - big.width - 30, 40),
      place(chip, PAD + 22, 78),
      place(body, PAD, area.top + (area.height - body.height) / 2),
      place(sign, PAD, height - 72),
    ],
  );
}

// Up to ten posters in rows of five, each with its place in the ranking.
export async function posterCard(posters) {
  const sharp = await load();
  const gap = 24;
  const width = (WIDTH - gap * 6) / 5;
  const height = Math.round(width * 1.42);
  const rows = Math.ceil(posters.length / 5);
  const frame = svg(
    width,
    height,
    `<rect width="100%" height="100%" rx="18" fill="#fff"/>`,
  );
  const tiles = await Promise.all(
    posters.map(async (poster, i) => {
      const left = gap + (i % 5) * (width + gap);
      const top = gap + Math.floor(i / 5) * (height + gap);
      const number = await words(String(i + 1), { size: 30, width: 60 });
      return [
        {
          input: await sharp(poster)
            .resize(Math.round(width), height, { fit: "cover" })
            .composite([{ input: frame, blend: "dest-in" }])
            .png()
            .toBuffer(),
          left: Math.round(left),
          top,
        },
        {
          input: svg(
            60,
            60,
            `<circle cx="30" cy="30" r="27" fill="${["#ca8a04", "#64748b", "#b45309"][i] ?? "#1e1b4b"}" stroke="#fff" stroke-width="3"/>`,
          ),
          left: Math.round(left + 10),
          top: top + 10,
        },
        place(
          number,
          left + 40 - number.width / 2,
          top + 40 - number.height / 2,
        ),
      ];
    }),
  );
  return draw(
    backdrop(rows * (height + gap) + gap, "#312e81", "#0b1020"),
    tiles.flat(),
  );
}

const CLOUD = (x, y, scale, color = "#ffffff") =>
  `<g transform="translate(${x} ${y}) scale(${scale})" fill="${color}"><circle cx="60" cy="80" r="42"/><circle cx="118" cy="58" r="56"/><circle cx="178" cy="82" r="40"/><rect x="58" y="70" width="122" height="52" rx="26"/></g>`;
const SUN = (x, y, r) =>
  `<g fill="#fde047" stroke="#fde047" stroke-width="${r * 0.16}" stroke-linecap="round"><circle cx="${x}" cy="${y}" r="${r}"/>${Array.from(
    { length: 8 },
    (_, i) => {
      const angle = (i * Math.PI) / 4;
      const at = (d) =>
        `${(x + Math.cos(angle) * d).toFixed(1)},${(y + Math.sin(angle) * d).toFixed(1)}`;
      return `<path d="M${at(r * 1.35)} L${at(r * 1.68)}"/>`;
    },
  ).join("")}</g>`;
const MOON = (x, y, r) =>
  `<path d="M${x + r * 0.35} ${y - r} A${r} ${r} 0 1 0 ${x + r} ${y + r * 0.35} A${r * 0.8} ${r * 0.8} 0 0 1 ${x + r * 0.35} ${y - r} Z" fill="#fef9c3"/>`;
const drops = (color, slant, length) =>
  [40, 90, 140, 190]
    .map(
      (x, i) =>
        `<path d="M${790 + x} ${372 + (i % 2) * 26} l${-slant} ${length}" stroke="${color}" stroke-width="10" stroke-linecap="round"/>`,
    )
    .join("");

// What the sky looks like for an Open-Meteo weather code.
const SKIES = {
  clear: {
    day: ["#0284c7", "#075985"],
    night: ["#1e1b4b", "#020617"],
    art: (day) => (day ? SUN(900, 270, 92) : MOON(890, 270, 100)),
  },
  partly: {
    day: ["#0369a1", "#1e3a5f"],
    night: ["#1e1b4b", "#0f172a"],
    art: (day) =>
      (day ? SUN(940, 210, 70) : MOON(940, 200, 72)) + CLOUD(770, 220, 1.05),
  },
  cloudy: {
    day: ["#475569", "#1e293b"],
    night: ["#334155", "#0f172a"],
    art: () => CLOUD(800, 150, 0.85, "#94a3b8") + CLOUD(765, 215, 1.1),
  },
  fog: {
    day: ["#64748b", "#334155"],
    night: ["#334155", "#0f172a"],
    art: () =>
      CLOUD(775, 160, 1.05) +
      [350, 392, 434]
        .map(
          (y, i) =>
            `<rect x="${780 + i * 14}" y="${y}" width="${230 - i * 20}" height="14" rx="7" fill="#e2e8f0" fill-opacity="0.75"/>`,
        )
        .join(""),
  },
  rain: {
    day: ["#1e40af", "#172554"],
    night: ["#172554", "#020617"],
    art: () => CLOUD(775, 190, 1.1) + drops("#7dd3fc", 14, 54),
  },
  snow: {
    day: ["#0e7490", "#164e63"],
    night: ["#164e63", "#082f49"],
    art: () =>
      CLOUD(775, 180, 1.1) +
      [830, 890, 950, 1000]
        .map(
          (x, i) =>
            `<circle cx="${x}" cy="${380 + (i % 2) * 44}" r="11" fill="#ffffff"/>`,
        )
        .join(""),
  },
  storm: {
    day: ["#4c1d95", "#1e1b4b"],
    night: ["#3b0764", "#020617"],
    art: () =>
      CLOUD(775, 170, 1.1, "#cbd5e1") +
      `<path d="M905 318 L858 404 L898 404 L876 474 L950 378 L908 378 L934 318 Z" fill="#fde047"/>`,
  },
};
const skyFor = (code) =>
  code <= 1
    ? "clear"
    : code === 2
      ? "partly"
      : code === 3
        ? "cloudy"
        : code <= 48
          ? "fog"
          : code >= 95
            ? "storm"
            : (code >= 71 && code <= 77) || code === 85 || code === 86
              ? "snow"
              : "rain";

// Current weather: the place, a large temperature and the sky.
export async function weatherCard({
  place: where,
  temperature,
  note,
  code,
  day,
}) {
  const sky = SKIES[skyFor(code)];
  const [from, to] = day ? sky.day : sky.night;
  const height = 600;
  const [title, degrees, detail] = await Promise.all([
    words(where, { size: 46, width: 640, height: 64 }),
    words(temperature, { size: 210, width: 640, height: 230 }),
    words(note, { size: 36, width: 640, height: 100, weight: "Semi-Bold" }),
  ]);
  return draw(backdrop(height, from, to, sky.art(day)), [
    place(title, PAD, 70),
    place(degrees, PAD, 205),
    place(detail, PAD, 470),
  ]);
}

// A crypto quote with the coin's logo and its change over the last day.
export async function coinCard({ name, price, change, logo }) {
  const sharp = await load();
  const height = 500;
  const up = change >= 0;
  const mark = logo
    ? await sharp(logo, { limitInputPixels: 16_000_000 })
        .resize(260, 260, { fit: "inside" })
        .png()
        .toBuffer({ resolveWithObject: true })
    : null;
  const left = mark ? 430 : PAD;
  const width = WIDTH - left - PAD;
  const [title, amount, move] = await Promise.all([
    words(name, { size: 46, width, height: 60, color: "#cbd5e1" }),
    words(price, { size: 92, width, height: 120 }),
    Number.isFinite(change)
      ? words(`${up ? "+" : "−"}${Math.abs(change).toFixed(2)}% in 24 hours`, {
          size: 34,
          width,
          height: 50,
          color: up ? "#4ade80" : "#fb7185",
        })
      : null,
  ]);
  return draw(backdrop(height, "#111c3a", "#060a18"), [
    ...(mark
      ? [
          place(
            { input: mark.data },
            85 + (260 - mark.info.width) / 2,
            (height - mark.info.height) / 2,
          ),
        ]
      : []),
    place(title, left, 110),
    place(amount, left, 190),
    ...(move ? [place(move, left, 340)] : []),
  ]);
}

const HEART =
  "M0 34 C-14 20 -40 4 -40 -18 C-40 -34 -28 -44 -16 -44 C-8 -44 -2 -38 0 -32 C2 -38 8 -44 16 -44 C28 -44 40 -34 40 -18 C40 4 14 20 0 34 Z";

// Two members side by side with their score. Someone whose photo Nayra can't
// see gets a plain silhouette.
export async function pairCard({ photos, score, title, love }) {
  const sharp = await load();
  const height = 560;
  const size = 300;
  const round = svg(
    size,
    size,
    `<circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="#fff"/>`,
  );
  const faces = await Promise.all(
    photos.map((photo) =>
      photo
        ? sharp(photo, { limitInputPixels: 16_000_000 })
            .resize(size, size, { fit: "cover" })
            .composite([{ input: round, blend: "dest-in" }])
            .png()
            .toBuffer()
        : svg(
            size,
            size,
            `<clipPath id="c"><circle cx="150" cy="150" r="150"/></clipPath><g clip-path="url(#c)"><rect width="300" height="300" fill="#94a3b8"/><circle cx="150" cy="118" r="54" fill="#e2e8f0"/><ellipse cx="150" cy="270" rx="102" ry="84" fill="#e2e8f0"/></g>`,
          ),
    ),
  );
  const [heading, value] = await Promise.all([
    words(title, { size: 38, width: 800 }),
    words(`${score}%`, { size: 64, width: 260 }),
  ]);
  const colors = love ? ["#be185d", "#4a044e"] : ["#0369a1", "#172554"];
  const top = 130;
  const ring = (x) =>
    `<circle cx="${x}" cy="${top + size / 2}" r="${size / 2 + 9}" fill="none" stroke="#ffffff" stroke-width="8"/>`;
  const middle = love
    ? `<path transform="translate(${WIDTH / 2} ${top + 112}) scale(1.7)" d="${HEART}" fill="#ffffff"/>`
    : `<g transform="translate(${WIDTH / 2} ${top + 100})" fill="#ffffff"><rect x="-52" y="-12" width="104" height="24" rx="12"/><rect x="-12" y="-52" width="24" height="104" rx="12"/></g>`;
  return draw(
    backdrop(
      height,
      ...colors,
      ring(100 + size / 2) + ring(WIDTH - 100 - size / 2) + middle,
    ),
    [
      place({ input: faces[0] }, 100, top),
      place({ input: faces[1] }, WIDTH - 100 - size, top),
      place(heading, (WIDTH - heading.width) / 2, 46),
      place(value, (WIDTH - value.width) / 2, top + 205),
    ],
  );
}
