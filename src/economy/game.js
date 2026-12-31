import { createHash, randomInt, randomUUID } from "node:crypto";
import { GameStore, receiptText } from "../storage/game-store.js";
import { CommandError } from "../core/moderation.js";
import { botNameOf, botPossessive } from "../core/bot-name.js";
import { guildCommand } from "./guilds.js";
import { puzzleCommand } from "./puzzles.js";
import {
  auctionCommand,
  collectibleCommand,
  collectibleCommands,
  publishCardDrop,
} from "./collectibles.js";
import { MazokuCatalog } from "./mazoku.js";
import { companionCommand, companionCommands } from "./companions.js";
import { footballBet } from "./football.js";
import {
  groupChallenge,
  groupChallengeCommands,
  refundRace,
} from "./group-challenges.js";
import { dealPoker, evaluateHand, compareHands, cardText } from "./cards.js";
import {
  LOTTERY,
  lotteryKey,
  lotteryResultKey,
  createLottery,
  drawTicket,
  lotteryText,
  ticketCount,
  proofDetails,
  ticketRanges,
  proofText,
  validateLottery,
} from "./lottery.js";
import {
  DAY,
  MAX_BALANCE,
  MAX_BET,
  ACTION_DELAY,
  ITEMS,
  JOBS,
  ACHIEVEMENTS,
  TIERS,
  RED,
} from "./catalog.js";

import { dashboardLabel } from "../core/game-dashboard.js";
import { memberTags, tag } from "../core/jid.js";
import {
  bar,
  cleanName,
  duration,
  GAME_ICONS,
  ITEM_ICONS,
  medal,
  money,
  panel,
  row,
  signed,
  tips,
} from "./format.js";

const fail = (text) => {
  throw new CommandError(text);
};
export const accountKey = (actor) =>
  `p:${createHash("sha256").update(actor).digest("hex")}`;
const validActor = (actor) =>
  /^[1-9]\d{6,14}@s\.whatsapp\.net$/.test(actor ?? "");
// Human-readable countdowns, e.g. 8s, 4m 10s or 23h 59m.
const wait = duration;
// Leaderboard rows: medals for the top three, then numbers.
const ranking = (c, top, describe, empty = "_No saved accounts yet._") =>
  top.length
    ? top.map((p, i) => `${medal(i)} ${ranked(c, p)} · ${describe(p.value)}`)
    : empty;
const level = (xp) => 1 + Math.floor(xp / 100);
const levelText = (name, xp) =>
  panel(
    ["⭐ *LEVEL AND XP*", `*${name}*`],
    [
      row("🏅", "Level", level(xp)),
      row("✨", "XP", xp.toLocaleString("en-US")),
      `      ${bar(xp % 100, 100)} to level ${level(xp) + 1}`,
    ],
  );

// Next steps for the smaller games and stories, as [label, command].
const PUZZLES = {
  quiz: [["Quiz leaders", "quiztop"]],
  maze: [["Glass bridge", "glassbridge"]],
  glassbridge: [["Maze", "maze"]],
  ms: [["Memory match", "memorygame"]],
  memorygame: [["Minesweeper", "ms"]],
};
const DATE_IDEAS = [
  ["Walk together", "dateactivity walk"],
  ["Coffee date", "dateactivity coffee"],
  ["Picnic", "dateactivity picnic"],
];
const PET_CARE = [
  ["Feed", "feedpet"],
  ["Play", "playpet"],
  ["My pet", "companion"],
];
const RENAMED = [["My profile", "profile"]];
const NEXT = {
  exp: [
    ["My profile", "profile"],
    ["Achievements", "achievements"],
    ["Leaderboard", "leaderboard"],
  ],
  achtop: [
    ["My achievements", "achievements"],
    ["Richest players", "leaderboard"],
  ],
  quiztop: [
    ["Play a quiz", "quiz new"],
    ["Richest players", "leaderboard"],
  ],
  scouttop: [
    ["My scouts", "scoutlist"],
    ["Richest players", "leaderboard"],
  ],
  weeklychallenge: [
    ["Daily reward", "daily"],
    ["Start work", "work"],
    ["Achievements", "achievements"],
  ],
  referral: [
    ["Referral leaders", "referral leaderboard"],
    ["Wallet", "wallet"],
  ],
  loan: [
    ["Loan details", "loaninfo"],
    ["Bank", "bank"],
    ["Wallet", "wallet"],
  ],
  loanpay: [
    ["Loan details", "loaninfo"],
    ["Bank", "bank"],
    ["Wallet", "wallet"],
  ],
  rob: [
    ["Wallet", "wallet"],
    ["Robbery mode", "robmode"],
  ],
  use: [
    ["Inventory", "einventory"],
    ["Shop", "shop"],
  ],
  mysterybox: [
    ["Wallet", "wallet"],
    ["Inventory", "einventory"],
    ["Shop", "shop"],
  ],
  poker: [
    ["Casino stats", "casinostats"],
    ["Game odds", "economy odds"],
    ["Wallet", "wallet"],
  ],
  football: [
    ["Premier League", "football scores epl"],
    ["LaLiga", "football scores laliga"],
    ["Champions League", "football scores ucl"],
  ],
  setname: RENAMED,
  setprofile: RENAMED,
  setbio: RENAMED,
  seticon: RENAMED,
  resetprofile: RENAMED,
  resetbio: RENAMED,
  resetusername: RENAMED,
  report: [],
  reports: [],
  thiefhunt: [["Detective case", "murdercase"]],
  murdercase: [["Thief hunt", "thiefhunt"]],
  guess: [
    ["Thief hunt", "thiefhunt"],
    ["Detective case", "murdercase"],
  ],
  jackpotrace: [["Signal race", "squid"]],
  squid: [["Jackpot race", "jackpotrace"]],
  adopt: PET_CARE,
  companion: PET_CARE,
  feedpet: PET_CARE,
  playpet: PET_CARE,
  haigusha: [
    ["Start dating", "dating"],
    ["Our story", "relationstatus"],
  ],
  dating: DATE_IDEAS,
  dateactivity: [["Our story", "relationstatus"], ...DATE_IDEAS],
  relationstatus: DATE_IDEAS,
  lovestory: DATE_IDEAS,
  marry: [["Our story", "relationstatus"]],
  breakup: [["Meet someone", "haigusha"]],
  divorce: [["Meet someone", "haigusha"]],
  guildcreate: [
    ["My guild", "guildinfo"],
    ["Guild rankings", "guildtop"],
  ],
  guildjoin: [
    ["My guild", "guildinfo"],
    ["Guild rankings", "guildtop"],
  ],
  guildinfo: [
    ["Donate 100 NCR", "guilddonate 100"],
    ["Guild rankings", "guildtop"],
  ],
  guilddonate: [
    ["My guild", "guildinfo"],
    ["Guild rankings", "guildtop"],
  ],
  guildleave: [["Guild rankings", "guildtop"]],
  guildtop: [["My guild", "guildinfo"]],
};
const netWorth = (p) =>
  p.wallet + p.bank + (p.pendingRewards ?? 0) - (p.loan?.remaining ?? 0);
const capacity = (p) => 20000 * (p.bankLevel + 1);
const locked = (p) => (p.loan ? p.loan.principal * 2 : 0);
const score = (p) =>
  Math.max(
    0,
    Math.min(
      900,
      400 +
        Math.floor(p.xp / 25) +
        (p.stats.repaid ?? 0) * 25 -
        (p.stats.late ?? 0) * 50,
    ),
  );
const tier = (p) => TIERS.find((t) => score(p) >= t.score);
// Commands that list other players.
const BOARDS = new Set([
  "leaderboard",
  "casinotop",
  "streaktop",
  "achtop",
  "quiztop",
  "scouttop",
  "cardowners",
]);
const isBoard = ({ command, args }) =>
  BOARDS.has(command) ||
  (command === "referral" && args?.[0] === "leaderboard") ||
  (command === "lottery" && args?.[0] === "tickets");
// Tags a player in the reply, and records the tag in the reply's mentions.
const mention = (c, actor) => {
  c.mentions = [...new Set([...(c.mentions ?? []), actor])];
  return tag(actor);
};
// A player on a public list: a tag for members of this chat, else their name.
// Players with a private profile are never tagged.
const ranked = (c, { key, name, profilePrivate }) =>
  c.tags?.has(key) && !profilePrivate
    ? mention(c, c.tags.get(key))
    : `*${name || "A player"}*`;
// The player's display name, or a tag when they have none yet.
const nameOrTag = (c, p, actor) => p.name || mention(c, actor);
const CASINO = [
  "coinflip",
  "gamble",
  "slot",
  "roulette",
  "scratchcard",
  "poker",
  "coinflip-pvp",
];
const SEASON_MS = 7 * DAY;
const seasonOf = (now) => Math.floor((now + 3 * DAY) / SEASON_MS);
const amount = (text, available) => {
  const n =
    text === "all" || text === "max"
      ? available
      : text === "half"
        ? Math.floor(available / 2)
        : /^[1-9]\d{0,9}$/.test(text ?? "")
          ? Number(text)
          : NaN;
  if (!Number.isSafeInteger(n) || n < 1 || n > MAX_BALANCE)
    fail("Use a positive whole amount, all, or half.");
  return n;
};
const addStat = (p, key, n = 1) => {
  const value = (p.stats[key] ?? 0) + n;
  if (!Number.isSafeInteger(value) || value < 0)
    throw new Error("Invalid economy statistics");
  p.stats[key] = value;
};
const credit = (p, n) => {
  if (!Number.isSafeInteger(n) || n < 0 || p.wallet + n > MAX_BALANCE)
    fail("Wallet limit reached (1 billion NCR). This action was not applied.");
  p.wallet += n;
};
const debit = (p, n) => {
  if (!Number.isSafeInteger(n) || n < 1 || p.wallet < n)
    fail(
      `Not enough NCR. You need ${money(n)} and your wallet has ${money(p.wallet)}.`,
    );
  p.wallet -= n;
};
const item = (p, id, n) => {
  const value = (p.inventory[id] ?? 0) + n;
  if (
    !Object.hasOwn(ITEMS, id) ||
    !Number.isSafeInteger(value) ||
    value < 0 ||
    value > 9999
  )
    fail("Inventory limit reached or item unavailable.");
  if (value) p.inventory[id] = value;
  else delete p.inventory[id];
};
const cooldown = (p, key, duration, now) => {
  const last = p.cooldowns[key];
  if (last !== undefined && now - last < duration)
    fail(
      `Ready in ${wait(duration - (now - last))}. Cooldowns also apply after a restart.`,
    );
  p.cooldowns[key] = now;
};
const entry = (
  p,
  kind,
  now,
  walletBefore,
  bankBefore,
  other,
  pendingBefore = p.pendingRewards ?? 0,
) => {
  p.ledger = [
    ...p.ledger.slice(-23),
    {
      at: now,
      kind,
      wallet: p.wallet - walletBefore,
      bank: p.bank - bankBefore,
      balance: p.wallet,
      savings: p.bank,
      pending: (p.pendingRewards ?? 0) - pendingBefore,
      ...(other ? { other } : {}),
    },
  ];
};

export class EconomyGame {
  constructor(
    store,
    config,
    { now = Date.now, rng, mazoku = new MazokuCatalog({ now }) } = {},
  ) {
    this.db = new GameStore(store, config, "economy");
    this.config = config;
    this.now = now;
    this.rng = rng;
    this.mazoku = mazoku;
    this.prefix = config.prefix ?? "-";
  }
  roll(max) {
    if (!this.rng) return randomInt(max);
    const value = this.rng();
    if (!Number.isFinite(value) || value < 0 || value >= 1)
      throw new Error("Invalid random source");
    return Math.floor(value * max);
  }
  create(actor, now, displayName) {
    return {
      version: 1,
      tag: accountKey(actor).slice(2, 10),
      name: cleanName(displayName),
      wallet: 0,
      bank: 0,
      bankLevel: 0,
      xp: 0,
      created: now,
      cooldowns: {},
      stats: {},
      inventory: {},
      receipts: [],
      ledger: [],
      achievements: [],
      streak: 0,
      bonus: false,
      robbery: false,
      shieldUntil: 0,
      work: null,
      fishing: null,
      loan: null,
      interest: { units: "0", at: now, claimed: null },
      pendingRewards: 0,
      casinoStats: {},
      poker: null,
    };
  }
  validate(p) {
    if (
      p.version !== 1 ||
      ![p.wallet, p.bank, p.xp].every(
        (n) => Number.isSafeInteger(n) && n >= 0 && n <= MAX_BALANCE,
      ) ||
      !Number.isInteger(p.bankLevel) ||
      p.bankLevel < 0 ||
      p.bankLevel > 10 ||
      p.bank > capacity(p)
    )
      throw new Error("Invalid economy account");
    if (
      !Number.isSafeInteger(p.pendingRewards ?? 0) ||
      (p.pendingRewards ?? 0) < 0
    )
      throw new Error("Invalid pending reward balance");
    for (const [kind, stats] of Object.entries(p.casinoStats ?? {})) {
      if (
        !CASINO.includes(kind) ||
        Object.values(stats).some((n) => !Number.isSafeInteger(n) || n < 0)
      )
        throw new Error("Invalid casino statistics");
    }
    if (p.poker) {
      const hand = p.poker;
      if (
        !Number.isInteger(hand.step) ||
        hand.step < 0 ||
        hand.step > 5 ||
        !Number.isSafeInteger(hand.stake) ||
        hand.stake < 10 ||
        hand.stake > MAX_BET ||
        !["active", "finished"].includes(hand.status) ||
        !Number.isSafeInteger(hand.expires) ||
        new Set([...hand.player, ...hand.house]).size !== 10
      )
        throw new Error("Invalid saved poker round");
      evaluateHand(hand.player);
      evaluateHand(hand.house);
    }
    for (const [id, n] of Object.entries(p.inventory))
      if (
        !Object.hasOwn(ITEMS, id) ||
        !Number.isInteger(n) ||
        n < 1 ||
        n > 9999
      )
        throw new Error("Invalid inventory record");
    if (!/^\d{1,24}$/.test(p.interest.units))
      throw new Error("Invalid bank interest record");
    if (
      p.loan &&
      (!Number.isSafeInteger(p.loan.remaining) ||
        p.loan.remaining < 1 ||
        p.loan.remaining > p.loan.principal * 2 ||
        p.bank < locked(p))
    )
      throw new Error("Invalid secured loan");
  }
  settle(p, now) {
    if (p.cooldowns.daily !== undefined && now - p.cooldowns.daily > 2 * DAY)
      p.streak = 0;
    if (p.poker?.status === "active" && p.poker.expires <= now)
      this.finishPoker(p, now);
    const elapsed = Math.max(0, Math.min(7 * DAY, now - p.interest.at));
    p.interest.units = (
      BigInt(p.interest.units) +
      BigInt(p.bank) * BigInt(elapsed)
    ).toString();
    p.interest.at = now;
    if (p.loan && now >= p.loan.due) {
      const before = p.bank;
      p.bank -= p.loan.remaining;
      p.loan = null;
      addStat(p, "late");
      entry(p, "loan-auto-repayment", now, p.wallet, before);
    }
  }
  // The name on someone's game profile, unless they keep it private.
  async nameOf(actor) {
    const p = await this.db.transaction((tx) => tx.get(accountKey(actor)));
    return p?.profilePrivate ? undefined : p?.name;
  }
  async account(tx, actor, now, displayName) {
    const p =
      (await tx.get(accountKey(actor))) ?? this.create(actor, now, displayName);
    p.pendingRewards ??= 0;
    p.casinoStats ??= {};
    this.validate(p);
    return p;
  }
  reward(p, n) {
    if (
      !Number.isSafeInteger(n) ||
      n < 0 ||
      !Number.isSafeInteger(p.pendingRewards + n)
    )
      throw new Error("Reward exceeds storage limit");
    const paid = Math.min(n, MAX_BALANCE - p.wallet);
    credit(p, paid);
    p.pendingRewards += n - paid;
  }
  recordCasino(p, kind, stake, payout) {
    addStat(p, "wagered", stake);
    addStat(p, "payout", payout);
    const week = seasonOf(this.now());
    if (p.casinoSeason?.week !== week) p.casinoSeason = { week, games: {} };
    const net = payout - stake;
    const seasonal = p.casinoSeason.games[kind] ?? 0;
    if (!Number.isSafeInteger(seasonal + net))
      throw new Error("Casino season statistic exceeds storage limit");
    p.casinoSeason.games[kind] = seasonal + net;
    const result =
      payout > stake ? "Wins" : payout === stake ? "Draws" : "Losses";
    addStat(p, `casino${result}`);
    const stats = (p.casinoStats[kind] ??= {
      rounds: 0,
      wagered: 0,
      payout: 0,
      wins: 0,
      draws: 0,
      losses: 0,
    });
    for (const [key, n] of [
      ["rounds", 1],
      ["wagered", stake],
      ["payout", payout],
      [result.toLowerCase(), 1],
    ]) {
      if (!Number.isSafeInteger(stats[key] + n))
        throw new Error("Casino statistics exceed storage limit");
      stats[key] += n;
    }
  }
  approvedGallery({ query, creator, tier, page }, signal) {
    return this.db.transaction(async (tx) => {
      const submissions = (await tx.get("card-submissions")) ?? [];
      const approved = submissions.filter(
        (card) => card.status === "approved" && /^[a-f0-9]{12}$/.test(card.id),
      );
      const people = new Map();
      for (const actor of new Set(approved.map((card) => card.creator))) {
        const profile = await tx.get(accountKey(actor));
        people.set(
          actor,
          dashboardLabel(
            this.config,
            actor,
            profile?.profilePrivate ? "" : profile?.name,
            "Creator",
          ),
        );
      }
      const matches = approved.filter(
        (card) =>
          (!tier || card.tier === tier) &&
          card.name.toLowerCase().includes(query.toLowerCase()) &&
          people
            .get(card.creator)
            .toLowerCase()
            .includes(creator.toLowerCase()),
      );
      matches.sort(
        (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
      );
      const size = 8;
      const pages = Math.max(1, Math.ceil(matches.length / size));
      page = Math.min(page, pages);
      const cards = await Promise.all(
        matches.slice((page - 1) * size, page * size).map(async (card) => {
          const image = (await tx.get("card-art:" + card.id))?.jpeg;
          const jpeg =
            typeof image === "string" &&
            image.length <= 128_000 &&
            image.startsWith("/9j/") &&
            /^[A-Za-z0-9+/]+={0,2}$/.test(image)
              ? image
              : null;
          return {
            id: card.id,
            name: card.name,
            tier: card.tier,
            creator: people.get(card.creator),
            jpeg,
          };
        }),
      );
      return {
        cards,
        total: matches.length,
        page,
        pages,
      };
    }, signal);
  }
  async scheduledDrop(chat, prefix, signal) {
    const card = await this.mazoku.random(signal);
    return this.db.transaction(async (tx) => {
      const now = this.now();
      const current = await tx.get("card-drop:" + chat);
      return current?.expires > now
        ? null
        : publishCardDrop(tx, chat, card, prefix, now);
    }, signal);
  }
  async recoverEscrow() {
    const now = this.now();
    const wallet = (tx) => ({
      account: (actor) => this.account(tx, actor, now),
      save: (actor, p) => {
        this.validate(p);
        tx.set(accountKey(actor), p);
      },
      creditSeller: (p, amount, kind) => {
        this.settle(p, now);
        const before = p.wallet,
          beforePending = p.pendingRewards;
        this.reward(p, amount);
        entry(p, kind, now, before, p.bank, undefined, beforePending);
      },
    });
    const auctions = await this.db.transaction(
      async (tx) => (await tx.get("card-auctions")) ?? [],
    );
    for (const auction of auctions.filter((row) => row.until <= now))
      await this.db.transaction(async (tx) => {
        const current = ((await tx.get("card-auctions")) ?? []).find(
          (row) => row.id === auction.id,
        );
        if (current?.until <= now)
          await auctionCommand(
            tx,
            {},
            {
              command: "auction",
              args: ["settle"],
              chat: current.chat,
              now,
              prefix: this.prefix,
            },
            wallet(tx),
          );
      });
    let after = "";
    let rows;
    do {
      rows = await this.db.store.list(this.db.namespace, {
        prefix: "jackpotrace:",
        after,
        limit: 50,
      });
      for (const { key } of rows) {
        await this.db.transaction(async (tx) => {
          const race = await tx.get(key);
          if (race?.until <= now) await refundRace(tx, key, race, wallet(tx));
        });
        after = key;
      }
    } while (rows.length === 50);
  }
  // The week's task. It starts with a player's first command of the week, so
  // everything they do that week counts.
  weeklyTask(p, now) {
    const week = Math.floor(now / (7 * DAY));
    if (p.weeklyChallenge?.week === week) return;
    const [stat, label, target] = [
      ["dailyClaims", "Claim daily rewards", 3],
      ["shifts", "Complete work shifts", 5],
      ["fishCaught", "Catch fish", 4],
    ][week % 3];
    p.weeklyChallenge = {
      week,
      stat,
      label,
      target,
      from: p.stats[stat] ?? 0,
      claimed: false,
    };
  }
  async handle(c) {
    // `reveal b2` or `reveal 2 2` opens a Minesweeper square.
    if (c.command === "reveal") {
      const [a = "", b = ""] = c.args ?? [];
      const cell =
        /^[1-6]$/.test(a) && /^[1-6]$/.test(b)
          ? `${"abcdef"[Number(a) - 1]}${b}`
          : a;
      c = { ...c, command: "ms", args: ["reveal", cell] };
    }
    if (!validActor(c.actor))
      fail(
        "Your WhatsApp phone identity is not available yet. Try again after contacts have synced.",
      );
    if (
      typeof c.requestId !== "string" ||
      !c.requestId.length ||
      c.requestId.length > 256
    )
      fail("Cannot identify this request. Send the command again.");
    if (c.command === "lottery" && c.isGroup)
      await this.db.transaction(
        (tx) => this.settleLottery(tx, lotteryKey(c.chat), this.now()),
        c.signal,
      );
    if (c.command === "coinflip" && c.isGroup)
      await this.db.transaction(
        (tx) =>
          this.expireCoinDuel(
            tx,
            `coin-duel:${lotteryKey(c.chat)}`,
            this.now(),
          ),
        c.signal,
      );
    // Looked up first: a transaction must not wait for WhatsApp.
    if (isBoard(c)) c = { ...c, tags: await memberTags(c, accountKey) };
    const execute = (catalogData) =>
      this.db.transaction(async (tx) => {
        const now = this.now(),
          key = accountKey(c.actor);
        const p = await this.account(tx, c.actor, now, c.senderName);
        const replay = p.receipts.find((r) => r.id === c.requestId);
        if (replay)
          return {
            text: replay.text,
            ...(replay.mentions ? { mentions: replay.mentions } : {}),
          };
        if (!p.name) p.name = cleanName(c.senderName);
        p.receipts = p.receipts.filter((r) => now - r.at <= 120_000);
        if (p.receipts.length >= 128)
          fail(
            "Too many recent economy actions. Wait two minutes before retrying.",
          );
        this.settle(p, now);
        this.weeklyTask(p, now);
        if (p.work && p.work.expires <= now) p.work = null;
        if (p.fishing && p.fishing.expires <= now) p.fishing = null;
        const beforeWallet = p.wallet,
          beforeBank = p.bank,
          beforePending = p.pendingRewards;
        const context = { ...c, args: c.args ?? [], now, catalogData };
        const text = await this.command(tx, p, context);
        if (text?.loadCards) return text;
        if (typeof text !== "string" || !text.length || text.length > 3500)
          throw new Error("Economy reply exceeds limit");
        this.validate(p);
        if (
          p.wallet !== beforeWallet ||
          p.bank !== beforeBank ||
          p.pendingRewards !== beforePending
        )
          entry(
            p,
            c.command,
            now,
            beforeWallet,
            beforeBank,
            context.counterparty,
            beforePending,
          );
        p.receipts.push({
          id: c.requestId,
          at: now,
          text: receiptText(text),
          ...(context.mentions?.length ? { mentions: context.mentions } : {}),
        });
        tx.set(key, p);
        const gallery = context.cardGallery ?? [];
        for (const row of gallery) {
          if (row.customId) {
            const art = await tx.get(`card-art:${row.customId}`);
            if (art?.jpeg) row.image = Buffer.from(art.jpeg, "base64");
          }
        }
        return {
          text,
          ...(context.mentions ? { mentions: context.mentions } : {}),
          ...(context.cardArt ? { image: context.cardArt } : {}),
          ...(context.mazokuArt ? { mazokuArt: context.mazokuArt } : {}),
          ...(context.deckArt ? { deckArt: context.deckArt } : {}),
          ...(gallery.length ? { gallery } : {}),
          ...this.controls(p, context),
          ...(context.cardButtons && context.withControls
            ? { buttons: context.cardButtons }
            : {}),
          ...(context.cardFallback !== undefined
            ? { fallbackText: context.cardFallback }
            : {}),
        };
      }, c.signal);
    let result = await execute();
    if (result.loadCards)
      result = await execute(await result.loadCards(this.mazoku, c.signal));
    const { mazokuArt, deckArt, gallery, ...output } = result;
    if (gallery) {
      const cards = (
        await Promise.all(
          gallery.map(async (row) => {
            const image =
              row.image ??
              (row.artId
                ? await this.mazoku
                    .art(row.artId, c.signal, 320)
                    .catch(() => undefined)
                : null);
            return image ? { ...row, image } : null;
          }),
        )
      ).filter(Boolean);
      if (cards.length > 1) {
        output.carousel = cards;
        output.listTitle = "Choose card";
      } else if (cards.length) output.image = cards[0].image;
      c.signal?.throwIfAborted();
    }
    if (mazokuArt) {
      const image = await this.mazoku.art(mazokuArt, c.signal);
      if (image) output.image = image;
    }
    if (deckArt) {
      const image = await this.mazoku
        .deckArt(deckArt, c.signal)
        .catch(() => undefined);
      c.signal?.throwIfAborted();
      if (image) output.image = image;
    }
    return output;
  }
  controls(p, c) {
    if (collectibleCommands.has(c.command)) return {};
    const button = (text, command) => ({ text, command });
    if (c.coinDuel)
      return c.coinDuel.status === "pending"
        ? {
            guard: ["cf", c.coinDuel.id],
            buttons: [
              button("Accept wager", "coinflip accept"),
              button("Cancel / decline", "coinflip cancel"),
              button("Status", "coinflip status"),
            ],
          }
        : {
            buttons: [
              button("Status", "coinflip status"),
              button("Wallet", "wallet"),
              button("Casino statistics", "casinostats"),
            ],
          };
    if (c.command === "lottery") {
      const round = c.lotteryRound;
      if (c.lotteryPage) {
        const [page, pages, last, full] = c.lotteryPage;
        const suffix = `${full ? " full" : ""}${last ? " last" : ""}`;
        return {
          buttons: [
            ...(pages > 1
              ? [
                  button(
                    "Previous",
                    `lottery tickets ${page === 1 ? pages : page - 1}${suffix}`,
                  ),
                  button(
                    "Next",
                    `lottery tickets ${page === pages ? 1 : page + 1}${suffix}`,
                  ),
                ]
              : []),
            button("Status", "lottery status"),
          ],
        };
      }
      return round && !round.settled
        ? {
            guard: ["l", round.id],
            buttons: [
              button("Buy 1 · 100 NCR", "lottery buy 1"),
              button("Status", "lottery status"),
              button("Who's in", "lottery tickets"),
            ],
          }
        : {
            buttons: [
              button("Start round", "lottery start"),
              button("Latest result", "lottery result"),
              button("Proof", "lottery proof last"),
            ],
          };
    }
    if (c.command === "poker" && p.poker?.status === "active") {
      const hand = p.poker;
      return {
        fallbackText: "",
        buttons: [
          button("Reveal next", `poker reveal ${hand.id} ${hand.step}`),
          button("Reveal all", `poker finish ${hand.id} ${hand.step}`),
          button("Rules", "poker rules"),
        ],
      };
    }
    if (
      c.command === "bankupgrade" &&
      (c.args[0] ?? "") !== "confirm" &&
      p.bankLevel < 10
    )
      return {
        buttons: [
          {
            ...button("Confirm upgrade", "bankupgrade confirm"),
            guard: ["bank", p.bankLevel],
          },
          button("Bank", "bank"),
        ],
      };
    if (
      c.command === "claimrewards" ||
      (c.command === "wallet" && p.pendingRewards)
    )
      return {
        buttons: [
          button("Claim rewards", "claimrewards"),
          button("Deposit all", "deposit all"),
          button("Wallet", "wallet"),
          button("Transactions", "transactions"),
        ]
          .filter((b) => b.command !== c.command)
          .slice(0, 3),
      };
    if (["breakup", "divorce"].includes(c.command) && p.relationship)
      return {
        buttons: [
          button("End our story", `${c.command} confirm`),
          button("Stay together", "relationstatus"),
        ],
      };
    if (c.command === "transactions" && p.ledger.length > 8) {
      const pages = Math.ceil(p.ledger.length / 8),
        page = Number(c.args?.[0] ?? 1);
      return {
        buttons: [
          button("Previous", `transactions ${page === 1 ? pages : page - 1}`),
          button("Next", `transactions ${page === pages ? 1 : page + 1}`),
          button("Wallet", "wallet"),
        ],
      };
    }
    if (c.command === "work" && p.work && p.work.chat === c.chat) {
      const task = p.work.tasks[p.work.step];
      return {
        fallbackText: "",
        buttons: task.options.map((n, i) =>
          button(String(n), `work answer ${p.work.id} ${p.work.step} ${i}`),
        ),
      };
    }
    if (c.command === "fishing" && p.fishing && p.fishing.chat === c.chat)
      return {
        fallbackText: "",
        buttons: [
          button(
            "Pull gently",
            `fishing pull ${p.fishing.id} ${p.fishing.turn}`,
          ),
          button("Reel hard", `fishing reel ${p.fishing.id} ${p.fishing.turn}`),
          button(
            "Slack line",
            `fishing slack ${p.fishing.id} ${p.fishing.turn}`,
          ),
        ],
      };
    if (
      CASINO.includes(c.command) &&
      !(c.args ?? []).length &&
      p.wallet >= (c.command === "scratchcard" ? 500 : 100)
    ) {
      if (["slot", "poker", "scratchcard"].includes(c.command))
        return {
          buttons: [
            button(
              c.command === "scratchcard"
                ? "Scratch · 500 NCR"
                : "Play · 100 NCR",
              c.command === "scratchcard"
                ? "scratchcard buy"
                : `${c.command} 100`,
            ),
            button("Wallet", "wallet"),
            button("Game odds", "economy odds"),
          ],
        };
      const choices =
        c.command === "coinflip"
          ? ["heads", "tails"]
          : c.command === "gamble"
            ? ["left", "right"]
            : ["red", "black"];
      return {
        buttons: [
          ...choices.map((v) =>
            button(`${v} · 100 NCR`, `${c.command} 100 ${v}`),
          ),
          button("Game odds", "economy odds"),
        ],
      };
    }
    if (
      c.command === "mysterybox" &&
      !(c.args ?? []).length &&
      !p.inventory?.mysterybox &&
      p.wallet >= ITEMS.mysterybox.price
    )
      return {
        buttons: [
          button("Buy · 1,000 NCR", "mysterybox buy"),
          button("Wallet", "wallet"),
        ],
      };
    const game = p.puzzles?.[c.command];
    if (game?.chat === c.chat && !game.result && game.expires > (c.now ?? 0)) {
      const move = (text, command) => ({
        ...button(text, `${c.command} ${command}`),
        onlyActor: true,
        again: true,
      });
      return {
        quickChoices: true,
        ...(c.command === "quiz" ? { fallbackText: "" } : {}),
        buttons:
          c.command === "quiz"
            ? game.options.map((_, i) =>
                move("ABCD"[i], `answer ${game.id} ${"abcd"[i]}`),
              )
            : c.command === "maze"
              ? ["up", "down", "left", "right"].map((way) =>
                  move(
                    `${{ up: "⬆️ Up", down: "⬇️ Down", left: "⬅️ Left", right: "➡️ Right" }[way]}`,
                    way,
                  ),
                )
              : c.command === "glassbridge"
                ? [move("⬅️ Left", "left"), move("➡️ Right", "right")]
                : [],
      };
    }
    if (Object.hasOwn(PUZZLES, c.command))
      return {
        buttons: [
          { ...button("Play again", `${c.command} new`), again: true },
          ...PUZZLES[c.command].map((name) => button(...name)),
        ],
      };
    // One tap plays the same bet once more.
    if (
      ["coinflip", "gamble", "slot", "roulette", "scratchcard"].includes(
        c.command,
      ) &&
      /^(?:\d+|all|half|buy)$/.test(c.args?.[0] ?? "")
    )
      return {
        buttons: [
          {
            ...button("Play again", `${c.command} ${c.args.join(" ")}`),
            again: true,
          },
          button("Casino stats", "casinostats"),
          button("Wallet", "wallet"),
        ],
      };
    if (c.command === "robmode")
      return {
        buttons: [
          p.robbery
            ? button("Turn off", "robmode off")
            : button("Turn on", "robmode on"),
        ],
      };
    if (c.command === "weeklychallenge") {
      const quest = p.weeklyChallenge;
      if (
        quest &&
        !quest.claimed &&
        (p.stats[quest.stat] ?? 0) - quest.from >= quest.target
      )
        return {
          buttons: [button("Claim 500 NCR", "weeklychallenge claim")],
        };
    }
    if (c.command === "bank")
      return {
        buttons: [
          button("Deposit all", "deposit all"),
          button("Claim interest", "interest"),
          button("Loan details", "loaninfo"),
        ],
      };
    if (c.command === "shop" || c.command === "einventory")
      return {
        buttons: [
          c.command === "shop"
            ? button("Inventory", "einventory")
            : button("Shop", "shop"),
          button("Sell resources", "sell all"),
          button("Wallet", "wallet"),
        ],
      };
    // Next steps that fit the screen just shown. The command itself is never
    // offered again, so each list keeps a spare.
    const next = {
      wallet: [
        ["Daily reward", "daily"],
        ["Deposit all", "deposit all"],
        ["Transactions", "transactions"],
      ],
      daily: [
        ["Wallet", "wallet"],
        ["Start work", "work"],
        ["Streak", "streak"],
      ],
      weekly: [
        ["Wallet", "wallet"],
        ["Daily reward", "daily"],
        ["Start work", "work"],
      ],
      monthly: [
        ["Wallet", "wallet"],
        ["Daily reward", "daily"],
        ["Start work", "work"],
      ],
      bonus: [
        ["Daily reward", "daily"],
        ["Start work", "work"],
        ["Economy guide", "economy"],
      ],
      streak: [
        ["Daily reward", "daily"],
        ["Cooldowns", "cooldowns"],
        ["Wallet", "wallet"],
      ],
      cooldowns: [
        ["Daily reward", "daily"],
        ["Start work", "work"],
        ["Wallet", "wallet"],
      ],
      deposit: [
        ["Bank", "bank"],
        ["Wallet", "wallet"],
        ["Transactions", "transactions"],
      ],
      withdraw: [
        ["Bank", "bank"],
        ["Wallet", "wallet"],
        ["Transactions", "transactions"],
      ],
      interest: [
        ["Bank", "bank"],
        ["Wallet", "wallet"],
        ["Cooldowns", "cooldowns"],
      ],
      give: [
        ["Wallet", "wallet"],
        ["Transactions", "transactions"],
      ],
      transactions: [
        ["Wallet", "wallet"],
        ["Bank", "bank"],
        ["Daily reward", "daily"],
      ],
      profile: [
        ["Wallet", "wallet"],
        ["Achievements", "achievements"],
        ["Leaderboard", "leaderboard"],
      ],
      achievements: [
        ["Profile", "profile"],
        ["Wallet", "wallet"],
        ["Leaderboard", "leaderboard"],
      ],
      leaderboard: [
        ["Casino top", "casinotop"],
        ["Streak top", "streaktop"],
        ["Wallet", "wallet"],
      ],
      casinotop: [
        ["Richest players", "leaderboard"],
        ["Casino stats", "casinostats"],
        ["Wallet", "wallet"],
      ],
      streaktop: [
        ["Richest players", "leaderboard"],
        ["Daily reward", "daily"],
        ["Wallet", "wallet"],
      ],
      casinostats: [
        ["Casino top", "casinotop"],
        ["Game odds", "economy odds"],
        ["Wallet", "wallet"],
      ],
      civilscore: [
        ["Loan details", "loaninfo"],
        ["Bank", "bank"],
        ["Wallet", "wallet"],
      ],
      loaninfo: [
        ["Civil Score", "civilscore"],
        ["Bank", "bank"],
        ["Wallet", "wallet"],
      ],
      mine: [
        ["Sell resources", "sell all"],
        ["Inventory", "einventory"],
        ["Go hunting", "hunt"],
      ],
      hunt: [
        ["Sell resources", "sell all"],
        ["Inventory", "einventory"],
        ["Go mining", "mine"],
      ],
      sell: [
        ["Wallet", "wallet"],
        ["Inventory", "einventory"],
        ["Shop", "shop"],
      ],
      buy: [
        ["Inventory", "einventory"],
        ["Shop", "shop"],
        ["Wallet", "wallet"],
      ],
      ...NEXT,
    }[c.command] ?? [
      ["Wallet", "wallet"],
      ["Daily reward", "daily"],
      ["Economy guide", "economy"],
      ["Start work", "work"],
    ];
    return {
      buttons: next
        .filter(([, command]) => command !== c.command)
        .slice(0, 3)
        .map(([text, command]) => button(text, command)),
    };
  }
  async target(tx, c) {
    const actor = await c.target?.();
    if (!validActor(actor)) fail("Mention a user or reply to their message.");
    if (actor === c.actor) fail("Choose another player.");
    const key = accountKey(actor),
      p = await this.account(tx, actor, c.now);
    this.settle(p, c.now);
    return { key, p, actor };
  }
  async board(tx, c, mode, casinoKind) {
    const isWealth = mode === "leaderboard";
    const metrics = {
      "--wallet": ["Wallet", (p) => p.wallet, true],
      "--bank": ["Bank", (p) => p.bank, true],
      "--cards": [
        "Collectibles",
        (p) => p.collection?.cards.length ?? 0,
        false,
      ],
      "--lvl": ["Player level", (p) => 1 + Math.floor(p.xp / 100), false],
      "--xp": ["Player XP", (p) => p.xp, false],
      "--quiz": ["Quiz wins", (p) => p.stats.quizWins ?? 0, false],
    };
    const flags = isWealth
      ? (c.args ?? []).filter((value) => value !== "--group")
      : [];
    const metric = Object.hasOwn(metrics, flags[0])
      ? metrics[flags[0]]
      : undefined;
    if (flags.length > 1 || (flags.length && !metric))
      fail(
        "Choose --wallet, --bank, --cards, --lvl, --xp or --quiz, with optional --group.",
      );
    const specific = mode === "casino-season" ? casinoKind : null;
    const memberKeys =
      c.groupMembers &&
      new Set(c.groupMembers.filter(validActor).map(accountKey));
    let after = "",
      rows,
      top = [],
      count = 0,
      total = 0;
    do {
      c.signal?.throwIfAborted();
      rows = await tx.page(after);
      for (const { key, value: p } of rows) {
        after = key;
        if (memberKeys && !memberKeys.has(key)) continue;
        if (
          (memberKeys || metric || mode === "casino-season") &&
          p.profilePrivate
        )
          continue;
        if (
          mode === "casino-season" &&
          p.casinoSeason?.week !== seasonOf(c.now)
        )
          continue;
        if (specific && !Object.hasOwn(p.casinoSeason.games, specific))
          continue;
        this.validate(p);
        count++;
        const net =
          p.wallet +
          p.bank +
          (p.pendingRewards ?? 0) -
          (p.loan?.remaining ?? 0);
        total += net;
        if (!Number.isSafeInteger(total))
          throw new Error("Economy totals exceed safe range");
        const value =
          mode === "casino-season"
            ? specific
              ? p.casinoSeason.games[specific]
              : Object.values(p.casinoSeason.games).reduce(
                  (sum, result) => sum + result,
                  0,
                )
            : metric
              ? metric[1](p)
              : mode === "streaktop"
                ? (p.stats.bestStreak ?? 0)
                : mode === "casinotop"
                  ? (p.stats.payout ?? 0) - (p.stats.wagered ?? 0)
                  : net;
        top.push({
          key,
          name: p.name,
          profilePrivate: p.profilePrivate,
          value:
            mode === "achtop"
              ? p.achievements.length
              : mode === "quiztop"
                ? (p.stats.quizWins ?? 0)
                : mode === "scouttop"
                  ? (p.stats.scouts ?? 0)
                  : mode === "referraltop"
                    ? (p.stats.referrals ?? 0)
                    : value,
        });
        top.sort((a, b) => b.value - a.value || a.key.localeCompare(b.key));
        top = top.slice(0, 10);
      }
    } while (rows.length === 100);
    if (mode === "stats")
      return `🏛️ *Economy · saved accounts*\nAccounts: ${count}\nTotal net wealth: ${money(total)}\nNCR is game currency. Pokémon NC is separate.`;
    if (metric || memberKeys || mode === "casino-season") {
      const heading =
        mode === "casino-season"
          ? "Weekly casino" + (specific ? " · " + specific : "")
          : (metric?.[0] ?? "Net wealth") + (memberKeys ? " · group" : "");
      return panel(
        `🏆 *${heading.toUpperCase()}*`,
        ranking(
          c,
          top,
          (value) =>
            mode === "casino-season"
              ? signed(value)
              : metric && !metric[2]
                ? value.toLocaleString("en-US")
                : money(value),
          "_No matching public players._",
        ),
        mode === "casino-season" &&
          "_A new season starts each Monday at 00:00 UTC._",
      );
    }
    if (mode === "achtop")
      return panel(
        "🏆 *ACHIEVEMENT LEADERS*",
        ranking(c, top, (value) => `${value} claimed`),
      );
    if (mode === "quiztop")
      return panel(
        "🧠 *QUIZ LEADERS*",
        ranking(c, top, (value) => `${value} ${value === 1 ? "win" : "wins"}`),
      );
    if (mode === "scouttop")
      return panel(
        "🧭 *SCOUT LEADERS*",
        ranking(c, top, (value) => `${value} scouted`),
      );
    if (mode === "referraltop")
      return panel(
        "🎁 *REFERRAL LEADERS*",
        ranking(c, top, (value) => `${value} referrals`),
      );
    return panel(
      `🏆 *${mode === "streaktop" ? "BEST DAILY STREAKS" : mode === "casinotop" ? "CASINO NET PROFIT" : "RICHEST PLAYERS"}*`,
      ranking(c, top, (value) =>
        mode === "streaktop"
          ? `${value} ${value === 1 ? "day" : "days"}`
          : mode === "casinotop"
            ? signed(value)
            : money(value),
      ),
      mode === "streaktop"
        ? null
        : mode === "casinotop"
          ? "_Profit counts lost wagers too._"
          : "_Net worth is wallet + bank + pending, minus loans._",
    );
  }
  async command(tx, p, c) {
    const { command, args, now } = c,
      [a, b] = args,
      prefix = c.prefix ?? "-";
    if (command.startsWith("guild")) return guildCommand(tx, p, c, debit);
    if (companionCommands.has(command)) return companionCommand(p, c, debit);
    if (
      collectibleCommands.has(command) ||
      groupChallengeCommands.has(command)
    ) {
      const handler = collectibleCommands.has(command)
        ? collectibleCommand
        : groupChallenge;
      return handler(tx, p, c, {
        debit,
        ranked: (row) => ranked(c, row),
        account: (actor) => this.account(tx, actor, now),
        save: (actor, account) => tx.set(accountKey(actor), account),
        settleScoutDuel: (other, stake, won) => {
          this.settle(other, now);
          const before = other.wallet;
          const beforeBank = other.bank;
          const beforePending = other.pendingRewards;
          debit(p, stake);
          debit(other, stake);
          this.reward(won ? p : other, 2 * stake);
          entry(
            other,
            "scoutbattle",
            now,
            before,
            beforeBank,
            p.name || p.tag,
            beforePending,
          );
          this.validate(other);
          c.counterparty = other.name || other.tag;
        },
        target: async () => {
          const actor = await c.target?.();
          if (!validActor(actor) || actor === c.actor)
            fail("Mention a different player or reply to their message.");
          return actor;
        },
        creditSeller: (seller, amount, kind = "card-sale-received") => {
          if (seller === p) return this.reward(p, amount);
          this.settle(seller, now);
          const before = seller.wallet,
            beforeBank = seller.bank,
            beforePending = seller.pendingRewards;
          this.reward(seller, amount);
          entry(
            seller,
            kind,
            now,
            before,
            beforeBank,
            p.name || p.tag,
            beforePending,
          );
          this.validate(seller);
          c.counterparty = seller.name || seller.tag;
        },
      });
    }
    if (["ms", "maze", "memorygame", "quiz", "glassbridge"].includes(command))
      return puzzleCommand(p, c, (value) => this.reward(p, value));
    switch (command) {
      case "report": {
        const message = args
          .join(" ")
          .replace(/[\p{Cc}\p{Bidi_Control}]/gu, "")
          .trim();
        if (!message || message.length > 500)
          fail(`Use ${prefix}report <issue up to 500 characters>.`);
        if ((p.reportAt ?? 0) + 3_600_000 > now)
          fail("Please wait an hour before submitting another report.");
        const queue = (await tx.get("player-reports")) ?? [];
        tx.set(
          "player-reports",
          [...queue, { player: p.tag, name: p.name, message, at: now }].slice(
            -50,
          ),
        );
        p.reportAt = now;
        return `📬 Thanks. Your report was saved for ${botPossessive(this.config)} mods.`;
      }
      case "reports": {
        if (!c.isModerator)
          fail(`Only ${botPossessive(this.config)} mods can view reports.`);
        const queue = (await tx.get("player-reports")) ?? [];
        return panel(
          "📬 *RECENT REPORTS*",
          ...(queue.length
            ? queue
                .slice(-5)
                .reverse()
                .map((report, index) => [
                  `${index + 1}. *${report.name || "A player"}*`,
                  report.message,
                ])
            : ["_No reports yet._"]),
        );
      }
      case "referral": {
        if (a === "join") {
          if (p.referrer || !/^[a-f0-9]{12}$/i.test(b ?? ""))
            fail("Enter an unused referral code.");
          if (now - p.created < DAY || p.xp < 10)
            fail(
              "Use the bot for at least one day and earn 10 economy XP before redeeming a referral.",
            );
          const ref = await tx.get(`referral:${b.toLowerCase()}`);
          if (!ref || ref.actor === c.actor)
            fail("That referral code is unavailable.");
          const other = await this.account(tx, ref.actor, now);
          this.settle(other, now);
          const day = Math.floor(now / DAY);
          if (other.referralDaily?.day !== day)
            other.referralDaily = { day, count: 0 };
          if (other.referralDaily.count >= 5)
            fail("The inviter has reached today’s referral limit.");
          const before = other.wallet,
            beforePending = other.pendingRewards;
          other.referralDaily.count++;
          addStat(other, "referrals");
          this.reward(other, 500);
          entry(
            other,
            "referral-reward",
            now,
            before,
            other.bank,
            p.name || p.tag,
            beforePending,
          );
          this.reward(p, 500);
          p.referrer = other.tag;
          tx.set(accountKey(ref.actor), other);
          return "🎁 Referral accepted. You and your inviter each earned 500 NCR.";
        }
        if (a === "leaderboard") return this.board(tx, c, "referraltop");
        if (a !== undefined && a !== "mycode")
          fail(`Use ${prefix}referral mycode|join <code>|leaderboard.`);
        if (!p.referralCode) {
          p.referralCode = randomUUID().replaceAll("-", "").slice(0, 12);
          tx.set(`referral:${p.referralCode}`, { actor: c.actor });
        }
        return panel(
          "🎁 *YOUR REFERRAL CODE*",
          [
            row("🔑", "Code", `\`${p.referralCode}\``),
            row("👥", "Completed", p.stats.referrals ?? 0),
            row("🪙", "Reward", `${money(500)} each`),
          ],
          `📨 Send this to a friend:\n\`${prefix}referral join ${p.referralCode}\``,
          "_You both get the reward once they have played for a day and earned 10 XP._",
        );
      }
      case "football":
        return footballBet(p, c, {
          debit,
          reward: (amount) => this.reward(p, amount),
        });
      case "modncr": {
        if (!c.isModerator)
          fail(`Only ${botPossessive(this.config)} mods can adjust balances.`);
        const n = /^[1-9]\d{0,9}$/.test(a?.replaceAll(",", "") ?? "")
          ? Number(a.replaceAll(",", ""))
          : 0;
        if (!n || args.length !== 1)
          fail(
            `Use ${prefix}modncr <amount> to add NCR to your own wallet, e.g. ${prefix}modncr 5000.`,
          );
        const room = MAX_BALANCE - p.wallet;
        if (n > room)
          fail(
            `Your wallet can take ${money(room)} more (limit ${money(MAX_BALANCE)}). Deposit some NCR in the bank or use a smaller amount.`,
          );
        credit(p, n);
        return `💰 Added ${money(n)} to your wallet. Wallet: ${money(p.wallet)}.`;
      }
      case "modsc": {
        if (!c.isModerator)
          fail(`Only ${botPossessive(this.config)} mods can adjust balances.`);
        const adjustment = /^[+-]?[1-9]\d{0,5}$/.test(a ?? "") ? Number(a) : 0;
        if (!adjustment || Math.abs(adjustment) > 100_000)
          fail(
            `Use ${prefix}modsc +100 @player or ${prefix}modsc -100 @player. Maximum 100,000 NCR.`,
          );
        const target = await this.target(tx, c);
        const before = target.p.wallet,
          beforeBank = target.p.bank,
          beforePending = target.p.pendingRewards;
        if (adjustment < 0) debit(target.p, -adjustment);
        else credit(target.p, adjustment);
        entry(
          target.p,
          "owner-adjustment",
          now,
          before,
          beforeBank,
          p.name || p.tag,
          beforePending,
        );
        this.validate(target.p);
        tx.set(target.key, target.p);
        return `${adjustment > 0 ? "Added" : "Removed"} ${money(Math.abs(adjustment))} for ${mention(c, target.actor)}.`;
      }
      case "economy":
        if (a === "stats") return this.board(tx, c, "stats");
        if (a === "odds")
          return panel(
            [
              "🎲 *CASINO RULES*",
              "_Bets are 10–10,000 NCR with an 8s shared cooldown. Payouts include your stake._",
            ],
            [
              `${GAME_ICONS.coinflip} *Coinflip* · 50% chance · pays 1.9×`,
              `${GAME_ICONS.gamble} *Gamble* · left or right 45% each, house 10% · pays 2×`,
              `${GAME_ICONS.slot} *Slot* · 3 reels, 5 symbols · triple 12×, pair 1×`,
              `${GAME_ICONS.roulette} *Roulette* · 0–36 · number 36×, colour or parity 2× (zero loses those)`,
              `${GAME_ICONS.poker} *Poker* · five cards vs the house · win 1.9×, tie 1×`,
              `${GAME_ICONS.scratchcard} *Scratchcard* · 500 NCR · 60% 0, 25% 500, 10% 1,000, 4% 2,500, 1% 10,000 · 15s cooldown`,
              `${GAME_ICONS.lottery} *Lottery* · group-funded pool, no fee`,
            ],
            "_NCR is game currency only. There is no real money or cash-out._",
          );
        {
          const line = (...commands) =>
            commands.map((command) => `\`${prefix}${command}\``).join(" · ");
          return panel(
            [
              `💠 *${botNameOf(this.config).toUpperCase()} ECONOMY*`,
              `_${botNameOf(this.config)} Credits (NCR) are game currency, separate from Pokémon NC._`,
            ],
            [
              "💰 *Earn*",
              line("bonus", "daily", "weekly", "monthly"),
              line("work [job]", "fishing", "mine", "hunt"),
            ],
            [
              "🏦 *Money*",
              line("wallet", "bank", "deposit <amount|all>"),
              line("withdraw <amount|all>", "interest", "bankupgrade"),
              line("give <amount> @user", "transactions", "claimrewards"),
              line("loan <amount>", "loaninfo", "loanpay <amount|all>"),
            ],
            [
              "🛍️ *Shop*",
              line("shop", "buy <item> [qty]", "einventory"),
              line("sell <item|all> [qty]", "use shield", "mysterybox"),
            ],
            [
              "🎰 *Casino*",
              line("coinflip <bet> <heads|tails>", "gamble <bet> <left|right>"),
              line("slot <bet>", "roulette <bet> <red|black|even|odd|0–36>"),
              line("poker <bet>", "scratchcard buy", "casinostats"),
              line("coinflip challenge <bet> @user", "coinflip accept"),
              line("lottery start", "lottery buy <1–10>"),
            ],
            [
              "🏆 *Progress*",
              line("profile", "achievements [claim]", "civilscore"),
              line("leaderboard", "casinotop", "streaktop", "cooldowns"),
              line("robmode on|off", "rob @user"),
            ],
            `_Work and fishing wait 8s between turns. Each button tap uses the tapping player's own account._\n${tips(prefix, "economy odds")}`,
          );
        }
      case "wallet":
        return panel(
          ["👛 *WALLET*", `_${nameOrTag(c, p, c.actor)} · Player ID ${p.tag}_`],
          [
            row("🪙", "Wallet", money(p.wallet)),
            row("🏦", "Bank", `${money(p.bank)} / ${money(capacity(p))}`),
            `      ${bar(p.bank, capacity(p))}`,
            p.pendingRewards &&
              row(
                "🎁",
                "Pending",
                `${money(p.pendingRewards)} · claim with \`${prefix}claimrewards\``,
              ),
            p.loan && row("💳", "Debt", money(p.loan.remaining)),
            row("💎", "Net worth", money(netWorth(p))),
          ],
          [
            tips(prefix, "daily", "work", "deposit all"),
            "_Pokémon NC is a separate currency._",
          ],
        );
      case "claimrewards": {
        if (!p.pendingRewards)
          return "No pending NCR rewards. Lottery and poker rewards that exceed wallet space are kept here.";
        const n = Math.min(p.pendingRewards, MAX_BALANCE - p.wallet);
        if (!n)
          fail(
            "Make wallet space by depositing or spending NCR, then claim again.",
          );
        credit(p, n);
        p.pendingRewards -= n;
        return panel(`🎁 *CLAIMED · ${money(n)}*`, [
          row("⏳", "Still pending", money(p.pendingRewards)),
          row("👛", "Wallet", money(p.wallet)),
        ]);
      }
      case "cooldowns": {
        const durations = {
          daily: DAY,
          weekly: 7 * DAY,
          monthly: 30 * DAY,
          work: 300_000,
          fishing: 300_000,
          mine: 300_000,
          hunt: 600_000,
          casino: ACTION_DELAY,
          scratchcard: 15_000,
          mysterybox: ACTION_DELAY,
          rob: 1_800_000,
          loan: DAY,
        };
        const ready = (id) => {
          const left =
            p.cooldowns[id] === undefined
              ? 0
              : durations[id] - (now - p.cooldowns[id]);
          return left > 0 ? `⏳ ${id} · ${wait(left)}` : `✅ ${id} · ready`;
        };
        const interestLeft =
          p.interest.claimed === null ? 0 : DAY - (now - p.interest.claimed);
        return panel(
          "⏱️ *COOLDOWNS*",
          ["🎁 *Rewards*", ...["daily", "weekly", "monthly"].map(ready)],
          [
            "⚒️ *Activities*",
            ...["work", "fishing", "mine", "hunt"].map(ready),
          ],
          [
            "🎰 *Casino*",
            ...["casino", "scratchcard", "mysterybox"].map(ready),
          ],
          [
            "🏦 *Other*",
            ...["rob", "loan"].map(ready),
            p.interest.claimed === null
              ? "🌱 interest · once some has built up"
              : interestLeft > 0
                ? `⏳ interest · ${wait(interestLeft)}`
                : "✅ interest · ready",
          ],
          "_Ready doesn't guarantee enough NCR, credit or items._",
        );
      }
      case "casinostats":
        return panel(
          "🎰 *CASINO STATS*",
          [
            `✅ Wins *${p.stats.casinoWins ?? 0}* · ➖ Ties *${p.stats.casinoDraws ?? 0}* · ❌ Losses *${p.stats.casinoLosses ?? 0}*`,
            row("🎯", "Wagered", money(p.stats.wagered ?? 0)),
            row("💵", "Returned", money(p.stats.payout ?? 0)),
            row(
              "📈",
              "Net",
              signed((p.stats.payout ?? 0) - (p.stats.wagered ?? 0)),
            ),
          ],
          [
            "*By game*",
            ...Object.entries(p.casinoStats).map(
              ([kind, stats]) =>
                `${GAME_ICONS[kind] ?? "🎲"} ${kind} · ${stats.rounds} ${stats.rounds === 1 ? "round" : "rounds"} · ${signed(stats.payout - stats.wagered)}`,
            ),
            !Object.keys(p.casinoStats).length &&
              "_Per-game records start with your next round._",
          ],
          "_A poker stake counts once the hand settles._",
        );
      case "bank":
        return panel(
          [
            "🏦 *BANK*",
            `_${nameOrTag(c, p, c.actor)} · Level ${p.bankLevel + 1} vault_`,
          ],
          [
            row("💰", "Savings", `${money(p.bank)} / ${money(capacity(p))}`),
            `      ${bar(p.bank, capacity(p))}`,
            locked(p) && row("🔒", "Loan collateral", money(locked(p))),
            row("🔓", "Can withdraw", money(p.bank - locked(p))),
            row("📈", "Interest", "2% a day on saved NCR, up to 500 per claim"),
            p.bankLevel < 10 &&
              row(
                "⬆️",
                "Next upgrade",
                `+20,000 capacity for ${money(3000 * (p.bankLevel + 1))}`,
              ),
          ],
          tips(prefix, "deposit <amount>", "withdraw <amount>", "interest"),
        );
      case "bonus":
        if (p.bonus) fail("Your welcome bonus was already claimed.");
        credit(p, 2500);
        p.bonus = true;
        return panel(
          "🎁 *WELCOME BONUS*",
          [
            row("🪙", "Reward", `+${money(2500)}`),
            row("👛", "Wallet", money(p.wallet)),
          ],
          tips(prefix, "daily", "work", "economy"),
        );
      case "daily": {
        const last = p.cooldowns.daily;
        cooldown(p, "daily", DAY, now);
        p.streak =
          last !== undefined && now - last <= 2 * DAY ? p.streak + 1 : 1;
        p.stats.bestStreak = Math.max(p.stats.bestStreak ?? 0, p.streak);
        addStat(p, "dailyClaims");
        const reward =
          1500 +
          Math.min(20, p.streak - 1) * 100 +
          (p.streak % 7 === 0 ? 1000 : 0);
        credit(p, reward);
        const weekDay = p.streak % 7 || 7;
        return panel(
          "🔥 *DAILY REWARD*",
          [
            row(
              "🪙",
              "Reward",
              `+${money(reward)}${p.streak % 7 === 0 ? " · includes the 7-day bonus 🎉" : ""}`,
            ),
            row(
              "🔥",
              "Streak",
              `${p.streak} ${p.streak === 1 ? "day" : "days"} · best ${p.stats.bestStreak}`,
            ),
            `      ${bar(weekDay, 7, 7, false)} · day ${weekDay} of 7`,
            row("👛", "Wallet", money(p.wallet)),
          ],
          "_Claim again in 24h. Wait longer than 48h and the streak resets._",
        );
      }
      case "weekly":
      case "monthly": {
        const days = command === "weekly" ? 7 : 30,
          reward = days === 7 ? 8000 : 30000;
        cooldown(p, command, days * DAY, now);
        credit(p, reward);
        return panel(
          `🎁 *${command.toUpperCase()} REWARD*`,
          [
            row("🪙", "Reward", `+${money(reward)}`),
            row("👛", "Wallet", money(p.wallet)),
          ],
          `_Ready again in ${days} days._`,
        );
      }
      case "streak":
        return panel(
          "🔥 *DAILY STREAK*",
          [
            row(
              "🔥",
              "Current",
              `${p.streak} ${p.streak === 1 ? "day" : "days"}`,
            ),
            `      ${bar(p.streak % 7 || (p.streak ? 7 : 0), 7, 7, false)} · bonus every 7th day`,
            row(
              "🏆",
              "Best",
              `${p.stats.bestStreak ?? 0} ${p.stats.bestStreak === 1 ? "day" : "days"}`,
            ),
            row(
              "⏳",
              "Next daily",
              p.cooldowns.daily === undefined
                ? "ready now"
                : wait(Math.max(0, DAY - (now - p.cooldowns.daily))),
            ),
          ],
          "_Claim within 48h of your last daily to keep the streak._",
        );
      case "deposit": {
        const n = amount(
          a,
          ["all", "max"].includes(a)
            ? Math.min(p.wallet, capacity(p) - p.bank)
            : p.wallet,
        );
        if (p.bank + n > capacity(p))
          fail(
            `Bank capacity is ${money(capacity(p))}. Use bankupgrade or deposit less.`,
          );
        debit(p, n);
        p.bank += n;
        return panel(`🏦 *DEPOSITED · ${money(n)}*`, [
          row("👛", "Wallet", money(p.wallet)),
          row("🏦", "Bank", `${money(p.bank)} / ${money(capacity(p))}`),
        ]);
      }
      case "withdraw": {
        const available = p.bank - locked(p),
          n = amount(
            a,
            ["all", "max"].includes(a)
              ? Math.min(available, MAX_BALANCE - p.wallet)
              : available,
          );
        if (n > available)
          fail(
            `Only ${money(available)} is unlocked. Loan collateral stays in the bank.`,
          );
        credit(p, n);
        p.bank -= n;
        return panel(`👛 *WITHDREW · ${money(n)}*`, [
          row("👛", "Wallet", money(p.wallet)),
          row("🏦", "Bank", `${money(p.bank)} / ${money(capacity(p))}`),
        ]);
      }
      case "bankupgrade": {
        if (c.guard && (c.guard[0] !== "bank" || c.guard[1] !== p.bankLevel))
          fail(
            "This bank upgrade preview is out of date. Request bankupgrade again.",
          );
        if (p.bankLevel >= 10) fail("Bank is fully upgraded.");
        const cost = 3000 * (p.bankLevel + 1);
        if (a !== "confirm")
          return panel(
            "⬆️ *BANK UPGRADE*",
            [
              row("🏷️", "Cost", money(cost)),
              row(
                "🏦",
                "Capacity",
                `${money(capacity(p))} → ${money(capacity(p) + 20000)}`,
              ),
              row("👛", "Wallet", money(p.wallet)),
            ],
            tips(prefix, "bankupgrade confirm"),
          );
        debit(p, cost);
        p.bankLevel++;
        return panel(`🏦 *BANK UPGRADED · LEVEL ${p.bankLevel + 1}*`, [
          row("🏷️", "Paid", money(cost)),
          row("🏦", "Capacity", money(capacity(p))),
        ]);
      }
      case "interest": {
        if (p.interest.claimed !== null && now - p.interest.claimed < DAY)
          fail(
            `Next interest claim in ${wait(DAY - (now - p.interest.claimed))}.`,
          );
        const reward = Math.min(
          500,
          Number((BigInt(p.interest.units) * 2n) / (BigInt(DAY) * 100n)),
        );
        if (reward < 1)
          fail(
            "No whole NCR of interest has accrued yet. Keep funds in the bank longer.",
          );
        credit(p, reward);
        p.interest.units = "0";
        p.interest.claimed = now;
        return panel(
          "📈 *INTEREST PAID*",
          [
            row("🪙", "Earned", `+${money(reward)}`),
            row("👛", "Wallet", money(p.wallet)),
          ],
          "_Next claim in 24h._",
        );
      }
      case "give": {
        const values = args.filter((v) => !v.startsWith("@"));
        if (values.length !== 1)
          fail(
            `Use ${prefix}give <amount> @user or ${prefix}donate @user <amount>; a reply also selects the recipient.`,
          );
        const n = amount(values[0], p.wallet),
          to = await this.target(tx, c);
        c.counterparty = to.p.name || to.p.tag;
        const wallet = to.p.wallet,
          bank = to.p.bank;
        debit(p, n);
        credit(to.p, n);
        entry(to.p, "transfer-received", now, wallet, bank, p.name || p.tag);
        this.validate(to.p);
        tx.set(to.key, to.p);
        return panel(`📤 *SENT · ${money(n)}*`, [
          row("👤", "To", mention(c, to.actor)),
          row("👛", "Your wallet", money(p.wallet)),
        ]);
      }
      case "shop": {
        const listing = (unique) =>
          Object.entries(ITEMS)
            .filter(([, x]) => x.price && Boolean(x.unique) === unique)
            .map(
              ([id, x]) =>
                `${ITEM_ICONS[id] ?? "📦"} *${id}* · ${money(x.price)}${unique && p.inventory[id] ? " · ✅ owned" : ""}\n      _${x.description}_`,
            );
        return panel(
          ["🛍️ *ECONOMY SHOP*", `_Wallet: ${money(p.wallet)}_`],
          ["🧺 *Consumables*", ...listing(false)],
          ["🧰 *Permanent gear* · one each", ...listing(true)],
          [
            tips(prefix, "buy <item> [qty]", "einventory"),
            `_Sell gathered fish, ore, gems, herbs and pelts with \`${prefix}sell all\`._`,
          ],
        );
      }
      case "buy": {
        const x = Object.hasOwn(ITEMS, a ?? "") && ITEMS[a];
        if (!x?.price) fail("Choose a purchasable item from shop.");
        if (!/^[1-9]\d?$/.test(b ?? "1"))
          fail("Choose a whole quantity from 1 to 99.");
        const qty = Number(b ?? "1");
        if (qty > 99 || (x.unique && (qty !== 1 || p.inventory[a])))
          fail(
            "Buy 1–99 consumables, or one permanent item you do not own yet.",
          );
        debit(p, x.price * qty);
        item(p, a, qty);
        return panel(
          `🛍️ *BOUGHT · ${ITEM_ICONS[a] ?? "📦"} ${x.name}${qty > 1 ? ` ×${qty}` : ""}*`,
          [
            row("🏷️", "Paid", money(x.price * qty)),
            row("👛", "Wallet", money(p.wallet)),
          ],
          tips(prefix, a === "shield" ? "use shield" : "einventory"),
        );
      }
      case "inventory":
      case "einventory": {
        const owned = Object.entries(p.inventory);
        const gear = owned.filter(([id]) => ITEMS[id].unique);
        const items = owned.filter(
          ([id]) => ITEMS[id].price && !ITEMS[id].unique,
        );
        const loot = owned.filter(([id]) => !ITEMS[id].price);
        const value = loot.reduce(
          (sum, [id, n]) => sum + n * ITEMS[id].sell,
          0,
        );
        const line = ([id, n]) =>
          `${ITEM_ICONS[id] ?? "📦"} ${ITEMS[id].name} ×${n}${ITEMS[id].unique ? "" : ` · ${money(ITEMS[id].sell)} each`}`;
        return panel(
          "🎒 *INVENTORY*",
          owned.length
            ? null
            : `_Empty. Try \`${prefix}fishing\`, \`${prefix}mine\`, \`${prefix}hunt\` or \`${prefix}shop\`._`,
          gear.length && [
            "🧰 *Gear* · equipped automatically",
            ...gear.map(line),
          ],
          items.length && ["🧺 *Items*", ...items.map(line)],
          loot.length && [
            `🪙 *Loot* · worth ${money(value)}`,
            ...loot.map(line),
          ],
          row(
            "🛡️",
            "Shield",
            p.shieldUntil > now
              ? `active · ${wait(p.shieldUntil - now)} left`
              : "inactive",
          ),
          tips(prefix, "sell all", "use shield", "shop"),
        );
      }
      case "sell": {
        const ids =
          a === "all"
            ? Object.keys(p.inventory).filter((id) => !ITEMS[id].price)
            : [a];
        let reward = 0;
        for (const id of ids) {
          const x = Object.hasOwn(ITEMS, id ?? "") && ITEMS[id];
          if (!x?.sell || !p.inventory[id])
            fail("You do not own a sellable item with that name.");
          const qty =
            a === "all" ? p.inventory[id] : amount(b ?? "1", p.inventory[id]);
          item(p, id, -qty);
          reward += qty * x.sell;
        }
        if (!reward) fail("No gathered resources to sell.");
        credit(p, reward);
        return panel(
          `📦 *SOLD · +${money(reward)}*`,
          row("👛", "Wallet", money(p.wallet)),
        );
      }
      case "use":
        if (a === "mysterybox" && p.inventory.mysterybox)
          return this.box(p, now);
        if (a !== "shield")
          fail(
            `${a ? "That item can't be used this way. " : ""}Use ${prefix}use shield, or ${prefix}use mysterybox if you own one. Tools equip automatically; bait is used on fishing trips.`,
          );
        if (p.shieldUntil > now) fail("Your shield is already active.");
        item(p, "shield", -1);
        p.shieldUntil = now + DAY;
        return "🛡️ Robbery shield active for 24 hours. You cannot attempt robberies while protected.";
      case "mysterybox":
        if (p.inventory.mysterybox || a?.toLowerCase() === "buy")
          return this.box(p, now);
        if (a) fail(`Use ${prefix}mysterybox, or ${prefix}mysterybox buy.`);
        return `🎁 *Mystery box*\nYou don't own a box. Buying one costs ${money(ITEMS.mysterybox.price)} and opens it straight away. Rewards are random.\n\nSend ${prefix}mysterybox buy to continue. Wallet: ${money(p.wallet)}.`;
      case "mine":
      case "hunt": {
        cooldown(p, command, command === "mine" ? 300_000 : 600_000, now);
        const resources =
          command === "mine"
            ? {
                ore: 2 + this.roll(5) + (p.inventory.pickaxe ? 2 : 0),
                ...(this.roll(10) === 0 ? { gem: 1 } : {}),
              }
            : { herb: 2 + this.roll(5), pelt: 1 + this.roll(3) };
        for (const [id, n] of Object.entries(resources)) item(p, id, n);
        p.xp = Math.min(MAX_BALANCE, p.xp + 5);
        addStat(p, command === "mine" ? "mining" : "hunts");
        return panel(
          command === "mine" ? "⛏️ *MINING TRIP*" : "🏹 *HUNTING TRIP*",
          [
            ...Object.entries(resources).map(
              ([id, n]) =>
                `${ITEM_ICONS[id] ?? "📦"} *${ITEMS[id].name}* +${n} · ${money(n * ITEMS[id].sell)}`,
            ),
            "⭐ +5 XP",
          ],
          [
            tips(prefix, "sell all", "einventory"),
            `_Next ${command} in ${wait(command === "mine" ? 300_000 : 600_000)}. Gear and items are never sold._`,
          ],
        );
      }
      case "work":
        return this.work(p, c);
      case "fishing":
        return this.fishing(p, c);
      case "coinflip":
        if (
          [
            "challenge",
            "accept",
            "--accept",
            "decline",
            "--decline",
            "cancel",
            "status",
          ].includes(a) ||
          args.some((v) => v.startsWith("@")) ||
          (c.hasTarget && b !== "heads" && b !== "tails")
        )
          return this.coinDuel(tx, p, c);
        return this.casino(p, c);
      case "gamble":
      case "slot":
      case "roulette":
        return this.casino(p, c);
      case "scratchcard":
        return this.scratchcard(p, c);
      case "poker":
        return this.poker(p, c);
      case "lottery":
        return this.lottery(tx, p, c);
      case "civilscore":
        return panel(
          "💳 *CIVIL SCORE*",
          [
            row(
              "📊",
              "Score",
              `${score(p)}/900 · ${tier(p)?.name ?? "not eligible yet"}`,
            ),
            `      ${bar(score(p), 900)}`,
          ],
          [
            "🏦 *Loan tiers*",
            ...TIERS.map(
              (t, i) =>
                `${medal(i)} *${t.name}* · ${t.score}+ · up to ${money(t.limit)} · ${t.fee}% fee${tier(p)?.name === t.name ? " · ✅ yours" : ""}`,
            ),
          ],
          [
            "_Earn XP by working and gathering. Repaying loans on time raises your score. A loan needs 2× its amount saved in the bank._",
            tips(prefix, "loan <amount>", "loaninfo"),
          ],
        );
      case "loaninfo":
        return p.loan
          ? panel(
              "💳 *ACTIVE LOAN*",
              [
                row("💸", "Owed", money(p.loan.remaining)),
                row("🔒", "Collateral", money(locked(p))),
                row("⏳", "Due in", wait(p.loan.due - now)),
              ],
              "_If it's still unpaid when due, the rest is taken from your collateral._",
              tips(prefix, "loanpay <amount|all>"),
            )
          : panel(
              "💳 *NO ACTIVE LOAN*",
              row("📊", "Civil Score", `${score(p)}/900`),
              tips(prefix, "loan <amount>", "civilscore"),
            );
      case "loan": {
        const t = tier(p);
        if (!a)
          return panel(
            "💳 *LOANS*",
            [
              row(
                "💰",
                "You can borrow",
                money(Math.min(t?.limit ?? 0, Math.floor(p.bank / 2))),
              ),
              row(
                "📊",
                "Civil Score",
                `${score(p)}/900${t ? ` · ${t.name}, ${t.fee}% fee` : " · not eligible yet"}`,
              ),
            ],
            "_A loan needs 2× its amount saved in the bank as collateral and is due after 72h._",
            tips(prefix, "loan <amount>", "civilscore"),
          );
        if (p.loan) fail("Repay your existing loan first.");
        if (!t)
          fail("Civil Score is too low for a loan. Earn XP to recover it.");
        const most = Math.min(t.limit, Math.floor(p.bank / 2));
        if (most < 1000)
          fail(
            `Loans start at 1,000 NCR and need twice that in your bank. You have ${money(p.bank)} saved. Add more with ${prefix}deposit <amount>.`,
          );
        const n = amount(a, most);
        if (n < 1000 || n > t.limit || n * 2 > p.bank)
          fail(
            `Borrow at least 1,000 NCR, up to ${money(most)} with 2× collateral.`,
          );
        cooldown(p, "loan", DAY, now);
        credit(p, n);
        p.loan = {
          principal: n,
          remaining: n + Math.ceil((n * t.fee) / 100),
          due: now + 3 * DAY,
        };
        return panel(
          `💳 *BORROWED · ${money(n)}*`,
          [
            row("🏷️", "Fee", `${t.fee}% one-time`),
            row("💸", "Total due", `${money(p.loan.remaining)} in 72h`),
            row("🔒", "Collateral locked", money(locked(p))),
            row("👛", "Wallet", money(p.wallet)),
          ],
          tips(prefix, "loanpay all", "loaninfo"),
        );
      }
      case "loanpay": {
        if (!p.loan)
          return panel(
            "💳 *NO ACTIVE LOAN*",
            "_Nothing to repay. If a loan was due, check transactions for the automatic repayment._",
            tips(prefix, "transactions"),
          );
        const n = amount(a ?? "all", Math.min(p.wallet, p.loan.remaining));
        if (n > p.loan.remaining)
          fail(`Debt remaining: ${money(p.loan.remaining)}.`);
        debit(p, n);
        p.loan.remaining -= n;
        if (!p.loan.remaining) {
          p.loan = null;
          addStat(p, "repaid");
        }
        return panel(
          `💳 *REPAID · ${money(n)}*`,
          p.loan
            ? row("💸", "Still owed", money(p.loan.remaining))
            : "🎉 *Loan cleared!* Your collateral is unlocked and your Civil Score went up.",
          row("👛", "Wallet", money(p.wallet)),
        );
      }
      case "robmode":
        if (!a)
          return panel(
            "🥷 *ROBBERY MODE*",
            row("⚔️", "Status", p.robbery ? "on" : "off"),
            "_Both players must turn it on. Only wallet NCR is at risk, never bank savings._",
            tips(prefix, p.robbery ? "robmode off" : "robmode on"),
          );
        if (!["on", "off"].includes(a)) fail("Choose robmode on or off.");
        p.robbery = a === "on";
        return panel(
          `🥷 *ROBBERY MODE ${p.robbery ? "ON" : "OFF"}*`,
          p.robbery
            ? "_Other players with robbery on can now try to steal from your wallet, and you from theirs. Keep savings in the bank._"
            : "_Nobody can rob you, and you can't rob others._",
        );
      case "rob": {
        if (!c.isGroup) fail("Robbery is a group-only game.");
        const to = await this.target(tx, c),
          victim = to.p;
        c.counterparty = victim.name || victim.tag;
        if (!p.robbery || !victim.robbery)
          fail("Both players must enable robmode on first.");
        if (
          p.shieldUntil > now ||
          victim.shieldUntil > now ||
          (victim.robProtectedUntil ?? 0) > now
        )
          fail("An active shield or victim protection blocks this attempt.");
        if (p.wallet < 500 || victim.wallet < 500)
          fail("Both players need at least 500 NCR in their wallets.");
        cooldown(p, "rob", 1_800_000, now);
        const wallet = victim.wallet,
          bank = victim.bank;
        const success = this.roll(100) < 35;
        const n = Math.min(
          success ? victim.wallet : p.wallet,
          1000,
          Math.max(100, Math.floor((success ? victim.wallet : p.wallet) / 10)),
        );
        if (success) {
          debit(victim, n);
          credit(p, n);
        } else {
          debit(p, n);
          credit(victim, n);
        }
        victim.robProtectedUntil = now + 1_800_000;
        entry(
          victim,
          success ? "robbed" : "robbery-compensation",
          now,
          wallet,
          bank,
          p.name || p.tag,
        );
        this.validate(victim);
        tx.set(to.key, victim);
        return success
          ? panel(
              `🥷 *ROBBERY SUCCESS · +${money(n)}*`,
              [
                row("🎯", "Target", mention(c, to.actor)),
                row("👛", "Wallet", money(p.wallet)),
              ],
              `_${tag(to.actor)} is protected from robbery for 30 minutes._`,
            )
          : panel(
              `🚨 *CAUGHT! · −${money(n)}*`,
              [
                row("🎯", "Paid to", mention(c, to.actor)),
                row("👛", "Wallet", money(p.wallet)),
              ],
              "_Only wallet NCR changed hands. Bank savings are safe._",
            );
      }
      case "transactions": {
        const pages = Math.max(1, Math.ceil(p.ledger.length / 8)),
          page = Number(a ?? 1);
        if (!Number.isSafeInteger(page) || page < 1 || page > pages)
          fail(`Choose a transaction page from 1 to ${pages}.`);
        const when = (at) =>
          new Date(at).toLocaleString("en-GB", {
            day: "numeric",
            month: "short",
            hour: "2-digit",
            minute: "2-digit",
            timeZone: "UTC",
          });
        const change = (label, n) => n && `${label} ${signed(n)}`;
        return panel(
          `📒 *TRANSACTIONS*${pages > 1 ? ` · page ${page}/${pages}` : ""}`,
          p.ledger.length
            ? p.ledger
                .slice()
                .reverse()
                .slice((page - 1) * 8, page * 8)
                .map((e) => {
                  const total = e.wallet + e.bank + (e.pending ?? 0);
                  return `${total > 0 ? "🟢" : total < 0 ? "🔴" : "🔁"} *${e.kind}* · ${
                    [
                      change("wallet", e.wallet),
                      change("bank", e.bank),
                      change("pending", e.pending),
                    ]
                      .filter(Boolean)
                      .join(" · ") || "no change"
                  }${e.other ? ` · ${/^[0-9a-f]{8}$/.test(e.other) ? `player ${e.other}` : e.other}` : ""}\n      _${when(e.at)} UTC_`;
                })
                .join("\n")
            : "_No balance changes yet._",
          [
            pages > 1 &&
              tips(prefix, `transactions ${page < pages ? page + 1 : 1}`),
            "_Economy NCR only. Pokémon transactions are separate._",
          ],
        );
      }
      case "setname": {
        const next = cleanName(args.join(" "));
        if (!next || args.join(" ").length > 32)
          fail(`Use ${prefix}setname <display name up to 32 characters>.`);
        p.name = next;
        return `Display name set to *${p.name}*.`;
      }
      case "weeklychallenge": {
        const quest = p.weeklyChallenge;
        const progress = Math.min(
          quest.target,
          (p.stats[quest.stat] ?? 0) - quest.from,
        );
        if (a === "claim") {
          if (quest.claimed || progress < quest.target)
            fail("This weekly challenge reward is unavailable.");
          this.reward(p, 500);
          quest.claimed = true;
        }
        return panel(
          "🎯 *WEEKLY CHALLENGE*",
          [
            `❓ *${quest.label}*`,
            `      ${bar(progress, quest.target, 8, false)} ${progress}/${quest.target}`,
          ],
          [
            row(
              "🪙",
              "Reward",
              `${money(500)}${quest.claimed ? " · ✅ claimed" : ""}`,
            ),
            row(
              "⏳",
              "New challenge in",
              duration((quest.week + 1) * 7 * DAY - now),
            ),
          ],
          !quest.claimed &&
            (progress < quest.target
              ? "_Finish it, then claim the reward here._"
              : tips(prefix, "weeklychallenge claim")),
        );
      }
      case "resetbio":
      case "resetusername":
      case "resetprofile": {
        const field =
          command === "resetbio"
            ? "bio"
            : command === "resetusername"
              ? "name"
              : a?.toLowerCase();
        if (!["all", "bio", "name", "icon", "status"].includes(field))
          fail(
            `Use ${prefix}resetprofile bio|name|icon|status to reset one field, or ${prefix}resetprofile all confirm to reset your whole profile.`,
          );
        if (field === "all" && args[1]?.toLowerCase() !== "confirm")
          fail(
            `This resets your display name, bio, icon, status and visibility. Send ${prefix}resetprofile all confirm to continue.`,
          );
        if (field === "all" || field === "name")
          p.name = cleanName(c.senderName);
        if (field === "all" || field === "bio") delete p.bio;
        if (field === "all" || field === "icon")
          tx.set("profile-icon:" + p.tag, null);
        if (field === "all" || field === "status") delete p.profileStatus;
        if (field === "all") delete p.profilePrivate;
        return {
          all: "Profile reset.",
          bio: "Profile bio cleared.",
          name: "Display name restored from WhatsApp.",
          icon: "Profile icon removed.",
          status: "Profile status cleared.",
        }[field];
      }
      case "setbio":
      case "seticon":
      case "setprofile": {
        if (command === "seticon" || a === "--photo") {
          if (
            !Buffer.isBuffer(c.cardUpload) ||
            !c.cardUpload.length ||
            c.cardUpload.length > 96_000
          )
            fail("Choose a supported profile image.");
          tx.set("profile-icon:" + p.tag, {
            jpeg: c.cardUpload.toString("base64"),
          });
          return "Profile icon saved. Use " + prefix + "profile to see it.";
        }
        const value = args
          .slice(command === "setbio" ? 0 : 1)
          .join(" ")
          .replace(/[\p{Cc}\p{Bidi_Control}*_~`@]/gu, "")
          .trim();
        if (a === "--view" && ["public", "private"].includes(value)) {
          p.profilePrivate = value === "private";
          return `Profile visibility is ${value}.`;
        }
        const field = { "--bio": "bio", "--status": "profileStatus" }[
          command === "setbio" ? "--bio" : a
        ];
        if (typeof field !== "string" || !value || value.length > 160)
          fail(
            command === "setbio"
              ? `Use ${prefix}setbio <text up to 160 characters>. To clear your bio, use ${prefix}resetbio.`
              : `Use ${prefix}setprofile --bio <text>, --status <text>, or --view public|private. To clear a field, use ${prefix}resetprofile.`,
          );
        p[field] = value;
        return "Profile updated.";
      }
      case "exp":
      case "profile": {
        if (c.hasTarget) {
          const target = await c.target?.();
          if (!validActor(target))
            fail("Mention a player or reply to their message.");
          const other =
            target === c.actor ? p : await tx.get(accountKey(target));
          if (!other || (target !== c.actor && other.profilePrivate))
            fail("This player has no public profile.");
          if (command === "exp")
            return levelText(nameOrTag(c, other, target), other.xp);
          const icon = await tx.get("profile-icon:" + other.tag);
          if (icon?.jpeg) c.cardArt = Buffer.from(icon.jpeg, "base64");
          return panel(
            [
              "💠 *PLAYER PROFILE*",
              `*${nameOrTag(c, other, target)}* · _ID ${other.tag}_`,
              other.profileStatus && `💬 _${other.profileStatus}_`,
            ],
            [
              row("⭐", "Level", `${level(other.xp)} · ${other.xp} XP`),
              `      ${bar(other.xp % 100, 100)} to level ${level(other.xp) + 1}`,
            ],
            other.bio && `📝 ${other.bio}`,
          );
        }
        if (command === "exp")
          return panel(
            levelText(nameOrTag(c, p, c.actor), p.xp),
            "_Work, fish, mine, hunt and play to earn XP._",
          );
        const icon = await tx.get("profile-icon:" + p.tag);
        if (icon?.jpeg) c.cardArt = Buffer.from(icon.jpeg, "base64");
        return panel(
          [
            "💠 *PLAYER PROFILE*",
            `*${nameOrTag(c, p, c.actor)}* · _ID ${p.tag}_`,
            p.profileStatus && `💬 _${p.profileStatus}_`,
          ],
          [
            row("⭐", "Level", `${level(p.xp)} · ${p.xp} XP`),
            `      ${bar(p.xp % 100, 100)} to level ${level(p.xp) + 1}`,
            row("💎", "Net worth", money(netWorth(p))),
            row(
              "💳",
              "Civil Score",
              `${score(p)}/900${tier(p) ? ` · ${tier(p).name}` : ""}`,
            ),
            row(
              "🔥",
              "Daily streak",
              `${p.streak} · best ${p.stats.bestStreak ?? 0}`,
            ),
            row(
              "🏅",
              "Achievements",
              `${p.achievements.length}/${ACHIEVEMENTS.length}`,
            ),
          ],
          [
            "📊 *Activity*",
            `💼 Shifts *${p.stats.shifts ?? 0}* · 🎣 Fish *${p.stats.fishCaught ?? 0}* · 🎫 Lottery wins *${p.stats.lotteryWins ?? 0}*`,
            `⚔️ Robbery ${p.robbery ? "on" : "off"} · 👁️ ${p.profilePrivate ? "Private" : "Public"} profile`,
          ],
          p.bio && `📝 ${p.bio}`,
          tips(prefix, "setbio <text>", "achievements", "wallet"),
        );
      }
      case "achievements": {
        let reward = 0;
        if (a === "claim")
          for (const x of ACHIEVEMENTS)
            if (
              (p.stats[x.stat] ?? 0) >= x.target &&
              !p.achievements.includes(x.id)
            ) {
              p.achievements.push(x.id);
              reward += x.reward;
            }
        if (reward) credit(p, reward);
        const readyCount = ACHIEVEMENTS.filter(
          (x) =>
            !p.achievements.includes(x.id) &&
            (p.stats[x.stat] ?? 0) >= x.target,
        ).length;
        return panel(
          `🏅 *ACHIEVEMENTS* · ${p.achievements.length}/${ACHIEVEMENTS.length}`,
          reward &&
            `🎉 *Claimed ${money(reward)}!* · wallet ${money(p.wallet)}`,
          ACHIEVEMENTS.map((x) => {
            const have = Math.min(p.stats[x.stat] ?? 0, x.target);
            if (p.achievements.includes(x.id))
              return `✅ *${x.name}* · ${money(x.reward)}`;
            if (have >= x.target)
              return `🎁 *${x.name}* · ${money(x.reward)} · ready to claim`;
            return `⬜ *${x.name}* · ${money(x.reward)}\n      ${bar(have, x.target, 8, false)} ${have}/${x.target}`;
          }),
          readyCount
            ? tips(prefix, "achievements claim")
            : "_Keep playing to unlock more rewards._",
        );
      }
      case "leaderboard":
      case "casinotop":
        if (command === "casinotop" && a === "--ranks")
          return (
            "🎰 *Weekly casino rankings*\nUse casinotop --season for overall net profit or casinotop --led <game> for one game.\nGames: " +
            CASINO.join(", ") +
            "\nTop 3 podium · top 10 leaderboard · resets Monday 00:00 UTC."
          );
        if (command === "casinotop" && ["--season", "--led"].includes(a)) {
          if (a === "--led" && !CASINO.includes(b))
            fail("Choose a casino game: " + CASINO.join(", ") + ".");
          return this.board(tx, c, "casino-season", a === "--led" ? b : null);
        }
        return this.board(tx, c, command);
      case "streaktop":
      case "achtop":
      case "quiztop":
      case "scouttop":
        return this.board(tx, c, command);
      default:
        fail(`Unknown economy command. Use ${prefix}economy.`);
    }
  }
  coinDuelText(round, prefix, now) {
    if (!round)
      return panel(
        "🪙 *COINFLIP DUEL*",
        "_No challenge here yet. Both players stake the same amount (10–10,000 NCR) and the winner takes both. No fee._",
        tips(prefix, "coinflip challenge <bet> @player"),
      );
    const players = round.players
      .map((id) => `@${id.split("@")[0]}`)
      .join(" vs ");
    const pending = round.status === "pending";
    return panel(
      [
        pending
          ? "🪙 *COINFLIP DUEL*"
          : round.winner
            ? "🪙 *DUEL RESULT*"
            : "🪙 *DUEL CLOSED*",
        `⚔️ ${players}`,
      ],
      row(
        "💵",
        "Stake",
        `${money(round.stake)} each · winner takes ${money(round.stake * 2)}`,
      ),
      pending
        ? [
            `⏳ _Waiting for the invited player · expires in ${wait(round.expires - now)}_`,
            "_The challenger's stake is held safely and refunded if the duel is cancelled or expires._",
            tips(prefix, "coinflip accept", "coinflip cancel"),
          ]
        : round.winner
          ? [
              `🏆 *Winner:* @${round.winner.split("@")[0]}`,
              "_Paid once. Any overflow beyond the wallet limit is kept in claimrewards._",
            ]
          : `_${round.result} The held stake was refunded._`,
    );
  }
  async refundCoinDuel(tx, round, now, actor) {
    const challenger = await this.account(tx, round.players[0], now);
    this.settle(challenger, now);
    const before = challenger.wallet,
      pending = challenger.pendingRewards;
    this.reward(challenger, round.stake);
    if (actor !== round.players[0])
      entry(
        challenger,
        "coinflip-refund",
        now,
        before,
        challenger.bank,
        undefined,
        pending,
      );
    this.validate(challenger);
    tx.set(accountKey(round.players[0]), challenger);
    round.status = "finished";
    round.winner = null;
  }
  async expireCoinDuel(tx, key, now) {
    const round = await tx.get(key);
    if (round?.status === "pending" && round.expires <= now) {
      await this.refundCoinDuel(tx, round, now);
      round.result = "Challenge expired.";
      tx.set(key, round);
    }
    return round;
  }
  async recoverCoinDuels(deliver) {
    const keys = await this.db.transaction(
      async (tx) => (await tx.get("coin-duel:active")) ?? [],
    );
    for (const key of keys) {
      const round = await this.db.transaction((tx) =>
        this.expireCoinDuel(tx, key, this.now()),
      );
      if (
        !round ||
        round.status !== "finished" ||
        round.announced ||
        !deliver ||
        !(await deliver(
          round,
          this.coinDuelText(round, this.prefix, this.now()),
        ))
      )
        continue;
      await this.db.transaction(async (tx) => {
        const current = await tx.get(key);
        if (current?.id !== round.id || current.status !== "finished") return;
        current.announced = true;
        tx.set(key, current);
        tx.set(
          "coin-duel:active",
          ((await tx.get("coin-duel:active")) ?? []).filter((v) => v !== key),
        );
      });
    }
  }
  async coinDuel(tx, p, c) {
    if (!c.isGroup || !/^\d+@g\.us$/.test(c.chat ?? ""))
      fail(
        "Player-to-player coinflip wagers are group-only. House coinflip works in private chats too.",
      );
    const key = `coin-duel:${lotteryKey(c.chat)}`;
    let round = await tx.get(key);
    const action = c.args[0]?.replace(/^--/, "");
    const create =
      action === "challenge" ||
      c.args.some((v) => v.startsWith("@")) ||
      (c.hasTarget &&
        !["accept", "decline", "cancel", "status"].includes(action));
    if (create) {
      if (round && (!round.announced || round.status === "pending"))
        fail(
          "A coinflip challenge is pending or awaiting its saved refund announcement. Use coinflip status.",
        );
      const values = c.args.filter(
        (v) => v !== "challenge" && !v.startsWith("@"),
      );
      if (values.length !== 1)
        fail(
          "Use coinflip challenge <bet> @player, or coinflip @player <bet>.",
        );
      const stake = amount(values[0], p.wallet);
      if (stake < 10 || stake > MAX_BET)
        fail("Each stake must be 10–10,000 NCR.");
      const opponent = await c.target?.();
      if (!validActor(opponent) || opponent === c.actor)
        fail("Choose another current group member.");
      const keys = (await tx.get("coin-duel:active")) ?? [];
      if (keys.length >= 64)
        fail(
          "Too many pending coinflip challenges on this bot. Wait for a challenge to expire.",
        );
      cooldown(p, "casino", ACTION_DELAY, c.now);
      debit(p, stake);
      round = {
        id: randomUUID().replaceAll("-", "").slice(0, 16),
        chat: c.chat,
        players: [c.actor, opponent],
        stake,
        expires: c.now + 120_000,
        status: "pending",
        announced: false,
        winner: null,
      };
      tx.set("coin-duel:active", [...keys.filter((v) => v !== key), key]);
    } else if (action !== "status") {
      if (!round || round.status !== "pending")
        fail("No pending coinflip challenge. Use coinflip status.");
      if (c.guard && (c.guard[0] !== "cf" || c.guard[1] !== round.id))
        fail(
          "This coinflip button belongs to an older challenge. Use coinflip status.",
        );
      if (!round.players.includes(c.actor))
        fail("Only the invited players can accept or cancel this wager.");
      if (action === "accept") {
        if (c.actor !== round.players[1])
          fail("Only the invited opponent can accept this wager.");
        cooldown(p, "casino", ACTION_DELAY, c.now);
        debit(p, round.stake);
        const challenger = await this.account(tx, round.players[0], c.now);
        this.settle(challenger, c.now);
        const before = challenger.wallet,
          pending = challenger.pendingRewards;
        const winner = this.roll(2);
        this.reward(winner === 0 ? challenger : p, round.stake * 2);
        this.recordCasino(
          challenger,
          "coinflip-pvp",
          round.stake,
          winner === 0 ? round.stake * 2 : 0,
        );
        this.recordCasino(
          p,
          "coinflip-pvp",
          round.stake,
          winner === 1 ? round.stake * 2 : 0,
        );
        entry(
          challenger,
          "coinflip-pvp-settled",
          c.now,
          before,
          challenger.bank,
          p.name || p.tag,
          pending,
        );
        this.validate(challenger);
        tx.set(accountKey(round.players[0]), challenger);
        round.winner = round.players[winner];
        round.status = "finished";
      } else if (["cancel", "decline"].includes(action)) {
        await this.refundCoinDuel(tx, round, c.now, c.actor);
        round.result = "Challenge cancelled.";
      } else fail("Use coinflip accept, decline, cancel, or status.");
      round.announced = true;
      tx.set(
        "coin-duel:active",
        ((await tx.get("coin-duel:active")) ?? []).filter((v) => v !== key),
      );
    }
    if (round) tx.set(key, round);
    c.coinDuel = round ?? { status: "finished" };
    c.mentions = round?.players ?? [];
    return this.coinDuelText(round, c.prefix ?? "-", c.now);
  }
  async settleLottery(tx, key, now) {
    const round = await tx.get(key);
    if (!round || round.settled || now < round.closes) return round;
    round.ticket = drawTicket(round);
    if (round.ticket !== null) {
      let end = 0;
      const winner = round.entries.find(
        (e) => (end += e.tickets) > round.ticket,
      );
      const p = await this.account(tx, winner.actor, now);
      this.settle(p, now);
      const before = p.wallet,
        pending = p.pendingRewards;
      this.reward(p, round.pot);
      addStat(p, "lotteryWins");
      addStat(p, "lotteryPayout", round.pot);
      entry(p, "lottery-prize", now, before, p.bank, undefined, pending);
      this.validate(p);
      tx.set(accountKey(winner.actor), p);
      round.winner = winner.actor;
    }
    round.settled = true;
    tx.set(key, round);
    tx.set(lotteryResultKey(round.chat), round);
    return round;
  }
  async recoverLotteries(deliver) {
    const keys = await this.db.transaction(
      async (tx) => (await tx.get("lottery:active")) ?? [],
    );
    for (const key of keys) {
      const round = await this.db.transaction((tx) =>
        this.settleLottery(tx, key, this.now()),
      );
      if (!round?.settled || round.announced || !deliver) continue;
      if (
        !(await deliver(
          round,
          lotteryText(round, "", this.prefix ?? "-", this.now()),
        ))
      )
        continue;
      await this.db.transaction(async (tx) => {
        const current = await tx.get(key);
        if (current?.id !== round.id || !current.settled) return;
        current.announced = true;
        tx.set(key, current);
        tx.set(
          "lottery:active",
          ((await tx.get("lottery:active")) ?? []).filter((v) => v !== key),
        );
      });
    }
  }
  async lottery(tx, p, c) {
    if (!c.isGroup || !/^\d+@g\.us$/.test(c.chat ?? ""))
      fail("Lottery rounds are played in WhatsApp groups.");
    const key = lotteryKey(c.chat),
      action = c.args[0] ?? "status",
      prefix = c.prefix ?? "-";
    let round = await tx.get(key);
    if (round) validateLottery(round);
    if (
      ["result", "proof", "tickets"].includes(action) &&
      (action === "result" || c.args.includes("last"))
    )
      round = await tx.get(lotteryResultKey(c.chat));
    if (action === "start") {
      if (round && !round.announced) {
        c.lotteryRound = round;
        return (
          lotteryText(round, c.actor, prefix, c.now) +
          (round.settled
            ? "\n\n_I'm still announcing this result. The next round can start right after._"
            : "")
        );
      }
      const keys = (await tx.get("lottery:active")) ?? [];
      if (keys.length >= LOTTERY.active)
        fail(
          "The account's active lottery limit is reached. Wait for a draw to finish.",
        );
      round = createLottery(c.chat, c.now);
      tx.set(key, round);
      tx.set("lottery:active", [...keys.filter((v) => v !== key), key]);
    } else if (action === "buy") {
      if (!round || round.settled || round.closes <= c.now)
        fail(
          `There's no open lottery, so you weren't charged. Start one with ${prefix}lottery start.`,
        );
      if (c.guard && (c.guard[0] !== "l" || c.guard[1] !== round.id))
        fail(
          `This button is from an older round, so you weren't charged. See ${prefix}lottery status.`,
        );
      if (!/^(?:[1-9]|10)$/.test(c.args[1] ?? "") || c.args.length !== 2)
        fail("Buy a whole number of tickets from 1 to 10.");
      const quantity = Number(c.args[1]);
      let own = round.entries.find((e) => e.actor === c.actor);
      if ((own?.tickets ?? 0) + quantity > LOTTERY.perPlayer)
        fail("Each player can hold at most 10 tickets in one round.");
      if (!own && round.entries.length >= LOTTERY.players)
        fail("This round has reached its 64-player limit.");
      debit(p, quantity * LOTTERY.price);
      if (!own) {
        own = { actor: c.actor, tag: accountKey(c.actor).slice(2), tickets: 0 };
        round.entries.push(own);
      }
      own.tickets += quantity;
      round.pot += quantity * LOTTERY.price;
      addStat(p, "lotterySpent", quantity * LOTTERY.price);
      tx.set(key, round);
    } else if (action === "proof") {
      if (!round)
        return `No lottery has finished here yet. Start one with ${prefix}lottery start.`;
      c.lotteryRound = round;
      return c.args.includes("full")
        ? proofDetails(round)
        : proofText(round, prefix, botNameOf(this.config));
    } else if (action === "tickets") {
      if (!round)
        return `No lottery has run here yet. Start one with ${prefix}lottery start.`;
      const last = c.args.includes("last"),
        full = c.args.includes("full");
      const pages = Math.max(1, Math.ceil(round.entries.length / 8));
      const value =
        c.args.slice(1).find((arg) => !["last", "full"].includes(arg)) ?? "1";
      const page = /^\d{1,2}$/.test(value) ? Number(value) : 0;
      if (page < 1 || page > pages)
        fail(`Choose a ticket page from 1 to ${pages}.`);
      c.lotteryRound = round;
      c.lotteryPage = [page, pages, last, full];
      const from = (page - 1) * 8;
      if (full)
        return `📒 *Lottery tickets · full data · ${page}/${pages}*\nRound: ${round.id}\nOrdered entry manifest: [full player hash, ticket count].\n${JSON.stringify(round.entries.slice(from, from + 8).map((e) => [e.tag, e.tickets]))}\nYour player hash: ${accountKey(c.actor).slice(2)}`;
      const sold = round.entries.reduce((n, e) => n + e.tickets, 0);
      const lines = [];
      for (const [entry, start, end] of ticketRanges(round).slice(
        from,
        from + 8,
      )) {
        const player =
          entry.actor === c.actor ? p : await tx.get(accountKey(entry.actor));
        const mark = round.winner === entry.actor ? " 🏆" : "";
        lines.push(
          `▸ ${ranked(c, { ...player, key: accountKey(entry.actor) })} · ${ticketCount(entry.tickets)} (#${start}${end > start ? `–${end}` : ""})${mark}`,
        );
      }
      return panel(
        `🎟️ *LOTTERY TICKETS${pages > 1 ? ` · ${page}/${pages}` : ""}*`,
        lines.length ? lines : "_No tickets bought yet._",
        lines.length > 0 &&
          row(
            "👥",
            "Total",
            `${round.entries.length} players · ${ticketCount(sold)}`.replace(
              /^1 players/,
              "1 player",
            ),
          ),
        tips(prefix, round.settled ? "lottery proof" : "lottery buy <1–10>"),
      );
    } else if (!["status", "result", "help"].includes(action))
      fail(
        `Use ${prefix}lottery start, buy <1–10>, status, tickets [page], result, or proof.`,
      );
    c.lotteryRound = round;
    c.mentions = round?.winner ? [round.winner] : [];
    return `${action === "buy" ? `✅ Bought ${ticketCount(Number(c.args[1]))} for ${money(Number(c.args[1]) * LOTTERY.price)}.\n\n` : ""}${lotteryText(round, c.actor, prefix, c.now)}`;
  }
  scratchcard(p, c) {
    const rules = panel(
      "🎟️ *SCRATCHCARD*",
      [row("🏷️", "Price", "500 NCR"), row("👛", "Wallet", money(p.wallet))],
      [
        "🎁 *Prizes* · include the card price",
        "60% · nothing",
        "25% · 500 NCR",
        "10% · 1,000 NCR",
        "4% · 2,500 NCR",
        "1% · 10,000 NCR 🌟",
      ],
      [
        tips(c.prefix ?? "-", "scratchcard buy"),
        "_15s scratchcard cooldown plus the shared casino cooldown._",
      ],
    );
    if (!c.args.length || c.args[0] === "rules") return rules;
    if (c.args.length !== 1 || c.args[0] !== "buy")
      fail("Use scratchcard buy; the fixed price is 500 NCR.");
    if (p.wallet - 500 + 10000 > MAX_BALANCE)
      fail("Leave room for the maximum payout before buying a scratchcard.");
    cooldown(p, "casino", ACTION_DELAY, c.now);
    cooldown(p, "scratchcard", 15_000, c.now);
    debit(p, 500);
    const roll = this.roll(100),
      payout =
        roll < 60
          ? 0
          : roll < 85
            ? 500
            : roll < 95
              ? 1000
              : roll < 99
                ? 2500
                : 10000;
    credit(p, payout);
    this.recordCasino(p, "scratchcard", 500, payout);
    const net = payout - 500;
    return panel(
      "🎟️ *SCRATCHCARD*",
      [
        payout ? "┃ ⭐ ┃ ⭐ ┃ ⭐ ┃" : "┃ ⭐ ┃ 🍒 ┃ 🔔 ┃",
        net > 0
          ? `✅ *You won ${signed(net)}*`
          : net === 0
            ? "➖ *Break even · card price back*"
            : "❌ *No prize this time*",
      ],
      [
        row("💵", "Cost", `500 NCR · prize ${money(payout)}`),
        row("👛", "Wallet", money(p.wallet)),
      ],
      tips(c.prefix ?? "-", "scratchcard buy", "scratchcard rules"),
    );
  }
  finishPoker(p, now, log = true) {
    const hand = p.poker;
    if (!hand || hand.status !== "active") return;
    const result = compareHands(hand.player, hand.house);
    hand.payout =
      result > 0
        ? Math.floor((hand.stake * 190) / 100)
        : result === 0
          ? hand.stake
          : 0;
    const wallet = p.wallet,
      pending = p.pendingRewards;
    this.reward(p, hand.payout);
    this.recordCasino(p, "poker", hand.stake, hand.payout);
    hand.status = "finished";
    hand.step = 5;
    if (log) entry(p, "poker-payout", now, wallet, p.bank, undefined, pending);
  }
  poker(p, c) {
    // Buttons also name their hand and card, so an old one can't reveal twice.
    const [action, id = p.poker?.id, step = String(p.poker?.step)] = c.args;
    const prefix = c.prefix ?? "-";
    const rules = panel(
      [
        "🃏 *POKER · YOU VS THE HOUSE*",
        "_Five cards each from one shuffled deck._",
      ],
      [
        row("✅", "Win", "1.9× your stake"),
        row("➖", "Tie", "stake returned"),
        row("❌", "Loss", "nothing back"),
      ],
      "_Reveal one card at a time or all at once, for free. Suits don't break ties, and aces can be low (A-2-3-4-5). An unfinished hand settles after 10 minutes._",
      tips(prefix, "poker <10–10,000>", "poker"),
    );
    if (action === "rules") return rules;
    if (["reveal", "finish"].includes(action)) {
      const hand = p.poker;
      if (
        !hand ||
        hand.status !== "active" ||
        hand.id !== id ||
        hand.chat !== c.chat ||
        String(hand.step) !== step
      )
        fail(
          "These poker controls are out of date or belong to another hand. Use poker for your own current hand.",
        );
      hand.step = action === "finish" ? 5 : hand.step + 1;
      if (hand.step === 5) this.finishPoker(p, c.now, false);
    } else if (action) {
      if (p.poker?.status === "active")
        fail("Finish your current poker hand first. Use poker to resume it.");
      if (c.args.length !== 1)
        fail("Use poker <bet>, or the current reveal controls.");
      const stake = amount(action, p.wallet);
      if (stake < 10 || stake > MAX_BET)
        fail("Bets must be whole amounts from 10 to 10,000 NCR.");
      if (p.wallet - stake + Math.floor((stake * 190) / 100) > MAX_BALANCE)
        fail("Leave room for the maximum poker payout before betting.");
      cooldown(p, "casino", ACTION_DELAY, c.now);
      debit(p, stake);
      const [player, house] = dealPoker((n) => this.roll(n));
      p.poker = {
        id: randomUUID(),
        chat: c.chat,
        stake,
        player,
        house,
        step: 0,
        status: "active",
        expires: c.now + 600_000,
      };
    }
    const hand = p.poker;
    if (!hand) return rules;
    if (hand.status === "active" && hand.chat !== c.chat)
      fail(
        "Resume your saved poker hand in its original chat. It will settle on your next successful account action after its deadline.",
      );
    const visible = (cards) =>
      cards.map((card, i) => (i < hand.step ? cardText(card) : "🂠")).join("  ");
    const done = hand.status === "finished";
    return panel(
      [
        `${GAME_ICONS.poker} *POKER* · card ${hand.step}/5`,
        `      ${bar(hand.step, 5, 5, false)}`,
      ],
      [
        `🧑 *You:*   ${visible(hand.player)}${done ? ` · _${evaluateHand(hand.player).name}_` : ""}`,
        `🏠 *House:* ${visible(hand.house)}${done ? ` · _${evaluateHand(hand.house).name}_` : ""}`,
      ],
      done
        ? [
            hand.payout > hand.stake
              ? `✅ *You won ${signed(hand.payout - hand.stake)}*`
              : hand.payout === hand.stake
                ? "➖ *Tie · stake returned*"
                : `❌ *House wins · you lost ${money(hand.stake)}*`,
            row(
              "💵",
              "Stake",
              `${money(hand.stake)} · payout ${money(hand.payout)}`,
            ),
            row("👛", "Wallet", money(p.wallet)),
          ]
        : [
            row("💵", "Stake", money(hand.stake)),
            "_Your stake is already paid and reveals are free. The result is saved, so it can't be rerolled._",
            tips(prefix, "poker reveal", "poker finish"),
          ],
    );
  }
  box(p, now) {
    if (
      p.wallet - (p.inventory.mysterybox ? 0 : ITEMS.mysterybox.price) + 10000 >
      MAX_BALANCE
    )
      fail("Leave room for the maximum box reward before opening one.");
    cooldown(p, "mysterybox", ACTION_DELAY, now);
    if (p.inventory.mysterybox) item(p, "mysterybox", -1);
    else debit(p, ITEMS.mysterybox.price);
    const r = this.roll(100),
      reward =
        r < 55
          ? 200 + this.roll(401)
          : r < 90
            ? 800 + this.roll(401)
            : r < 99
              ? 1500 + this.roll(1501)
              : 10000;
    credit(p, reward);
    return panel(
      "🎁 *MYSTERY BOX*",
      [
        `${reward >= 10_000 ? "🌟 *JACKPOT!*" : reward >= 1500 ? "✨ *Big prize!*" : "📦 *Opened*"} · +${money(reward)}`,
        row("👛", "Wallet", money(p.wallet)),
      ],
      "_A box costs 1,000 NCR, or uses one you already own. Prizes are random._",
    );
  }
  casino(p, c) {
    const [a, b] = c.args,
      prefix = c.prefix ?? "-";
    if (!a)
      return panel(
        `${GAME_ICONS[c.command] ?? "🎲"} *${c.command.toUpperCase()}*`,
        `Bet 10–10,000 NCR: \`${prefix}${c.command} <bet>${c.command === "slot" ? "" : c.command === "coinflip" ? " <heads|tails>" : c.command === "gamble" ? " <left|right>" : " <red|black|even|odd|0–36>"}\``,
        [
          row("👛", "Wallet", money(p.wallet)),
          tips(prefix, "economy odds", "casinostats"),
        ],
      );
    const n = amount(a, p.wallet);
    if (n < 10 || n > MAX_BET)
      fail("Bets must be whole amounts from 10 to 10,000 NCR.");
    const kind = c.command;
    if (kind === "coinflip" && !["heads", "tails"].includes(b))
      fail("Choose heads or tails.");
    if (kind === "gamble" && !["left", "right"].includes(b))
      fail("Choose left or right.");
    if (
      kind === "roulette" &&
      !["red", "black", "even", "odd"].includes(b) &&
      !/^(?:[0-9]|[12][0-9]|3[0-6])$/.test(b ?? "")
    )
      fail("Choose red, black, even, odd, or a number 0–36.");
    const maximum =
      kind === "slot"
        ? n * 12
        : kind === "coinflip"
          ? Math.floor((n * 190) / 100)
          : kind === "roulette" && /^\d+$/.test(b)
            ? n * 36
            : n * 2;
    if (p.wallet - n + maximum > MAX_BALANCE)
      fail("Leave room for the maximum payout before betting.");
    cooldown(p, "casino", ACTION_DELAY, c.now);
    debit(p, n);
    let payout = 0,
      result;
    if (kind === "coinflip") {
      result = this.roll(2) ? "tails" : "heads";
      if (b === result) payout = Math.floor((n * 190) / 100);
    } else if (kind === "gamble") {
      const r = this.roll(100);
      result = r < 45 ? "left" : r < 90 ? "right" : "house";
      if (b === result) payout = n * 2;
    } else if (kind === "slot") {
      const symbols = ["🍒", "🍋", "🔔", "⭐", "💎"],
        reels = [this.roll(5), this.roll(5), this.roll(5)];
      result = reels.map((r) => symbols[r]).join(" · ");
      const matches = new Set(reels).size;
      payout = matches === 1 ? n * 12 : matches === 2 ? n : 0;
    } else {
      const r = this.roll(37),
        colour = !r ? "green" : RED.has(r) ? "red" : "black";
      result = `${r} (${colour})`;
      if (/^\d+$/.test(b)) payout = Number(b) === r ? n * 36 : 0;
      else if (
        r &&
        (b === colour ||
          (b === "even" && r % 2 === 0) ||
          (b === "odd" && r % 2 === 1))
      )
        payout = n * 2;
    }
    credit(p, payout);
    this.recordCasino(p, kind, n, payout);
    const net = payout - n;
    const shown =
      kind === "slot"
        ? `┃ ${result.split(" · ").join(" ┃ ")} ┃`
        : kind === "roulette"
          ? `${{ red: "🔴", black: "⚫", green: "🟢" }[result.split("(")[1].slice(0, -1)]} *${result}*`
          : `*${result}*`;
    return panel(
      `${GAME_ICONS[kind]} *${kind.toUpperCase()}*`,
      [
        kind === "slot" ? shown : `🎯 You picked *${b}* · landed ${shown}`,
        net > 0
          ? `✅ *You won ${signed(net)}*`
          : net === 0
            ? "➖ *Break even · stake returned*"
            : `❌ *You lost ${money(n)}*`,
      ],
      [
        row("💵", "Stake", `${money(n)} · payout ${money(payout)}`),
        row("👛", "Wallet", money(p.wallet)),
      ],
    );
  }
  work(p, c) {
    // Typed as "work answer 2". Buttons also name their shift and question, so
    // an old one can't answer a new question.
    const typed = c.args.length === 2;
    const [sub, id, step, choice] = typed
        ? [c.args[0], p.work?.id, String(p.work?.step), String(c.args[1] - 1)]
        : c.args,
      { now } = c;
    if (sub === "jobs")
      return panel(
        "💼 *JOBS*",
        JOBS.map(
          (job) =>
            `${{ courier: "🚚", barista: "☕", developer: "💻", mechanic: "🔧" }[job] ?? "💼"} *${job}*`,
        ),
        [
          tips(c.prefix ?? "-", "work <job>"),
          "_A shift has five questions. Correct answers pay NCR; a wrong one ends the shift, but you keep what you earned. Wait 8s between answers._",
        ],
      );
    if (sub === "cancel") {
      p.work = null;
      return "Shift ended. Completed pay is kept; the start cooldown still applies.";
    }
    if (sub === "answer") {
      const job = p.work;
      if (!job && typed)
        fail(`You have no open shift. Start one with ${c.prefix ?? "-"}work.`);
      if (typed && !/^[0-2]$/.test(choice))
        fail(
          `Answer with 1, 2 or 3, for example ${c.prefix ?? "-"}work answer 2.`,
        );
      if (
        !job ||
        job.id !== id ||
        job.chat !== c.chat ||
        String(job.step) !== step ||
        !/^[0-2]$/.test(choice ?? "")
      )
        fail(
          "These work controls are out of date or belong to a different shift. Use work for your own current task.",
        );
      if (now < job.ready)
        fail(`Wait ${wait(job.ready - now)} before your next answer.`);
      if (Number(choice) !== job.tasks[job.step].answer) {
        p.work = null;
        return panel(
          "❌ *WRONG ANSWER · SHIFT OVER*",
          row("💵", "You keep", money(job.earned)),
        );
      }
      const reward = Math.floor(
        ((150 + this.roll(101)) * (p.inventory.laptop ? 125 : 100)) / 100,
      );
      credit(p, reward);
      p.xp = Math.min(MAX_BALANCE, p.xp + 10);
      job.earned += reward;
      job.step++;
      job.ready = now + ACTION_DELAY;
      if (job.step === 5) {
        p.work = null;
        addStat(p, "shifts");
        return panel("✅ *SHIFT COMPLETE*", [
          row("💵", "Earned", `+${money(job.earned)}`),
          "⭐ +50 XP",
          row("👛", "Wallet", money(p.wallet)),
        ]);
      }
    } else if (!p.work) {
      const role = sub ?? JOBS[this.roll(JOBS.length)];
      if (!JOBS.includes(role)) fail(`Choose a job: ${JOBS.join(", ")}.`);
      cooldown(p, "work", 300_000, now);
      const tasks = Array.from({ length: 5 }, () => {
        const x = 2 + this.roll(18),
          y = 2 + this.roll(18),
          multiply = this.roll(2) === 1,
          result = multiply ? x * y : x + y,
          answer = this.roll(3);
        const options = [result - 1, result + 1, result + 2];
        options[answer] = result;
        return {
          prompt:
            role === "developer" && !multiply
              ? `Developer task: convert binary ${(x + y).toString(2)} to decimal.`
              : `${{ courier: "Delivery parcels", barista: "Cafe orders", developer: "Program output", mechanic: "Workshop parts" }[role]}: ${x} ${multiply ? "×" : "+"} ${y} = ?`,
          options,
          answer,
        };
      });
      p.work = {
        id: randomUUID(),
        chat: c.chat,
        role,
        tasks,
        step: 0,
        earned: 0,
        ready: now + ACTION_DELAY,
        expires: now + 600_000,
      };
    }
    const job = p.work;
    if (job.chat !== c.chat)
      fail("Resume this shift in its original chat, or use work cancel.");
    const ready = Math.max(0, job.ready - now);
    return panel(
      [
        `💼 *${job.role.toUpperCase()} SHIFT* · task ${job.step + 1}/5`,
        `      ${bar(job.step, 5, 5, false)}`,
      ],
      [
        `❓ *${job.tasks[job.step].prompt}*`,
        ...job.tasks[job.step].options.map(
          (x, i) => `${["1️⃣", "2️⃣", "3️⃣"][i] ?? `${i + 1}.`} ${x}`,
        ),
      ],
      [
        row("💵", "Earned so far", money(job.earned)),
        ready ? `⏳ You can answer in ${wait(ready)}` : "✅ Answer now",
      ],
      tips(c.prefix ?? "-", "work answer <1–3>"),
      "_A wrong answer ends the shift. Expires after 10 minutes. Only you can answer your own shift._",
    );
  }
  fishing(p, c) {
    // Buttons also name their trip and turn, so an old one can't act twice.
    const [sub, id = p.fishing?.id, turn = String(p.fishing?.turn)] = c.args,
      { now } = c;
    if (sub === "cancel") {
      p.fishing = null;
      return "Fishing trip ended. Used bait is not refunded.";
    }
    if (["pull", "reel", "slack"].includes(sub)) {
      const trip = p.fishing;
      if (
        !trip ||
        trip.id !== id ||
        trip.chat !== c.chat ||
        String(trip.turn) !== turn
      )
        fail(
          "These fishing controls are out of date or belong to a different trip. Use fishing for your own current controls.",
        );
      if (now < trip.ready)
        fail(`Next fishing action in ${wait(trip.ready - now)}.`);
      if (sub === "slack") {
        trip.tension = Math.max(0, trip.tension - 35);
        trip.energy = Math.min(120, trip.energy + 3);
        trip.progress = Math.max(0, trip.progress - 5);
      } else {
        const hard = sub === "reel";
        trip.energy = Math.max(0, trip.energy - (hard ? 25 : 12));
        trip.progress = Math.min(
          100,
          trip.progress + (hard ? 22 : 10) + (p.inventory.rod ? 5 : 0),
        );
        trip.tension = Math.min(100, trip.tension + (hard ? 20 : 7));
        trip.rod = Math.max(
          0,
          trip.rod -
            (hard ? 8 : 1) -
            Math.max(0, Math.ceil((trip.tension - 70) / 5)),
        );
      }
      trip.turn++;
      trip.ready = now + ACTION_DELAY;
      if (!trip.rod || trip.tension >= 100 || trip.turn >= 40) {
        p.fishing = null;
        return panel(
          "💨 *THE FISH GOT AWAY*",
          "_The fish escaped or the line broke, so there's no catch. Try another trip after the cooldown._",
        );
      }
      if (!trip.energy && trip.progress === 100) {
        item(p, trip.catch, trip.quantity);
        p.xp = Math.min(MAX_BALANCE, p.xp + 25);
        addStat(p, "fishCaught");
        p.fishing = null;
        return panel(
          "🎉 *CATCH!*",
          [
            `${ITEM_ICONS[trip.catch] ?? "🐟"} *${ITEMS[trip.catch].name}* ×${trip.quantity}`,
            row("🪙", "Worth", money(ITEMS[trip.catch].sell * trip.quantity)),
          ],
          [
            tips(c.prefix ?? "-", `sell ${trip.catch} all`, "einventory"),
            "_Added to your inventory. You get the NCR when you sell._",
          ],
        );
      }
    } else if (!p.fishing) {
      if (sub)
        fail("Use fishing, fishing cancel, or the current action buttons.");
      cooldown(p, "fishing", 300_000, now);
      const bait = Boolean(p.inventory.bait);
      if (bait) item(p, "bait", -1);
      const r = this.roll(100),
        pool = bait ? ["salmon", "tuna", "pearl"] : ["fish", "salmon", "tuna"];
      p.fishing = {
        id: randomUUID(),
        chat: c.chat,
        catch: pool[r < 60 ? 0 : r < 90 ? 1 : 2],
        quantity: 1 + this.roll(3),
        energy: 75 + this.roll(26),
        progress: 0,
        tension: 30,
        rod: 100,
        turn: 0,
        ready: now + ACTION_DELAY,
        expires: now + 600_000,
      };
    }
    const trip = p.fishing;
    if (trip.chat !== c.chat)
      fail(
        "Resume this fishing trip in its original chat, or use fishing cancel.",
      );
    const ready = Math.max(0, trip.ready - now);
    return panel(
      `🎣 *FISHING* · turn ${trip.turn + 1}`,
      [
        `🐟 *Fish energy* ${bar(trip.energy, 100, 8)}`,
        `📏 *Reeled in*   ${bar(trip.progress, 100, 8)}`,
        `🧵 *Line tension* ${bar(trip.tension, 100, 8)}${trip.tension >= 75 ? " ⚠️" : ""}`,
        `🎣 *Rod health*  ${bar(trip.rod, 100, 8)}${trip.rod <= 25 ? " ⚠️" : ""}`,
      ],
      [
        "_Tire the fish to 0 energy and reel it to 100%. *Pull* is safer, *reel* is faster, *slack* eases tension. The trip ends if the rod breaks, tension hits 100 or you pass 40 turns._",
        ready ? `⏳ Next move in ${wait(ready)}` : "✅ Make your move",
      ],
      tips(c.prefix ?? "-", "fishing pull", "fishing reel", "fishing slack"),
    );
  }
}
