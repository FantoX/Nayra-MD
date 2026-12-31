import { randomBytes, randomInt } from "node:crypto";
import { CommandError, modsOnlyText } from "../core/moderation.js";
import { botNameOf, botPossessive, replaceBotName } from "../core/bot-name.js";
import { named, numbered, pickRow, plain, quoted } from "../core/pick.js";
import {
  activeDeck,
  cardLocation,
  deckEntries,
  isCardId as isId,
  looseCards,
  ownedCard,
  untagged,
} from "./card-refs.js";
import { duration as timeLeft, panel, tips } from "./format.js";
import { isMazokuId, matchesMazokuTier, mazokuFilter } from "./mazoku.js";

const fail = (text) => {
  throw new CommandError(text);
};
const catalog = {
  reed: ["River Reed", 1],
  fern: ["Copper Fern", 1],
  dune: ["Dune Fox", 2],
  kestrel: ["Frost Kestrel", 2],
  ember: ["Ember Kite", 3],
  tide: ["Tide Clock", 3],
  aurora: ["Aurora Gate", 4],
  prism: ["Prism Archive", 5],
  solstice: ["Solstice Beacon", 6],
  eclipse: ["Eclipse Crown", "S"],
};
const id = () => randomBytes(6).toString("hex");
const storageLimit = 200;
const deckLimit = 12;
const duration = 5 * 60_000;
const cardName = (card) =>
  card.mazoku?.name ??
  card.custom?.name ??
  catalog[card.code]?.[0] ??
  "Unknown card";
const cardTier = (card) =>
  card.mazoku?.tier ?? card.custom?.tier ?? catalog[card.code]?.[1] ?? "?";
// Mazoku cards are C, R, SR, SSR or UR, and that is how every card is shown.
// Nayra's own and community cards are saved with the numbers 1 to 6.
const rarityOf = (value) =>
  value === "S" ? "Special" : (mazokuFilter(String(value)) ?? "?");
const rarity = (card) => rarityOf(cardTier(card));
const isSpecial = (card) =>
  card.mazoku?.type === "special" || rarity(card) === "Special";
const rank = (card) =>
  `${rarity(card)}${card.mazoku?.type === "special" ? " · Special" : ""}`;
const label = (card) => `${cardName(card)} · ${rank(card)}`;
// Matches the colours used in the deck showcase image.
const tierMark = (card) =>
  isSpecial(card)
    ? "🌟"
    : ({ UR: "🔴", SSR: "🟡", SR: "🟣", R: "🔵", C: "⚪" }[rarity(card)] ??
      "▫️");
// One list line for a card: colour, bold name, rarity and status marks.
const cardLine = (card) =>
  `${tierMark(card)} *${cardName(card)}* · ${rank(card)}${card.locked ? " 🔒" : ""}${card.listing ? " 🏷️" : ""}`;
// The same line for a card straight from the Mazoku catalog.
const catalogLine = (card) => cardLine({ mazoku: card });
const cleanOwner = (value) =>
  typeof value === "string"
    ? value
        .replace(/[\p{Cc}\p{Bidi_Control}*_~`]/gu, "")
        .trim()
        .slice(0, 24)
    : "";
const credits = (amount) => `${amount.toLocaleString("en-US")} NCR`;
const inventory = (player) => (player.collection ??= { cards: [], deck: [] });
const hasRoom = (collection, count = 1) =>
  collection.cards.length + (collection.auctionSlot ? 1 : 0) + count <=
  storageLimit;
// Claimed cards fill the active deck first; the rest go to the collection.
function receiveCards(collection, cards, prefix) {
  collection.cards.push(...cards);
  collection.deck ??= [];
  const placed = cards
    .slice(0, Math.max(0, deckLimit - collection.deck.length))
    .map((card) => card.id);
  collection.deck.push(...placed);
  const deck = `${collection.deck.length}/${deckLimit}`;
  if (placed.length === cards.length)
    return `Added to your deck · ${deck}. See it with ${prefix}deck.`;
  if (placed.length)
    return `${placed.length} added to your deck (now ${deck}), ${cards.length - placed.length} to your collection. See them with ${prefix}deck and ${prefix}coll.`;
  const { number } = cardLocation(collection, cards[0]);
  return `Your deck is full (${deck}), so ${cards.length === 1 ? `it went to your collection as #${number}` : `they went to your collection as #${number}–${number + cards.length - 1}`}.\nSee ${prefix}coll. Swap cards with ${prefix}t2coll and ${prefix}t2deck.`;
}
const tag = (jid) => `@${jid.split("@")[0]}`;
const makeMazokuCard = (mazoku) => ({ id: id(), mazoku, locked: false });
const askCatalog = (loadCards) => ({ loadCards });
const cardPrice = { C: 300, R: 600, SR: 900, SSR: 1200, UR: 1800, S: 2500 };
export function publishCardDrop(tx, chat, found, prefix, now) {
  tx.set("card-drop:" + chat, {
    code: randomBytes(4).toString("hex"),
    card: makeMazokuCard(found),
    expires: now + duration,
  });
  return panel(
    "🎴 *GROUP CARD DROP*",
    catalogLine(found),
    `The first player to send \`${prefix}claim\` gets it. You have five minutes.`,
  );
}

export const collectibleCommands = new Set([
  "cards",
  "coll",
  "deck",
  "cardinfo",
  "cardcatalog",
  "creatorstats",
  "scard",
  "spawncard",
  "spawnpack",
  "claim",
  "claimpack",
  "t2deck",
  "t2coll",
  "swapcard",
  "lockcard",
  "delcard",
  "gcard",
  "giftcard",
  "market",
  "salecard",
  "confirmsale",
  "cancelsale",
  "buycard",
  "tradecard",
  "tradeconfirm",
  "tradecancel",
  "auction",
  "bid",
  "auctioninfo",
  "endauction",
  "fixdeck",
  "scout",
  "superscout",
  "legendscout",
  "scoutlist",
  "scoutgift",
  "scoutswap",
  "carddrop",
  "cardowners",
  "scoutbattle",
  "uploadcard",
  "uploadinfo",
  "myuploads",
  "approve",
  "reject",
  "cstore",
  "cbuy",
  "blackmarket",
  "eventshop",
  "eventbuy",
  "t6shop",
  "mazokushop",
  "mazokubuy",
  "getcard",
  "removecard",
]);

// Card details for a Mazoku card. `owned` adds location, status and ID rows
// when the player owns it.
function mazokuDetails(card, owned = [], typed = []) {
  const special = card.type === "special";
  return detailsText(
    [
      `✨ *Name:* ${card.name}`,
      `${tierMark({ mazoku: card })} *Rarity:* ${card.tier} · ${special ? "Special" : "Regular"}`,
      card.about && `🔮 *Source:* ${card.about}`,
      ...owned,
    ],
    // The makers' names are the artwork credit: always show them.
    [card.makers.length && `🎨 *Card makers:* ${card.makers.join(", ")}`],
    typed,
  );
}

function showDrop(context, pending) {
  const { pack, id, cards, cost, expires } = pending;
  const first = cards[0];
  const claim = pack ? "claimpack" : "claim";
  context.cardButtons = [
    { text: pack ? "Open pack" : "Claim card", command: `${claim} ${id}` },
  ];
  context.cardFallback = "";
  context.mazokuArt = first.mazoku?.id;
  const detail = pack
    ? first.mazoku
      ? "One guaranteed UR or Special card."
      : "One guaranteed high-rarity card."
    : `${tierMark(first)} ${rank(first)}`;
  return panel(
    [`🎁 *${pack ? "Ten-card pack" : cardName(first)}*`, detail],
    [
      `🪙 *Price:* ${credits(cost)}`,
      `⏳ *Time left:* ${timeLeft(expires - context.now)}`,
    ],
    tips(context.prefix, claim),
  );
}

// A black market offer by its number or the card's name.
const pickOffer = (offers, value, name) =>
  offers.find((offer) => offer.card.id === plain(value)) ??
  pickRow(offers, value, name);

// A shop as one picture, like the deck: numbered cards with their prices.
const shopArt = (cards, prices, title, footer) => ({
  title,
  subtitle: `${cards.length} ${cards.length === 1 ? "card" : "cards"} for sale`,
  footer,
  columns: 3,
  cards: cards.map((card, index) => ({
    id: card.id,
    jpeg: card.jpeg,
    name: card.name,
    tier: card.tier,
    special: card.type === "special",
    number: card.number,
    note: prices[index],
  })),
});

// Up to four pictures the reader can swipe through above a card list. `start`
// is how many cards came before these, so the numbers match the list.
function cardGallery(context, rows, command, describe, start = 0) {
  if (!context.withControls) return;
  const pictured = rows
    .map((card, index) => ({ card, number: start + index + 1 }))
    .filter(
      ({ card }) => card.artId ?? card.mazoku ?? card.customId ?? card.custom,
    );
  context.cardGallery = pictured.slice(0, 4).map(({ card, number }) => ({
    text: `${number}. ${(card.name ?? cardName(card))
      .replace(/[\p{Cc}\p{Bidi_Control}]/gu, "")
      .trim()}`.slice(0, 40),
    description:
      describe?.(card) ?? (card.tier ? rarityOf(card.tier) : rank(card)),
    command: command(card),
    artId: card.artId ?? card.mazoku?.id,
    customId: card.customId ?? card.custom?.id,
  }));
}

const MY_DECK = { text: "My deck", command: "deck" };
const MY_COLLECTION = { text: "My collection", command: "coll" };
const MY_DECKS = { text: "My decks", command: "deck list" };
const GET_CARD = { text: "Get a card", command: "spawncard" };

// A card list gets two buttons: its page buttons, then the most useful places
// to go next. The text numbers every card, so they need no button each.
function listButtons(context, more, page = 1, pages = 1, pageCommand) {
  if (!context.withControls) return;
  context.cardButtons = [
    ...(page > 1 ? [{ text: "Previous", command: pageCommand(page - 1) }] : []),
    ...(page < pages ? [{ text: "Next", command: pageCommand(page + 1) }] : []),
    ...more,
  ]
    .filter(
      ({ command }) =>
        command.length <= 96 && !/[\p{Cc}\p{Bidi_Control}]/u.test(command),
    )
    .slice(0, 2);
  // Typed out only for phones that can't show the buttons.
  context.cardFallback = context.cardButtons
    .map(({ text, command }) => `${text}: ${context.prefix}${command}`)
    .join("\n");
}

// Remembers a numbered list of Mazoku cards, so the player can answer with a
// number in the same chat.
function rememberFound(collection, chat, cards, start = 0) {
  collection.found = { chat, start, cards: cards.map((card) => card.id) };
}
const foundCard = (collection, chat, number) =>
  collection.found?.chat === chat
    ? collection.found.cards[number - 1 - collection.found.start]
    : undefined;

function catalogSearch(context, collection) {
  const { command, args, prefix, chat, catalogData } = context;
  let page = 1,
    tier;
  const words = [];
  for (const arg of args) {
    if (/^--tier=/i.test(arg)) {
      tier = mazokuFilter(arg.slice(7));
      if (!tier) fail("Choose C, R, SR, SSR, UR or S (special).");
    } else if (/^--page=/i.test(arg)) {
      page = Number(arg.slice(7));
      if (!Number.isSafeInteger(page) || page < 1 || page > 2500)
        fail("Choose a positive page number up to 2500.");
    } else words.push(arg);
  }
  if (
    command === "cardinfo" &&
    !tier &&
    words.length > 1 &&
    /^(?:C|R|SR|SSR|UR|S|[1-6])$/i.test(words.at(-1))
  )
    tier = mazokuFilter(words.pop());
  const query = words.join(" ").trim();
  if ((!query && !tier) || query.length > 256)
    fail(
      `Use ${prefix}${command} <card name> [--tier=C|R|SR|SSR|UR|S] [--page=1]. You can also browse one rarity without a name.`,
    );
  if (!catalogData)
    return askCatalog((source, signal) =>
      query
        ? source.search(query, { tier, page, signal })
        : source.list(tier, { page, signal }),
    );
  const { cards, total } = catalogData;
  if (!total) return `No Mazoku cards matched “${query}”.`;
  const pages = Math.ceil(total / 8);
  if (page > pages) fail(`Choose page 1–${pages}.`);
  if (command === "cardinfo" && total === 1 && cards.length === 1) {
    context.mazokuArt = cards[0].id;
    return mazokuDetails(cards[0]);
  }
  const start = (page - 1) * 8;
  rememberFound(collection, chat, cards, start);
  cardGallery(
    context,
    cards.map((card) => ({ ...card, artId: card.id })),
    (card) => `cardinfo ${card.id}`,
    undefined,
    start,
  );
  const pageCommand = (index) =>
    `${command} ${query}${tier ? ` --tier=${tier}` : ""} --page=${index}`.replace(
      / +/g,
      " ",
    );
  listButtons(context, [GET_CARD, MY_COLLECTION], page, pages, pageCommand);
  return panel(
    `🃏 *MAZOKU CARDS · ${total.toLocaleString("en-US")}*`,
    cards.map((card, index) => `${start + index + 1}. ${catalogLine(card)}`),
    pages > 1 && `_Page ${page}/${pages}_`,
    [
      tips(prefix, "cardcatalog <number>"),
      page < pages && `Next page: \`${prefix}${pageCommand(page + 1)}\``,
    ],
  );
}

// The Mazoku card meant by a number from the player's last search here, or by
// a name. Returns { card }, or { reply } to send first: a request for catalog
// data, or a numbered list when several cards share the name.
function catalogCard(context, collection, value, again, tier) {
  const { prefix, chat, catalogData } = context;
  const text = plain(value);
  const number = /^#?([1-9]\d{0,4})$/.exec(text)?.[1];
  const known = isMazokuId(text)
    ? text
    : number && foundCard(collection, chat, Number(number));
  if (number && !known)
    fail(
      `Search first with ${prefix}cardcatalog <name>, then use a number from that list. A card name works too.`,
    );
  if (!catalogData)
    return {
      reply: askCatalog(async (source, signal) =>
        known
          ? { card: await source.byId(known, signal) }
          : { found: await source.search(value, { tier, signal }) },
      ),
    };
  if (known) {
    if (!catalogData.card) fail("No such card was found.");
    return { card: catalogData.card };
  }
  const { cards, total } = catalogData.found;
  if (!total) fail(`No Mazoku card is called ${quoted(value)}.`);
  const exact = cards.filter((card) => plain(card.name) === text);
  if (total === 1 || exact.length === 1)
    return { card: total === 1 ? cards[0] : exact[0] };
  rememberFound(collection, chat, cards);
  return {
    reply: panel(
      `🔎 *${total} cards match ${quoted(value)}*`,
      cards.map((card, index) => `${index + 1}. ${catalogLine(card)}`),
      [
        `Send it again with a number: \`${prefix}${again("<number>")}\``,
        total > cards.length &&
          `_More with ${prefix}cardcatalog ${text.slice(0, 60)}_`,
      ],
    ),
  };
}

function summary(rows, page, describe, size = 10) {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const index =
    page === undefined ? 1 : /^(?:[1-9]\d?)$/.test(page) ? Number(page) : 0;
  if (index < 1 || index > pages) fail(`Choose page 1–${pages}.`);
  const list =
    rows
      .slice((index - 1) * size, index * size)
      .map((row, position) => describe(row, (index - 1) * size + position + 1))
      .join("\n") || "_No cards here yet._";
  return pages > 1 ? `${list}\n\n_Page ${index}/${pages}_` : list;
}

function cardById(collection, value) {
  const card =
    isId(value) && collection.cards.find((item) => item.id === value);
  if (!card) fail("That card is no longer there.");
  return card;
}

const slot = (value) =>
  /^[1-9]\d{0,2}$/.test(value ?? "") ? Number(value) : 0;
// The card a player typed the number or name of.
const pickCard = (context, collection, value, options) =>
  ownedCard(collection, Array.isArray(value) ? value.join(" ") : value, {
    prefix: context.prefix,
    cardName,
    ...options,
  });
// "Card one | Card two", or just two numbers.
function twoCards(args) {
  const parts = args.join(" ").split("|");
  return parts.length === 2 ? parts : args.length === 2 ? args : [];
}

const cardStatus = (card) =>
  card.listing
    ? "🏷️ Listed on the market"
    : card.locked
      ? "🔒 Locked"
      : "🔓 Unlocked";

const detailsText = (...blocks) =>
  [
    "🃏 *CARD DETAILS*",
    ...blocks.map((rows) => rows.filter(Boolean).join("\n")),
  ]
    .filter(Boolean)
    .join("\n\n");

async function inspectCard(tx, card, context, collection) {
  const where = collection && cardLocation(collection, card);
  // Quick actions for the owner: move the card and lock or unlock it. Buttons
  // use the card's ID, so an old one can't act on a card that has since taken
  // its number. The typed commands use the number.
  const actions = [];
  if (where?.inActiveDeck)
    actions.push({
      text: "Move to collection",
      command: `t2coll ${card.id}`,
      typed: `t2coll ${where.number}`,
    });
  else if (where?.inCollection && collection.deck.length < deckLimit)
    actions.push({
      text: "Move to deck",
      command: `t2deck ${card.id}`,
      typed: where.number && `t2deck ${where.number}`,
    });
  if (where && !card.listing)
    actions.push({
      text: card.locked ? "Unlock" : "Lock",
      command: `lockcard ${card.id}`,
      typed: `lockcard ${where.ref ?? cardName(card)}`,
    });
  const typed = actions
    .filter((action) => action.typed)
    .map((action) => `${action.text}: ${context.prefix}${action.typed}`);
  if (actions.length && context.withControls) {
    context.cardButtons = actions.map(({ text, command }) => ({
      text,
      command,
    }));
    context.cardFallback = "";
  }
  const owned = [
    where && `📍 *Location:* ${where.text}`,
    `🔐 *Status:* ${cardStatus(card)}`,
  ];
  if (card.mazoku) {
    context.mazokuArt = card.mazoku.id;
    return mazokuDetails(card.mazoku, owned, typed);
  }
  const heading = [
    `✨ *Name:* ${cardName(card)}`,
    `${tierMark(card)} *Rarity:* ${rank(card)}`,
  ];
  if (card.custom) {
    const art = await tx.get(`card-art:${card.custom.id}`);
    if (art) context.cardArt = Buffer.from(art.jpeg, "base64");
    return detailsText(
      [...heading, "🔮 *Source:* Community Card Store", ...owned],
      typed,
    );
  }
  return detailsText(
    [
      ...heading,
      `🔮 *Source:* ${botNameOf(context.botName)} · First Edition`,
      ...owned,
    ],
    typed,
  );
}

// What the showcase image needs to draw each card.
const showcaseCards = (tx, cards) =>
  Promise.all(
    cards.map(async (card) => {
      const entry = card.custom
        ? await tx.get(`card-art:${card.custom.id}`)
        : null;
      return {
        id: card.mazoku?.id,
        jpeg: entry?.jpeg,
        name: cardName(card),
        tier: rarity(card),
        special: isSpecial(card),
      };
    }),
  );

async function deckCommand(tx, collection, context, ownerName) {
  const { args, actor, prefix } = context;
  const [mode, name, replacement] = args.map((arg) => arg.toLowerCase());
  const active = activeDeck(collection);
  const decks = deckEntries(collection);
  const backgroundKey = `card-deck-bg:${actor}`;
  const validName = (value) =>
    /^[a-z0-9_]{1,12}$/.test(value ?? "") &&
    !["main", "__proto__", "constructor", "prototype"].includes(value);
  if (mode === "--setpp" || mode === "--removebg") {
    if (args.length !== 1) fail(`Use ${prefix}deck ${mode}.`);
    if (mode === "--removebg") {
      tx.set(backgroundKey, null);
      return "Deck background removed.";
    }
    if (
      !Buffer.isBuffer(context.cardUpload) ||
      !context.cardUpload.length ||
      context.cardUpload.length > 96_000
    )
      fail(`Send or reply to an image with ${prefix}deck --setpp.`);
    tx.set(backgroundKey, { jpeg: context.cardUpload.toString("base64") });
    return "Deck background saved.";
  }
  if (mode === "list" && args.length === 1)
    return `🃏 *Your decks*\n${Object.entries(decks)
      .map(
        ([key, cards]) =>
          `${key === active ? "▶ " : "• "}${key} · ${cards.length}/${deckLimit}`,
      )
      .join("\n")}\n\n${prefix}deck switch <name>`;
  if (mode === "create" && args.length === 2) {
    if (!validName(name) || Object.hasOwn(decks, name))
      fail(
        "Choose an unused deck name of 1–12 letters, digits or underscores.",
      );
    if (Object.keys(decks).length >= 5) fail("You can save up to five decks.");
    collection.decks = { ...collection.decks, [name]: [] };
    return `Created deck *${name}*.\n${prefix}deck switch ${name}`;
  }
  if (mode === "switch" && args.length === 2) {
    if (!Object.hasOwn(decks, name))
      fail(`Choose a deck from ${prefix}deck list.`);
    collection.activeDeck = name;
    collection.deck = decks[name];
    delete decks[name];
    collection.decks = decks;
    return `Active deck · *${name}* · ${collection.deck.length}/${deckLimit} cards.`;
  }
  if (mode === "rename" && args.length === 3) {
    if (
      !validName(name) ||
      !Object.hasOwn(decks, name) ||
      !validName(replacement) ||
      Object.hasOwn(decks, replacement)
    )
      fail("Choose an existing named deck and an unused new name.");
    if (name === active) collection.activeDeck = replacement;
    else {
      collection.decks[replacement] = decks[name];
      delete collection.decks[name];
    }
    return `Renamed *${name}* to *${replacement}*.`;
  }
  if (mode === "delete" && args.length === 2) {
    if (!validName(name) || !Object.hasOwn(decks, name))
      fail("Choose a named deck to delete.");
    const deleted = decks[name];
    if (name === active) {
      collection.activeDeck = "main";
      collection.deck = decks.main;
      delete collection.decks.main;
    }
    delete collection.decks[name];
    return `Deleted *${name}*. ${deleted.length} card(s) moved to your collection.`;
  }
  if (mode === "info" ? args.length > 1 : slot(mode) && args.length === 1)
    return inspectCard(
      tx,
      pickCard(context, collection, mode === "info" ? args.slice(1) : mode),
      context,
      collection,
    );
  if (mode && !(mode === "page" && args.length === 2))
    fail(
      `Use ${prefix}deck [slot], list, create <name>, switch <name>, rename <old> <new>, delete <name>, --setpp or --removebg.`,
    );
  const cards = collection.deck.map((key) => cardById(collection, key));
  const page = mode === "page" ? name : undefined;
  // A deck holds at most 12 cards, so the list fits on one page.
  const pageText = summary(
    cards,
    page,
    (card, index) => `${index}. ${cardLine(card)}`,
    deckLimit,
  );
  listButtons(context, [
    MY_COLLECTION,
    cards.length < deckLimit ? GET_CARD : MY_DECKS,
  ]);
  const bg = await tx.get(backgroundKey);
  const owner = cleanOwner(ownerName);
  // The showcase always shows the whole deck, including empty slots.
  context.deckArt = {
    title: owner ? `${owner}'s deck` : "Card deck",
    subtitle: `${active} · ${cards.length}/${deckLimit} cards${cards.length >= deckLimit ? " · Full" : ""}`,
    footer: cards.length
      ? `${prefix}deck <slot> for details · ${prefix}coll to see the rest`
      : `Claim cards with ${prefix}spawncard and they appear here`,
    limit: deckLimit,
    cards: await showcaseCards(tx, cards),
    background: bg?.jpeg,
  };
  const fill = cards.length
    ? ""
    : `\nClaimed cards go here first. Get one with ${prefix}spawncard, or move one from ${prefix}coll with ${prefix}t2deck <number>.\n`;
  return `🃏 *${owner ? `${owner}'s deck` : "Deck"} · ${active} · ${cards.length}/${deckLimit}*\n${pageText}\n${fill}\n${prefix}deck <slot> for details · ${prefix}deck list · ${prefix}t2coll <slot>`;
}

function movable(card) {
  if (card.locked || card.listing)
    fail("Unlock or unlist that card before transferring it.");
}

function extract(collection, card) {
  collection.cards = collection.cards.filter((item) => item.id !== card.id);
  collection.deck = collection.deck.filter((value) => value !== card.id);
  for (const [name, slots] of Object.entries(collection.decks ?? {}))
    collection.decks[name] = slots.filter((value) => value !== card.id);
}

async function deleteCards(tx, collection, context) {
  const { args, actor, chat, now, prefix } = context;
  const [first, confirmation] = args.map((arg) => arg.toLowerCase());
  if (!first)
    return panel(
      "🗑️ *DELETE CARDS*",
      [
        `\`${prefix}delcard <name>\``,
        `\`${prefix}delcard 2 5-8,12\` · numbers from ${prefix}coll`,
        `\`${prefix}delcard all\` · everything in ${prefix}coll`,
      ],
      "_You confirm before anything is deleted. Cards that are locked, listed or offered for trade are kept._",
    );
  const trades = (await tx.get("card-trades")) ?? [];
  const markets = (await tx.get("card-market")) ?? [];
  const reserved = new Set(
    markets
      .filter(
        (row) =>
          row.seller === actor && (row.status === "open" || row.expires > now),
      )
      .map((row) => row.card),
  );
  for (const row of trades.filter((trade) => trade.expires > now)) {
    if (row.from === actor) reserved.add(row.offered);
    if (row.to === actor && row.wanted) reserved.add(row.wanted);
  }
  const protectedCard = (card) =>
    card.locked || card.listing || reserved.has(card.id);
  // Saves what to delete until the player confirms.
  const ask = (removing, kept, single = false) => {
    const draft = {
      id: id(),
      chat,
      cards: removing.map((card) => card.id),
      single,
      expires: now + 120_000,
    };
    collection.deleteDraft = draft;
    context.cardButtons = [
      { text: "Confirm deletion", command: `delcard confirm ${draft.id}` },
    ];
    context.cardFallback = "";
    return panel(
      `🗑️ *DELETE ${single ? "THIS CARD" : `${removing.length} CARD${removing.length === 1 ? "" : "S"}`}?*`,
      [
        ...removing.slice(0, 6).map(cardLine),
        removing.length > 6 && `…and ${removing.length - 6} more`,
      ],
      kept > 0 &&
        `_${kept} protected ${kept === 1 ? "card is" : "cards are"} kept._`,
      `This can't be undone. Confirm within two minutes: \`${prefix}delcard confirm\``,
    );
  };
  const cards = looseCards(collection);
  if (first === "confirm") {
    const draft = collection.deleteDraft;
    if (
      !draft ||
      draft.chat !== chat ||
      draft.expires <= now ||
      (confirmation && draft.id !== confirmation) ||
      args.length > 2
    )
      fail("That deletion prompt expired. Select your collection cards again.");
    const keys = new Set(draft.cards);
    // One card picked by name may also be in a deck.
    const removing = (draft.single ? collection.cards : cards).filter(
      (card) => keys.has(card.id) && !protectedCard(card),
    );
    for (const card of removing) extract(collection, card);
    delete collection.deleteDraft;
    return `🗑️ Deleted ${removing.length} card(s). Kept ${keys.size - removing.length} that were moved or protected.`;
  }
  if (first !== "all" && !/^[\d\s,-]+$/.test(args.join(" "))) {
    const card = pickCard(context, collection, args, { from: "coll" });
    if (protectedCard(card))
      fail("Unlock it, or cancel its listing or offer, before deleting it.");
    return ask([card], 0, true);
  }
  const selection = new Set();
  if (first === "all" && args.length === 1)
    for (const [index] of cards.entries()) selection.add(index);
  else
    for (const range of args.join(" ").split(/[\s,]+/)) {
      const match = /^(\d{1,3})(?:-(\d{1,3}))?$/.exec(range);
      const start = Number(match?.[1]);
      const end = Number(match?.[2] ?? start);
      if (!match || start < 1 || start > end || end > cards.length)
        fail(`Choose numbered slots or ranges from ${prefix}coll.`);
      for (let index = start; index <= end; index++) selection.add(index - 1);
    }
  const removing = [...selection]
    .map((index) => cards[index])
    .filter((card) => !protectedCard(card));
  if (!removing.length) fail("No selected cards can be deleted.");
  return ask(removing, selection.size - removing.length);
}

const CARD_HINT = (prefix) =>
  `_A card is its number in ${prefix}deck, c and its number in ${prefix}coll (like c5), or its name._`;

export async function auctionCommand(tx, player, context, wallet) {
  const { command, args, actor, chat, isGroup, now, prefix } = context;
  const auctions = (await tx.get("card-auctions")) ?? [];
  const [first] = args;
  const collection = inventory(player);
  const settling = command === "auction" && first === "settle";
  const mine = (row) => [row.seller, row.bid?.actor].includes(actor);
  // An auction from another chat can be settled here by its seller or winner.
  const active =
    auctions.find((row) => row.chat === chat) ??
    (settling
      ? auctions.find((row) => mine(row) && row.until <= now)
      : undefined);
  if (command === "auction" && !first)
    return panel(
      "🔨 *CARD AUCTIONS*",
      [
        "*Start one*",
        `\`${prefix}auction <card> <lowest bid>\``,
        "It runs for ten minutes in this group.",
      ],
      [
        "*Bid*",
        `\`${prefix}bid <amount>\``,
        `\`${prefix}auctioninfo\` · highest bid and time left`,
      ],
      [
        "*Finish*",
        `\`${prefix}auction settle\` · hands over the card when bidding closes`,
        `\`${prefix}endauction\` · cancels it before the first bid`,
      ],
      CARD_HINT(prefix),
    );
  if (command === "auction" && !settling && first !== "cancel") {
    if (!isGroup) fail("Start an auction in a group.");
    if (active)
      fail(`This group already has an auction. Use ${prefix}auctioninfo.`);
    if (auctions.length >= 32 || auctions.some((row) => row.seller === actor))
      fail("Settle your current auction first or wait for space.");
    const opening = args.at(-1);
    const floor = /^[1-9]\d{0,4}$/.test(opening ?? "") ? Number(opening) : 0;
    if (args.length < 2 || floor < 10 || floor > 50_000)
      fail(
        `Use ${prefix}auction <card number or name> <lowest bid>, from 10 to 50,000 NCR.`,
      );
    const card = pickCard(context, collection, args.slice(0, -1));
    movable(card);
    const listing = {
      id: id(),
      chat,
      seller: actor,
      card: card.id,
      label: label(card),
      floor,
      until: now + 600_000,
      bid: null,
    };
    card.listing = listing.id;
    tx.set("card-auctions", [...auctions, listing]);
    return panel(
      "🔨 *CARD AUCTION*",
      cardLine({ ...card, listing: undefined }),
      [`🪙 *Lowest bid:* ${credits(floor)}`, "⏳ *Closes in:* 10 minutes"],
      tips(prefix, "bid <amount>", "auctioninfo"),
    );
  }
  if (!active)
    fail(
      settling
        ? "There's no auction to finish here."
        : `No auction is open in this chat. Start one with ${prefix}auction <card> <lowest bid>.`,
    );
  const save = () => tx.set("card-auctions", auctions);
  const drop = () =>
    tx.set(
      "card-auctions",
      auctions.filter((row) => row.id !== active.id),
    );
  const account = (jid) => (jid === actor ? player : wallet.account(jid));
  if (command === "bid") {
    if (active.until <= now)
      fail(`Bidding closed. Use ${prefix}auction settle.`);
    if (actor === active.seller) fail("You cannot bid on your own auction.");
    const amount = /^[1-9]\d{0,4}$/.test(first ?? "") ? Number(first) : 0;
    const prior = active.bid;
    if (
      args.length !== 1 ||
      amount < active.floor ||
      amount > 50_000 ||
      amount <= (prior?.amount ?? 0)
    )
      fail(
        "Bid at least the opening amount and above the current bid, up to 50,000 NCR.",
      );
    if (collection.auctionSlot && collection.auctionSlot !== active.id)
      fail("You already have a leading bid in another auction.");
    if (!collection.auctionSlot && !hasRoom(collection))
      fail("Make room in your card collection before bidding.");
    wallet.debit(player, amount - (prior?.actor === actor ? prior.amount : 0));
    if (prior && prior.actor !== actor) {
      const previous = await account(prior.actor);
      delete inventory(previous).auctionSlot;
      wallet.creditSeller(previous, prior.amount, "auction-outbid-refund");
      wallet.save(prior.actor, previous);
    }
    collection.auctionSlot = active.id;
    active.bid = { actor, amount };
    save();
    return `🔨 Highest bid · ${credits(amount)}. The amount stays on hold until you win or are outbid.`;
  }
  if (command === "auctioninfo" && now < active.until)
    return panel(
      ["🔨 *CARD AUCTION*", `*${active.label}*`],
      [
        active.bid
          ? `🪙 *Highest bid:* ${credits(active.bid.amount)}`
          : `🪙 *Lowest bid:* ${credits(active.floor)}`,
        `⏳ *Time left:* ${timeLeft(active.until - now)}`,
      ],
      tips(prefix, "bid <amount>"),
    );
  const cancel =
    command === "endauction" || (command === "auction" && first === "cancel");
  if (cancel && (actor !== active.seller || active.bid))
    fail("Only the owner can cancel, before the first bid.");
  if (!cancel && now < active.until) fail("This auction is still open.");
  const seller = await account(active.seller);
  const cards = inventory(seller);
  const card = cardById(cards, active.card);
  if (card.listing !== active.id)
    throw new Error("Auction card is missing its lock");
  delete card.listing;
  if (!active.bid) {
    wallet.save(active.seller, seller);
    drop();
    return "Auction closed without a sale. The card stays with its owner.";
  }
  const buyer = await account(active.bid.actor);
  const destination = inventory(buyer);
  if (destination.auctionSlot !== active.id)
    throw new Error("Auction reservation is missing");
  delete destination.auctionSlot;
  extract(cards, card);
  destination.cards.push(card);
  wallet.creditSeller(seller, active.bid.amount, "auction-payment");
  wallet.save(active.seller, seller);
  wallet.save(active.bid.actor, buyer);
  drop();
  return `🔨 Sold *${label(card)}* for ${credits(active.bid.amount)}. The buyer has the card and the seller has been paid.`;
}

export async function collectibleCommand(tx, player, context, wallet) {
  const { command, args, actor, chat, now, prefix } = context;
  const collection = inventory(player);
  if (command === "creatorstats")
    return `🖼️ *CREATOR STATS*\n\n🛒 *Copies sold:* ${player.stats.customCardsSold ?? 0}\n🪙 *Royalties:* ${credits(player.stats.customCardRoyalties ?? 0)}`;
  if (["auction", "auctioninfo", "endauction", "bid"].includes(command))
    return auctionCommand(tx, player, context, wallet);
  const first = args[0]?.toLowerCase(),
    second = args[1]?.toLowerCase();
  const buttons = (...items) => {
    context.cardButtons = items.map(([text, command]) => ({ text, command }));
  };
  if (command === "carddrop") {
    if (!context.isGroup || !context.isModerator)
      fail(modsOnlyText(context.botName));
    const key = "card-drop:" + chat;
    const existing = await tx.get(key);
    if (first === "cancel") {
      tx.set(key, null);
      return "The group card drop was closed.";
    }
    if (existing?.expires > now) fail("A group drop is already open.");
    let found;
    if (!first) {
      if (!context.catalogData)
        return askCatalog(async (source, signal) => ({
          card: await source.random(signal),
        }));
      found = context.catalogData.card;
      if (!found?.id) fail("No such card was found.");
    } else {
      const pick = catalogCard(
        context,
        collection,
        args.join(" "),
        (number) => `carddrop ${number}`,
      );
      if (!pick.card) return pick.reply;
      found = pick.card;
    }
    context.mazokuArt = found.id;
    return publishCardDrop(tx, chat, found, prefix, now);
  }
  if (command === "cardowners") {
    if (!first) fail(`Use ${prefix}cardowners <card name>.`);
    const pick = catalogCard(
      context,
      collection,
      args.join(" "),
      (number) => `cardowners ${number}`,
    );
    if (!pick.card) return pick.reply;
    const wanted = pick.card;
    let after = "",
      rows,
      players = 0,
      copies = 0;
    const owners = [];
    do {
      context.signal?.throwIfAborted();
      rows = await tx.page(after);
      for (const { key, value } of rows) {
        after = key;
        const count =
          value.collection?.cards.filter(
            (card) => card.mazoku?.id === wanted.id,
          ).length ?? 0;
        if (!count) continue;
        copies += count;
        players++;
        if (!value.profilePrivate && owners.length < 10)
          owners.push(wallet.ranked({ ...value, key }) + " · " + count);
      }
    } while (rows.length === 100);
    return panel(
      "🗃️ *CARD OWNERS*",
      [
        catalogLine(wanted),
        `*${copies}* ${copies === 1 ? "copy" : "copies"} · *${players}* ${players === 1 ? "collector" : "collectors"}`,
      ],
      owners,
    );
  }
  if (
    [
      "uploadcard",
      "uploadinfo",
      "myuploads",
      "approve",
      "reject",
      "cstore",
      "cbuy",
    ].includes(command)
  ) {
    const entries = await numbered(
      tx,
      "card-submissions",
      (await tx.get("card-submissions")) ?? [],
    );
    const titled = (item) => item.name;
    const price = (item) => item.tier * 1200;
    if (command === "uploadcard") {
      const name = args.join(" ").trim();
      if (
        !/^[\p{L}\p{N}][\p{L}\p{N} ._-]{2,44}$/u.test(name) ||
        !Buffer.isBuffer(context.cardUpload) ||
        context.cardUpload.length > 96_000
      )
        fail(
          `Caption your image with ${prefix}uploadcard <title between 3 and 45 characters>. Submit only artwork you may share.`,
        );
      if (
        entries.length >= 64 ||
        entries.filter(
          (row) => row.creator === actor && row.status === "pending",
        ).length >= 3
      )
        fail("The card submission queue is full.");
      const entry = {
        id: id(),
        name,
        creator: actor,
        status: "pending",
        tier: 1,
      };
      await numbered(tx, "card-submissions", [...entries, entry]);
      tx.set(`card-art:${entry.id}`, {
        jpeg: context.cardUpload.toString("base64"),
      });
      return `🖼️ Submitted *${name}* for review by ${botPossessive(context.botName)} mods.\nCheck on it with ${prefix}uploadinfo ${entry.no}.`;
    }
    if (command === "cstore" && first !== "info") {
      const rows = entries.filter((item) => item.status === "approved");
      const list = summary(
        rows,
        first,
        (item) =>
          `${item.no}. ${cardLine({ custom: item })}\n     🪙 ${credits(price(item))}`,
        9,
      );
      const start = (slot(first ?? "1") - 1) * 9;
      const shown = rows.slice(start, start + 9);
      if (shown.length)
        context.deckArt = shopArt(
          await Promise.all(
            shown.map(async (item) => ({
              name: item.name,
              tier: rarityOf(item.tier),
              number: item.no,
              jpeg: (await tx.get(`card-art:${item.id}`))?.jpeg,
            })),
          ),
          shown.map((item) => credits(price(item))),
          "Community card store",
          `${prefix}cbuy <number>`,
        );
      return `🖼️ *COMMUNITY CARD STORE*\n\n${list}\n\n${tips(prefix, "cstore info <number or name>", "cbuy <number or name>")}`;
    }
    if (command === "myuploads" || (command === "approve" && !first)) {
      if (command === "approve" && !context.isModerator)
        fail(`Only ${botPossessive(context.botName)} mods can review cards.`);
      const rows = entries.filter((item) =>
        command === "approve"
          ? item.status === "pending"
          : item.creator === actor,
      );
      return `🖼️ *${command === "approve" ? "PENDING APPROVALS" : "MY SUBMISSIONS"}*\n\n${summary(rows, first, (item) => `${item.no}. *${item.name}* · ${item.status}`)}\n\n${command === "approve" ? tips(prefix, "approve <number> [C|R|SR|SSR|UR]", "reject <number>") : tips(prefix, "uploadinfo <number or name>")}`;
    }
    const visible = entries.filter(
      (item) =>
        context.isModerator ||
        item.creator === actor ||
        item.status === "approved",
    );
    const words = command === "cstore" ? args.slice(1) : args;
    let entry = pickRow(visible, words.join(" "), titled);
    // "-approve Hill Station SR": the rarity comes last.
    let grade;
    if (!entry && command === "approve" && words.length > 1) {
      grade = mazokuFilter(words.at(-1));
      if (!grade || grade === "S")
        fail("Choose a rarity: C, R, SR, SSR or UR.");
      entry = pickRow(visible, words.slice(0, -1).join(" "), titled);
    }
    if (!entry) fail("That card submission is unavailable.");
    if (["approve", "reject"].includes(command)) {
      if (!context.isModerator || entry.status !== "pending")
        fail(
          `Only ${botPossessive(context.botName)} mods can review pending cards.`,
        );
      if (command === "reject") {
        entry.status = "rejected";
        tx.set(`card-art:${entry.id}`, null);
      } else {
        entry.tier = grade
          ? ["C", "R", "SR", "SSR", "UR"].indexOf(grade) + 1
          : 1;
        entry.status = "approved";
      }
      tx.set("card-submissions", entries);
      return entry.status === "approved"
        ? `✅ Approved *${entry.name}* as ${rarityOf(entry.tier)}. It's in ${prefix}cstore for ${credits(price(entry))}.`
        : `❌ Rejected *${entry.name}*.`;
    }
    if (command === "cbuy") {
      if (
        entry.status !== "approved" ||
        entry.creator === actor ||
        !hasRoom(collection)
      )
        fail("You cannot buy this card or your collection is full.");
      const cost = price(entry);
      const creator = await wallet.account(entry.creator);
      wallet.debit(player, cost);
      const royalty = Math.floor(cost * 0.8);
      creator.stats.customCardsSold = (creator.stats.customCardsSold ?? 0) + 1;
      creator.stats.customCardRoyalties =
        (creator.stats.customCardRoyalties ?? 0) + royalty;
      wallet.creditSeller(creator, royalty, "custom-card-royalty");
      wallet.save(entry.creator, creator);
      const card = {
        id: id(),
        locked: false,
        custom: { id: entry.id, name: entry.name, tier: entry.tier },
      };
      collection.cards.push(card);
      return `Bought *${label(card)}* for ${credits(cost)}.\n📍 ${cardLocation(collection, card).text}`;
    }
    if (command === "cstore" && entry.status !== "approved")
      fail("That card is unavailable in the store.");
    const art = await tx.get(`card-art:${entry.id}`);
    if (art) context.cardArt = Buffer.from(art.jpeg, "base64");
    const approved = entry.status === "approved";
    return panel(
      `🖼️ *${entry.name}*`,
      [
        `🔢 *Number:* ${entry.no}`,
        `📌 *Status:* ${entry.status}`,
        approved && `💠 *Rarity:* ${rarityOf(entry.tier)}`,
        approved && `🪙 *Price:* ${credits(price(entry))}`,
      ],
      approved && tips(prefix, `cbuy ${entry.no}`),
    );
  }
  if (
    [
      "eventshop",
      "eventbuy",
      "blackmarket",
      "t6shop",
      "mazokushop",
      "mazokubuy",
    ].includes(command)
  ) {
    if (command === "blackmarket" && !context.isModerator)
      fail(
        `The rare card shop is only for ${botPossessive(context.botName)} mods.`,
      );
    const rare = command === "blackmarket";
    const weekly = command === "eventshop" || command === "eventbuy";
    const event = weekly ? await tx.get("event-shop") : undefined;
    if (command === "eventshop" && ["set", "on", "off"].includes(first)) {
      if (!context.isModerator)
        fail(
          `Only ${botPossessive(context.botName)} mods can set up the Event Shop.`,
        );
      const label = args.slice(1).join(" ");
      if (first === "set" && !/^[\p{L}\p{N}][\p{L}\p{N} -]{2,39}$/u.test(label))
        fail("Use eventshop set <event name of 3–40 characters>.");
      const settings = {
        label: first === "set" ? label : event?.label,
        enabled: first !== "off",
      };
      tx.set("event-shop", settings);
      return settings.enabled
        ? "Event Shop open" +
            (settings.label ? " · " + settings.label + "." : ".")
        : "Event Shop closed.";
    }
    if (event?.enabled === false) fail("The Event Shop is closed right now.");
    if (rare) {
      const key = "black-market";
      const stored = await tx.get(key);
      const listings = await numbered(tx, key, stored ?? []);
      const active = listings.filter((offer) => offer.expires > now);
      const titled = (offer) => offer.card.name;
      if (first === "find") {
        const query = args.slice(2).join(" ");
        const tier = mazokuFilter(second);
        if (
          !["UR", "S"].includes(tier) ||
          query.length < 2 ||
          query.length > 100
        )
          fail("Use blackmarket find <UR|S> <card name>.");
        if (!context.catalogData)
          return askCatalog((source, signal) =>
            source.search(query, { tier, size: 5, signal }),
          );
        const { cards } = context.catalogData;
        if (!cards.length) return "No matching rare cards.";
        rememberFound(collection, chat, cards);
        return panel(
          "🔎 *RARE CARDS*",
          cards.map((card, index) => `${index + 1}. ${catalogLine(card)}`),
          tips(prefix, "blackmarket add <number> <price>"),
        );
      }
      if (first === "add") {
        const asked = args.at(-1);
        const price = Number(asked);
        if (args.length < 3 || !/^\d{3,6}$/.test(asked) || price < 100)
          fail(
            `Use ${prefix}blackmarket add <card name> <price between 100 and 999,999 NCR>.`,
          );
        if (active.length >= 24) fail("The Black Market is full.");
        const pick = catalogCard(
          context,
          collection,
          args.slice(1, -1).join(" "),
          (number) => `blackmarket add ${number} ${asked}`,
        );
        if (!pick.card) return pick.reply;
        const { card } = pick;
        if (!card?.id || (card.tier !== "UR" && card.type !== "special"))
          fail("Choose a UR or Special card.");
        if (active.some((offer) => offer.card.id === card.id))
          fail("This card is listed already.");
        await numbered(tx, key, [
          ...active,
          { card, price, expires: now + 7 * 86_400_000 },
        ]);
        return (
          "Listed " + card.name + " for " + credits(price) + " for seven days."
        );
      }
      if (first === "remove") {
        const gone = pickOffer(active, args.slice(1).join(" "), titled);
        if (!gone)
          fail(`No current listing matches. See ${prefix}blackmarket.`);
        tx.set(
          key,
          active.filter((offer) => offer !== gone),
        );
        return `Removed *${gone.card.name}* from the Black Market.`;
      }
      if (first === "renew") {
        if (!["7", "3.5"].includes(second) || args.length !== 2)
          fail("Use blackmarket renew 7 or blackmarket renew 3.5.");
        tx.set(
          key,
          listings.map((offer) => ({
            ...offer,
            expires: now + Number(second) * 86_400_000,
          })),
        );
        return "Renewed " + listings.length + " listings.";
      }
      if (stored) {
        if (first === "buy") {
          const offer = pickOffer(active, args.slice(1).join(" "), titled);
          if (!offer)
            fail(`No current listing matches. See ${prefix}blackmarket.`);
          if (!hasRoom(collection)) fail("Your card collection is full.");
          wallet.debit(player, offer.price);
          collection.cards.push(makeMazokuCard(offer.card));
          offer.price = Math.min(
            999_999,
            offer.price + Math.ceil(offer.price / 10),
          );
          tx.set(key, active);
          context.mazokuArt = offer.card.id;
          return (
            "Bought " +
            offer.card.name +
            ". New listing price: " +
            credits(offer.price) +
            "."
          );
        }
        const requestedPage = slot(first ?? "1");
        const pages = Math.max(1, Math.ceil(active.length / 8));
        if (!requestedPage || requestedPage > pages)
          fail("Choose a page from 1 to " + pages + ".");
        const shown = active.slice((requestedPage - 1) * 8, requestedPage * 8);
        if (shown.length)
          context.deckArt = shopArt(
            shown.map((offer) => ({ ...offer.card, number: offer.no })),
            shown.map((offer) => credits(offer.price)),
            "Black Market",
            `${prefix}blackmarket buy <number>`,
          );
        return panel(
          `🕶️ *BLACK MARKET${pages > 1 ? ` · ${requestedPage}/${pages}` : ""}*`,
          shown.length
            ? shown.map(
                (offer) =>
                  `${offer.no}. ${catalogLine(offer.card)}\n     🪙 ${credits(offer.price)}`,
              )
            : "_No current listings._",
          tips(prefix, "blackmarket buy <number or name>"),
        );
      }
    }
    const buying =
      command === "eventbuy" ||
      command === "mazokubuy" ||
      (rare && first === "buy");
    const filters = weekly
      ? ["SR", "SSR", "S"]
      : ["UR", "S", "UR", "S", "UR", "S"];
    const week = Math.floor(now / (7 * 86_400_000));
    const rotation = event?.label ? week + ":" + event.label : week;
    const requested = plain((rare ? args.slice(1) : args).join(" ")).replace(
      /^#/,
      "",
    );
    const shop = rare
      ? ["Rare", "blackmarket", "blackmarket buy"]
      : weekly
        ? [event?.label ?? "Weekly", "eventshop", "eventbuy"]
        : command === "t6shop"
          ? ["UR", "t6shop", "mazokubuy"]
          : ["Special", "mazokushop", "mazokubuy"];
    // Numbers mean the shop this player opened last in this chat.
    const quote = collection.shopQuote;
    const stock =
      quote &&
      quote.chat === chat &&
      quote.week === rotation &&
      quote.weekly === weekly
        ? quote.offers
        : [];
    const buy = slot(requested) ? stock[slot(requested) - 1] : requested;
    const listed = `${prefix}${shop[1]}${command === "mazokubuy" ? ` or ${prefix}t6shop` : ""}`;
    if (buying && !requested)
      fail(
        `Use ${prefix}${shop[2]} <number or name> with a card from ${listed}.`,
      );
    if (buying && !buy)
      fail(
        stock.length
          ? `Choose a number from 1 to ${stock.length}, or type the card's name.`
          : `Open ${listed} here first, then buy by number: ${prefix}${shop[2]} 1. A card's name works too.`,
      );
    if (buying && !hasRoom(collection)) fail("Your card collection is full.");
    if (!context.catalogData)
      return askCatalog(async (source, signal) => {
        const offerIds = await source.shop(rotation, filters);
        const selected = buying
          ? offerIds.filter((offer) => !isMazokuId(buy) || offer === buy)
          : offerIds.filter((_, slot) =>
              command === "mazokushop"
                ? filters[slot] === "S"
                : command === "t6shop"
                  ? filters[slot] === "UR"
                  : true,
            );
        const cards = await Promise.all(
          [...new Set(selected)].map((key) => source.byId(key, signal)),
        );
        return { week: rotation, cards: cards.filter(Boolean) };
      });
    const { cards, week: checkedWeek } = context.catalogData;
    if (checkedWeek !== rotation)
      fail("The shop just rotated. Open it again for current offers.");
    const price = (card) =>
      card.type === "special"
        ? 15_000
        : card.tier === "UR"
          ? 6000
          : cardPrice[card.tier] * 3;
    if (!buying) {
      const action = shop[2];
      if (!cards.length)
        fail("Mazoku shop offers are temporarily unavailable.");
      collection.shopQuote = {
        chat,
        week: rotation,
        weekly,
        offers: cards.map((card) => card.id),
      };
      const title = /\bshop$/i.test(shop[0])
        ? shop[0]
        : `${shop[0]} Mazoku shop`;
      context.deckArt = shopArt(
        cards,
        cards.map((card) => credits(price(card))),
        title,
        `${prefix}${action} <number>`,
      );
      context.cardFallback = "";
      if (cards.length <= 3)
        buttons(
          ...cards.map((card, i) => [
            `Buy #${i + 1} · ${credits(price(card))}`,
            `${action} ${card.id}`,
          ]),
        );
      return panel(
        `🏪 *${title.toUpperCase()}*`,
        ...cards.map(
          (card, i) =>
            `${i + 1}. ${catalogLine(card)}\n     🪙 ${credits(price(card))}`,
        ),
        tips(prefix, `${action} <number or name>`),
      );
    }
    const matches = isMazokuId(buy)
      ? cards.filter((row) => row.id === buy)
      : named(cards, buy, (row) => row.name);
    if (matches.length > 1)
      fail(
        `More than one card in the shop matches ${quoted(buy)}. Open ${listed} and use a number.`,
      );
    const [offer] = matches;
    if (!offer)
      fail(`That offer is unavailable. See ${listed} for the current cards.`);
    wallet.debit(player, price(offer));
    const card = makeMazokuCard(offer);
    collection.cards.push(card);
    context.mazokuArt = offer.id;
    return `🛍️ Bought *${label(card)}* for ${credits(price(offer))}.\n📍 ${cardLocation(collection, card).text}`;
  }
  if (["getcard", "removecard"].includes(command)) {
    if (!context.isModerator)
      fail(
        `Only ${botPossessive(context.botName)} mods can grant or remove collectible cards.`,
      );
    const target = await wallet.target();
    const other = await wallet.account(target);
    const destination = inventory(other);
    if (command === "getcard") {
      if (!hasRoom(destination))
        fail("The recipient’s card collection is full.");
      const wanted = untagged(args).join(" ");
      if (!wanted) fail(`Use ${prefix}getcard <card name> @player.`);
      if (Object.hasOwn(catalog, plain(wanted)))
        destination.cards.push({
          id: id(),
          code: plain(wanted),
          locked: false,
        });
      else {
        const pick = catalogCard(
          context,
          collection,
          wanted,
          (number) => `getcard ${number} @player`,
        );
        if (!pick.card) return pick.reply;
        destination.cards.push(makeMazokuCard(pick.card));
      }
    } else {
      const wanted = untagged(args);
      if (wanted.at(-1)?.toLowerCase() !== "confirm")
        fail(
          `Use ${prefix}removecard <card> confirm @player, with the card's name, its deck number, or c and its collection number.`,
        );
      const card = pickCard(context, destination, wanted.slice(0, -1), {
        owner: "That player",
      });
      movable(card);
      extract(destination, card);
      wallet.save(target, other);
      context.mentions = [target];
      return `Removed *${label(card)}* from ${tag(target)}.`;
    }
    wallet.save(target, other);
    context.mentions = [target];
    return `🎁 Gave *${label(destination.cards.at(-1))}* to ${tag(target)}.`;
  }
  if (command === "fixdeck") {
    let removed = 0;
    const cards = new Set(collection.cards.map((card) => card.id));
    const clean = (rows) => {
      const valid = [...new Set(rows)]
        .filter((value) => cards.has(value))
        .slice(0, deckLimit);
      for (const key of valid) cards.delete(key);
      removed += rows.length - valid.length;
      return valid;
    };
    collection.deck = clean(collection.deck);
    for (const [name, slots] of Object.entries(collection.decks ?? {}))
      collection.decks[name] = clean(slots);
    return `Decks checked. Removed ${removed} invalid entries.`;
  }
  if (["scout", "superscout", "legendscout"].includes(command)) {
    if (!hasRoom(collection)) fail("Your card collection is full.");
    if ((collection.scoutedAt ?? 0) + 30_000 > now)
      fail("Wait 30 seconds before scouting again.");
    const fee = { scout: 1_000, superscout: 5_000, legendscout: 15_000 }[
      command
    ];
    if (player.wallet < fee) fail(`This scout costs ${credits(fee)}.`);
    if (!context.catalogData) {
      const candidates =
        command === "legendscout"
          ? ["UR", "UR", "UR", "S"]
          : command === "superscout"
            ? ["SR", "SSR", "UR"]
            : ["C", "R", "SR", "SSR"];
      return askCatalog((source, signal) =>
        source.draw([candidates[randomInt(candidates.length)]], signal),
      );
    }
    wallet.debit(player, fee);
    const card = { ...makeMazokuCard(context.catalogData[0]), scout: true };
    collection.cards.push(card);
    collection.scoutedAt = now;
    player.stats.scouts = (player.stats.scouts ?? 0) + 1;
    context.mazokuArt = card.mazoku.id;
    return panel(
      ["🧭 *SCOUTED A CARD*", cardLine(card)],
      `🪙 *Cost:* ${credits(fee)}`,
      tips(prefix, "scoutlist", "scoutbattle @player"),
    );
  }
  if (["scoutlist", "scoutgift", "scoutswap"].includes(command)) {
    const rows = collection.cards.filter((card) => card.scout);
    if (command === "scoutswap") {
      const left = rows[slot(first) - 1],
        right = rows[slot(second) - 1];
      if (!left || !right || args.length !== 2)
        fail(
          `Use ${prefix}scoutswap <number> <number> with numbers from ${prefix}scoutlist.`,
        );
      const a = collection.cards.indexOf(left),
        b = collection.cards.indexOf(right);
      [collection.cards[a], collection.cards[b]] = [
        collection.cards[b],
        collection.cards[a],
      ];
      return "Scout roster order updated.";
    }
    if (command === "scoutgift") {
      const wanted = untagged(args).join(" ");
      const offered =
        rows[slot(wanted) - 1] ??
        rows.find((card) => card.id === plain(wanted)) ??
        pickRow(
          rows.map((card, index) => ({ card, no: index + 1 })),
          wanted,
          (row) => cardName(row.card),
        )?.card;
      if (!offered || offered.locked || offered.listing || offered.auction)
        fail(
          `Choose an unlocked, unlisted scout by its number or name in ${prefix}scoutlist.`,
        );
      const receiver = await wallet.target();
      const other = await wallet.account(receiver);
      const destination = inventory(other);
      if (!hasRoom(destination)) fail("That player's collection is full.");
      extract(collection, offered);
      destination.cards.push(offered);
      wallet.save(receiver, other);
      context.mentions = [receiver];
      return "Gifted *" + label(offered) + "* to " + tag(receiver) + ".";
    }
    const list = summary(
      rows,
      first,
      (card, index) => `${index}. ${cardLine(card)}`,
    );
    const start = (slot(first ?? "1") - 1) * 10;
    const shown = rows.slice(start, start + 10);
    if (shown.length)
      context.deckArt = {
        title: "Scout roster",
        subtitle: `${rows.length} ${rows.length === 1 ? "scout" : "scouts"}`,
        footer: `${prefix}scoutgift <number> @player · ${prefix}scoutbattle @player`,
        start,
        cards: await showcaseCards(tx, shown),
      };
    return `🧭 *SCOUT ROSTER · ${rows.length}*\n\n${list}\n\n${tips(prefix, "scoutgift <number> @player", "scoutswap <number> <number>")}`;
  }
  if (command === "scoutbattle") {
    if (!context.isGroup) fail("Scout battles take place in a group.");
    const key = `scout-battle:${chat}`;
    const pending = await tx.get(key);
    const roster = (account) =>
      inventory(account)
        .cards.filter((card) => card.scout && !card.listing)
        .map((card) => {
          if (card.mazoku)
            return card.mazoku.type === "special"
              ? 7
              : { C: 1, R: 2, SR: 3, SSR: 4, UR: 6 }[card.mazoku.tier];
          const tier = cardTier(card);
          return tier === "S" ? 7 : tier;
        })
        .sort((a, b) => b - a)
        .slice(0, 3);
    if (first === "accept" || first === "cancel") {
      if (
        !pending ||
        pending.expires <= now ||
        (second && pending.id !== second) ||
        ![pending.from, pending.to].includes(actor)
      )
        fail("That scout challenge is no longer available to you.");
      if (first === "cancel") {
        tx.set(key, null);
        return "Scout battle cancelled.";
      }
      if (pending.to !== actor) fail("Only the invited player can accept.");
      const other = await wallet.account(pending.from);
      const mine = roster(player),
        theirs = roster(other);
      if (!mine.length || !theirs.length)
        fail("Both players need a scout card in their roster.");
      const score = (team) => team.reduce((total, power) => total + power, 0);
      const difference = score(mine) - score(theirs);
      if (pending.stake && difference) {
        wallet.settleScoutDuel(other, pending.stake, difference > 0);
        wallet.save(pending.from, other);
      }
      const result =
        difference === 0
          ? "Draw"
          : "Winner " +
            tag(difference > 0 ? actor : pending.from) +
            (pending.stake
              ? " · " + credits(2 * pending.stake) + " payout"
              : "");
      tx.set(key, null);
      context.mentions = [actor, pending.from];
      return `🧭 *Scout battle*\n${tag(pending.from)} · ${score(theirs)} power\n${tag(actor)} · ${score(mine)} power\n${result}`;
    }
    const target = await wallet.target();
    if (pending?.expires > now)
      fail("A scout challenge is already pending here.");
    if (!roster(player).length || !roster(await wallet.account(target)).length)
      fail("Both players need a scout card before battling.");
    const terms = args.filter((token) => !/^@\d+$/.test(token));
    const stake = terms.length ? Number(terms[0]) : 0;
    if (
      terms.length > 1 ||
      (terms.length && (!/^[1-9]\d{1,4}$/.test(terms[0]) || stake > 10000))
    )
      fail("Use scoutbattle [10–10000 NCR] @player.");
    if (stake && player.wallet < stake)
      fail("Your wallet cannot cover that stake.");
    const challenge = {
      id: id(),
      from: actor,
      to: target,
      expires: now + 120_000,
      stake,
    };
    tx.set(key, challenge);
    context.mentions = [target];
    buttons(
      ["Accept scout battle", `scoutbattle accept ${challenge.id}`],
      ["Decline battle", `scoutbattle cancel ${challenge.id}`],
    );
    context.cardFallback = "";
    return (
      "🧭 " +
      tag(target) +
      ", accept a scout battle? Your strongest three scouts count. " +
      (stake
        ? "Each stakes " +
          credits(stake) +
          " only when accepted. A draw costs nothing."
        : "No wager.") +
      "\n\n" +
      tips(prefix, "scoutbattle accept", "scoutbattle cancel")
    );
  }
  if (command === "cardcatalog") {
    // A bare number picks from the player's last search in this chat.
    const known = args.length === 1 && foundCard(collection, chat, slot(first));
    if (!known) return catalogSearch(context, collection);
    if (!context.catalogData)
      return askCatalog(async (source, signal) => ({
        card: await source.byId(known, signal),
      }));
    if (!context.catalogData.card) fail("No such card was found.");
    context.mazokuArt = known;
    return mazokuDetails(context.catalogData.card);
  }
  if (command === "deck")
    return deckCommand(tx, collection, context, player.name);
  if (["cards", "coll", "scard"].includes(command)) {
    let rows = collection.cards;
    if (command === "coll") rows = looseCards(collection);
    // -coll <number> or -coll info <number> shows that card's details.
    const collSlot =
      command === "coll" &&
      ((first === "info" && args.length === 2 && second) ||
        (/^\d+$/.test(first ?? "") && args.length === 1 && first));
    if (collSlot) {
      const card = isId(collSlot)
        ? rows.find((row) => row.id === collSlot)
        : rows[slot(collSlot) - 1];
      if (!card)
        fail(
          rows.length
            ? `Choose a card from 1–${rows.length} in ${prefix}coll.`
            : `Your collection is empty. Claim cards with ${prefix}spawncard.`,
        );
      return inspectCard(tx, card, context, collection);
    }
    const searching =
      command === "scard" ||
      (command === "coll" && first && first !== "page" && !/^\d+$/.test(first));
    if (searching) {
      const query = args
        .filter((arg) => !/^--page=/i.test(arg))
        .join(" ")
        .trim()
        .toLowerCase();
      const tier = mazokuFilter(query.replace(/^--tier=/, ""));
      if (!query) fail(`Use ${prefix}scard <name or rarity>.`);
      rows = rows.filter((card) => {
        if (tier)
          return card.mazoku
            ? matchesMazokuTier(card.mazoku, tier)
            : mazokuFilter(String(cardTier(card))) === tier;
        return `${cardName(card)} ${card.mazoku?.about ?? ""}`
          .toLowerCase()
          .includes(query);
      });
    }
    const captions = {
      cards: "My cards",
      coll: "Collection",
      scard: "Matching cards",
    };
    const page = searching
      ? args.find((arg) => /^--page=/i.test(arg))?.slice(7)
      : command === "coll"
        ? first === "page"
          ? second
          : undefined
        : first;
    if (command === "coll" && first === "page" && args.length !== 2)
      fail(`Use ${prefix}coll page <number>.`);
    const start = (Number(page ?? 1) - 1) * 10;
    // Browsing shows the page as one numbered picture. In -coll the numbers
    // count the collection; elsewhere each card shows what to type for it.
    const browsing = command === "coll" && !searching;
    const typed = (card) => cardLocation(collection, card).ref ?? "–";
    listButtons(
      context,
      browsing ? [MY_DECK, GET_CARD] : [MY_DECK, MY_COLLECTION],
      Number(page ?? 1),
      Math.ceil(rows.length / 10),
      (index) =>
        searching
          ? `${command} ${args.filter((arg) => !/^--page=/i.test(arg)).join(" ")} --page=${index}`
          : command === "coll"
            ? `coll page ${index}`
            : `${command} ${index}`,
    );
    const pages = Math.max(1, Math.ceil(rows.length / 10));
    const shown = rows.slice(start, start + 10);
    if (browsing && shown.length) {
      const owner = cleanOwner(player.name);
      context.deckArt = {
        title: owner ? `${owner}'s collection` : "Card collection",
        subtitle: `${rows.length} cards · page ${Number(page ?? 1)}/${pages}`,
        footer: `${prefix}coll <number> for details · ${prefix}t2deck <number> to add to your deck`,
        start,
        cards: await showcaseCards(tx, shown),
      };
    } else if (shown.length)
      context.deckArt = {
        title: searching ? "Matching cards" : "My cards",
        subtitle: `${rows.length} ${rows.length === 1 ? "card" : "cards"} · page ${Number(page ?? 1)}/${pages}`,
        footer: `${prefix}cardinfo <number> for details`,
        cards: (await showcaseCards(tx, shown)).map((card, index) => ({
          ...card,
          number: typed(shown[index]),
        })),
      };
    const footer =
      command === "coll"
        ? tips(prefix, "coll <number>", "coll page <number>", "t2deck <number>")
        : tips(prefix, "cardinfo <number or name>", "deck", "coll");
    return panel(
      [
        `🃏 *${captions[command].toUpperCase()} · ${rows.length}*`,
        !browsing &&
          rows.length > 0 &&
          "_Deck cards have plain numbers. Collection cards start with c._",
      ],
      summary(
        rows,
        page,
        (card, index) =>
          `${browsing ? `${index}.` : `*${typed(card)}* ·`} ${cardLine(card)}`,
      ),
      footer,
    );
  }
  if (command === "cardinfo") {
    const card = isId(first) ? cardById(collection, first) : null;
    if (card) return inspectCard(tx, card, context, collection);
    if (isMazokuId(first)) {
      if (!context.catalogData)
        return askCatalog(async (source, signal) => ({
          card: await source.byId(first, signal),
        }));
      const data = context.catalogData.card;
      if (!data) fail("That card was not found.");
      context.mazokuArt = data.id;
      return mazokuDetails(data);
    }
    // 3, c5, "deck 3" and "coll 5" are places in the player's own lists.
    if (/^(?:(?:deck|d|collection|coll|c)\s*)?#?\d{1,3}$/i.test(args.join(" ")))
      return inspectCard(
        tx,
        pickCard(context, collection, args),
        context,
        collection,
      );
    // A card name looks through the player's own cards first, so the reply
    // can say where that card is. Unowned names fall back to the catalog.
    const query = args.join(" ").trim().toLowerCase();
    if (query && !args.some((arg) => arg.startsWith("--"))) {
      const owned = collection.cards.filter((row) =>
        cardName(row).toLowerCase().includes(query),
      );
      const exact = owned.filter(
        (row) => cardName(row).toLowerCase() === query,
      );
      const matches = exact.length ? exact : owned;
      if (matches.length === 1)
        return inspectCard(tx, matches[0], context, collection);
      if (matches.length > 1) {
        cardGallery(
          context,
          matches,
          (row) => `cardinfo ${row.id}`,
          (row) => cardLocation(collection, row).text.replaceAll("*", ""),
        );
        listButtons(context, [MY_DECK, MY_COLLECTION]);
        return panel(
          `🔎 *Your cards matching ${quoted(args.join(" "))} · ${matches.length}*`,
          [
            ...matches.slice(0, 15).map((row) => {
              const { ref, text } = cardLocation(collection, row);
              return `*${ref ?? "–"}* · ${cardLine(row)}\n     📍 ${text}`;
            }),
            matches.length > 15 && `…and ${matches.length - 15} more.`,
          ],
          tips(prefix, "cardinfo <number>"),
        );
      }
    }
    const code = first;
    if (!Object.hasOwn(catalog, code))
      return catalogSearch(context, collection);
    const [name, tier] = catalog[code];
    return detailsText([
      `✨ *Name:* ${name}`,
      `🎖️ *Rarity:* ${rarityOf(tier)}`,
      `🔮 *Source:* ${botNameOf(context.botName)} · First Edition`,
    ]);
  }
  if (["spawncard", "spawnpack", "claim", "claimpack"].includes(command)) {
    if (command === "claim" || command === "claimpack") {
      const pending = collection.pending;
      const own =
        pending && pending.expires > now && pending.chat === chat && pending;
      // A plain -claim takes the player's own card first, then the group's.
      const dropKey = "card-drop:" + chat;
      const drop =
        command === "claim" && context.isGroup ? await tx.get(dropKey) : null;
      const coded = /^[a-f0-9]{8}$/.test(first ?? "");
      if (
        command === "claim" &&
        args.length <= 1 &&
        (coded || (!first && drop?.expires > now && (!own || own.pack)))
      ) {
        if (!drop || drop.expires <= now || (coded && drop.code !== first))
          fail("That group card has expired or was already claimed.");
        if (!hasRoom(collection)) fail("Your card collection is full.");
        const placed = receiveCards(collection, [drop.card], prefix);
        tx.set(dropKey, null);
        context.mazokuArt = drop.card.mazoku?.id;
        return panel(
          "🎴 *CLAIMED THE GROUP CARD*",
          cardLine(drop.card),
          `📍 ${placed}`,
        );
      }
      if (
        !pending ||
        pending.expires <= now ||
        pending.chat !== chat ||
        (first && pending.id !== first) ||
        args.length > 1 ||
        pending.pack !== (command === "claimpack")
      )
        fail(
          !pending || pending.expires <= now || pending.chat !== chat
            ? `There's nothing to claim here. Open a ${command === "claimpack" ? `pack with ${prefix}spawnpack` : `card with ${prefix}spawncard`} first.`
            : pending.pack !== (command === "claimpack")
              ? `Your open drop is a ${pending.pack ? `pack: use ${prefix}claimpack` : `single card: use ${prefix}claim`}.`
              : `That card is gone. Claim your open one with ${prefix}${command}.`,
        );
      if (!hasRoom(collection, pending.cards.length))
        fail("Your card collection is full.");
      wallet.debit(player, pending.cost);
      const placed = receiveCards(collection, pending.cards, prefix);
      delete collection.pending;
      const one = pending.cards.length === 1;
      if (one) context.mazokuArt = pending.cards[0].mazoku?.id;
      else
        context.deckArt = {
          title: "Card pack",
          subtitle: `${pending.cards.length} new cards`,
          footer: `${prefix}deck and ${prefix}coll show your cards`,
          cards: await showcaseCards(tx, pending.cards),
        };
      return panel(
        `🃏 *CLAIMED ${one ? "A CARD" : `${pending.cards.length} CARDS`}*`,
        pending.cards.map((card, index) =>
          one ? cardLine(card) : `${index + 1}. ${cardLine(card)}`,
        ),
        `📍 ${placed}`,
      );
    }
    if (collection.pending?.expires > now) {
      if (collection.pending.chat === chat && !args.length)
        return showDrop(context, collection.pending);
      fail(
        "Claim your pending drop in its original chat before opening another.",
      );
    }
    const pack = command === "spawnpack";
    const tier = /^--tier=/.test(first ?? "")
      ? mazokuFilter(first.slice(7))
      : undefined;
    if ((first && !tier) || args.length > 1 || (tier && pack))
      fail(
        `Use ${prefix}${command}${pack ? "" : " [--tier=C|R|SR|SSR|UR|S]"}.`,
      );
    if (!hasRoom(collection, pack ? 10 : 1))
      fail("Your card collection is full.");
    const cost = pack ? 3500 : tier ? cardPrice[tier] : 200;
    if (player.wallet < cost)
      fail(`This drop costs ${credits(cost)}. Top up your wallet first.`);
    if (!context.catalogData)
      return askCatalog(async (source, signal) => {
        if (!pack && !tier) return [await source.random(signal)];
        const regular = ["C", "R", "SR", "SSR"];
        const filters = pack
          ? [
              randomInt(2) ? "UR" : "S",
              ...Array.from(
                { length: 9 },
                () => regular[randomInt(regular.length)],
              ),
            ]
          : [tier];
        return source.draw(filters, signal);
      });
    const cards = context.catalogData.map(makeMazokuCard);
    const pending = {
      id: id(),
      pack,
      cards,
      cost,
      chat,
      expires: now + duration,
    };
    collection.pending = pending;
    return showDrop(context, pending);
  }
  if (command === "market") {
    const listings = (
      await numbered(tx, "card-market", (await tx.get("card-market")) ?? [])
    ).filter((row) => row.status === "open");
    if (first === "show" && args.length > 1) {
      const listing = pickRow(
        listings,
        args.slice(1).join(" "),
        (row) => row.name,
      );
      if (!listing)
        fail(`No open listing matches. See ${prefix}market for the numbers.`);
      const seller = await wallet.account(listing.seller);
      const card = cardById(inventory(seller), listing.card);
      if (card.listing !== listing.id) fail("The card is no longer listed.");
      if (listing.seller !== actor)
        buttons([
          `Buy for ${credits(listing.price)}`,
          `buycard ${listing.id} ${listing.price}`,
        ]);
      const detail = await inspectCard(tx, card, context);
      context.cardFallback = "";
      return panel(
        detail,
        [
          `🔢 *Listing:* ${listing.no}`,
          `🪙 *Market price:* ${credits(listing.price)}`,
        ],
        listing.seller !== actor && tips(prefix, `buycard ${listing.no}`),
      );
    }
    const page = slot(first ?? "1") || 1;
    const visible = await Promise.all(
      listings.slice((page - 1) * 10, page * 10).map(async (row) => {
        const owner = await wallet.account(row.seller);
        return {
          row,
          card: inventory(owner).cards.find((item) => item.id === row.card),
        };
      }),
    );
    const drawn = visible.filter(({ card }) => card);
    if (drawn.length)
      context.deckArt = {
        title: "Card market",
        subtitle: `${listings.length} ${listings.length === 1 ? "card" : "cards"} for sale`,
        footer: `${prefix}buycard <number>`,
        cards: (
          await showcaseCards(
            tx,
            drawn.map(({ card }) => card),
          )
        ).map((card, index) => ({
          ...card,
          number: drawn[index].row.no,
          note: credits(drawn[index].row.price),
        })),
      };
    listButtons(
      context,
      [MY_COLLECTION, GET_CARD],
      page,
      Math.ceil(listings.length / 10),
      (index) => `market ${index}`,
    );
    const cards = new Map(visible.map(({ row, card }) => [row.id, card]));
    return `🏪 *CARD MARKET*\n\n${summary(listings, first, (row) => {
      const card = cards.get(row.id);
      return `${row.no}. ${card ? cardLine({ ...card, listing: undefined }) : `*${row.name}*`}\n     🪙 ${credits(row.price)}`;
    })}\n\n${tips(prefix, "market show <number or name>", "buycard <number or name>")}`;
  }
  if (["salecard", "confirmsale", "cancelsale", "buycard"].includes(command)) {
    const listings = await numbered(
      tx,
      "card-market",
      (await tx.get("card-market")) ?? [],
    );
    if (command === "salecard") {
      const asked = args.at(-1);
      const price = /^[1-9]\d{0,5}$/.test(asked ?? "") ? Number(asked) : 0;
      if (args.length < 2 || !price || price > 100_000)
        fail(
          `Use ${prefix}salecard <card number or name> <price from 1 to 100,000 NCR>.`,
        );
      const card = pickCard(context, collection, args.slice(0, -1));
      movable(card);
      const active = listings.filter(
        (row) => row.status === "open" || row.expires > now,
      );
      if (
        active.length >= 80 ||
        active.filter((row) => row.seller === actor).length >= 5
      )
        fail("The market or your listing quota is full.");
      if (active.some((row) => row.seller === actor && row.card === card.id))
        fail("That card already has a listing.");
      const listing = {
        id: id(),
        seller: actor,
        card: card.id,
        name: cardName(card),
        price,
        status: "pending",
        expires: now + duration,
      };
      await numbered(tx, "card-market", [...active, listing]);
      buttons(
        ["Confirm sale", `confirmsale ${listing.id}`],
        ["Cancel", `cancelsale ${listing.id}`],
      );
      context.cardFallback = "";
      return panel(
        "🏷️ *SELL THIS CARD?*",
        [cardLine(card), `🪙 *Price:* ${credits(price)}`],
        `Put it on the market: \`${prefix}confirmsale\``,
      );
    }
    const current = listings.filter(
      (row) => row.status === "open" || row.expires > now,
    );
    const own = current.filter((row) => row.seller === actor);
    const words = args.join(" ");
    let listing;
    if (command === "confirmsale")
      // Without a number it is the sale the player was just asked about.
      listing = words
        ? pickRow(current, words, (row) => row.name)
        : own.findLast((row) => row.status === "pending");
    else if (command === "cancelsale") {
      listing = words
        ? (pickRow(own, words, (row) => row.name) ??
          pickRow(current, words, (row) => row.name))
        : (own.findLast((row) => row.status === "pending") ??
          (own.length === 1 ? own[0] : undefined));
      if (!listing && !words && own.length)
        fail(
          `Which sale? Send ${prefix}cancelsale with a number:\n\n${own.map((row) => `${row.no}. *${row.name}* · ${credits(row.price)}`).join("\n")}`,
        );
    } else {
      // A button also carries the price it showed. It can be typed too.
      const priced =
        args.length === 2 &&
        /^\d+$/.test(second) &&
        /^\d+$|^[a-f0-9]{12}$/.test(first);
      listing = pickRow(
        current.filter((row) => row.status === "open"),
        priced ? first : words,
        (row) => row.name,
      );
      if (listing && priced && second !== String(listing.price))
        fail("The offered price is no longer valid. Open the listing again.");
    }
    if (!listing)
      fail(
        words
          ? `No current listing matches. See ${prefix}market.`
          : `You have no sale to ${command === "confirmsale" ? "confirm" : "cancel"}.`,
      );
    if (command !== "buycard" && listing.seller !== actor)
      fail("Only the listing owner can do that.");
    if (command === "confirmsale") {
      if (listing.status !== "pending") fail("That listing is already active.");
      const card = cardById(collection, listing.card);
      movable(card);
      card.listing = listing.id;
      listing.status = "open";
      tx.set("card-market", listings);
      return panel(
        "🏷️ *ON THE MARKET*",
        [
          cardLine({ ...card, listing: undefined }),
          `🪙 *Price:* ${credits(listing.price)}`,
        ],
        `Others can buy it with \`${prefix}buycard ${listing.no}\``,
      );
    }
    if (command === "cancelsale") {
      const card = cardById(collection, listing.card);
      if (listing.status === "open") delete card.listing;
      tx.set(
        "card-market",
        listings.filter((row) => row.id !== listing.id),
      );
      return `Sale cancelled. You keep *${card.name}*.`;
    }
    if (listing.status !== "open" || listing.seller === actor)
      fail("Choose an open listing from another seller.");
    if (!hasRoom(collection)) fail("Your card collection is full.");
    const seller = await wallet.account(listing.seller);
    const other = inventory(seller);
    const card = cardById(other, listing.card);
    if (card.listing !== listing.id) fail("The card is no longer listed.");
    wallet.debit(player, listing.price);
    wallet.creditSeller(seller, listing.price);
    extract(other, card);
    delete card.listing;
    collection.cards.push(card);
    tx.set(
      "card-market",
      listings.filter((row) => row.id !== listing.id),
    );
    wallet.save(listing.seller, seller);
    return `🛍️ Bought *${label(card)}* for ${credits(listing.price)}.\n📍 ${cardLocation(collection, card).text}`;
  }
  if (["tradecard", "tradeconfirm", "tradecancel"].includes(command)) {
    const trades = await numbered(
      tx,
      "card-trades",
      ((await tx.get("card-trades")) ?? []).filter(
        (trade) => trade.expires > now,
      ),
    );
    const action =
      command === "tradecard"
        ? first === "confirm" || first === "cancel"
          ? first
          : "offer"
        : command === "tradeconfirm"
          ? "confirm"
          : "cancel";
    if (action === "offer") {
      if (!args.length) {
        const visible = trades.filter(
          (row) =>
            row.chat === chat &&
            (!row.to || [row.from, row.to].includes(actor)),
        );
        return panel(
          "🔁 *CARD TRADES*",
          visible
            .slice(0, 8)
            .map(
              (row) =>
                `${row.no}. *${row.label}*${row.price ? ` · ${credits(row.price)}` : ""}`,
            )
            .join("\n") || "_No open offers here._",
          [
            "*Swap with someone*",
            `\`${prefix}tradecard @player <your card> | <their card>\``,
          ],
          [
            "*Sell to someone*",
            `\`${prefix}tradecard @player <your card> ncr <price>\``,
          ],
          [
            "*Offer to the whole group*",
            `\`${prefix}tcard <your card> | <wanted name> | <rarity>\``,
          ],
          [
            "*Answer an offer*",
            `\`${prefix}tradeconfirm\` · \`${prefix}tradecancel\``,
            "_Add the offer's number if there are several._",
          ],
          CARD_HINT(prefix),
        );
      }
      if (trades.length >= 64 || trades.some((trade) => trade.from === actor))
        fail("Cancel your pending offer before starting a new trade.");
      const words = untagged(args);
      const terms = words
        .join(" ")
        .split("|")
        .map((part) => part.trim());
      const trade = { id: id(), from: actor, chat, expires: now + duration };
      let offered, detail;
      if (terms.length > 2) {
        const tier = mazokuFilter(terms[2]);
        if (
          !context.isGroup ||
          terms.length !== 3 ||
          !terms[1] ||
          terms[1].length > 100 ||
          !tier
        )
          fail(
            `Use ${prefix}tcard <your card> | <wanted name> | <C, R, SR, SSR, UR or S> in a group.`,
          );
        if (trades.some((row) => row.chat === chat && !row.to))
          fail("This group already has a public card offer.");
        offered = pickCard(context, collection, terms[0]);
        trade.wantedName = terms[1].normalize("NFC");
        trade.wantedTier = tier;
        detail = `Looking for *${trade.wantedName} · ${tier === "S" ? "Special" : tier}*.`;
      } else {
        trade.to = await wallet.target();
        const at = words.findIndex((word) => /^(?:sc|ncr)$/i.test(word));
        const purchase = at > 0 && at === words.length - 2;
        const [mine, theirs] = purchase
          ? [words.slice(0, at).join(" ")]
          : twoCards(words);
        if (!mine || (!purchase && !theirs))
          fail(
            `Use ${prefix}tradecard @player <your card> | <their card>, or ${prefix}tradecard @player <your card> ncr <price>.`,
          );
        offered = pickCard(context, collection, mine);
        if (purchase) {
          const asked = words.at(-1);
          const amount = /^[1-9]\d{0,5}$/.test(asked) ? Number(asked) : 0;
          if (amount < 1 || amount > 100_000)
            fail("Set a price of 1–100,000 NCR.");
          trade.price = amount;
          detail = `${tag(trade.to)}, buy it for ${credits(amount)}?`;
        } else {
          const wanted = pickCard(
            context,
            inventory(await wallet.account(trade.to)),
            theirs,
            { owner: "That player" },
          );
          movable(wanted);
          trade.wanted = wanted.id;
          detail = `${tag(trade.to)}, swap *${label(wanted)}* for it?`;
        }
        context.mentions = [trade.to];
      }
      movable(offered);
      trade.offered = offered.id;
      trade.label = label(offered);
      await numbered(tx, "card-trades", [...trades, trade]);
      buttons(
        ["Accept trade", `tradeconfirm ${trade.id}`],
        ["Cancel trade", `tradecancel ${trade.id}`],
      );
      context.cardFallback = "";
      return panel(["🔁 *CARD TRADE*", cardLine(offered)], detail, [
        tips(prefix, "tradeconfirm", "tradecancel"),
        "_The offer ends in five minutes._",
      ]);
    }
    const words = (command === "tradecard" ? args.slice(1) : args).join(" ");
    const here = trades.filter(
      (row) =>
        row.chat === chat &&
        (row.from === actor || !row.to || row.to === actor),
    );
    let trade;
    if (words) trade = pickRow(here, words, (row) => row.label ?? "");
    else {
      // The one offer this player can answer, or else the only one here.
      const able = here.filter((row) =>
        action === "confirm"
          ? row.from !== actor
          : row.from === actor || row.to === actor,
      );
      if (able.length > 1)
        fail(
          `Which offer? Send ${prefix}${command} with a number:\n\n${able.map((row) => `${row.no}. *${row.label}*`).join("\n")}`,
        );
      trade = able[0] ?? (here.length === 1 ? here[0] : undefined);
    }
    if (!trade) fail("That trade is unavailable in this chat.");
    if (action === "cancel" && !trade.to && trade.from !== actor)
      fail("Only the player who opened this offer can cancel it.");
    if (action === "confirm") {
      if (trade.from === actor || (trade.to && trade.to !== actor))
        fail("Only an eligible second player can accept this card trade.");
      const sender = await wallet.account(trade.from);
      const other = inventory(sender);
      const offered = cardById(other, trade.offered);
      movable(offered);
      if (trade.price) {
        if (!hasRoom(collection)) fail("Make room in your collection first.");
        wallet.debit(player, trade.price);
        wallet.creditSeller(sender, trade.price, "direct-card-sale");
      } else {
        const wanted = trade.to
          ? cardById(collection, trade.wanted)
          : collection.cards.find(
              (card) =>
                !card.locked &&
                !card.listing &&
                cardName(card).normalize("NFC").toLowerCase() ===
                  trade.wantedName.toLowerCase() &&
                (card.mazoku
                  ? matchesMazokuTier(card.mazoku, trade.wantedTier)
                  : mazokuFilter(String(cardTier(card))) === trade.wantedTier),
            );
        if (!wanted)
          fail("You do not own an unlocked card matching this offer.");
        movable(wanted);
        extract(collection, wanted);
        other.cards.push(wanted);
      }
      extract(other, offered);
      collection.cards.push(offered);
      wallet.save(trade.from, sender);
    }
    tx.set(
      "card-trades",
      trades.filter((row) => row.id !== trade.id),
    );
    if (action === "cancel") return "Trade cancelled.";
    return trade.price
      ? `🔁 Sale complete for ${credits(trade.price)}.`
      : "🔁 Trade complete. Both cards have been exchanged.";
  }
  if (command === "delcard") return deleteCards(tx, collection, context);
  if (command === "t2deck" || command === "t2coll") {
    const adding = command === "t2deck";
    const rows = adding
      ? looseCards(collection)
      : collection.deck.map((key) => cardById(collection, key));
    const list = `${prefix}${adding ? "coll" : "deck"}`;
    if (!args.length)
      fail(
        `Use ${prefix}${command} <number> with a number from ${list}, for example ${prefix}${command} 3. You can send several numbers, a card's name, or all.`,
      );
    const available = new Map(rows.map((card) => [card.id, card]));
    const selected =
      first === "all" && args.length === 1
        ? rows.slice(
            0,
            adding
              ? Math.max(0, deckLimit - collection.deck.length)
              : rows.length,
          )
        : args.every(
              (value) => isId(value.toLowerCase()) || /^\d+$/.test(value),
            )
          ? [
              ...new Set(
                args.map((value) =>
                  isId(value.toLowerCase())
                    ? available.get(value.toLowerCase())
                    : rows[slot(value) - 1],
                ),
              ),
            ]
          : [
              pickCard(context, collection, args, {
                from: adding ? "coll" : "deck",
              }),
            ].filter((card) => {
              if (!available.has(card.id))
                fail(
                  `*${cardName(card)}* is already in ${cardLocation(collection, card).text}.`,
                );
              return true;
            });
    if (!selected.length)
      fail(
        adding && collection.deck.length >= deckLimit
          ? "Your active deck is full."
          : "No eligible cards to move.",
      );
    if (selected.some((card) => !card))
      fail(
        `${adding ? "Your collection" : "Your deck"} has no card with that number. See ${list}.`,
      );
    if (adding && collection.deck.length + selected.length > deckLimit)
      fail("Your active deck is full.");
    const ids = new Set(selected.map((card) => card.id));
    collection.deck = adding
      ? [...collection.deck, ...ids]
      : collection.deck.filter((key) => !ids.has(key));
    // The card's new number, ready for the next command.
    const moved =
      selected.length === 1
        ? `*${cardName(selected[0])}*`
        : `${selected.length} cards`;
    return `Moved ${moved} ${adding ? "into your deck" : "into your collection"}.${selected.length === 1 ? `\n📍 ${cardLocation(collection, selected[0]).text}` : `\nSee ${prefix}${adding ? "deck" : "coll"}.`}`;
  }
  if (command === "lockcard") {
    const card = pickCard(context, collection, args);
    if (card.listing) fail("Unlist this card before updating its lock.");
    card.locked = !card.locked;
    return `${card.locked ? "🔒 Locked" : "🔓 Unlocked"} *${cardName(card)}*.`;
  }
  if (command === "swapcard") {
    const pair = twoCards(args);
    if (!pair.length)
      fail(
        `Use ${prefix}swapcard <number> <number> with numbers from ${prefix}deck, or two names with | between them.`,
      );
    const indexes = pair.map((value) =>
      collection.deck.indexOf(pickCard(context, collection, value).id),
    );
    if (indexes.some((i) => i < 0) || indexes[0] === indexes[1])
      fail("Choose two different cards from your active deck.");
    const [a, b] = indexes;
    [collection.deck[a], collection.deck[b]] = [
      collection.deck[b],
      collection.deck[a],
    ];
    return "Swapped those cards in your active deck.";
  }
  const words = untagged(args);
  if (!words.length) fail(`Use ${prefix}gcard <card number or name> @player.`);
  const card = pickCard(context, collection, words);
  movable(card);
  const recipient = await wallet.target();
  const other = await wallet.account(recipient);
  const destination = inventory(other);
  if (!hasRoom(destination)) fail("The recipient’s card collection is full.");
  extract(collection, card);
  destination.cards.push(card);
  wallet.save(recipient, other);
  context.mentions = [recipient];
  return `🎁 Sent *${label(card)}* to ${tag(recipient)}.`;
}
