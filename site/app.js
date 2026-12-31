// The demo chat, the clips and the small controls of the landing page. Nothing
// typed here leaves the browser.
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((child) => child != null));
  return node;
}

// `-command` in a sentence is shown as a command.
const line = (words) =>
  el(
    "p",
    {},
    ...words
      .split(/`([^`]+)`/)
      .map((part, i) => (i % 2 ? el("code", { textContent: part }) : part)),
  );

/* Clips: play while on screen, with a button to pause */

const seen = new IntersectionObserver(
  (entries) => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) target.pause();
      else if (!calm.matches && !target.dataset.paused && !target.ended)
        target.play().catch(() => {});
    }
  },
  { threshold: 0.35 },
);

function clip(video) {
  const frame = video.parentElement;
  const button = el("button", { type: "button" });
  const show = () => {
    frame.classList.toggle("playing", !video.paused);
    button.ariaLabel = video.paused ? "Play clip" : "Pause clip";
  };
  for (const event of ["play", "pause", "ended"])
    video.addEventListener(event, show);
  button.addEventListener("click", () => {
    if (video.paused) {
      delete video.dataset.paused;
      video.play().catch(() => {});
    } else {
      video.dataset.paused = "yes";
      video.pause();
    }
  });
  video.addEventListener("click", () => button.click());
  show();
  frame.append(button);
  seen.observe(video);
}
$$(".clip video").forEach(clip);

function film(name, alt, { loop = true, width = 640, height = 368 } = {}) {
  const video = el("video", {
    muted: true,
    playsInline: true,
    loop,
    width,
    height,
    src: `media/${name}.mp4`,
    ariaLabel: alt,
  });
  video.setAttribute("role", "img");
  const frame = el("div", { className: "clip" }, video);
  clip(video);
  return frame;
}
const picture = (name, alt) =>
  el("img", { src: `media/${name}.webp`, alt, width: 640, height: 368 });

/* Demo chat */

const thread = $("#thread");
const status = $("#status");
const clock = (date = new Date()) =>
  date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const stamp = () => el("time", { textContent: clock() });

function add(node) {
  node.classList.add("arrive");
  thread.append(node);
  thread.scrollTo({
    top: thread.scrollHeight,
    behavior: calm.matches ? "auto" : "smooth",
  });
  return node;
}

function options(choices) {
  const row = el("div", { className: "options" });
  for (const [label, action] of choices) {
    const button = el("button", { type: "button", textContent: label });
    button.addEventListener("click", () => {
      for (const other of row.children) other.disabled = true;
      if (typeof action === "string") say(action);
      else say(label, action);
      // The tapped button is now off. Typing comes next, but on a phone that
      // would open the keyboard over the answer.
      (matchMedia("(hover: hover)").matches ? $("#words") : thread).focus({
        preventScroll: true,
      });
    });
    row.append(button);
  }
  return row;
}

const reply = ({ media, text = [], choices }) =>
  add(
    el(
      "div",
      { className: `msg in${media ? " media" : ""}` },
      media,
      ...text.map(line),
      stamp(),
      choices && options(choices),
    ),
  );

let turn = Promise.resolve();
function say(words, action = () => answer(words)) {
  add(el("div", { className: "msg out" }, line(words), stamp()));
  // Answers keep their order when someone taps quickly.
  turn = turn.then(async () => {
    const dots = add(
      el("div", { className: "msg in typing" }, el("i"), el("i"), el("i")),
    );
    status.textContent = "typing…";
    await wait(650);
    dots.remove();
    status.textContent = "online";
    await action();
  });
}

const START = [
  ["-spawnpokemon", "-spawnpokemon"],
  ["-connect4 challenge @Dev", "-connect4 challenge @Dev"],
  ["-play neon drive", "-play neon drive"],
  [
    "Remind me in 2 hours to drink water",
    "Remind me in 2 hours to drink water",
  ],
];

/* The same steps as in the game: weaken it, then throw a ball */

const throwBall = (tries) =>
  tries < 2
    ? ["Throw Ultra Ball (27%)", () => ball(tries, 0.27)]
    : ["Throw Master Ball (100%)", () => ball(tries, 1)];
const RUN = [
  "Run",
  () =>
    reply({
      text: ["You got away safely."],
      choices: [["Look for another", "-spawnpokemon"]],
    }),
];

function wild() {
  reply({
    media: picture(
      "catch-wild",
      "Battle picture. A wild Lapras, level 21, faces Pikachu on the sea.",
    ),
    text: ["A wild Lapras appeared. Go, Pikachu!"],
    choices: [["Thunderbolt", thunderbolt], RUN],
  });
}
function thunderbolt() {
  reply({
    media: film("catch-hit", "Thunderbolt takes Lapras down to 30 of 86 HP.", {
      loop: false,
    }),
    text: ["It's super effective. Wild Lapras lost 56 HP."],
    choices: [throwBall(0), RUN],
  });
}
async function ball(tries, chance) {
  const words = line("You threw the ball");
  add(el("div", { className: "msg in" }, words, stamp()));
  for (let i = 0; i < 3; i++) {
    await wait(520);
    words.append(i ? " wobble…" : ". Wobble…");
  }
  await wait(620);
  if (Math.random() < chance) {
    words.append(" click!");
    reply({
      media: picture(
        "catch-caught",
        "Lapras card with its level, HP and stats.",
      ),
      text: ["Gotcha, Lapras was caught. It joined your party."],
      choices: [
        ["See the party", "-party"],
        ["Catch another", "-spawnpokemon"],
      ],
    });
  } else
    reply({
      media: film(
        "catch-miss",
        "Lapras breaks out of the ball and hits Pikachu.",
        { loop: false },
      ),
      text: ["So close. It broke free."],
      choices: [throwBall(tries + 1), RUN],
    });
}

function remind() {
  const at = new Date(Date.now() + 7_200_000);
  reply({
    text: [
      `Reminder set for ${clock(at)}. Here it's only a demo, so keep a glass nearby.`,
    ],
  });
}

const DEMOS = {
  ping: () => reply({ text: ["Pong. 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ is here."] }),
  menu: () =>
    reply({
      text: [
        "Here are a few to try. You can also type any of my commands, like `-chess` or `-sticker`, to see what it does.",
      ],
      choices: [
        ...START,
        ["Read every command", () => location.assign("commands/")],
      ],
    }),
  spawnpokemon: wild,
  connect4: () =>
    reply({
      media: film(
        "connect4",
        "Connect Four between Mira and Dev. Mira wins with four red discs in a row.",
        { width: 932, height: 426 },
      ),
      text: ["Mira and Dev take turns with `-connect4 drop 4`."],
    }),
  play: () =>
    reply({
      media: film(
        "play",
        "𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ finds Neon Drive, asks for MP3 and 192 kbps, then sends the audio.",
        { width: 576, height: 534 },
      ),
      text: ["Pick the format and quality, and the song arrives in the chat."],
    }),
  party: () =>
    reply({
      media: film(
        "party",
        "A party of six fills up, then the PC shows ten more Pokémon.",
        { width: 640, height: 672 },
      ),
      text: ["Your whole team in one picture."],
    }),
  remind,
  flip: () => reply({ text: [Math.random() < 0.5 ? "Heads" : "Tails"] }),
  roll: (words) => {
    const [, count = 1, sides = 6] = /(\d*)d(\d+)/i.exec(words) ?? [];
    const dice = Math.min(Math.max(+count || 1, 1), 10);
    const size = Math.min(Math.max(+sides || 6, 2), 1000);
    const rolls = Array.from(
      { length: dice },
      () => 1 + Math.floor(Math.random() * size),
    );
    const total = rolls.reduce((sum, one) => sum + one, 0);
    reply({
      text: [dice > 1 ? `${rolls.join(" + ")} = ${total}` : `${total}`],
    });
  },
  time: () => reply({ text: [`It's ${clock()} where you are.`] }),
};
DEMOS.help = DEMOS.menu;

const known = fetch("commands.json")
  .then((response) => (response.ok ? response.json() : {}))
  .catch(() => ({}));

function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(
        row[j] + 1,
        next[j - 1] + 1,
        row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    row = next;
  }
  return row[b.length];
}

async function answer(words) {
  const text = words.trim();
  if (!text.startsWith("-")) return chat(text);
  const [, name = "", rest = ""] = /^-\s*(\S*)\s*(.*)$/s.exec(text);
  const command = name.toLowerCase();
  if (Object.hasOwn(DEMOS, command)) return DEMOS[command](rest);
  const all = await known;
  if (Object.hasOwn(all, command))
    return reply({
      text: [
        `\`-${command}\``,
        all[command],
        "That one needs a real chat. Link 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ to WhatsApp to use it.",
      ],
    });
  const [closest, off] = [
    ...new Set([...Object.keys(DEMOS), ...Object.keys(all)]),
  ]
    .map((other) => [other, distance(command, other)])
    .sort((a, b) => a[1] - b[1])[0];
  if (command && off <= Math.max(1, Math.floor(command.length / 3)))
    return reply({
      text: [
        `There's no such command as \`-${command.slice(0, 30)}\`. Did you mean \`-${closest}\`?`,
      ],
      choices: [
        [`Yes, run -${closest}`, `-${closest}${rest ? ` ${rest}` : ""}`],
        ["Menu", "-menu"],
      ],
    });
  reply({
    text: ["I don't know that command."],
    choices: [["Menu", "-menu"]],
  });
}

function chat(text) {
  if (/\bremind\b/i.test(text))
    return reply({
      text: ["I can do that for you with `-remind in 2h drink water`."],
      choices: [["Run it", remind]],
    });
  if (/^play\b/i.test(text)) return DEMOS.play();
  if (/pok[eé]mon|lapras/i.test(text)) return wild();
  if (/\b(hi|hello|hey|namaste)\b/i.test(text))
    return reply({
      text: ["Hi, I'm 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟. What shall we do?"],
      choices: START,
    });
  reply({
    text: [
      "In a real chat I'd answer that. On this page I only know commands, so start with a dash, like `-menu`.",
    ],
    choices: [["Menu", "-menu"]],
  });
}

$("#composer").addEventListener("submit", (event) => {
  event.preventDefault();
  const box = $("#words");
  const words = box.value.trim();
  if (!words) return;
  box.value = "";
  say(words);
});
$("#thread time").textContent = clock();
$("#hello").append(options(START));
thread.scrollTop = thread.scrollHeight;

/* Command finder: arrow keys move between the kinds, like any tab list */

const tabs = $$(".kinds button");
const panels = $$(".kind");
function open(index, focus) {
  tabs.forEach((tab, i) => {
    tab.ariaSelected = String(i === index);
    tab.tabIndex = i === index ? 0 : -1;
    panels[i].hidden = i !== index;
  });
  if (focus) tabs[index].focus();
}
tabs.forEach((tab, i) => {
  tab.addEventListener("click", () => open(i));
  tab.addEventListener("keydown", ({ key }) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[
      key
    ];
    if (step) open((i + step + tabs.length) % tabs.length, true);
  });
});
$(".kinds").hidden = false;
open(0);

/* Event votes */

let vote;
for (const button of $$("#event button"))
  button.addEventListener("click", () => {
    const count = (choice, by) => {
      const cell = $(`#event [data-count="${choice}"]`);
      cell.textContent = Number(cell.textContent) + by;
    };
    if (vote) {
      count(vote.dataset.vote, -1);
      vote.ariaPressed = "false";
    }
    vote = vote === button ? undefined : button;
    if (vote) {
      count(vote.dataset.vote, 1);
      vote.ariaPressed = "true";
    }
  });

/* Copy buttons */

for (const button of $$(".shell button"))
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(
        $("pre", button.parentElement).innerText,
      );
      button.textContent = "Copied";
    } catch {
      button.textContent = "Select it";
    }
    setTimeout(() => (button.textContent = "Copy"), 2000);
  });

/* The phone menu closes once you pick a section */

for (const link of $$(".menu a"))
  link.addEventListener("click", () => {
    $(".menu").open = false;
  });
