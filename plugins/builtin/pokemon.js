import { sceneClip } from "../../src/core/pictures.js";

export default {
  name: "pokemon",
  commands: [
    { name: "poketop", description: "Rank trainers by Pokédex completion" },
    {
      name: "resetpokemon",
      moderatorOnly: true,
      description:
        "Archive or restore an individual trainer's journey with confirmation",
    },
    {
      name: "wilddrop",
      groupOnly: true,
      moderatorOnly: true,
      description:
        "Post a group Pokémon sighting for the first eligible trainer",
    },
    {
      name: "wildclaim",
      groupOnly: true,
      description:
        "Battle the wild Pokémon waiting in this group; catch does the same",
    },
    {
      name: "adventure",
      aliases: ["rpg", "story"],
      description: "Persistent Pokémon story, world and progression guide",
    },
    {
      name: "pmap",
      aliases: ["worldmap"],
      description: "Connected Kanto/Hoenn map: pmap [kanto|hoenn]",
    },
    {
      name: "travel",
      description: "Move along an adjacent world exit: travel <location>",
    },
    {
      name: "explore",
      description:
        "Encounter wild Pokémon from your current route, forest or cave",
    },
    { name: "talk", description: "Speak to a local quest NPC: talk [name]" },
    {
      name: "quests",
      aliases: ["quest"],
      description: "Persistent quest journal: quests [claim <id>]",
    },
    {
      name: "trainer",
      description: "Challenge a local story trainer or rival: trainer <id>",
    },
    {
      name: "pgym",
      description: "Eight campaign gym badges: pgym [challenge]",
    },
    {
      name: "league",
      description: "Elite Four and Champion campaign: league [challenge]",
    },
    {
      name: "helditem",
      aliases: ["phold"],
      description: "Equip/return held items: helditem <slot> <item|remove>",
    },
    {
      name: "teach",
      description:
        "Teach an owned compatible TM/HM: teach <slot> <machine> [replace-slot]",
    },
    {
      name: "daycare",
      description:
        "Deposit compatible parents or withdraw: daycare deposit <slot> <slot>",
    },
    {
      name: "breed",
      description:
        "Breed saved parents after 30 minutes and 1,000 travel steps",
    },
    {
      name: "trade",
      groupOnly: true,
      description:
        "Two-sided accepted Pokémon exchange: trade offer <own-slot> <their-slot> @trainer",
    },
    {
      name: "tournament",
      description:
        "Persistent group bracket: create, join, start, battle, status",
    },
    {
      name: "raid",
      description:
        "Champion co-op boss: raid start, raid, then displayed fight command",
    },
    {
      name: "pachievements",
      description: "Claim one-time RPG milestones: pachievements [claim]",
    },
    {
      name: "evtrain",
      description:
        "Train EVs: evtrain <slot> <hp|attack|defense|spattack|spdefense|speed>",
    },
    {
      name: "pokemon",
      aliases: ["pokehelp"],
      description:
        "Pokémon game guide, collection, encounters and turn-based battles",
    },
    {
      name: "startjourney",
      description: "Choose a starter: startjourney <name>",
    },
    {
      name: "spawnpokemon",
      aliases: ["spokemon", "wild", "spawnp"],
      description: "Explore for free, or target a species for 50,000 NC",
    },
    {
      name: "catch",
      aliases: ["c", "catchpokemon"],
      description:
        "Battle the group's wild Pokémon, or see your encounter: catch [fight <move>]",
    },
    {
      name: "throw",
      description: "Throw a ball in your own encounter: throw <ball>",
    },
    {
      name: "prun",
      aliases: ["flee", "escape"],
      description: "Flee your own wild encounter",
    },
    {
      name: "switch",
      aliases: ["swapmon", "changemon"],
      description: "Switch Pokémon in your encounter: switch <slot>",
    },
    {
      name: "party",
      aliases: ["mypokemon"],
      description: "View your party or party <slot> for stats and moves",
    },
    {
      name: "pc",
      aliases: ["pokebox", "pcbox"],
      description: "View stored Pokémon: pc [page]",
    },
    {
      name: "pokemonstats",
      aliases: ["pstats"],
      description: "Stats and moves: pokemonstats <slot> [party|pc]",
    },
    {
      name: "iv",
      aliases: ["ivcheck", "pokeiv"],
      description: "Check immutable IVs and earned EVs: iv <slot> [party|pc]",
    },
    {
      name: "pokedex",
      aliases: ["dex", "pdex"],
      description: "Collection progress or pokedex <species name or number>",
    },
    {
      name: "bag",
      aliases: ["myitems", "pokebag", "inventory", "pinventory"],
      description: "Game inventory and 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ Coins (NC)",
    },
    {
      name: "pokemart",
      aliases: ["mart", "pokeshop"],
      description: "Items, packs and authoritative purchase prices",
    },
    {
      name: "pbuy",
      aliases: ["pokebuy", "pokemartbuy"],
      description: "Buy items atomically: pbuy <item> [packs]",
    },
    {
      name: "pdaily",
      description: "Claim your game allowance once every 24 hours",
    },
    {
      name: "t2pc",
      description:
        "Move party slots to PC, keeping one party Pokémon: t2pc 2 3",
    },
    {
      name: "t2party",
      description: "Move PC slots to your party: t2party 1 2",
    },
    {
      name: "pokemonswap",
      aliases: ["pswap", "partyswap", "swapparty"],
      description: "Swap party order: pswap <slot> <slot>",
    },
    {
      name: "nickname",
      aliases: ["pokenick", "nick"],
      description: "Nickname a party Pokémon: nickname <slot> <name|reset>",
    },
    {
      name: "learn",
      aliases: ["learnmove"],
      description:
        "Unlocked moves: learn <party-slot> [move-name] [replace-slot]",
    },
    {
      name: "evolve",
      description: "Evolve an eligible Pokémon: evolve <party-slot> [species]",
    },
    {
      name: "gpm",
      aliases: ["givepokemon"],
      description: "Give a party Pokémon: gpm <slot> @trainer or reply",
    },
    {
      name: "prelease",
      description: "Permanently release a PC Pokémon: prelease <slot> confirm",
    },
    {
      name: "useitem",
      aliases: ["puse"],
      description:
        "Use inventory: useitem <item> <party-slot> [evolution-species]",
    },
    {
      name: "heal",
      description:
        "Free center every five minutes: heal center; or heal <item> <slot>",
    },
    {
      name: "previve",
      aliases: ["pokerevive"],
      description:
        "Consume a Revive for a fainted party Pokémon: previve <slot>",
    },
    {
      name: "egg",
      aliases: ["eggs", "hatch"],
      description: "Eggs: shop, buy <type>, list, step, hatch <slot>",
    },
    {
      name: "battle",
      description:
        "Battle menu: fight, bag, item <item>, switch, run; or challenge @user, accept, forfeit, claim",
    },
    {
      name: "ranked",
      aliases: ["rankedbattle", "rankbattle"],
      description:
        "Ranked PvP: ranked @user, accept, top; play with battle fight",
    },
    {
      name: "gym",
      aliases: ["gyms", "gymlist"],
      description: "Group gym leaders and defenses",
      groupOnly: true,
    },
    {
      name: "gymchallenge",
      aliases: ["challgym", "gchallenge"],
      description: "Turn-based group gym challenge: gymchallenge <type>",
      groupOnly: true,
    },
  ],
  async run(context) {
    const result = await context.pokemon().catch(async (error) => {
      // New trainers are told how to start, with the starters to choose from.
      if (error.interactive?.sections?.length && !error.interactive.image)
        Object.assign(error.interactive, await sceneClip("ball", context.log));
      throw error;
    });
    if (typeof result === "string") return context.reply(result);
    // Screens without art of their own get the Poké Ball clip. They have a
    // title or choices; short confirmations and hints don't.
    if (
      context.show &&
      !result.image &&
      (/^\S+ \*/u.test(result.text) || result.sections?.length)
    ) {
      const { text, ...options } = result;
      return context.show("ball", text, options);
    }
    if (
      context.interactive &&
      (result.image || result.buttons?.length || result.sections?.length)
    )
      return context.interactive(result);
    return context.reply(result.text, { mentions: result.mentions });
  },
};
