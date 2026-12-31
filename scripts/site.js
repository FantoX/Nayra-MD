// Builds the website into _site/: the landing page from site/, a page with every
// command from the plugins, and the guides from docs/ and README.md. Nothing is
// copied by hand, so the site always matches the bot.
import { cp, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { posix } from "node:path";
import { fileURLToPath } from "node:url";
import { Marked } from "marked";
import sharp from "sharp";
import { SECTIONS } from "../plugins/builtin/core.js";

const REPO = "https://github.com/FantoX/Nayra-MD";
const HOME = "https://nayra.shubhapratimbiswas.tech/";
const out = new URL("../_site/", import.meta.url);
const from = (path) => new URL(`../${path}`, import.meta.url);
const read = async (path) =>
  (await readFile(from(path), "utf8")).replaceAll("\r\n", "\n");
const escape = (text) =>
  String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll('"', "&quot;");

const GUIDES = [
  ["README.md", "docs/", "Full guide"],
  ["docs/COMMANDS.md", "docs/commands/", "Using commands"],
  ["docs/POKEMON.md", "docs/pokemon/", "Pokémon"],
  ["docs/ECONOMY.md", "docs/economy/", "Economy and cards"],
  ["docs/SOLITARE.md", "docs/solitaire/", "Solitaire"],
  ["docs/DEPLOYMENT.md", "docs/hosting/", "Hosting and settings"],
  ["docs/CONTRIBUTING.md", "docs/plugins/", "Writing plugins"],
];
const pageOf = new Map(GUIDES.map(([file, page]) => [file, page]));

await mkdir(out, { recursive: true });
await cp(from("site/"), out, { recursive: true });
for (const [source, target] of [
  ["assets/scenes/", "media/scenes/"],
  ["assets/readme/", "media/readme/"],
  ["assets/nayra-intro.mp4", "media/intro.mp4"],
])
  await cp(from(source), new URL(target, out), { recursive: true });

/* Every page shares the landing page's head, top bar and footer */

const landing = await read("site/index.html");
const part = (pattern) => landing.match(pattern)[0];
const bar = part(/<header class="bar">[\s\S]*?<\/header>/);
const foot = part(/<footer[\s\S]*?<\/footer>/);
const fonts = landing.match(/<link[^>]*fonts\.[^>]*>/g).join("\n");

async function page(path, { title, description, body, script }) {
  const up = "../".repeat(path.split("/").length - 1);
  // Links in the shared parts are written from the landing page's folder.
  const shared = (html) =>
    html
      .replace(/(href|src)="(?!https?:|#)([^"]*)"/g, `$1="${up}$2"`)
      .replace(/href="#([^"]*)"/g, `href="${up}#$1"`)
      .replace(/<span id="status">[^<]*<\/span>/, "<span>WhatsApp bot</span>");
  await mkdir(new URL(path, out), { recursive: true });
  await writeFile(
    new URL(`${path}index.html`, out),
    `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)} | 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟</title>
<meta name="description" content="${escape(description)}">
<link rel="canonical" href="${HOME}${path}">
<meta property="og:title" content="${escape(title)}">
<meta property="og:description" content="${escape(description)}">
<meta property="og:image" content="${HOME}media/share.jpg">
<meta name="theme-color" content="#ffffff">
<link rel="icon" href="${up}mark.svg" type="image/svg+xml">
${fonts}
<link rel="stylesheet" href="${up}styles.css">
${script ? `<script type="module" src="${up}${script}"></script>` : ""}
</head>
<body class="reading">
<a class="skip" href="#main">Skip to content</a>
${shared(bar)}
${body}
${shared(foot)}
</body>
</html>
`,
  );
}

/* Guides */

// The same anchors as on GitHub, so links between the guides keep working.
const slug = (text) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, "")
    .replaceAll(" ", "-");

// Images load late, so each one keeps its place from the start. Without a height
// the text would move and links to a section would miss it.
const sizes = new Map(
  await Promise.all(
    (await readdir(from("assets/readme/")))
      .filter((name) => /\.(gif|png|jpe?g|webp)$/.test(name))
      .map(async (name) => {
        const image = sharp(fileURLToPath(from(`assets/readme/${name}`)));
        return [name, await image.metadata()];
      }),
  ),
);
function sized(tag) {
  const size = sizes.get(/src="[^"]*media\/readme\/([^"]+)"/.exec(tag)?.[1]);
  if (!size) return tag.replace("<img ", '<img loading="lazy" ');
  const width = Number(/ width="(\d+)"/.exec(tag)?.[1] ?? size.width);
  const height = Math.round((width * size.height) / size.width);
  return tag
    .replace(/ (width|height)="\d+"/g, "")
    .replace(
      "<img ",
      `<img loading="lazy" width="${width}" height="${height}" `,
    );
}

async function guide([file, path, name]) {
  let text = await read(file);
  // GitHub's banner, badges and index are replaced by this site's own.
  if (file === "README.md")
    text = text
      .slice(text.indexOf("## What 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ does"), text.indexOf("\n## Index\n"))
      .replaceAll("[Go to index ↓](#index)", "");
  const up = "../".repeat(path.split("/").length - 1);
  const used = new Map();
  const headings = [];
  const marked = new Marked({
    renderer: {
      heading({ tokens, depth }) {
        const label = this.parser.parseInline(tokens);
        const base = slug(
          this.parser.parseInline(tokens, this.parser.textRenderer),
        );
        const seen = used.get(base) ?? 0;
        used.set(base, seen + 1);
        const id = seen ? `${base}-${seen}` : base;
        if (depth === 2) headings.push([id, label.replace(/<[^>]+>/g, "")]);
        return `<h${depth} id="${id}">${label}</h${depth}>\n`;
      },
    },
  });
  const link = (target) => {
    if (/^(https?:|mailto:|#)/.test(target)) return target;
    const [relative, anchor] = target.split("#");
    const full = posix.normalize(posix.join(posix.dirname(file), relative));
    const hash = anchor === undefined ? "" : `#${anchor}`;
    // The index at the end of README.md is the list of guides here.
    if (hash === "#index") return `${up}docs/`;
    if (pageOf.has(full)) return `${up}${pageOf.get(full)}${hash}`;
    if (full.startsWith("assets/readme/"))
      return `${up}media/${full.slice("assets/".length)}`;
    return `${REPO}/blob/main/${full}${hash}`;
  };
  const html = marked
    .parse(text)
    .replace(/<h1[\s\S]*?<\/h1>\n/, "")
    .replace(
      /(href|src)="([^"]+)"/g,
      (_, attribute, target) => `${attribute}="${link(target)}"`,
    )
    .replace(/<img [^>]*>/g, sized)
    .replace(/<table>[\s\S]*?<\/table>/g, '<div class="scroll">$&</div>')
    .replaceAll("<pre>", '<pre tabindex="0">');
  const list = GUIDES.map(
    ([, other, label]) =>
      `<li><a href="${up}${other}"${other === path ? ' aria-current="page"' : ""}>${label}</a></li>`,
  ).join("\n");
  await page(path, {
    title: name,
    description: `${name}: part of the documentation for 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟, a self-hosted WhatsApp bot.`,
    body: `<div class="wrap manual">
<aside>
<nav aria-label="Guides"><h2>Guides</h2><ul>
${list}
<li><a href="${up}commands/">Every command</a></li>
</ul></nav>
<nav aria-label="On this page"><h2>On this page</h2><ul>
${headings.map(([id, label]) => `<li><a href="#${id}">${label}</a></li>`).join("\n")}
</ul></nav>
</aside>
<main id="main" class="prose">
<h1>${name}</h1>
${html}
</main>
</div>`,
  });
  return new Set(html.match(/id="[^"]+"/g)?.map((id) => id.slice(4, -1)));
}
await Promise.all(GUIDES.map(guide));

/* Every command */

const plugins = new Map();
for (const file of await readdir(from("plugins/builtin/")))
  plugins.set(
    file.replace(/\.js$/, ""),
    (await import(from(`plugins/builtin/${file}`))).default.commands,
  );
const order = [...new Set([...Object.keys(SECTIONS), ...plugins.keys()])];
const known = {};
let total = 0;
const groups = order
  .filter((id) => plugins.has(id))
  .map((id) => {
    const label = SECTIONS[id]?.[1] ?? id.replaceAll("-", " ");
    const rows = plugins.get(id).map((command) => {
      const about =
        command.description ??
        `Send a ${command.name} reaction, and tag someone if you like`;
      const who = [
        command.moderatorOnly && "𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s mods only",
        command.groupOnly && "Groups only",
        command.requires && "Needs setup by the host",
      ].filter(Boolean);
      const usage = command.usage ? ` ${command.usage}` : "";
      known[command.name] = `${who[0] ? `${who[0]}. ` : ""}${about}`;
      total++;
      return `<li id="${command.name}"><p><code>-${escape(command.name + usage)}</code>${command.aliases?.length ? ` <span>also ${command.aliases.map((name) => `-${escape(name)}`).join(", ")}</span>` : ""}</p><p>${escape(about)}${who.length ? ` <em>${who.join(", ")}</em>` : ""}</p></li>`;
    });
    return `<section aria-labelledby="group-${id}"><h2 id="group-${id}">${label} <span>${rows.length}</span></h2><ul>
${rows.join("\n")}
</ul></section>`;
  });
await writeFile(new URL("commands.json", out), JSON.stringify(known));
await page("commands/", {
  title: "Every command",
  description: `All ${total} of 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s built-in commands, with what each one does and who can use it.`,
  script: "commands.js",
  body: `<main id="main" class="wrap everything">
<h1>Every command</h1>
<p class="lead">All ${total} built-in commands, in the same groups as <code>-menu</code>. The dash is the usual prefix. Your bot may use another one.</p>
<form id="search" role="search"><input type="search" aria-label="Search commands" placeholder="Search, like sticker or chess" autocomplete="off"><p role="status">${total} commands</p></form>
${groups.join("\n")}
<p id="nothing" hidden>No command matches that. Try a shorter word.</p>
</main>`,
});

console.log(`_site is ready: ${total} commands, ${GUIDES.length} guides.`);
