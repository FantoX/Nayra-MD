import { createHash, randomBytes } from "node:crypto";
import { GameStore, receiptText } from "../storage/game-store.js";
import { memberTags, tag } from "../core/jid.js";
import { CommandError } from "../core/moderation.js";
import { botNameOf } from "../core/bot-name.js";
import {
  rankedRows,
  rankingKey,
  recordRanking,
} from "../core/group-rankings.js";
import { code, duration, medal, panel, row, tips } from "../economy/format.js";
import {
  shuffledDeck,
  deal,
  validatePosition,
  transition,
  legalMoves,
  usefulMoves,
  won,
  canFinish,
  publicPosition,
  rank,
  suit,
} from "./solitaire-rules.js";

const DAY = 86_400_000,
  WINDOW = 120_000,
  RETENTION = 30 * DAY;
const hash = (...parts) =>
  createHash("sha256").update(parts.join("\0")).digest("hex");
export const solitaireKey = (chat, actor) => `p:${hash(chat, actor)}`;
const fail = (text) => {
  throw new CommandError(text);
};
const cleanName = (value, actor) =>
  (typeof value === "string"
    ? value
        .replace(/[\p{Cc}\p{Bidi_Control}*_~`<>@]/gu, "")
        .trim()
        .slice(0, 40)
    : "") || `Player · ${actor.split("@")[0].slice(-4)}`;
const count = (n) => Number.isSafeInteger(n) && n >= 0;
const fields = [
  "started",
  "won",
  "abandoned",
  "expired",
  "restarts",
  "assistedWins",
  "rankedWins",
];
const modeStats = () => Object.fromEntries(fields.map((field) => [field, 0]));
const book = (owner) => ({
  v: 1,
  owner,
  modes: { 1: modeStats(), 3: modeStats() },
});
const compareScore = (a, b) =>
  b.wins - a.wins || a.bestActions - b.bestActions || a.bestMs - b.bestMs;
const compare = (a, b) => compareScore(a, b) || a.owner.localeCompare(b.owner);
const button = (text, action, extra = {}) => ({
  text,
  command: `solitaire ${action}`,
  ...extra,
});
// Opens a screen without changing the board, so an older message's button is
// fine, and it opens the board of whoever taps it.
const view = (text, action) => button(text, action, { guard: undefined });

const RANKS = " A 2 3 4 5 6 7 8 9 10 J Q K".split(" ");
const PIPS = ["♠", "♥", "♣", "♦"];
const shown = (card) => `${RANKS[rank(card)]}${PIPS[suit(card)]}`;
const homeCount = (p) => p.foundations.reduce((n, f) => n + f.length, 0);
const homeText = (p) => `${homeCount(p)} of 52 cards home`;
const movesText = (n) => `${n} ${n === 1 ? "move" : "moves"}`;
const winsText = (n) => `${n} ranked ${n === 1 ? "win" : "wins"}`;
const cardsAt = (p, pile) =>
  pile === "W"
    ? p.waste
    : pile[0] === "T"
      ? p.tableau[pile[1] - 1].cards
      : p.foundations[pile[1] - 1];

// "7♣ → 8♥", "Q♠ +2 → K♥", "A♦ → home" or "K♥ → empty column 3".
function moveLabel(p, { from, to, count }) {
  const lead = cardsAt(p, from).at(-count),
    target = cardsAt(p, to).at(-1);
  const place =
    to[0] === "F"
      ? "home"
      : target === undefined
        ? `empty column ${to[1]}`
        : shown(target);
  return `${shown(lead)}${count > 1 ? ` +${count - 1}` : ""} → ${place}`;
}
const drawLabel = (g) =>
  g.position.stock.length
    ? g.mode === 3 && g.position.stock.length > 1
      ? `🎴 Draw ${Math.min(3, g.position.stock.length)} cards`
      : "🎴 Draw a card"
    : "🔄 Turn the pile over";
const canDraw = (p) => p.stock.length > 0 || p.waste.length > 0;
// The best next step, or nothing when the game is stuck.
function bestStep(g) {
  const [move] = usefulMoves(g.position);
  if (move && (move.score >= 5 || !canDraw(g.position)))
    return { label: moveLabel(g.position, move), action: move.command };
  return canDraw(g.position)
    ? { label: drawLabel(g), action: "draw" }
    : undefined;
}
// The board in words, for when its picture can't be sent.
export function boardText(p) {
  return [
    `🎴 ${p.stock.length} to draw · open card: ${p.waste.length ? shown(p.waste.at(-1)) : "none"}`,
    `🏠 ${p.foundations.map((f, i) => (f.length ? shown(f.at(-1)) : `${PIPS[i]} –`)).join("  ")}`,
    "",
    ...p.tableau.map(
      (t, i) =>
        `*${i + 1}.* ${"▪️".repeat(t.hidden)}${t.cards.slice(t.hidden).map(shown).join(" ") || "empty"}`,
    ),
  ].join("\n");
}
// The pile a player typed: 1 to 7 for a column, "waste" for the open card or
// "home". The short names W, T1 to T7 and F1 to F4 work too.
function pileOf(value, p, from) {
  const text = value.toLowerCase();
  if (/^[1-7]$/.test(text)) return `T${text}`;
  if (["w", "waste", "open"].includes(text)) return "W";
  if (["home", "h"].includes(text)) {
    const card = /^(?:W|T[1-7])$/.test(from) && cardsAt(p, from).at(-1);
    return `F${Number.isInteger(card) ? suit(card) + 1 : 1}`;
  }
  return value.toUpperCase();
}

function validateGame(g, chat, actor) {
  const bad = () =>
    fail(
      "This Solitaire save needs recovery. Ask the owner to check the session logs; it has not been replaced.",
    );
  if (
    !g ||
    Buffer.byteLength(JSON.stringify(g)) > 262144 ||
    g.v !== 1 ||
    g.chat !== chat ||
    g.owner !== actor ||
    !/^[a-f0-9]{16}$/.test(g.id ?? "") ||
    ![1, 3].includes(g.mode) ||
    !["active", "won", "abandoned", "expired"].includes(g.status) ||
    !["fresh", "restart", "replay"].includes(g.origin) ||
    typeof g.assisted !== "boolean" ||
    typeof g.settled !== "boolean" ||
    typeof g.label !== "string" ||
    g.label.length > 64
  )
    bad();
  for (const k of [
    "revision",
    "actions",
    "hints",
    "undoCount",
    "startedAt",
    "updatedAt",
    "lastActionAt",
  ])
    if (!count(g[k])) bad();
  if (
    g.startedAt > g.updatedAt ||
    g.lastActionAt > g.updatedAt ||
    (g.status === "active"
      ? g.settled || g.endedAt !== null
      : !g.settled || !count(g.endedAt))
  )
    bad();
  if (
    !Array.isArray(g.recent) ||
    g.recent.length > 128 ||
    g.recent.some(
      (r) =>
        !r ||
        typeof r.id !== "string" ||
        !r.id.length ||
        r.id.length > 256 ||
        !count(r.at) ||
        typeof r.text !== "string" ||
        r.text.length > 512,
    )
  )
    bad();
  if (
    !Array.isArray(g.undo) ||
    !Array.isArray(g.redo) ||
    g.undo.length + g.redo.length > 64
  )
    bad();
  if (g.last && (typeof g.last.text !== "string" || g.last.text.length > 200))
    bad();
  if (
    g.pending &&
    (!/^[a-f0-9]{16}$/.test(g.pending.token ?? "") ||
      !["new", "restart", "quit"].includes(g.pending.action) ||
      ![1, 3].includes(g.pending.mode) ||
      !count(g.pending.expires) ||
      g.pending.revision !== g.revision)
  )
    bad();
  try {
    deal(g.initial);
    validatePosition(g.position);
    for (const p of [...g.undo, ...g.redo]) validatePosition(p);
    if ((g.status === "won") !== won(g.position)) bad();
  } catch (error) {
    if (error instanceof CommandError) throw error;
    bad();
  }
  return g;
}

export class Solitaire {
  constructor(store, config, { now = Date.now, random } = {}) {
    this.db = new GameStore(store, config, "solitaire");
    this.now = now;
    this.random = random;
    this.cursor = "";
    this.pruning = false;
    this.closed = false;
  }
  // What a bare -solitaire shows: two ways to play.
  start(g, prefix) {
    const open = g?.status === "active";
    return {
      text: panel(
        "🃏 *SOLITAIRE*",
        "How do you want to play?",
        [
          "🌐 *In your browser*",
          "I send you a small game file. Open it in any browser, on a phone or a computer, and tap or drag the cards. No internet needed.",
        ],
        [
          "🔘 *With buttons*",
          open
            ? `Carry on with your saved game here in the chat: ${homeText(g.position)}, ${movesText(g.actions)}.`
            : "Play here in the chat. I show the board as a picture and you tap your next move. Your game is saved.",
        ],
        tips(prefix, "solitaire file", "solitaire play"),
      ),
      buttons: [
        button("🌐 Play in browser", "file"),
        button(open ? "🔘 Continue my game" : "🔘 Play with buttons", "play"),
      ],
      public: true,
    };
  }
  menu(g) {
    const open = g?.status === "active";
    return {
      text: panel(
        "⚙️ *SOLITAIRE MENU*",
        open &&
          `Your game: *Draw ${g.mode}* · ${homeText(g.position)} · ${movesText(g.actions)}`,
        "_Draw 1 turns over one card at a time. Draw 3 turns over three and is harder._",
      ),
      quickChoices: true,
      guard: g ? ["sol", g.id, g.revision] : undefined,
      buttons: [
        ...(open
          ? [
              view("▶️ Back to my game", "status"),
              button("💡 Give me a hint", "hint"),
            ]
          : []),
        button("🆕 New game · Draw 1", "new 1"),
        button("🆕 New game · Draw 3", "new 3"),
        ...(g ? [button("🔁 Play this deal again", "restart")] : []),
        ...(open ? [button("🏳️ Give up", "quit")] : []),
        view("🌐 Play in browser", "file"),
        view("🏆 Top players", "top"),
        view("📊 My stats", "stats"),
        view("❓ How to play", "help"),
      ],
    };
  }
  help(prefix) {
    return {
      text: panel(
        "❓ *HOW TO PLAY SOLITAIRE*",
        [
          "🎯 *Goal*",
          "Bring all 52 cards home: one pile per suit, in order from Ace to King.",
        ],
        [
          "🃏 *Moving cards*",
          "• In the columns, put a card on one that is one higher and the other colour, like 7♣ on 8♥.",
          "• A row of open cards moves together.",
          "• Only a King can go to an empty column.",
          "• Stuck? Draw a card. When the pile is empty, turn it over and go again.",
        ],
        [
          "⌨️ *Typing instead of tapping*",
          `${code(prefix, "solitaire 1")} plays the first move in the list`,
          `${code(prefix, "solitaire draw")} draws a card`,
          `${code(prefix, "solitaire move 7 4")} moves from column 7 to column 4`,
          `${code(prefix, "solitaire move waste 4")} moves the open card to column 4`,
          `${code(prefix, "solitaire move 7 home")} brings a card home`,
          `Also: ${["undo", "redo", "hint", "moves", "menu"].map((name) => code(prefix, `solitaire ${name}`)).join(" ")}`,
        ],
        "_You have one game per chat, saved for 30 days. Some deals can't be won. Only new games won without hints, undo or automatic finishing count for the ranking._",
      ),
      buttons: [
        button("🔘 Play with buttons", "play"),
        button("🌐 Play in browser", "file"),
      ],
      public: true,
    };
  }
  async readBook(tx, key, owner) {
    const value = await tx.get(key);
    if (!value) return book(owner);
    if (
      value.v !== 1 ||
      value.owner !== owner ||
      ![1, 3].every(
        (mode) =>
          value.modes?.[mode] &&
          fields.every((f) => count(value.modes[mode][f])) &&
          (!value.modes[mode].best ||
            [value.modes[mode].best.actions, value.modes[mode].best.ms].every(
              count,
            )),
      )
    )
      throw new Error("Corrupt Solitaire statistics");
    return structuredClone(value);
  }
  dashboardRankings(chat, week, signal) {
    return this.db.transaction(async (tx) => {
      const modes = [1, 3];
      return Object.fromEntries(
        await Promise.all(
          modes.map(async (mode) => {
            const table = (await tx.get(`l:${hash(chat)}:${mode}`)) ?? {
              v: 1,
              entries: [],
            };
            this.validateTable(table);
            return [
              mode,
              {
                weekly: rankedRows(
                  await tx.get(rankingKey(chat, week, "solitaire-" + mode)),
                  week,
                  compareScore,
                ),
                lifetime: [...table.entries]
                  .sort(compare)
                  .slice(0, 20)
                  .map((entry) => ({
                    actor: entry.owner,
                    wins: entry.wins,
                    bestActions: entry.bestActions,
                    bestMs: entry.bestMs,
                  })),
              },
            ];
          }),
        ),
      );
    }, signal);
  }
  async record(tx, g, event, now) {
    if (event === "won" && !g.assisted && g.origin === "fresh") {
      const bestMs = Math.max(0, now - g.startedAt);
      await recordRanking(
        tx,
        g.chat,
        now,
        "solitaire-" + g.mode,
        [
          [
            g.owner,
            {
              wins: 1,
              bestActions: g.actions,
              bestMs,
            },
          ],
        ],
        (old, next) => {
          if (!old) return next;
          const best =
            next.bestActions < old.bestActions ||
            (next.bestActions === old.bestActions && next.bestMs < old.bestMs)
              ? next
              : old;
          return {
            wins: old.wins + 1,
            bestActions: best.bestActions,
            bestMs: best.bestMs,
          };
        },
      );
    }
    const keys = [`s:${hash(g.owner)}`, `c:${hash(g.chat, g.owner)}`];
    for (const key of keys) {
      const stats = await this.readBook(tx, key, g.owner),
        m = stats.modes[g.mode];
      m[event]++;
      if (event === "started" && g.origin !== "fresh") m.restarts++;
      if (event === "won")
        m[g.assisted || g.origin !== "fresh" ? "assistedWins" : "rankedWins"]++;
      if (event === "won" && !g.assisted && g.origin === "fresh") {
        const elapsed = Math.max(0, now - g.startedAt);
        if (
          !m.best ||
          g.actions < m.best.actions ||
          (g.actions === m.best.actions && elapsed < m.best.ms)
        )
          m.best = { actions: g.actions, ms: elapsed };
      }
      if (!fields.every((f) => count(m[f])))
        throw new Error("Solitaire statistics limit exceeded");
      tx.set(key, stats);
      if (
        key.startsWith("c:") &&
        event === "won" &&
        !g.assisted &&
        g.origin === "fresh"
      ) {
        const rankKey = `l:${hash(g.chat)}:${g.mode}`;
        const table = (await tx.get(rankKey)) ?? { v: 1, entries: [] };
        this.validateTable(table);
        const entries = structuredClone(table.entries),
          old = entries.find((e) => e.owner === g.owner);
        if (old) entries.splice(entries.indexOf(old), 1);
        entries.push({
          owner: g.owner,
          label: g.label,
          wins: m.rankedWins,
          bestActions: m.best.actions,
          bestMs: m.best.ms,
        });
        entries.sort(compare);
        tx.set(rankKey, { v: 1, entries: entries.slice(0, 50) });
        tx.set(key, stats);
      }
    }
  }
  validateTable(table) {
    if (
      table?.v !== 1 ||
      !Array.isArray(table.entries) ||
      table.entries.length > 50 ||
      new Set(table.entries.map((e) => e.owner)).size !==
        table.entries.length ||
      table.entries.some(
        (e) =>
          !/^[1-9]\d{6,14}@s\.whatsapp\.net$/.test(e.owner ?? "") ||
          typeof e.label !== "string" ||
          e.label.length > 64 ||
          ![e.wins, e.bestActions, e.bestMs].every(count),
      )
    )
      throw new Error("Corrupt Solitaire leaderboard");
  }
  async finish(tx, g, status, now) {
    if (g.status !== "active" || g.settled) return;
    g.status = status;
    g.settled = true;
    g.endedAt = now;
    g.updatedAt = now;
    g.pending = null;
    g.undo = [];
    g.redo = [];
    await this.record(tx, g, status, now);
  }
  async statistics(tx, c, prefix) {
    const s = await this.readBook(tx, `s:${hash(c.actor)}`, c.actor);
    return {
      text: panel(
        [
          "📊 *YOUR SOLITAIRE STATS*",
          `_From every chat with ${botNameOf(this.config)}_`,
        ],
        ...[1, 3].map((mode) => {
          const m = s.modes[mode];
          return [
            `*Draw ${mode}*`,
            row("🎮", "Played", m.started),
            row(
              "🏆",
              "Won",
              `${m.won} (${m.rankedWins} ranked, ${m.assistedWins} practice)`,
            ),
            row("🏳️", "Not finished", m.abandoned + m.expired),
            m.best &&
              row(
                "⭐",
                "Best",
                `${movesText(m.best.actions)} in ${duration(m.best.ms)}`,
              ),
          ];
        }),
        tips(prefix, "solitaire top", "solitaire play"),
      ),
      buttons: [
        view("🔘 Play with buttons", "play"),
        view("🏆 Top players", "top"),
      ],
    };
  }
  async leaderboard(tx, c, args, defaultMode) {
    if (
      args.length > 2 ||
      (args[0] !== undefined && !/^[13]$/.test(args[0])) ||
      (args[1] !== undefined && !/^[1-5]$/.test(args[1]))
    )
      fail(
        `Use ${c.prefix ?? "-"}solitaire top 1 for Draw 1 or ${c.prefix ?? "-"}solitaire top 3 for Draw 3.`,
      );
    const mode = Number(args[0] ?? defaultMode),
      page = Number(args[1] ?? 1);
    const table = (await tx.get(`l:${hash(c.chat)}:${mode}`)) ?? {
      v: 1,
      entries: [],
    };
    this.validateTable(table);
    const entries = [...table.entries].sort(compare),
      pages = Math.max(1, Math.ceil(entries.length / 10));
    if (page > pages) fail(`Choose a leaderboard page from 1 to ${pages}.`);
    // Members of this chat are tagged. Others show the name they played under,
    // but not the last digits of their number.
    const mentions = [];
    const player = ({ owner, label }) => {
      const id = c.tags?.get(owner);
      if (!id) return label.startsWith("Player · ") ? "A player" : label;
      mentions.push(id);
      return tag(id);
    };
    return {
      mentions,
      text: panel(
        [
          `🏆 *SOLITAIRE TOP PLAYERS* · Draw ${mode}`,
          `_${c.isGroup ? "This group" : "This chat"}${pages > 1 ? ` · page ${page}/${pages}` : ""}_`,
        ],
        entries.length
          ? entries
              .slice((page - 1) * 10, page * 10)
              .map(
                (e, i) =>
                  `${medal((page - 1) * 10 + i)} ${player(e)} · ${winsText(e.wins)}\n     Best: ${movesText(e.bestActions)} in ${duration(e.bestMs)}`,
              )
              .join("\n\n")
          : "Nobody has a ranked win yet. Be the first!",
        "_Only new games won without hints, undo or automatic finishing count._",
      ),
      buttons: [
        ...(pages > 1
          ? [
              button(
                "Next page",
                `top ${mode} ${page === pages ? 1 : page + 1}`,
              ),
            ]
          : []),
        button(
          `Draw ${mode === 1 ? 3 : 1} ranking`,
          `top ${mode === 1 ? 3 : 1}`,
        ),
        button("My stats", "stats"),
      ],
      public: true,
    };
  }
  finished(g, prefix) {
    const p = g.position,
      played = duration(Math.max(1000, g.endedAt - g.startedAt));
    const ranked = !g.assisted && g.origin === "fresh";
    return {
      text:
        g.status === "won"
          ? panel(
              "🏆 *YOU WON!* 🎉",
              [
                row("🃏", "Game", `Draw ${g.mode}`),
                row("👣", "Moves", g.actions),
                row("⏱️", "Time", played),
              ],
              ranked
                ? `It counts for this chat's ranking: ${code(prefix, `solitaire top ${g.mode}`)}`
                : "_This was a practice game, because it used help or an earlier deal._",
            )
          : panel(
              g.status === "expired"
                ? "⌛ *SOLITAIRE · GAME EXPIRED*"
                : "🏳️ *SOLITAIRE · GAME OVER*",
              `You brought ${homeText(p)} in ${movesText(g.actions)}.`,
              tips(prefix, "solitaire new", "solitaire restart"),
            ),
      guard: ["sol", g.id, g.revision],
      quickChoices: true,
      buttons: [
        button("🆕 New game", `new ${g.mode}`),
        button("🔁 Play this deal again", "restart"),
        view("🏆 Top players", `top ${g.mode}`),
        view("⚙️ Menu", "menu"),
      ],
      board: publicPosition(g, this.now()),
      boardText: boardText(p),
    };
  }
  view(g, c, { page = 1 } = {}) {
    const prefix = c.prefix ?? "-",
      p = g.position;
    if (g.status !== "active") return this.finished(g, prefix);
    const all = usefulMoves(p),
      size = 6,
      pages = Math.max(1, Math.ceil(all.length / size));
    if (page > pages)
      fail(
        pages === 1
          ? "All your moves fit on one page."
          : `Choose a page from 1 to ${pages}.`,
      );
    const offset = (page - 1) * size,
      moves = all
        .slice(offset, offset + size)
        .map((move) => button(moveLabel(p, move), move.command));
    const draw = canDraw(p) ? [button(drawLabel(g), "draw")] : [];
    const finish = canFinish(p) ? [button("🏁 Finish for me", "auto")] : [];
    const stuck = !all.length && !draw.length;
    const buttons = [
      ...finish,
      ...moves.slice(0, 1),
      ...draw,
      ...moves.slice(1),
      ...(pages > 1
        ? [
            view(
              page < pages ? "➡️ More moves" : "⬅️ First moves",
              `moves ${page < pages ? page + 1 : 1}`,
            ),
          ]
        : []),
      ...(g.undo.length ? [button("↩️ Undo", "undo")] : []),
      ...(stuck
        ? [
            button("🔁 Play this deal again", "restart"),
            button("🆕 New game", `new ${g.mode}`),
          ]
        : []),
      view("⚙️ Menu", "menu"),
    ].slice(0, 10);
    return {
      text: panel(
        `🃏 *SOLITAIRE* · Draw ${g.mode}`,
        [
          row("🏠", "Home", `${homeCount(p)}/52`),
          row(
            "👣",
            "Moves",
            `${g.actions} · ${duration(Math.max(1000, this.now() - g.startedAt))}`,
          ),
          g.last?.text && row("↪️", "Last", g.last.text),
        ],
        stuck
          ? "🚫 *No moves left.* Undo, play this deal again or start a new one."
          : pages > 1 &&
              `_Moves ${offset + 1} to ${offset + moves.length} of ${all.length}_`,
      ),
      guard: ["sol", g.id, g.revision],
      quickChoices: true,
      buttons,
      // Typed out only when WhatsApp can't show the buttons.
      fallbackText: [
        ...moves.map((move, i) => `${offset + i + 1}. ${move.text}`),
        "",
        `Type ${moves.length ? `${code(prefix, `solitaire ${offset + 1}`)} for move ${offset + 1}, ` : ""}${code(prefix, "solitaire draw")} to draw or ${code(prefix, "solitaire help")}.`,
      ].join("\n"),
      board: publicPosition(g, this.now()),
      boardText: boardText(p),
    };
  }
  async handle(c) {
    if (!/^[1-9]\d{6,14}@s\.whatsapp\.net$/.test(c.actor ?? ""))
      fail(
        "Your phone identity is not available yet. Try after contacts sync.",
      );
    if (
      !(c.isGroup ? /^\d+@g\.us$/ : /^[1-9]\d{6,14}@s\.whatsapp\.net$/).test(
        c.chat ?? "",
      )
    )
      fail("Unsupported Solitaire chat.");
    if (
      typeof c.requestId !== "string" ||
      !c.requestId.length ||
      c.requestId.length > 256
    )
      fail("Send a fresh command so this action can be identified.");
    const args = (c.args ?? []).map((v) => String(v).toLowerCase()),
      prefix = c.prefix ?? "-";
    const aliases = {
      app: "play",
      buttons: "play",
      chat: "play",
      continue: "play",
      recycle: "draw",
      redeal: "draw",
      finish: "auto",
      end: "quit",
      choices: "moves",
      leaderboard: "top",
      leaderboards: "top",
      resume: "status",
      board: "status",
      options: "menu",
    };
    const typed = aliases[args[0]] ?? args[0] ?? "start";
    // "solitaire 2" plays the second move in the list.
    const numbered = /^#?[1-9]\d?$/.test(typed);
    let action = numbered ? "pick" : typed;
    let rest = numbered ? [typed.replace("#", "")] : args.slice(1);
    const arity = {
      start: [0],
      play: [0],
      menu: [0],
      status: [0],
      help: [0],
      stats: [0],
      top: [0, 1, 2],
      new: [0, 1],
      restart: [0],
      quit: [0],
      cancel: [0],
      confirm: [0, 1],
      pick: [1],
      move: [2, 3],
      draw: [0],
      undo: [0],
      redo: [0],
      auto: [0],
      hint: [0],
      moves: [0, 1],
    };
    if (!Object.hasOwn(arity, action) || !arity[action].includes(rest.length))
      fail(
        action === "move"
          ? `Say where from and where to, for example ${prefix}solitaire move 7 4 or ${prefix}solitaire move waste home.`
          : `I don't know that Solitaire move. Use ${prefix}solitaire to play or ${prefix}solitaire help for the rules.`,
      );
    if (action === "new" && rest[0] !== undefined && !/^[13]$/.test(rest[0]))
      fail(
        `Use ${prefix}solitaire new 1 to draw one card at a time, or ${prefix}solitaire new 3 for three.`,
      );
    if (
      action === "move" &&
      rest[2] !== undefined &&
      !/^(?:[1-9]|1[0-3])$/.test(rest[2])
    )
      fail("Choose 1 to 13 cards to move.");
    if (action === "moves" && !/^(?:[1-9]\d?)?$/.test(rest[0] ?? ""))
      fail(`Use ${prefix}solitaire moves, or add a page number.`);
    if (action === "help") return this.help(prefix);
    // Looked up first: a transaction must not wait for WhatsApp.
    if (action === "top") c = { ...c, tags: await memberTags(c, (id) => id) };
    const readOnly = [
      "start",
      "menu",
      "status",
      "stats",
      "top",
      "moves",
    ].includes(action);
    if (
      !readOnly &&
      (!Number.isSafeInteger(c.sentAt) ||
        this.now() - c.sentAt > WINDOW ||
        c.sentAt - this.now() > 30000)
    )
      fail(
        `That move arrived too late. Use ${prefix}solitaire play to see your board.`,
      );
    return this.db.transaction(async (tx) => {
      const now = this.now(),
        key = solitaireKey(c.chat, c.actor);
      if (action === "stats") return this.statistics(tx, c, prefix);
      let g = await tx.get(key);
      if (g) g = structuredClone(validateGame(g, c.chat, c.actor));
      if (action === "top") return this.leaderboard(tx, c, rest, g?.mode ?? 1);
      const recent = (g?.recent ?? []).filter((r) => now - r.at <= WINDOW);
      const replay = recent.find((r) => r.id === c.requestId);
      if (replay) return { text: replay.text };
      if (
        Object.hasOwn(c, "expected") &&
        (g
          ? c.expected?.id !== g.id || c.expected?.revision !== g.revision
          : c.expected !== null)
      )
        fail(
          "This board changed in another window or WhatsApp. Reload it before moving again.",
        );
      if (
        c.guard &&
        (!g ||
          c.guard.length !== 3 ||
          c.guard[0] !== "sol" ||
          c.guard[1] !== g.id ||
          c.guard[2] !== g.revision)
      )
        fail(
          `These buttons are for another or older board. Open yours with ${prefix}solitaire play.`,
        );
      if (g?.status === "active" && now - g.lastActionAt >= RETENTION) {
        g.revision++;
        await this.finish(tx, g, "expired", now);
        tx.set(key, g);
        if (!["new", "restart", "play"].includes(action))
          return this.view(g, c);
      }
      if (!readOnly && recent.length >= 128)
        fail("Too many recent game actions. Wait two minutes.");
      if (action === "start") return this.start(g, prefix);
      if (action === "menu") return this.menu(g);
      if (readOnly)
        return g
          ? this.view(g, c, { page: Number(rest[0] ?? 1) })
          : this.start(g, prefix);
      if (action === "play") {
        if (g?.status === "active") return this.view(g, c);
        [action, rest] = ["new", [String(g?.mode ?? 1)]];
      }
      let replacement;
      if (action === "confirm") {
        const pending = g?.pending;
        if (
          !pending ||
          (rest[0] !== undefined && pending.token !== rest[0]) ||
          pending.expires <= now ||
          pending.revision !== g.revision
        )
          fail(
            `There is nothing to confirm any more. Use ${prefix}solitaire play to see your board.`,
          );
        replacement = pending;
      } else if (["new", "restart", "quit"].includes(action)) {
        if (action !== "new" && !g)
          fail(`You have no game yet. Start one with ${prefix}solitaire play.`);
        if (action === "quit" && g.status !== "active")
          fail("This game is already over.");
        if (g && (g.status === "active" || action === "restart")) {
          g.pending = {
            action,
            mode: action === "new" ? Number(rest[0] ?? 1) : g.mode,
            token: randomBytes(8).toString("hex"),
            revision: g.revision,
            expires: now + 60000,
          };
          const text = panel(
            {
              new: `🆕 *Start a new Draw ${g.pending.mode} game?*`,
              restart: "🔁 *Play this deal again?*",
              quit: "🏳️ *Give up this game?*",
            }[action],
            g.status === "active" &&
              `Your current game ends: ${homeText(g.position)}, ${movesText(g.actions)}.`,
            action === "restart" &&
              "_The cards are the same, so it counts as practice._",
          );
          g.recent = [
            ...recent,
            { id: c.requestId, at: now, text: receiptText(text) },
          ];
          validateGame(g, c.chat, c.actor);
          tx.set(key, g);
          return {
            text,
            guard: ["sol", g.id, g.revision],
            fallbackText: `${code(prefix, "solitaire confirm")} within a minute, or ${code(prefix, "solitaire cancel")} to keep playing.`,
            buttons: [
              button(
                {
                  new: "Yes, new game",
                  restart: "Yes, again",
                  quit: "Give up",
                }[action],
                `confirm ${g.pending.token}`,
              ),
              button(g.status === "active" ? "Keep playing" : "No", "cancel"),
            ],
          };
        }
        replacement = { action, mode: Number(rest[0] ?? 1) };
      }
      if (replacement) {
        const old = g;
        if (g?.status === "active") await this.finish(tx, g, "abandoned", now);
        if (replacement.action !== "quit") {
          const initial =
            replacement.action === "restart"
              ? [...old.initial]
              : shuffledDeck(this.random);
          const origin =
            replacement.action === "restart"
              ? old.status === "won"
                ? "replay"
                : "restart"
              : "fresh";
          g = {
            v: 1,
            id: randomBytes(8).toString("hex"),
            owner: c.actor,
            chat: c.chat,
            label: cleanName(c.senderName, c.actor),
            mode: replacement.mode,
            status: "active",
            origin,
            assisted: origin !== "fresh",
            settled: false,
            initial,
            position: deal(initial),
            revision: 0,
            actions: 0,
            hints: 0,
            undoCount: 0,
            startedAt: now,
            updatedAt: now,
            lastActionAt: now,
            endedAt: null,
            undo: [],
            redo: [],
            recent,
            pending: null,
            last: null,
          };
          await this.record(tx, g, "started", now);
        } else g.revision++;
      } else {
        if (!g)
          fail(`You have no game yet. Start one with ${prefix}solitaire play.`);
        if (action === "cancel") g.pending = null;
        else {
          if (g.status !== "active")
            fail(
              `This game is over. Start a new one with ${prefix}solitaire play.`,
            );
          if (action === "pick") {
            const move = usefulMoves(g.position)[rest[0] - 1];
            if (!move)
              fail(
                `There is no move ${rest[0]}. Use ${prefix}solitaire moves to see them.`,
              );
            [action, ...rest] = move.command.split(" ");
          }
          if (action === "hint") {
            const step = bestStep(g);
            const text = panel(
              "💡 *HINT*",
              step
                ? `Try this: *${step.label}*`
                : "No moves are left. Undo, play this deal again or start a new one.",
              "_A game with hints counts as practice, not for the ranking._",
            );
            g.hints++;
            g.assisted = true;
            g.updatedAt = now;
            g.recent = [
              ...recent,
              { id: c.requestId, at: now, text: receiptText(text) },
            ];
            validateGame(g, c.chat, c.actor);
            tx.set(key, g);
            return {
              text,
              guard: ["sol", g.id, g.revision],
              buttons: [
                ...(step ? [button(step.label, step.action)] : []),
                view("Back to my game", "status"),
              ],
            };
          }
          if (action === "undo" || action === "redo") {
            const source = action === "undo" ? g.undo : g.redo,
              target = action === "undo" ? g.redo : g.undo;
            if (!source.length) fail(`There is nothing to ${action}.`);
            target.push(structuredClone(g.position));
            g.position = source.pop();
            g.assisted = true;
            if (action === "undo") g.undoCount++;
            g.last = {
              text:
                action === "undo"
                  ? "went one move back"
                  : "did that move again",
            };
          } else {
            let label;
            if (action === "move") {
              const from = pileOf(rest[0], g.position),
                to = pileOf(rest[1], g.position, from);
              // Only one number of cards ever fits between two columns.
              const move = legalMoves(g.position).find(
                (row) => row.from === from && row.to === to,
              );
              rest = [from, to, rest[2] ?? String(move?.count ?? 1)];
              if (move && String(move.count) === rest[2])
                label = moveLabel(g.position, move);
            }
            const result = transition(g.position, action, rest, g.mode);
            const { waste } = result.position;
            const text =
              action === "draw"
                ? waste.length
                  ? `drew ${shown(waste.at(-1))}`
                  : "turned the pile over"
                : action === "auto"
                  ? "brought the last cards home"
                  : label &&
                    `${label}${result.last.flipped ? ", a card turned over" : ""}`;
            g.undo.push(g.position);
            if (g.undo.length > 64) g.undo.shift();
            g.redo = [];
            g.position = result.position;
            g.last = { ...result.last, ...(text ? { text } : {}) };
            if (action === "auto") g.assisted = true;
          }
          g.revision++;
          g.actions++;
          g.lastActionAt = now;
          g.updatedAt = now;
          g.pending = null;
          if (won(g.position)) await this.finish(tx, g, "won", now);
        }
      }
      const output = this.view(g, c);
      g.recent = [
        ...recent,
        { id: c.requestId, at: now, text: receiptText(output.text) },
      ];
      validateGame(g, c.chat, c.actor);
      tx.set(key, g);
      return output;
    }, c.signal);
  }
  async browserState(c) {
    await this.handle({
      ...c,
      args: ["status"],
      requestId: `view:${randomBytes(12).toString("hex")}`,
    });
    return this.db.transaction(async (tx) => {
      const g = await tx.get(solitaireKey(c.chat, c.actor));
      if (!g)
        return {
          board: null,
          moves: [],
          undo: false,
          redo: false,
          auto: false,
          pending: null,
        };
      validateGame(g, c.chat, c.actor);
      return {
        board: publicPosition(g, this.now()),
        moves:
          g.status === "active"
            ? legalMoves(g.position).map(
                ({ from, to, count, command, text }) => ({
                  from,
                  to,
                  count,
                  command,
                  text,
                }),
              )
            : [],
        undo: g.status === "active" && !!g.undo.length,
        redo: g.status === "active" && !!g.redo.length,
        auto: g.status === "active" && canFinish(g.position),
        pending:
          g.pending && g.pending.expires > this.now() ? { ...g.pending } : null,
      };
    }, c.signal);
  }
  async prune() {
    if (this.closed || this.pruning) return;
    this.pruning = true;
    try {
      await this.db.transaction(async (tx) => {
        const rows = await tx.page(this.cursor, 8),
          now = this.now();
        for (const row of rows) {
          this.cursor = row.key;
          const g = row.value;
          if (!g) continue;
          validateGame(g, g.chat, g.owner);
          if (g.status !== "active" && now - g.endedAt >= RETENTION) {
            tx.set(row.key, null);
            return;
          }
          if (g.status === "active" && now - g.lastActionAt >= RETENTION) {
            const expired = structuredClone(g);
            expired.revision++;
            await this.finish(tx, expired, "expired", now);
            tx.set(row.key, expired);
            return;
          }
        }
        if (rows.length < 8) this.cursor = "";
      });
    } finally {
      this.pruning = false;
    }
  }
  async close() {
    this.closed = true;
    await this.db.pending;
  }
}
