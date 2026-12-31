import { botNameOf, botPossessive } from "../core/bot-name.js";
import {
  bar,
  cleanName,
  code,
  medal,
  panel,
  row,
  tips,
} from "../economy/format.js";
import {
  hpBar,
  ITEM_GROUPS,
  TYPE_ICONS,
  anItem,
  moveButton,
  itemGroup,
  itemName,
  monLine,
  natureText,
  moveLine,
  statusText,
  typeLine,
} from "./format.js";
import { randomBytes, randomUUID } from "node:crypto";
import { memberTags } from "../core/jid.js";
import { CommandError } from "../core/moderation.js";
import { GameStore, receiptText } from "../storage/game-store.js";
import {
  data,
  species,
  TYPES,
  lookup,
  createPokemon,
  stats,
  available,
  moveSlot,
  label,
  moveName,
  speciesName,
  title,
  restore,
  gain,
  keyOf,
  SHOP,
  EGGS,
  GYMS,
  STARTERS,
  roll,
  integer,
} from "./catalog.js";
import {
  ai,
  catchChance,
  effectiveness,
  round,
  selected,
  shakes,
  clean,
} from "./battle.js";
import {
  fail,
  profileKey,
  count,
  choose,
  ready,
  idle,
  add,
  mention,
  progress,
  credit,
  pay,
  formatMon,
} from "./player.js";
import {
  ADVENTURE_COMMANDS,
  migrate,
  adventure,
  completeAdventure,
} from "./adventure.js";
import {
  placeFor,
  showBattle,
  showBox,
  showMoves,
  showOne,
  showPair,
  showParty,
  showStarters,
  showTeam,
} from "./scenes.js";
import { evolutionNeeds, evolutionsFor } from "./evolution.js";
import {
  battleMenu,
  readyBall,
  throwLabel,
  howToPlay,
  howToStart,
  nextBlock,
  nextSteps,
  percent,
  stepButtons,
} from "./guide.js";
import { SUPPORTED_ABILITIES } from "./abilities.js";
import { WORLD } from "./world.js";

import {
  rankedRows,
  rankingKey,
  recordRanking,
} from "../core/group-rankings.js";

const battleKey = (chat) => `b:${chat}`;
const groupWildKey = (chat) => "group-wild:" + chat;
const randomSpecies = (pool, rng) => pool[integer(pool.length, rng)];
// Medicine works during a battle too; everything else waits.
const isMedicine = (id) =>
  Boolean(SHOP[id]?.heal || SHOP[id]?.cures || SHOP[id]?.revive);
const medicineText = (id) => {
  const { heal, cures, revive } = SHOP[id];
  if (revive) return `revives with ${revive * 100}% HP`;
  if (cures) return `cures ${cures}`;
  return heal > 999 ? "restores all HP and cures" : `+${heal} HP`;
};
// What a throw looked like, by how many of the four checks the ball held.
const BROKE_FREE = [
  "The ball missed!",
  "It broke free right away!",
  "It looked caught, but it broke free!",
  "So close! It broke free at the last moment!",
];
const minutes = (ms) => `${Math.max(1, Math.ceil(ms / 60_000))} min`;
// Read-only commands that work before a journey starts.
const PREVIEW_COMMANDS = new Set(["pokedex", "pokemart", "pmap", "adventure"]);
// Staff commands don't belong to a trainer, so they get no "what next" steps.
const STAFF_COMMANDS = new Set(["resetpokemon", "wilddrop"]);
const NOT_STARTED = "You haven't started your Pokémon journey yet.";
// Room left for the buttons' typed commands in a 4,000 character reply.
const GUIDE_LIMIT = 3600;

// A trainer on a leaderboard: a tag for members of this chat, else their name.
const ranked = (c, { key, name }) =>
  c.tags?.has(key) ? mention(c, c.tags.get(key)) : `*${name || "A trainer"}*`;
export class PokemonGame {
  constructor(store, config, { now = Date.now, rng = roll } = {}) {
    this.db = new GameStore(store, config);
    this.now = now;
    this.rng = rng;
  }
  dashboard(chat, week, signal) {
    return this.db.transaction(async (tx) => {
      const battle = await tx.get(battleKey(chat));
      const active =
        battle && battle.expires > this.now() && battle.result === null;
      return {
        match: active
          ? {
              kind: "pokemon",
              status: battle.pending ? "pending" : "active",
              players: battle.players,
              next: null,
              deadline: battle.expires,
              progress: battle.turn,
              lastMoveAt:
                battle.lastMoveAt ?? (battle.turn ? battle.updated : null),
              lastMove: battle.lastMove ?? null,
              mode: battle.mode,
            }
          : null,
        ranking: rankedRows(
          await tx.get(rankingKey(chat, week, "pokemon")),
          week,
          (a, b) =>
            b.wins - a.wins ||
            b.ratingChange - a.ratingChange ||
            a.losses - b.losses,
        ),
      };
    }, signal);
  }
  async dropWild(tx, chat, prefix) {
    const key = groupWildKey(chat);
    if ((await tx.get(key))?.expires > this.now()) return null;
    const found = randomSpecies(
      species.filter((entry) => !entry.legendary),
      this.rng,
    );
    tx.set(key, {
      code: randomBytes(4).toString("hex"),
      species: found.id,
      expires: this.now() + 300_000,
    });
    const c = { notes: {} };
    showOne(c, "WILD POKÉMON", found);
    return {
      text: panel(
        [
          `🌿 *A WILD ${found.name.toUpperCase()} APPEARED!*`,
          typeLine(found.types),
        ],
        "_The first trainer to answer gets to battle it._",
        `👉 ${code(prefix, "catch")} · open for 5 minutes`,
      ),
      scene: c.notes.scene,
    };
  }
  async scheduledDrop(chat, prefix, signal) {
    return this.db.transaction((tx) => this.dropWild(tx, chat, prefix), signal);
  }
  async handle(context) {
    // Phone keyboards capitalise: "throw Pokeball" means "throw pokeball".
    if (context.command !== "nickname")
      context = {
        ...context,
        args: context.args?.map((value) => value.toLowerCase()),
      };
    try {
      return await this.play(context);
    } catch (error) {
      // A refusal also says what to do instead, with buttons for it.
      if (
        error instanceof CommandError &&
        context.withControls &&
        !STAFF_COMMANDS.has(context.command)
      )
        error.interactive = await this.advice(context, error.message).catch(
          () => undefined,
        );
      throw error;
    }
  }
  // Text, buttons and mentions for one reply: the message, then what to do next.
  async guided(tx, player, c, text) {
    const steps =
      player && c.guide !== false
        ? await nextSteps(tx, player, c, this.now())
        : [];
    const controls = await this.controls(tx, player, c, steps);
    const room =
      GUIDE_LIMIT -
      text.length -
      (controls.sections ?? [])
        .flatMap((section) => section.rows)
        .reduce(
          (sum, item) => sum + item.text.length + item.command.length + 9,
          0,
        );
    let shown = steps,
      block = nextBlock(shown, c.prefix ?? "-");
    while (shown.length && block.length + 2 > room) {
      shown = shown.slice(0, -1);
      block = nextBlock(shown, c.prefix ?? "-");
    }
    const listed = new Set(shown.map((item) => item.command));
    return {
      text: block ? `${text}\n\n${block}` : text,
      mentions: c.tagged,
      ...(c.notes.scene ? { scene: c.notes.scene } : {}),
      ...controls,
      // The text already names the steps, so only the other buttons are typed
      // out for phones that can't show them.
      ...(steps.length && controls.fallbackText === undefined
        ? {
            fallbackText: controls.buttons
              .filter((item) => !listed.has(item.command))
              .map((item) => {
                const { typed = item.command } =
                  steps.find((step) => step.command === item.command) ?? {};
                return `${item.text}: ${c.prefix ?? "-"}${typed}`;
              })
              .join("\n"),
          }
        : {}),
    };
  }
  async advice(context, message) {
    if (!/^[1-9]\d{6,14}@s\.whatsapp\.net$/.test(context.actor ?? "")) return;
    return this.db.transaction(async (tx) => {
      const player = await tx.get(profileKey(context.actor));
      migrate(player);
      if (player?.busy?.expires <= this.now()) player.busy = null;
      const c = {
        ...context,
        args: context.args ?? [],
        prefix: context.prefix ?? "-",
        tagged: [],
        notes: {},
        failed: true,
      };
      return this.guided(
        tx,
        player,
        player ? c : { ...c, args: [] },
        player
          ? message
          : panel(message, howToStart(c.prefix), howToPlay(c.prefix)),
      );
    }, context.signal);
  }
  async play(context) {
    // Looked up first: a transaction must not wait for WhatsApp.
    if (
      context.command === "poketop" ||
      (context.command === "ranked" &&
        ["top", "leaderboard"].includes(context.args?.[0]))
    )
      context = { ...context, tags: await memberTags(context, profileKey) };
    return this.db.transaction(async (tx) => {
      const { actor, command, args = [], requestId } = context;
      if (
        requestId !== undefined &&
        (typeof requestId !== "string" ||
          !requestId.length ||
          requestId.length > 256)
      )
        fail("Cannot identify this request. Send a fresh command.");
      if (command === "wilddrop") {
        if (!context.isGroup || !context.isModerator)
          fail(
            `Only ${botPossessive(this.config)} mods can post wild drops, and only in groups.`,
          );
        if (args.length) fail("Use wilddrop without arguments.");
        return (
          (await this.dropWild(tx, context.chat, context.prefix ?? "-")) ?? {
            text: "A public wild encounter is already available here.",
          }
        );
      }
      if (!/^[1-9]\d{6,14}@s\.whatsapp\.net$/.test(actor ?? ""))
        fail(
          "Your WhatsApp phone identity is not available yet. Try again after the bot has synced contacts.",
        );
      if (command === "resetpokemon") {
        if (!context.isModerator)
          fail(
            `Only ${botPossessive(this.config)} mods can archive or restore a trainer.`,
          );
        const [action, ...terms] = args;
        if (
          !["archive", "restore"].includes(action) ||
          terms.at(-1) !== "confirm"
        )
          fail(
            "Use resetpokemon archive @trainer confirm, or resetpokemon restore @trainer confirm.",
          );
        const trainer = await context.target?.();
        if (!/^[1-9]\d{6,14}@s\.whatsapp\.net$/.test(trainer ?? ""))
          fail("Mention the trainer or reply to their message.");
        const key = profileKey(trainer);
        const archived = await tx.get("archived:" + key);
        const current = await tx.get(key);
        if (action === "restore") {
          if (!archived || current)
            fail("Restore requires an archive and an empty trainer slot.");
          tx.set(key, archived);
          tx.set("archived:" + key, null);
          return { text: "The trainer's archived journey was restored." };
        }
        if (!current || archived)
          fail("Archive requires a current journey and an empty archive slot.");
        if (current.busy?.expires > this.now())
          fail("Wait until the trainer's encounter or battle ends.");
        const trade = await tx.get("trade:" + key);
        if (trade) {
          tx.set("trade:" + key, null);
          tx.set("offer:" + trade.id, null);
        }
        tx.set("archived:" + key, { ...current, busy: null, recent: [] });
        tx.set(key, null);
        return {
          text: "Journey archived. Restore it before starting a new journey if needed.",
        };
      }
      if (command === "poketop") {
        if (args.length)
          fail("Use poketop without arguments to rank Pokédex completion.");
        const results = [];
        let after = "",
          entries;
        do {
          context.signal?.throwIfAborted();
          entries = await tx.page(after);
          for (const { key, value } of entries) {
            after = key;
            results.push({
              key,
              name: value.name,
              caught: value.dex?.length ?? 0,
            });
            results.sort(
              (a, b) => b.caught - a.caught || a.key.localeCompare(b.key),
            );
            if (results.length > 10) results.pop();
          }
        } while (entries.length === 100);
        const c = { ...context, tagged: [] };
        return {
          text: panel(
            "🏆 *POKÉDEX LEADERS*",
            results.length
              ? results.map(
                  (entry, i) =>
                    `${medal(i)} ${ranked(c, entry)} · ${entry.caught} species`,
                )
              : "_No active trainers yet._",
          ),
          mentions: c.tagged,
        };
      }
      const key = profileKey(actor);
      let player = await tx.get(key);
      migrate(player);
      const old = requestId && player?.recent?.find((r) => r.id === requestId);
      if (old)
        return context.withControls
          ? { text: old.text, mentions: old.mentions }
          : old.text;
      // Everyone this reply tags, and what just happened (a catch, a hatched
      // egg). Copies of the context share both.
      context = { ...context, tagged: [], notes: {} };
      if (player?.busy && player.busy.expires <= this.now()) player.busy = null;
      const output = async (text) =>
        context.withControls
          ? this.guided(tx, player, { ...context, args }, text)
          : text;
      if (context.guard) {
        const [kind, id, turn, pending] = context.guard;
        if (kind === "b") {
          const battle = player && (await this.current(tx, player, context));
          if (
            !battle ||
            battle.id !== id ||
            battle.turn !== turn ||
            Number(battle.pending) !== pending
          )
            fail(
              "These battle buttons are out of date. Request catch or battle status for fresh controls.",
            );
        } else if (kind === "e") {
          if (
            command !== "egg" ||
            args[0] !== "hatch" ||
            player?.eggs[Number(args[1]) - 1]?.id !== id
          )
            fail(
              "This egg button is out of date. Request egg list for fresh controls.",
            );
        } else fail("Unknown game control. Request a fresh Pokémon menu.");
      }
      let text;
      if (command === "pokemon")
        return output(this.help(context.prefix ?? "-", player));
      if (command === "startjourney") {
        if (player)
          fail(
            "You already have a journey. Use party or pc to see your Pokémon.",
          );
        if (!args.length || args[0] === "page") {
          const page = args[0] === "page" ? count(args[1], 3) : 1;
          showStarters(
            context,
            STARTERS.slice((page - 1) * 9, page * 9),
            page,
            3,
          );
          return output(
            panel(
              [
                "🌱 *CHOOSE YOUR STARTER*",
                "_It joins you at Lv.5 and leads your party._",
              ],
              howToStart(context.prefix ?? "-").slice(1),
            ),
          );
        }
        const s = lookup(args[0]);
        if (!STARTERS.includes(s.id))
          fail("Choose one of the listed starter Pokémon.");
        player = {
          version: 1,
          coins: 2500,
          party: [createPokemon(s.id, 5, this.rng)],
          pc: [],
          dex: [s.id],
          bag: { pokeball: 10, potion: 3 },
          eggs: [],
          rating: 1000,
          wins: 0,
          losses: 0,
          recent: [],
          busy: null,
        };
        migrate(player);
        showOne(context, "YOUR STARTER", player.party[0]);
        text = panel(
          [
            "🌱 *YOUR JOURNEY BEGINS*",
            `_With ${label(player.party[0])} at your side!_`,
          ],
          [
            "🎁 *Starter pack*",
            "💰 2,500 NC · 🔴 10 Poké Balls · 💊 3 Potions",
          ],
          howToPlay(context.prefix ?? "-"),
          `_Lost? Send \`${context.prefix ?? "-"}pokemon\` any time and I'll tell you your next step._`,
        );
      } else {
        if (!player && PREVIEW_COMMANDS.has(command)) {
          // Guides, lookups, the shop and the map work before a journey so
          // new players can look around first. Nothing is saved, and the
          // reply carries the starter picker.
          const guest = {
            version: 1,
            coins: 0,
            party: [],
            pc: [],
            dex: [],
            bag: {},
            eggs: [],
            rating: 1000,
            wins: 0,
            losses: 0,
            recent: [],
            busy: null,
          };
          migrate(guest);
          const preview = await this.command(tx, guest, { ...context, args });
          return output(
            panel(preview, howToStart(context.prefix ?? "-").slice(0, 2)),
          );
        }
        if (!player)
          fail(
            context.withControls
              ? NOT_STARTED
              : `${NOT_STARTED} Use ${context.prefix ?? "-"}startjourney.`,
          );
        text = await this.command(tx, player, { ...context, args });
      }
      if (text.length > 4000)
        throw new Error("Game reply exceeds the message limit");
      if (requestId) {
        player.recent = (player.recent ?? []).filter(
          (r) => r.at === undefined || this.now() - r.at <= 120000,
        );
        if (player.recent.length >= 128)
          fail("Too many recent game actions. Wait two minutes and retry.");
        player.recent = [
          ...(player.recent ?? []),
          {
            id: requestId,
            text: receiptText(text),
            at: this.now(),
            ...(context.tagged.length ? { mentions: context.tagged } : {}),
          },
        ];
      }
      // Leaderboards show this name; WhatsApp IDs are only stored as hashes.
      const name = cleanName(context.senderName);
      if (name) player.name = name;
      tx.set(key, player);
      return output(text);
    }, context.signal);
  }
  // Buttons for a reply. They come from the same steps the text shows, plus the
  // page buttons and move choices a screen needs.
  async controls(tx, p, c, steps) {
    const action = (text, command, extra = {}) => ({ text, command, ...extra });
    if (!p) {
      const page = c.args?.[0] === "page" ? count(c.args[1], 3) : 1;
      const rows = STARTERS.slice((page - 1) * 9, page * 9).map((id) =>
        action(speciesName(id), `startjourney ${data.pokemon[id].name}`),
      );
      const buttons = [];
      if (page > 1)
        buttons.push(
          action("Previous starters", `startjourney page ${page - 1}`),
        );
      if (page < 3)
        buttons.push(action("More starters", `startjourney page ${page + 1}`));
      return {
        listTitle: "Choose starter",
        compactList: true,
        sections: [{ title: `Starters · ${page}/3`, rows }],
        buttons,
      };
    }
    const next = stepButtons(steps);
    const b = p.busy?.chat === c.chat ? await tx.get(battleKey(c.chat)) : null;
    if (b && b.id === p.busy.id && b.expires > this.now())
      return this.battleControls(p, c, b, next);
    // Page buttons first, then as many next steps as still fit.
    const paged = (pages, page, name) => [
      ...(page > 1
        ? [action(`Previous ${name}`, `${c.command} ${page - 1}`)]
        : []),
      ...(page < pages
        ? [action(`More ${name}`, `${c.command} ${page + 1}`)]
        : []),
    ];
    if (c.command === "pc" && !c.failed)
      return {
        buttons: [
          ...paged(
            Math.max(1, Math.ceil(p.pc.length / 10)),
            Number(c.args[0] ?? 1),
            "PC pages",
          ),
          ...next,
        ].slice(0, 3),
      };
    if (c.command === "pokemart" && c.args[0] !== "item" && !c.failed) {
      const entries = Object.entries(SHOP).filter(([, item]) => item.price);
      const pages = Math.ceil(entries.length / 8);
      const page = c.args[0] === "page" ? count(c.args[1], pages) : 1;
      return {
        listTitle: "Choose item",
        compactList: true,
        sections: [
          {
            title: `PokéMart · ${page}/${pages}`,
            rows: entries
              .slice((page - 1) * 8, page * 8)
              .map(([key, item]) =>
                action(`${key} · ${item.price} NC`, `pokemart item ${key}`),
              ),
          },
        ],
        buttons: [
          ...(page > 1
            ? [action("Previous items", `pokemart page ${page - 1}`)]
            : []),
          ...(page < pages
            ? [action("More items", `pokemart page ${page + 1}`)]
            : []),
        ],
      };
    }
    if (next.length > 3) return { quickChoices: true, buttons: next };
    return { buttons: next };
  }
  // What Nayra suggests, then your Pokémon's own moves, Bag, Pokémon and Run.
  // Opening Fight, Bag or Pokémon shows only that menu's choices.
  battleControls(p, c, b, next) {
    const mine = (text, command) => ({ text, command, onlyActor: true });
    const guard = ["b", b.id, b.turn, Number(b.pending)];
    const side = b.players.indexOf(c.actor);
    if (b.pending || b.picks[side]) return { guard, buttons: next };
    const wild = b.mode === "wild",
      lead = b.teams[side][b.active[side]];
    // These only open a screen, so an older message's button is fine too.
    const view = (text, command) => ({
      text,
      command,
      guard: undefined,
      ...(b.players[1] ? {} : { onlyActor: true }),
    });
    const back = view("Back", "battle status");
    // The menus' text already gives the typed commands.
    const menu = (buttons) => ({
      guard,
      quickChoices: true,
      buttons: [...buttons.slice(0, 9), back],
      fallbackText: "",
    });
    const open = !c.failed && battleMenu(c);
    const usable = lead.moves.flatMap((m, i) =>
      m.pp > 0 ? [mine(moveButton(m), `battle fight ${i + 1}`)] : [],
    );
    const moves = usable.length ? usable : [mine("Struggle", "battle fight 1")];
    // A weak wild Pokémon can be caught right from here.
    const ball = readyBall(p, b, this.now());
    const toss = ball ? [mine(throwLabel(ball), `throw ${ball.id}`)] : [];
    if (open === "fight") return menu([...moves, ...toss]);
    if (open === "bag" && !b.players[1]) {
      const { balls, medicine } = this.supplies(p, b);
      return menu([
        ...balls
          .slice(0, 5)
          .map(({ id, chance }) =>
            mine(`${itemName(id)} · ${percent(chance)}`, `throw ${id}`),
          ),
        ...medicine
          .filter((item) => item.useful)
          .slice(0, 4)
          .map(({ id, owned }) =>
            mine(`${itemName(id)} ×${owned}`, `battle item ${id}`),
          ),
      ]);
    }
    const others = b.teams[side].flatMap((m, i) =>
      m.hp > 0 && i !== b.active[side]
        ? [mine(`${label(m)} · Lv.${m.level}`, `battle switch ${i + 1}`)]
        : [],
    );
    if (open === "team") return menu(others);
    // The suggested move leads, looking like the others.
    const [first] = next;
    const slot = /^(?:catch|battle) fight ([1-4])$/.exec(first?.command)?.[1];
    const same = moves.find((move) => move.command === `battle fight ${slot}`);
    // Two trainers share the message, so it can't show one side's moves:
    // whoever taps Fight opens their own.
    return {
      guard,
      quickChoices: true,
      fallbackText: "",
      buttons: [
        ...(first ? [same ? { ...first, text: same.text } : first] : []),
        ...(b.players[1]
          ? [view("⚔️ Fight", "battle fight")]
          : [
              ...moves.filter((move) => move !== same),
              ...toss.filter((move) => move.command !== first?.command),
            ]),
        ...(b.players[1] ? [] : [view("🎒 Bag", "battle bag")]),
        ...(others.length || b.players[1]
          ? [view("🔄 Pokémon", "battle switch")]
          : []),
        ...(wild && !next[0]?.command.startsWith("prun")
          ? [mine("🏃 Run", "battle run")]
          : []),
      ],
    };
  }
  // What the bag holds for this battle: balls, best chance first, and medicine.
  supplies(p, b) {
    const wild = b.mode === "wild" ? b.teams[1][b.active[1]] : null,
      lead = b.teams[0][b.active[0]];
    const owned = Object.keys(SHOP).filter((id) => p.bag[id] > 0);
    return {
      balls: wild
        ? owned
            .filter((id) => SHOP[id].ball)
            .map((id) => ({
              id,
              owned: p.bag[id],
              chance: catchChance(id, wild, {
                now: this.now(),
                rng: () => 0.5,
              }),
            }))
            .sort((x, y) => y.chance - x.chance)
        : [],
      medicine: owned.filter(isMedicine).map((id) => ({
        id,
        owned: p.bag[id],
        // Would do something right now.
        useful: SHOP[id].revive
          ? b.teams[0].some((mon) => mon.hp <= 0)
          : SHOP[id].cures
            ? lead.status === SHOP[id].cures
            : lead.hp < stats(lead)[0] || Boolean(SHOP[id].cure && lead.status),
      })),
    };
  }
  // The Fight, Bag or Pokémon menu, in words.
  battleMenuText(p, c, b, open) {
    const prefix = c.prefix ?? "-";
    const side = b.players.indexOf(c.actor);
    if (b.pending) fail("Accept the challenge before playing a turn.");
    if (b.picks[side])
      fail("Your action is already locked. Wait for the other trainer.");
    const lead = b.teams[side][b.active[side]],
      foe = b.teams[1 - side][b.active[1 - side]];
    if (open === "fight") {
      showMoves(c, b, side);
      const ball = readyBall(p, b, this.now());
      const strength = ({ id }) => {
        const move = data.moves[id];
        if (!move.power) return "";
        const n = effectiveness(move.type, foe);
        return n === 0
          ? "\n      🚫 No effect"
          : n > 1
            ? "\n      🔺 Super effective"
            : n < 1
              ? "\n      🔻 Not very effective"
              : "";
      };
      return panel(
        `⚔️ *What should ${label(lead)} use on ${label(foe)}?*`,
        lead.moves.map((m, i) => `${moveLine(m, i)}${strength(m)}`),
        [
          `👉 ${code(prefix, "battle fight <1-4>")}`,
          ball &&
            `🔴 Or throw ${anItem(ball.id, true)} · ${percent(ball.chance)} chance · ${code(prefix, `throw ${ball.id}`)}`,
        ],
      );
    }
    if (open === "bag") {
      if (b.players[1])
        fail("Items can't be used in a battle between trainers.");
      const { balls, medicine } = this.supplies(p, b);
      showBattle(c, b, `What will you use? ${label(lead)} is waiting!`);
      return panel(
        "🎒 *YOUR BAG*",
        b.mode === "wild" && [
          `🔴 *Poké Balls* · chance to catch ${label(foe)}`,
          ...(balls.length
            ? balls.map(
                ({ id, owned, chance }) =>
                  `• *${itemName(id)}* ×${owned} · ${percent(chance)} · ${code(prefix, `throw ${id}`)}`,
              )
            : [`_None left. Get some with_ ${code(prefix, "pbuy pokeball")}`]),
        ],
        [
          "💊 *Medicine* · uses your turn",
          ...(medicine.length
            ? medicine.map(
                ({ id, owned }) =>
                  `• *${itemName(id)}* ×${owned} · ${medicineText(id)} · ${code(prefix, `battle item ${id}`)}`,
              )
            : [`_None left. Get some with_ ${code(prefix, "pbuy potion")}`]),
        ],
        medicine.length > 0 &&
          b.teams[0].length > 1 &&
          `_For a teammate, add its slot:_ ${code(prefix, `battle item ${medicine[0].id} 2`)}`,
      );
    }
    showTeam(c, b, side);
    return b.teams[side].some((m, i) => m.hp > 0 && i !== b.active[side])
      ? panel(
          "🔄 *WHO GOES IN?*",
          b.teams[side].map((m, i) => monLine(m, i)).join("\n\n"),
          `_The other side still gets its turn._\n👉 ${code(prefix, "battle switch <slot>")}`,
        )
      : "No other healthy Pokémon can switch in.";
  }
  // The guide starts with what this trainer should do now; the command list
  // follows for people who want to look around.
  help(prefix, p) {
    const line = (...commands) =>
      commands.map((command) => `\`${prefix}${command}\``).join(" · ");
    return panel(
      [
        `🎮 *${botNameOf(this.config).toUpperCase()} POKÉMON*`,
        "_Catch, train and battle. NC is game-only currency._",
      ],
      p
        ? [
            row("📍", "You are in", WORLD[p.rpg.location].name),
            row(
              "🎒",
              "Party",
              `${p.party.length}/6 · best Lv.${Math.max(...p.party.map((m) => m.level))}`,
            ),
            row(
              "🏅",
              "Badges",
              `${p.rpg.badges.length}/8 · 📖 ${p.dex.length} species · 💰 ${p.coins.toLocaleString("en-US")} NC`,
            ),
          ]
        : howToStart(prefix),
      howToPlay(prefix),
      ["🗺️ *Story*", line("adventure", "travel <exit>", "quests", "pgym")],
      [
        "🎒 *Your Pokémon*",
        line("party [slot]", "pc", "learn <slot>", "evolve <slot>", "pokedex"),
      ],
      [
        "🛒 *Items & eggs*",
        line("pokemart", "pbuy <item>", "bag", "pdaily", "egg shop"),
      ],
      [
        "⚔️ *With friends*",
        line("battle challenge @user", "ranked @user", "trade", "tournament"),
      ],
      `📂 _Every command:_ \`${prefix}menu pokemon\``,
    );
  }
  async load(tx, actor) {
    const p = await tx.get(profileKey(actor));
    if (!p) fail("Both trainers must start their journeys first.");
    migrate(p);
    if (p.busy?.expires <= this.now()) p.busy = null;
    return p;
  }
  async current(tx, p, context) {
    if (!p.busy || p.busy.chat !== context.chat)
      fail("You have no active encounter or challenge in this chat.");
    const b = await tx.get(battleKey(context.chat));
    if (!b || b.id !== p.busy.id || b.expires <= this.now())
      fail("This encounter or challenge has expired.");
    if (!b.players.includes(context.actor))
      fail("Only this encounter's trainer or the challenged player can act.");
    for (const actor of b.players.filter(Boolean)) {
      const other = await this.load(tx, actor);
      if (other.busy?.id !== b.id) fail("This battle is no longer active.");
    }
    return b;
  }
  async saveBattle(tx, b) {
    b.updated = this.now();
    b.expires = this.now() + (b.pending ? 120_000 : 600_000);
    for (let i = 0; i < b.players.length; i++) {
      const actor = b.players[i];
      if (!actor) continue;
      const p = await this.load(tx, actor);
      p.busy = { id: b.id, chat: b.chat, expires: b.expires };
      if (!b.pending) p.party = structuredClone(b.teams[i]).map(clean);
      tx.set(profileKey(actor), p);
    }
    tx.set(battleKey(b.chat), b);
  }
  async begin(
    tx,
    p,
    context,
    { mode, enemy, target = null, gym = null, story = null, tournament = null },
  ) {
    idle(p);
    ready(p);
    const existing = await tx.get(battleKey(context.chat));
    if (existing && existing.expires > this.now())
      fail("Another encounter or battle is already active in this chat.");
    const opponent = target ? await this.load(tx, target) : null;
    if (opponent) {
      idle(opponent);
      ready(opponent);
      if (target === context.actor) fail("Choose another trainer.");
      if (mode === "ranked") {
        const power = (player) =>
          Math.max(
            ...player.party.filter((mon) => mon.hp > 0).map((mon) => mon.level),
          );
        if (
          Math.abs(p.rating - opponent.rating) > 400 ||
          Math.abs(power(p) - power(opponent)) > 15
        )
          fail(
            "Ranked opponents must be within 400 Elo and 15 levels of their strongest healthy Pokémon. Use a friendly battle otherwise.",
          );
        const pair = [profileKey(context.actor), profileKey(target)]
          .sort()
          .join(":");
        const last = await tx.get(`ranked:${pair}`);
        if (last !== null && this.now() - last < 1800000)
          fail(
            "Ranked rematches with this trainer are limited to once every 30 minutes.",
          );
      }
    }
    const teams = [
      structuredClone(p.party),
      structuredClone(opponent?.party ?? enemy),
    ];
    const b = {
      id: randomUUID(),
      mode,
      chat: context.chat,
      players: [context.actor, target],
      teams,
      active: teams.map((t) => t.findIndex((m) => m.hp > 0)),
      pending: Boolean(target),
      picks: [null, null],
      turn: 0,
      result: null,
      gym,
      story,
      tournament,
      place: placeFor(p.rpg?.location, mode),
    };
    await this.saveBattle(tx, b);
    Object.assign(p, await tx.get(profileKey(context.actor)));
    return b;
  }
  // The battle as it stands. `line` is what the picture says; `brief` leaves
  // out the moves, which the Fight menu lists.
  status(b, c, { line, brief = false } = {}) {
    const prefix = c.prefix ?? "-";
    const ask = b.players[1]
      ? "Both trainers, choose your moves!"
      : `What will ${label(b.teams[0][b.active[0]])} do?`;
    showBattle(c, b, line ?? ask);
    const who = (i) => mention(c, b.players[i]);
    if (b.pending)
      return panel(
        `⚔️ *${b.mode.toUpperCase()} CHALLENGE*`,
        `${who(0)} 🆚 ${who(1)}`,
        `⏳ _Expires in ${minutes(b.expires - this.now())}_`,
      );
    const titles = {
      wild: "WILD BATTLE",
      gym: "GYM BATTLE",
      ranked: "RANKED BATTLE",
    };
    const sides = b.teams.map((team, i) => {
      const p = team[b.active[i]];
      return [
        b.players[1] && `🎮 ${who(i)}`,
        `${b.mode === "wild" && i ? "🌿" : i ? "🔴" : "🔵"} *${label(p)}*${p.shiny ? " ✨" : ""} · Lv.${p.level}`,
        !brief && `      ${typeLine(data.pokemon[p.species].types)}`,
        `❤️ ${hpBar(p.hp, stats(p)[0])}${statusText(p.status)}`,
      ];
    });
    const moves = (i) => {
      const p = b.teams[i][b.active[i]];
      return [
        `🎯 *${b.players[1] ? `${label(p)}'s moves` : "Your moves"}*`,
        ...p.moves.map(moveLine),
      ];
    };
    return panel(
      !brief &&
        `⚔️ *${titles[b.mode] ?? `${b.mode.toUpperCase()} BATTLE`}* · Turn ${b.turn + 1}`,
      sides[0],
      sides[1],
      !brief && moves(0),
      !brief && b.players[1] && moves(1),
      [
        `❓ *${ask}*`,
        [
          `⚔️ ${code(prefix, "battle fight")}`,
          !b.players[1] && `🎒 ${code(prefix, "battle bag")}`,
          `🔄 ${code(prefix, "battle switch")}`,
          b.mode === "wild" && `🏃 ${code(prefix, "battle run")}`,
        ]
          .filter(Boolean)
          .join(" · "),
      ],
      b.players[1] &&
        b.picks
          .map(
            (pick, i) =>
              `${pick ? "✅" : "⏳"} ${who(i)} ${pick ? "is ready" : "is choosing"}`,
          )
          .join("\n"),
    );
  }
  async finish(tx, b, result, { caught = false, reward = true, c } = {}) {
    const players = await Promise.all(
      b.players.map((a) => (a ? this.load(tx, a) : null)),
    );
    const p = players[0];
    if (caught) {
      const wild = clean(structuredClone(b.teams[1][0]));
      add(p, wild);
      if (c?.notes) c.notes.caught = wild.id;
      progress(p, 100);
    }
    let notes = "";
    if (b.mode === "ranked" && typeof result === "number" && reward) {
      tx.set(
        `ranked:${b.players.map(profileKey).sort().join(":")}`,
        this.now(),
      );
      const winner = players[result],
        loser = players[1 - result];
      const delta = Math.max(
        1,
        Math.round(
          32 * (1 - 1 / (1 + 10 ** ((loser.rating - winner.rating) / 400))),
        ),
      );
      const loss = Math.min(delta, loser.rating);
      winner.rating += delta;
      loser.rating -= loss;
      await recordRanking(
        tx,
        b.chat,
        this.now(),
        "pokemon",
        [
          [b.players[result], { wins: 1, losses: 0, ratingChange: delta }],
          [b.players[1 - result], { wins: 0, losses: 1, ratingChange: -loss }],
        ],
        (previous, score) => ({
          wins: (previous?.wins ?? 0) + score.wins,
          losses: (previous?.losses ?? 0) + score.losses,
          ratingChange: (previous?.ratingChange ?? 0) + score.ratingChange,
        }),
      );
      winner.wins++;
      loser.losses++;
      notes = `\nElo: ${winner.rating} (+${delta}) / ${loser.rating} (−${delta}).`;
    }
    if (b.mode === "gym" && result === 0 && reward) {
      const gymKey = `gym:${b.chat}:${b.gym}`;
      const gym = await tx.get(gymKey);
      if (!gym || gym.holder !== b.players[0]) {
        const defender = structuredClone(b.teams[0][b.active[0]]);
        restore(defender);
        clean(defender);
        tx.set(gymKey, { holder: b.players[0], defender, defenses: 0 });
      }
      const badge = `${b.chat}:${b.gym}`;
      p.badges ??= [];
      if (!p.badges.includes(badge)) {
        p.badges.push(badge);
        credit(p, 1000);
        notes += "\nNew badge · +1,000 NC.";
      }
    } else if (b.mode === "gym" && result === 1 && reward) {
      const k = `gym:${b.chat}:${b.gym}`,
        g = await tx.get(k);
      if (g) {
        g.defenses++;
        tx.set(k, g);
      }
    }
    notes += await completeAdventure(this, tx, b, players, result, reward, c);
    for (let i = 0; i < players.length; i++) {
      const trainer = players[i];
      if (!trainer) continue;
      const team = new Map(
        b.teams[i].map((m) => [m.id, clean(structuredClone(m))]),
      );
      trainer.party = trainer.party.map((m) => team.get(m.id) ?? m);
      trainer.busy = null;
      if (result === i && reward && !b.players[1]) {
        // Catching gives its own rewards (the captured Pokémon, 100 NC and
        // 100 egg steps) but does not count as a defeated battle for XP/EVs.
        if (!caught) {
          const mon = trainer.party.find(
            (m) => m.id === b.teams[i][b.active[i]].id,
          );
          if (mon && mon.hp > 0) {
            const before = mon.level,
              xp = mon.xp;
            for (const defeated of b.teams[1 - i]) gain(mon, defeated);
            if (mon.xp > xp)
              notes += `\n⭐ ${label(mon)} got ${(mon.xp - xp).toLocaleString("en-US")} XP.`;
            if (mon.level > before)
              notes += `\n⭐ ${label(mon)} grew to Lv.${mon.level}!`;
          }
          progress(trainer, 150);
        }
        if (b.mode === "wild") {
          credit(trainer, 100);
          notes += "\n💰 +100 NC.";
        }
      }
      tx.set(profileKey(b.players[i]), trainer);
    }
    tx.set(battleKey(b.chat), null);
    return notes;
  }
  // Who won, in words: the trainer against the game, or a tag between players.
  verdict(b, result, c) {
    if (result === "draw") return "🤝 *It's a draw!*";
    if (b.players[1]) return `🏆 ${mention(c, b.players[result])} *won!*`;
    return result === 0 ? "🏆 *You won!*" : "💀 *You lost this one.*";
  }
  async act(tx, p, c, action) {
    const b = await this.current(tx, p, c);
    if (b.pending) fail("Accept the challenge before playing a turn.");
    const side = b.players.indexOf(c.actor);
    if (b.picks[side])
      fail("Your action is already locked. Wait for the other trainer.");
    if (action.kind === "move")
      selected(b.teams[side][b.active[side]], action.slot);
    else if (action.kind === "switch") {
      const mon = choose(b.teams[side], action.slot);
      if (mon.hp <= 0 || action.slot - 1 === b.active[side])
        fail("Choose a different healthy Pokémon.");
    }
    b.picks[side] = action;
    b.waitingSince ??= this.now();
    if (!b.players[1])
      b.picks[1] = ai(b.teams[1][b.active[1]], b.teams[0][b.active[0]]);
    if (b.picks.some((a) => !a)) {
      tx.set(battleKey(b.chat), b);
      return "🔒 *Your move is locked in.*";
    }
    return this.turn(tx, p, c, b, b.picks);
  }
  // Plays one turn and tells what happened. `first` is what the trainer did
  // before anyone attacked, such as using an item; `line` is for the picture.
  async turn(tx, p, c, b, actions, { first = [], line } = {}) {
    const logs = [...first, ...round(b, actions, this.rng)];
    b.lastMoveAt = this.now();
    b.lastMove = logs.join(" ").slice(0, 180).toWellFormed();
    b.picks = [null, null];
    b.waitingSince = null;
    const recap = [
      `📜 *TURN ${b.turn}*`,
      logs.map((entry) => `▸ ${entry}`).join("\n"),
    ];
    if (b.result !== null) {
      const notes = await this.finish(tx, b, b.result, { c });
      Object.assign(p, await tx.get(profileKey(c.actor)));
      showBattle(
        c,
        b,
        b.result === "draw"
          ? "It's a draw!"
          : b.players[1]
            ? "The battle is over!"
            : b.result === 0
              ? "You won the battle!"
              : "You have no more Pokémon that can fight!",
      );
      return panel(...recap, `${this.verdict(b, b.result, c)}${notes}`);
    }
    await this.saveBattle(tx, b);
    Object.assign(p, await tx.get(profileKey(c.actor)));
    return panel(...recap, this.status(b, c, { brief: true, line }));
  }
  // Medicine during a battle against the game. It takes the trainer's turn.
  async medicine(tx, p, c, id, slot) {
    const b = await this.current(tx, p, c);
    if (b.players[1]) fail("Items can't be used in a battle between trainers.");
    if (!Object.hasOwn(SHOP, id ?? "") || !isMedicine(id))
      fail(
        "Only medicine works during a battle. Open battle bag to see yours.",
      );
    if (!(p.bag[id] > 0)) fail(`You have no ${itemName(id)} left.`);
    const team = b.teams[0];
    const index =
      slot !== undefined
        ? count(slot, team.length) - 1
        : SHOP[id].revive
          ? team.findIndex((mon) => mon.hp <= 0)
          : b.active[0];
    if (index < 0) fail("Nobody in your party has fainted.");
    const news = this.treat(team[index], id);
    p.bag[id]--;
    tx.set(profileKey(c.actor), p);
    return this.turn(
      tx,
      p,
      c,
      b,
      [{ kind: "pass" }, ai(b.teams[1][b.active[1]], team[b.active[0]])],
      { first: [`You used ${anItem(id)}. ${news}`] },
    );
  }
  // True while this trainer is in a battle of this chat.
  inBattle(p, c) {
    return Boolean(p.busy && p.busy.chat === c.chat);
  }
  async command(tx, p, c) {
    const [a, b, d] = c.args;
    const now = this.now();
    if (ADVENTURE_COMMANDS.has(c.command)) return adventure(this, tx, p, c);
    switch (c.command) {
      case "party":
        return a ? this.detail(choose(p.party, a), c) : this.party(p, c);
      case "pc": {
        const pages = Math.max(1, Math.ceil(p.pc.length / 10));
        const page = a === undefined ? 1 : count(a, pages);
        showBox(c, p, page, pages);
        return panel(
          ["💻 *PC STORAGE*", `_${p.pc.length}/200 · page ${page}/${pages}_`],
          p.pc.length
            ? p.pc
                .slice((page - 1) * 10, page * 10)
                .map((m, i) => monLine(m, (page - 1) * 10 + i))
                .join("\n\n")
            : "_Your PC is empty. Caught Pokémon go here when your party is full._",
          tips(c.prefix ?? "-", "t2party <slots>", "pokemonstats <slot> pc"),
        );
      }
      case "pokemonstats":
      case "iv": {
        if (b && !["party", "pc"].includes(b)) fail("Choose party or pc.");
        return this.detail(choose(b === "pc" ? p.pc : p.party, a), c);
      }
      case "pokedex": {
        if (!a)
          return panel(
            "📖 *POKÉDEX*",
            [
              row("🧬", "Species", `${p.dex.length}/${species.length}`),
              `      ${bar(p.dex.length, species.length)}`,
              row("🎒", "Party", `${p.party.length} · 💻 PC ${p.pc.length}`),
            ],
            tips(c.prefix ?? "-", "pokedex <name or number>"),
          );
        const s = lookup(a);
        showOne(c, "POKÉDEX", s);
        const evolutions =
          [
            ...new Set(
              (data.evolutions[s.id] ?? [])
                .filter((r) => data.pokemon[r.to])
                .map((r) => speciesName(r.to)),
            ),
          ].join(", ") || "none";
        return panel(
          [
            `📖 *#${s.id} ${s.name.toUpperCase()}*`,
            `${typeLine(s.types)}${s.legendary ? " · 🌟 Legendary" : ""}`,
          ],
          [
            "📊 *Base stats* · HP/Atk/Def/SpA/SpD/Spe",
            `\`${s.stats.join(" / ")}\``,
          ],
          [
            row("🎯", "Catch rate", `${s.catchRate}/255`),
            row("🔁", "Evolves into", evolutions),
            p.dex.includes(s.id) ? "✅ *Collected*" : "⬜ _Not collected yet_",
          ],
        );
      }
      case "bag": {
        const held = Object.entries(p.bag).filter(([, v]) => v > 0);
        return panel(
          [
            "🎒 *BAG*",
            `_${p.coins.toLocaleString("en-US")} NC · 🥚 ${p.eggs.length}/6 eggs_`,
          ],
          ...ITEM_GROUPS.map(([group, title]) => {
            const items = held.filter(([k]) => itemGroup(k) === group);
            return (
              items.length && [
                title,
                items.map(([k, v]) => `${k} ×${v}`).join(" · "),
              ]
            );
          }),
          !held.length && "_Your bag is empty. Visit the PokéMart._",
          tips(c.prefix ?? "-", "pokemart", "useitem <item> <slot>"),
        );
      }
      case "pokemart":
        if (a === "item") {
          const item = Object.hasOwn(SHOP, b) && SHOP[b];
          if (!item?.price || d) fail("Choose a stocked item from PokéMart.");
          return panel(
            `🛒 *${b.toUpperCase()}*`,
            [
              row("📦", "Pack", `${item.gives} per pack`),
              row("🏷️", "Price", `${item.price.toLocaleString("en-US")} NC`),
              item.ability && `_${item.ability}_`,
              row("💰", "Balance", `${p.coins.toLocaleString("en-US")} NC`),
            ],
            tips(c.prefix ?? "-", `pbuy ${b} [packs]`),
          );
        }
        return panel(
          [
            "🛒 *POKÉMART*",
            `_Prices per pack · balance ${p.coins.toLocaleString("en-US")} NC_`,
          ],
          ...ITEM_GROUPS.map(([group, title]) => [
            title,
            ...Object.entries(SHOP)
              .filter(([k]) => itemGroup(k) === group)
              .map(
                ([k, v]) =>
                  `• *${k}*${v.gives > 1 ? ` ×${v.gives}` : ""} · ${v.price ? `${v.price.toLocaleString("en-US")} NC` : "quest reward"}${v.ability ? ` · _${v.ability}_` : ""}`,
              ),
          ]),
          tips(c.prefix ?? "-", "pbuy <item> [packs]", "pokemart item <item>"),
        );
      case "pbuy": {
        const item = Object.hasOwn(SHOP, a) && SHOP[a];
        if (!item?.price)
          fail(
            "Choose a purchasable item shown in pokemart. Quest HMs must be earned.",
          );
        const qty = b === undefined ? 1 : count(b);
        const units = qty * item.gives;
        if ((p.bag[a] ?? 0) + units > 9999)
          fail("You can hold at most 9,999 of an item.");
        pay(p, item.price * qty);
        p.bag[a] = (p.bag[a] ?? 0) + units;
        return panel(`🛒 *BOUGHT · ${a} ×${units}*`, [
          row("🏷️", "Paid", `${(item.price * qty).toLocaleString("en-US")} NC`),
          row("💰", "Balance", `${p.coins.toLocaleString("en-US")} NC`),
        ]);
      }
      case "pdaily": {
        if (p.daily && now - p.daily < 86_400_000)
          fail(
            `Your next allowance is ready in ${minutes(86_400_000 - (now - p.daily))}.`,
          );
        p.daily = now;
        credit(p, 1500);
        return panel(
          "💰 *DAILY ALLOWANCE*",
          [
            row("🪙", "Received", "+1,500 NC"),
            row("💰", "Balance", `${p.coins.toLocaleString("en-US")} NC`),
          ],
          "_Come back in 24h for the next one._",
        );
      }
      case "nickname": {
        idle(p);
        const mon = choose(p.party, a);
        const name = c.args.slice(1).join(" ");
        if (
          !name ||
          name.length > 24 ||
          /[\p{Cc}\p{Bidi_Control}*_~`]/u.test(name)
        )
          fail(
            "Use a nickname of 1–24 characters without formatting or control characters.",
          );
        if (name === "reset") delete mon.nickname;
        else mon.nickname = name;
        return `Nickname saved: ${label(mon)}.`;
      }
      case "pokemonswap": {
        idle(p);
        choose(p.party, a);
        choose(p.party, b);
        [p.party[a - 1], p.party[b - 1]] = [p.party[b - 1], p.party[a - 1]];
        return this.party(p, c, "🔀 *Party order changed.*");
      }
      case "t2pc":
      case "t2party": {
        idle(p);
        const out = c.command === "t2pc";
        const from = out ? p.party : p.pc,
          to = out ? p.pc : p.party;
        const slots = c.args
          .flatMap((s) => s.split(","))
          .map((s) => count(s, from.length) - 1);
        if (!slots.length || new Set(slots).size !== slots.length)
          fail("Choose distinct slots separated by spaces or commas.");
        if (
          to.length + slots.length > (out ? 200 : 6) ||
          (out && from.length - slots.length < 1)
        )
          fail(
            out
              ? "Keep at least one party Pokémon; PC limit is 200."
              : "Your party can contain at most six Pokémon.",
          );
        to.push(...slots.map((i) => from[i]));
        const remaining = from.filter((_, i) => !slots.includes(i));
        if (out) p.party = remaining;
        else p.pc = remaining;
        return this.party(
          p,
          c,
          `📦 *Moved ${slots.length} Pokémon to your ${out ? "PC" : "party"}.*`,
        );
      }
      case "prelease": {
        idle(p);
        const mon = choose(p.pc, a);
        if (b !== "confirm")
          fail(
            "Use prelease <pc-slot> confirm to permanently release that Pokémon.",
          );
        p.pc.splice(a - 1, 1);
        return `Released ${label(mon)}.`;
      }
      case "gpm": {
        idle(p);
        const mon = choose(p.party, a);
        if (p.party.length < 2) fail("Keep at least one party Pokémon.");
        const target = await this.target(c);
        const receiver = await this.load(tx, target);
        idle(receiver);
        add(receiver, mon);
        p.party.splice(a - 1, 1);
        tx.set(profileKey(target), receiver);
        showOne(c, "A GIFT", mon);
        return `🎁 Sent ${label(mon)} to ${mention(c, target)}'s ${receiver.party.some((m) => m.id === mon.id) ? "party" : "PC"}.`;
      }
      case "learn": {
        idle(p);
        const mon = choose(p.party, a),
          learn = available(mon);
        if (!b)
          return panel(
            `📖 *MOVES ${label(mon).toUpperCase()} CAN LEARN*`,
            learn.map(([, id]) => moveName(id)).join(", "),
            tips(c.prefix ?? "-", `learn ${a} <move> [replace slot 1–4]`),
          );
        // "learn 1 water gun 2" works as well as "learn 1 water-gun 2".
        const words = c.args.slice(1);
        const replace =
          words.length > 1 && /^\d+$/.test(words.at(-1))
            ? words.pop()
            : undefined;
        const entry = learn.find(
          ([, id]) => data.moves[id].name === keyOf(words.join("-")),
        );
        if (!entry)
          fail(
            "That move is not in this Pokémon's unlocked level-up learnset.",
          );
        if (mon.moves.some((m) => m.id === entry[1]))
          fail("This Pokémon already knows that move.");
        if (mon.moves.length === 4) {
          const slot = count(replace, 4);
          mon.moves[slot - 1] = moveSlot(entry[1]);
        } else mon.moves.push(moveSlot(entry[1]));
        return `${label(mon)} learned ${moveName(entry[1])}.`;
      }
      case "heal": {
        if (a && a !== "center" && this.inBattle(p, c))
          return this.medicine(tx, p, c, a, b);
        idle(p);
        if (a && a !== "center") return this.use(p, a, b, d, now, c);
        if (!WORLD[p.rpg.location]?.center)
          fail("Travel to a city with a Pokémon Center to heal here.");
        if (p.healed && now - p.healed < 300_000)
          fail(
            `The free Pokémon Center reopens in ${minutes(300_000 - (now - p.healed))}. Use items meanwhile.`,
          );
        p.party.forEach(restore);
        p.healed = now;
        return this.party(
          p,
          c,
          "🏥 *Party HP, status and PP restored.*\n_The free Pokémon Center reopens in 5 minutes._",
        );
      }
      case "previve": {
        const item = p.bag.maxrevive > 0 ? "maxrevive" : "revive";
        return this.inBattle(p, c)
          ? this.medicine(tx, p, c, item, a)
          : this.use(p, item, a, null, now);
      }
      case "useitem":
        return this.inBattle(p, c)
          ? this.medicine(tx, p, c, a, b)
          : this.use(p, a, b, d, now, c);
      case "evolve": {
        idle(p);
        const mon = choose(p.party, a);
        return this.evolve(mon, p, { target: b, now, c });
      }
      case "egg":
        return this.eggs(p, c, now);
      case "wildclaim":
      case "spawnpokemon": {
        idle(p);
        ready(p);
        if (p.spawned && now - p.spawned < 60_000)
          fail(`Explore again in ${minutes(60_000 - (now - p.spawned))}.`);
        let appearance;
        if (c.command === "wildclaim") {
          appearance =
            (c.isGroup && (await tx.get(groupWildKey(c.chat)))) || null;
          if (!appearance || appearance.expires <= now)
            fail(
              "No wild Pokémon is waiting to be claimed in this chat right now.",
            );
          // Older messages gave a code: it must belong to this Pokémon.
          if (a && (appearance.code !== a || c.args.length !== 1))
            fail("That wild Pokémon is gone. Send catch for the one here now.");
        }
        const s = appearance
          ? lookup(String(appearance.species))
          : a
            ? lookup(a)
            : randomSpecies(
                species.filter((s) => !s.legendary || this.rng() < 0.01),
                this.rng,
              );
        if (a && !appearance) pay(p, 50000);
        const lead = p.party.find((m) => m.hp > 0);
        const level = s.legendary
          ? Math.max(50, Math.min(80, lead.level + integer(11, this.rng)))
          : Math.max(2, Math.min(100, lead.level - 3 + integer(8, this.rng)));
        const wild = createPokemon(s.id, level, this.rng);
        const encounter = await this.begin(tx, p, c, {
          mode: "wild",
          enemy: [wild],
        });
        if (appearance) tx.set(groupWildKey(c.chat), null);
        p.spawned = now;
        if (!p.dexSeen) p.dexSeen = [];
        if (!p.dexSeen.includes(s.id)) p.dexSeen.push(s.id);
        return panel(
          [
            `${s.legendary ? "🌟" : "🌿"} *A WILD ${s.name.toUpperCase()} APPEARED!*`,
            `_${s.legendary ? "Legendary / Mythical · " : ""}Only the trainer who found it can catch it._`,
          ],
          this.status(encounter, c, { line: this.entrance(encounter) }),
        );
      }
      case "catch": {
        // The wild Pokémon waiting for this group needs no code.
        if (!p.busy && !a) {
          const waiting = c.isGroup && (await tx.get(groupWildKey(c.chat)));
          if (!(waiting?.expires > now))
            fail("No wild Pokémon is here. Send spawnpokemon to look for one.");
          return this.command(tx, p, { ...c, command: "wildclaim" });
        }
        const encounter = await this.current(tx, p, c);
        if (encounter.mode !== "wild")
          fail("Use battle for your current match.");
        const open = battleMenu(c);
        if (open) return this.battleMenuText(p, c, encounter, open);
        if (a === "fight" || /^[1-4]$/.test(a ?? ""))
          return this.act(tx, p, c, {
            kind: "move",
            slot: count(a === "fight" ? b : a, 4),
          });
        if (a && SHOP[a]?.ball) return this.capture(tx, p, c, a);
        return this.status(encounter, c);
      }
      case "throw":
        return this.capture(tx, p, c, a);
      case "switch":
        if (!a)
          return this.battleMenuText(
            p,
            c,
            await this.current(tx, p, c),
            "team",
          );
        return this.act(tx, p, c, { kind: "switch", slot: count(a, 6) });
      case "prun":
        return this.run(tx, p, c);
      case "battle":
      case "ranked":
        return this.battle(tx, p, c);
      case "gym": {
        if (!c.isGroup)
          fail("Gyms belong to groups. Use this command in a group.");
        const lines = await Promise.all(
          Object.keys(GYMS).map(async (type) => {
            const g = await tx.get(`gym:${c.chat}:${type}`);
            return `${TYPE_ICONS[type]} *${type}* · ${g ? `${label(g.defender)} · ${g.defenses} defenses` : `${speciesName(GYMS[type])} · Lv.25 leader`}`;
          }),
        );
        return panel(
          [
            "🏅 *GROUP GYMS*",
            "_Beat a leader to win its badge and hold the gym._",
          ],
          lines,
        );
      }
      case "gymchallenge": {
        if (!c.isGroup) fail("Challenge gyms in a group.");
        if (!Object.hasOwn(GYMS, a))
          fail(`Choose a gym: ${Object.keys(GYMS).join(", ")}.`);
        const gym = await tx.get(`gym:${c.chat}:${a}`);
        if (gym?.holder === c.actor) fail("You already hold this gym.");
        const defender = gym
          ? structuredClone(gym.defender)
          : createPokemon(GYMS[a], 25, this.rng);
        restore(defender);
        const encounter = await this.begin(tx, p, c, {
          mode: "gym",
          enemy: [defender],
          gym: a,
        });
        return panel(
          `🏅 *${a.toUpperCase()} GYM CHALLENGE*`,
          this.status(encounter, c, { line: this.entrance(encounter, a) }),
        );
      }
      default:
        throw new Error(`Unknown Pokémon command: ${c.command}`);
    }
  }
  // The picture's text when a battle starts.
  entrance(b, who) {
    const [mine, theirs] = b.teams.map((team, i) => label(team[b.active[i]]));
    return b.mode === "wild"
      ? `A wild ${theirs} appeared! Go, ${mine}!`
      : `${who ? `${title(who)} sent` : "The other trainer sent"} out ${theirs}! Go, ${mine}!`;
  }
  async run(tx, p, c) {
    const encounter = await this.current(tx, p, c);
    if (encounter.mode !== "wild")
      fail(
        "There's no running from a trainer battle! To give up, send battle forfeit.",
      );
    await this.finish(tx, encounter, null, { reward: false });
    Object.assign(p, await tx.get(profileKey(c.actor)));
    return "💨 *You got away safely!*";
  }
  // The whole party, after `news` about what just changed in it.
  party(p, c, news) {
    showParty(c, p);
    const ready = p.party.filter((mon) => mon.hp > 0).length;
    const fainted = p.party.length - ready;
    const owner = cleanName(c.senderName) || p.name;
    return panel(
      news ?? "🎒 *POKÉMON PARTY*",
      [
        owner && `👤 Trainer: *${owner}*`,
        `✅ Ready: ${ready}/${p.party.length}${fainted ? ` · 💀 Fainted: ${fainted}` : ""} · 💰 ${p.coins.toLocaleString("en-US")} NC`,
      ],
      p.party.map(monLine).join("\n\n"),
    );
  }
  detail(p, c, heading) {
    const owner = cleanName(c.senderName);
    showOne(
      c,
      heading ?? (owner ? `${owner.toUpperCase()}'S POKÉMON` : "POKÉMON"),
      p,
    );
    const species = data.pokemon[p.species];
    const gender =
      { male: "♂ Male", female: "♀ Female" }[p.gender] ?? title(p.gender);
    const next =
      data.experience[species.growth][p.level + 1] - p.xp || undefined;
    return panel(
      [
        `🐾 *${label(p).toUpperCase()}*${p.shiny ? " ✨" : ""}`,
        `_${p.nickname ? `${speciesName(species.id)} · ` : ""}#${species.id} · Lv.${p.level} · ${gender} · ${natureText(p.nature)}_`,
        typeLine(species.types),
      ],
      [
        `❤️ *HP:* ${hpBar(p.hp, stats(p)[0])}${p.hp <= 0 ? " · 💀 fainted" : p.status ? statusText(p.status) : " · healthy"}`,
        row(
          "🧬",
          "Ability",
          `${title(p.ability ?? "none")}${p.ability && !SUPPORTED_ABILITIES.has(p.ability) ? " _(not used in battles here)_" : ""}`,
        ),
        row("🎒", "Held", title(p.held ?? "nothing")),
        `⭐ *XP:* ${p.xp.toLocaleString("en-US")}${p.level < 100 ? ` _(${next.toLocaleString("en-US")} to Lv.${p.level + 1})_` : ""} · 💞 *Friendship:* ${p.friendship}`,
      ],
      [
        "📊 *Stats* · HP/Atk/Def/SpA/SpD/Spe",
        `\`${stats(p).join(" / ")}\``,
        `🧪 *IVs* \`${p.ivs.join(" / ")}\``,
        `🏋️ *EVs* \`${p.evs.join(" / ")}\``,
      ],
      ["⚔️ *Moves*", ...p.moves.map(moveLine)],
    );
  }
  async target(c) {
    const target = typeof c.target === "function" ? await c.target() : c.target;
    if (
      !/^[1-9]\d{6,14}@s\.whatsapp\.net$/.test(target ?? "") ||
      target === c.actor
    )
      fail(
        "Mention or reply to a different trainer with a synced phone identity.",
      );
    return target;
  }
  use(p, itemKey, slot, target, now, c) {
    idle(p);
    const item = Object.hasOwn(SHOP, itemKey) && SHOP[itemKey];
    if (
      !item ||
      item.ball ||
      (!item.heal &&
        !item.cures &&
        !item.revive &&
        !item.stone &&
        itemKey !== "rarecandy")
    )
      fail(
        "Choose a healing item, Rare Candy or an evolution stone from pokemart.",
      );
    const mon = choose(p.party, slot);
    if (!(p.bag[itemKey] > 0))
      fail(`You have no ${itemKey}. Buy it with pbuy.`);
    let text;
    if (item.stone)
      text = this.evolve(mon, p, { item: item.stone, target, now, c });
    else if (itemKey === "rarecandy") {
      if (mon.level >= 100) fail("This Pokémon is already level 100.");
      if (mon.candyAt && now - mon.candyAt < 21_600_000)
        fail("Rare Candy can be used once per Pokémon every six hours.");
      const old = stats(mon)[0];
      mon.level++;
      mon.xp = data.experience[data.pokemon[mon.species].growth][mon.level];
      if (mon.hp > 0) mon.hp += stats(mon)[0] - old;
      mon.candyAt = now;
      text = `${label(mon)} reached level ${mon.level}. Use ${c.prefix ?? "-"}learn to view unlocked moves and ${c.prefix ?? "-"}evolve to check evolution.`;
    } else text = this.treat(mon, itemKey);
    p.bag[itemKey]--;
    return text;
  }
  // One medicine on one Pokémon.
  treat(mon, id) {
    const item = SHOP[id],
      max = stats(mon)[0];
    let text;
    if (item.revive) {
      if (mon.hp > 0) fail("Use Revive only on a fainted Pokémon.");
      mon.hp = Math.max(1, Math.floor(max * item.revive));
      mon.status = null;
      text = `${label(mon)} revived to ${mon.hp} HP.`;
    } else {
      if (mon.hp <= 0) fail("Revive this Pokémon first.");
      if (item.cures && mon.status !== item.cures)
        fail(`This item only cures ${item.cures}.`);
      if (item.heal && mon.hp === max && !(item.cure && mon.status))
        fail("This Pokémon does not need this item.");
      if (item.heal) mon.hp = Math.min(max, mon.hp + item.heal);
      if (item.cure || item.cures) mon.status = null;
      text = `${label(mon)} recovered. HP ${mon.hp}/${max}.`;
    }
    if (!mon.status) {
      delete mon.toxic;
      delete mon.sleepTurns;
    }
    return text;
  }
  evolve(mon, p, { item, target, now, c, traded = false }) {
    if (mon.held === "everstone")
      fail("Remove the Everstone before evolving this Pokémon.");
    const candidates = evolutionsFor(mon, p, { item, target, now, traded });
    if (!candidates.length)
      fail(
        item
          ? `That stone doesn't work on *${label(mon)}*. ${evolutionNeeds(mon)}`
          : evolutionNeeds(mon),
      );
    if (new Set(candidates.map((r) => r.to)).size > 1)
      fail(
        `Choose an evolution: ${[...new Set(candidates.map((r) => speciesName(r.to)))].join(", ")}.`,
      );
    const old = label(mon),
      max = stats(mon)[0];
    mon.species = candidates[0].to;
    if (candidates[0].held_item_id) mon.held = null;
    const choices = data.pokemon[mon.species].abilities;
    if (choices?.length && !choices.includes(mon.ability))
      mon.ability = choices[0];
    mon.xp = data.experience[data.pokemon[mon.species].growth][mon.level];
    if (mon.hp > 0) mon.hp = Math.max(1, mon.hp + stats(mon)[0] - max);
    if (!p.dex.includes(mon.species)) p.dex.push(mon.species);
    showOne(c, "EVOLVED", mon);
    return `🌟 *${old} evolved into ${speciesName(mon.species)}!* IVs, EVs, nature, nickname, moves and shiny status retained.`;
  }
  eggs(p, c, now) {
    const [sub = "list", arg] = c.args,
      prefix = c.prefix ?? "-";
    if (sub === "shop")
      return panel(
        ["🥚 *EGG SHOP*", "_Hold up to 6 eggs_"],
        Object.entries(EGGS).map(
          ([k, v]) =>
            `• *${k}* · ${v.price.toLocaleString("en-US")} NC · ${v.steps} steps`,
        ),
        tips(prefix, "egg buy <type>", "egg list"),
      );
    if (sub === "list")
      return panel(
        ["🥚 *EGGS*", `_${p.eggs.length}/6_`],
        p.eggs.length
          ? p.eggs.map(
              (e, i) =>
                `${i + 1}. *${e.type}* egg\n      ${bar(e.steps, EGGS[e.type].steps, 8)} · ${e.steps}/${EGGS[e.type].steps} steps${e.steps >= EGGS[e.type].steps ? " · ready to hatch 🐣" : ""}`,
            )
          : "_No eggs yet._",
        `_Steps: +100 a minute with \`${prefix}egg step\`, +100 per journey or catch, +150 per win._`,
      );
    if (sub === "buy") {
      const def = Object.hasOwn(EGGS, arg) && EGGS[arg];
      if (!def) fail("Choose a type listed in egg shop.");
      if (p.eggs.length >= 6) fail("Your egg box is full.");
      const pool = species.filter(
        (s) =>
          !s.legendary &&
          !s.parent &&
          ((arg !== "ultra" && arg !== "master") || s.catchRate <= 75),
      );
      const s = randomSpecies(pool, this.rng);
      pay(p, def.price);
      p.eggs.push({
        id: randomUUID(),
        type: arg,
        species: s.id,
        shiny: integer(def.shiny, this.rng) === 0,
        steps: 0,
      });
      return panel(
        `🥚 *BOUGHT · ${arg} egg*`,
        `_It hatches after ${def.steps.toLocaleString("en-US")} steps._`,
      );
    }
    if (sub === "step") {
      if (!p.eggs.length) fail("You have no eggs.");
      if (p.stepped && now - p.stepped < 60_000)
        fail("Egg steps count once per minute across all chats.");
      p.stepped = now;
      progress(p, 100);
      return this.eggs(p, { ...c, args: ["list"] }, now);
    }
    if (sub === "hatch") {
      idle(p);
      const index = count(arg ?? "1", p.eggs.length) - 1,
        egg = p.eggs[index];
      if (egg.steps < EGGS[egg.type].steps)
        fail("This egg needs more steps before hatching.");
      const mon = egg.child
        ? structuredClone(egg.child)
        : createPokemon(egg.species, 5, this.rng);
      mon.shiny = egg.shiny;
      add(p, mon);
      p.eggs.splice(index, 1);
      const where = p.party.includes(mon) ? "party" : "pc";
      if (c.notes) c.notes.hatched = { where, slot: p[where].length };
      return panel(
        `🐣 *${label(mon)} hatched at Lv.5${mon.shiny ? " ✨" : ""}!*`,
        this.detail(mon, c, "HATCHED"),
      );
    }
    fail(
      "Use egg shop, egg buy <type>, egg list, egg step or egg hatch <slot>.",
    );
  }
  async capture(tx, p, c, ball) {
    const b = await this.current(tx, p, c);
    if (!b.players[1] && b.mode !== "wild")
      fail("You can't catch another trainer's Pokémon!");
    if (b.mode !== "wild" || b.players[0] !== c.actor)
      fail("You can only catch Pokémon from your own wild encounter.");
    if (!Object.hasOwn(SHOP, ball ?? "") || !SHOP[ball].ball)
      fail("Use throw <ball>, for example throw pokeball.");
    if (!(p.bag[ball] > 0)) fail(`You have no ${itemName(ball)} left.`);
    if (p.party.length === 6 && p.pc.length >= 200)
      fail("Your PC is full. Flee and release a Pokémon first.");
    const wild = b.teams[1][0],
      lead = b.teams[0][b.active[0]],
      s = data.pokemon[wild.species];
    if (wild.hp <= 0 || lead.hp <= 0)
      fail("A fainted Pokémon cannot participate in a catch.");
    const chance = catchChance(ball, wild, { now: this.now(), rng: this.rng });
    if (ball === "curseball")
      lead.hp = Math.max(1, lead.hp - Math.ceil(stats(lead)[0] / 2));
    p.bag[ball]--;
    const held = shakes(chance, this.rng);
    const wobbles = held
      ? `〰️ ${Array(Math.min(held, 3)).fill("wobble").join("... ")}...`
      : null;
    if (held === 4) {
      if (ball === "healball") restore(wild);
      tx.set(profileKey(c.actor), p);
      await this.finish(tx, b, 0, { caught: true, c });
      Object.assign(p, await tx.get(profileKey(c.actor)));
      showOne(c, "CAUGHT", wild);
      return panel(
        [`🔴 *You threw ${anItem(ball)}!*`, `${wobbles} click!`],
        [
          `🎉 *GOTCHA! ${label(wild).toUpperCase()} WAS CAUGHT!*`,
          typeLine(s.types),
        ],
        [
          row("⭐", "Level", wild.level),
          row("🎯", "Catch chance", percent(chance)),
          row("💰", "Reward", "+100 NC"),
        ],
        `_${p.party.some((m) => m.id === wild.id) ? "It joined your party" : "Your party is full, so it went to your PC"}._`,
      );
    }
    tx.set(profileKey(c.actor), p);
    const missed = BROKE_FREE[held];
    return panel(
      [
        `🔴 *You threw ${anItem(ball)}!* · ${percent(chance)} chance`,
        wobbles,
        `💨 *${missed}*`,
      ],
      await this.turn(tx, p, c, b, [{ kind: "pass" }, ai(wild, lead)], {
        line: `${missed} What will ${label(lead)} do?`,
      }),
    );
  }
  async battle(tx, p, c) {
    const [sub, slot] = c.args;
    if (c.command === "ranked" && !sub)
      return panel(
        "🏆 *YOUR RANK*",
        [
          row("📈", "Elo", p.rating),
          row(
            "⚔️",
            "Record",
            `${p.wins} ${p.wins === 1 ? "win" : "wins"} · ${p.losses} ${p.losses === 1 ? "loss" : "losses"}`,
          ),
        ],
        "_Opponents must be within 400 Elo and 15 levels._",
      );
    if (c.command === "ranked" && ["top", "leaderboard"].includes(sub)) {
      const board = await this.board(tx);
      return panel(
        "🏆 *RANKED LEADERBOARD*",
        board.length
          ? board.map(
              (r, i) =>
                `${medal(i)} ${ranked(c, r)} · ${r.rating} Elo · ${r.wins} ${r.wins === 1 ? "win" : "wins"}`,
            )
          : "_No completed ranked matches yet._",
      );
    }
    if (
      sub === "challenge" ||
      (c.command === "ranked" &&
        sub &&
        ![
          "accept",
          "decline",
          "cancel",
          "fight",
          "switch",
          "status",
          "bag",
          "run",
          "forfeit",
          "claim",
        ].includes(sub))
    ) {
      if (!c.isGroup) fail("Challenge another trainer in any group.");
      const target = await this.target(c);
      const b = await this.begin(tx, p, c, {
        mode: c.command === "ranked" ? "ranked" : "friendly",
        target,
      });
      return this.status(b, c);
    }
    if (!sub)
      fail(
        "Use battle challenge @user, accept, fight, bag, switch, run, status, forfeit or claim.",
      );
    const b = await this.current(tx, p, c),
      side = b.players.indexOf(c.actor);
    const open = battleMenu(c);
    if (open) return this.battleMenuText(p, c, b, open);
    if (sub === "item" || sub === "use")
      return SHOP[slot]?.ball
        ? this.capture(tx, p, c, slot)
        : this.medicine(tx, p, c, slot, c.args[2]);
    if (sub === "ball" || sub === "throw") return this.capture(tx, p, c, slot);
    if (sub === "run" || sub === "flee") return this.run(tx, p, c);
    if (sub === "status" || sub === "party") return this.status(b, c);
    if (sub === "accept") {
      if (!b.pending || side !== 1)
        fail("Only the challenged trainer can accept a pending match.");
      for (let i = 0; i < 2; i++) {
        const trainer = await this.load(tx, b.players[i]);
        ready(trainer);
        b.teams[i] = structuredClone(trainer.party);
        b.active[i] = trainer.party.findIndex((m) => m.hp > 0);
      }
      b.pending = false;
      await this.saveBattle(tx, b);
      Object.assign(p, await tx.get(profileKey(c.actor)));
      return this.status(b, c, {
        line: "The battle begins! Both trainers, choose your moves!",
      });
    }
    if (sub === "cancel" || sub === "decline") {
      if (!b.pending || (sub === "cancel" ? side !== 0 : side !== 1))
        fail(
          "The challenger can cancel; the invited trainer can decline a pending match.",
        );
      await this.finish(tx, b, null, { reward: false });
      Object.assign(p, await tx.get(profileKey(c.actor)));
      return "🚫 *Challenge closed.*";
    }
    if (sub === "forfeit" || sub === "claim") {
      if (b.pending) fail("Cancel or decline the pending challenge.");
      if (
        sub === "claim" &&
        (!b.players[1] ||
          !b.picks[side] ||
          b.picks[1 - side] ||
          this.now() - b.waitingSince < 90_000)
      )
        fail(
          "Submit your action, then wait 90 seconds for the other trainer before claiming a timeout win.",
        );
      const result = sub === "claim" ? side : 1 - side;
      const notes = await this.finish(tx, b, result, {
        reward: Boolean(b.players[1]),
        c,
      });
      Object.assign(p, await tx.get(profileKey(c.actor)));
      return `${this.verdict(b, result, c)} _(${sub === "claim" ? "timeout" : "forfeit"})_${notes}`;
    }
    if (sub === "fight" || sub === "switch") {
      const text = await this.act(tx, p, c, {
        kind: sub === "fight" ? "move" : "switch",
        slot: count(slot, sub === "fight" ? 4 : 6),
      });
      return text;
    }
    fail("Unknown battle action. Use pokemon for the game guide.");
  }
  async board(tx) {
    let after = "",
      board = [];
    while (true) {
      const rows = await tx.page(after);
      for (const { key, value: p } of rows)
        if (p.wins + p.losses > 0)
          board.push({
            key,
            name: p.name,
            rating: p.rating,
            wins: p.wins,
          });
      board.sort((a, b) => b.rating - a.rating || b.wins - a.wins);
      board = board.slice(0, 10);
      if (rows.length < 100) return board;
      after = rows.at(-1).key;
    }
  }
}
