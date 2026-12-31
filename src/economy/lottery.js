import { createHash, randomBytes } from "node:crypto";
import { botPossessive } from "../core/bot-name.js";

export const LOTTERY = {
  price: 100,
  duration: 300_000,
  perPlayer: 10,
  players: 64,
  active: 64,
};
export const digest = (text) => createHash("sha256").update(text).digest("hex");
export const lotteryKey = (chat) => `lottery:${digest(chat)}`;
export const lotteryResultKey = (chat) => `lottery-result:${digest(chat)}`;
export const manifest = (round) =>
  JSON.stringify(round.entries.map((e) => [e.tag, e.tickets]));
export function createLottery(chat, now) {
  const seed = randomBytes(32).toString("hex");
  return {
    id: randomBytes(8).toString("hex"),
    chat,
    seed,
    commitment: digest(seed),
    closes: now + LOTTERY.duration,
    entries: [],
    pot: 0,
    settled: false,
    announced: false,
    winner: null,
    ticket: null,
  };
}
export function drawTicket(round) {
  validateLottery(round);
  const total = round.entries.reduce((n, e) => n + e.tickets, 0);
  if (!total) return null;
  const size = BigInt(total),
    range = 1n << 256n,
    limit = range - (range % size);
  for (let counter = 0; ; counter++) {
    const value = BigInt(
      `0x${digest(`${round.seed}:${round.id}:${manifest(round)}:${counter}`)}`,
    );
    if (value < limit) return Number(value % size);
  }
}
export function validateLottery(round) {
  if (
    !round ||
    !/^[a-f0-9]{16}$/.test(round.id) ||
    !/^\d+@g\.us$/.test(round.chat) ||
    !/^[a-f0-9]{64}$/.test(round.seed) ||
    digest(round.seed) !== round.commitment ||
    !Number.isSafeInteger(round.closes) ||
    typeof round.settled !== "boolean" ||
    typeof round.announced !== "boolean" ||
    !Array.isArray(round.entries) ||
    round.entries.length > LOTTERY.players ||
    new Set(round.entries.map((e) => e.actor)).size !== round.entries.length ||
    round.entries.some(
      (e) =>
        !/^[1-9]\d{6,14}@s\.whatsapp\.net$/.test(e.actor) ||
        e.tag !== digest(e.actor) ||
        !Number.isInteger(e.tickets) ||
        e.tickets < 1 ||
        e.tickets > LOTTERY.perPlayer,
    ) ||
    round.pot !==
      round.entries.reduce((n, e) => n + e.tickets * LOTTERY.price, 0)
  )
    throw new Error("Invalid lottery record");
}
import { bar, money, panel, row, signed, tips } from "./format.js";

export const ticketCount = (tickets) =>
  `${tickets} ${tickets === 1 ? "ticket" : "tickets"}`;

export function lotteryText(round, actor, prefix, now) {
  if (!round)
    return panel(
      "🎫 *LOTTERY*",
      `_No round running here. A round lasts five minutes; each ticket costs ${money(LOTTERY.price)} and all of it goes to the prize pool._`,
      tips(prefix, "lottery start"),
    );
  const total = round.entries.reduce((n, e) => n + e.tickets, 0);
  const own = round.entries.find((e) => e.actor === actor)?.tickets ?? 0;
  if (round.settled)
    return panel(
      "🎫 *LOTTERY RESULT*",
      round.winner
        ? [
            `🏆 *Winner:* @${round.winner.split("@")[0]}`,
            row("💰", "Prize", money(round.pot)),
            round.ticket !== null &&
              row("🎟️", "Winning ticket", `#${round.ticket + 1}`),
          ]
        : "_No tickets were bought, so nobody was charged._",
      row("👥", "Players", `${round.entries.length} · ${ticketCount(total)}`),
      [
        tips(prefix, "lottery start", "lottery tickets", "lottery proof"),
        round.winner &&
          `_If a prize doesn't fit in the wallet, the rest waits in ${prefix}claimrewards._`,
      ],
    );
  const left = Math.max(0, Math.ceil((round.closes - now) / 1000));
  return panel(
    [
      "🎫 *LOTTERY*",
      `_Closes in ${left >= 60 ? `${Math.floor(left / 60)}m ${left % 60}s` : `${left}s`}_`,
    ],
    [
      row("💰", "Prize pool", money(round.pot)),
      row(
        "👥",
        "Players",
        `${round.entries.length}/${LOTTERY.players} · ${ticketCount(total)}`,
      ),
      `      ${bar(round.entries.length, LOTTERY.players)}`,
      row("🎟️", "Your tickets", `${own}/${LOTTERY.perPlayer}`),
      row(
        "🎯",
        "Your chance",
        `${total ? ((100 * own) / total).toFixed(2) : "0"}%`,
      ),
    ],
    [
      tips(prefix, "lottery buy <1–10>", "lottery status"),
      `_${money(LOTTERY.price)} a ticket, no fee: the winner takes the whole pool._`,
    ],
  );
}
// Which tickets each player holds, as [[entry, first, last]] numbered from 1.
export function ticketRanges(round) {
  let next = 1;
  return round.entries.map((entry) => {
    const first = next;
    next += entry.tickets;
    return [entry, first, next - 1];
  });
}

// Redraws the winner from the saved round and says whether it matches.
export function proofText(round, prefix, botName) {
  if (!round.settled)
    return panel(
      "🔎 *LOTTERY PROOF*",
      "The winning ticket comes from a secret number that was picked and locked before anyone bought a ticket. It opens after the draw, so nobody can change the result.",
      tips(prefix, "lottery status", "lottery proof full"),
    );
  if (round.ticket === null)
    return panel(
      "🔎 *LOTTERY PROOF*",
      "_No tickets were bought, so there was no draw._",
    );
  // validateLottery inside drawTicket checks the secret against its lock.
  let fair = false;
  try {
    fair = drawTicket(round) === round.ticket;
  } catch {
    // A changed record can't be redrawn, so it isn't fair either.
  }
  const total = round.entries.reduce((n, e) => n + e.tickets, 0);
  return panel(
    "🔎 *LOTTERY PROOF*",
    fair
      ? "✅ The last draw was fair."
      : `⚠️ The saved result doesn't match the draw. Please tell ${botPossessive(botName)} mods.`,
    [
      "🔒 The secret number matches the one locked before ticket sales.",
      `🎟️ Drawing again from ${ticketCount(total)} gives ticket *#${round.ticket + 1}*, the same winner.`,
    ].filter(() => fair),
    tips(prefix, "lottery tickets last", "lottery proof full"),
  );
}

// Everything needed to repeat the draw outside Nayra.
export function proofDetails(round) {
  return `🔎 *Lottery proof · full data*\nRound: ${round.id}\nCommitment SHA-256(seed): ${round.commitment}\n${round.settled ? `Seed: ${round.seed}\nManifest SHA-256: ${digest(manifest(round))}\nWinning ticket: ${round.ticket === null ? "none" : round.ticket + 1}\nHash seed:id:manifest:counter from counter 0; reject values ≥ floor(2^256 / tickets) × tickets; index = hash mod tickets. Entries are ordered as shown by lottery tickets full. Indexes start at 0; displayed ticket numbers start at 1.` : "The seed stays secret until tickets close. Ticket weights and the entry limit are fixed for this round."}`;
}
