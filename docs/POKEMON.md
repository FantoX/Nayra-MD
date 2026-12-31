# Project 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ · Pokémon RPG

A persistent WhatsApp RPG with an original campaign inspired by FireRed and Emerald: **33 connected locations, 25 story opponents, eight Kanto badges, the Elite Four/Champion and a Hoenn Frontier expedition**. The existing collection, wild encounters, group gyms and trainer commands remain available.

Examples use `-`; all commands and text alternatives follow your configured `PREFIX`. Pokémon **𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ Coins (NC)** are separate from the [NCR economy](ECONOMY.md).

```text
-startjourney bulbasaur
-adventure
-pmap
-travel route-1
-explore
-catch fight 1
-throw pokeball
-quests
```

New here? Send `-pokemon` or `-help pokemon` for a short lesson and the list of starters.

Choose one of 27 regional starters. A new trainer receives a level-5 Pokémon, 2,500 NC, ten Poké Balls and three Potions. Trainer identity is the verified WhatsApp phone identity; LIDs resolve to that same account. An unresolved identity is rejected.

## What to do next

Replies end with **WHAT NEXT**: one to three commands that make sense right now, in order. The buttons run the same commands, and the first button is always the first suggestion. If you only ever follow that one, you can finish the whole story.

| Situation                                        | What 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ suggests                                                                             |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| A healthy wild Pokémon                           | The move that weakens it without making it faint                                                |
| A weak wild Pokémon                              | The best ball you own, with your catch chance                                                   |
| Your Pokémon could faint on the next hit         | A teammate to switch to, medicine or leaving                                                    |
| No Poké Balls                                    | Buying some, or the daily NC if you can't pay                                                   |
| A hurt or fainted party                          | The free Pokémon Center, a potion or a Revive                                                   |
| A Pokémon that can evolve or learn a better move | The exact command for it                                                                        |
| Nothing urgent                                   | The next gym, trainer, quest or place in the story, or training if your team is too weak for it |

A command that can't run says why and suggests what fixes it. For example, `-evolve 1` on a level-5 Charmander replies that Charmeleon needs Lv.16. In battles between two people, 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ explains whose turn it is but doesn't pick moves for anyone.

## World and story

`-adventure` shows your location and services. `-pmap [kanto|hoenn]` shows connected exits and locks. `-travel <exit>` moves to an adjacent location, with an eight-second cooldown shared across chats. Each journey adds 100 egg/travel steps, one friendship point to party Pokémon and 100 XP to deposited daycare parents.

`-explore` uses the current location's species pool and level range. Towns do not create wild encounters. Forests, caves, routes and reserves have different tables. Travel and team changes are blocked during a pending or active battle. Classic `-spawnpokemon [species]` remains available: random roaming is free, or targeting a species costs 50,000 NC. Both encounter commands share the one-minute exploration cooldown.

`-talk [npc]` describes local quests; `-quests` shows the persistent journal; `-quests claim <id>` claims a completed quest at its NPC. Claims award NC and HMs/TMs once:

| Quest    | Requirement and location                                              | Unlock         |
| -------- | --------------------------------------------------------------------- | -------------- |
| research | Collect three species, visit Viridian Forest, return to Oak in Pallet | Flash HM       |
| moon     | Defeat rocket-moon at Mt. Moon                                        | Thunderbolt TM |
| captain  | Defeat rival-ship aboard S.S. Anne                                    | Cut HM         |
| tower    | Defeat rocket-tower in Pokémon Tower                                  | Surf HM        |
| safari   | Collect ten species, earn Koga's badge, visit the Safari warden       | Strength HM    |
| devon    | Defeat aqua-scout and magma-admin, return to Devon in Rustboro        | Ice Beam TM    |

Field gates check your earned HM in the bag; teaching it to a party member is optional for travel. Badge gates require the campaign badges, independently of group-owned gyms.

`-trainer <id>` plays a local trainer/rival through actual turns. Opponent IDs appear in location messages. `-pgym` lists the campaign leaders; `-pgym challenge` challenges the next leader at their city: Brock, Misty, Surge, Erika, Koga, Sabrina, Blaine, Giovanni. Sabrina requires defeating the Silph boss; Blaine requires the Mansion scientist. Rewards and badges pay once.

After eight badges, defeat rival-final on Victory Road. At Indigo Plateau, use `-league challenge` for Lorelei, Bruno, Agatha, Lance and the Champion, in order. HP and PP remain saved between matches; healing items and the center remain available between opponents. Losing a League match resets that run while preserving badges and defeated-trainer rewards. Becoming Champion opens the Vermilion ferry to Littleroot. The Hoenn expedition continues through Aqua, Magma, the Sky Guardian and Frontier Brain.

## Collection and training

| Commands                                                            | Purpose                                                               |
| ------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `-party [slot]`, `-pc [page]`                                       | Party and stored collection                                           |
| `-pokemonstats <slot> [party\|pc]`, `-iv <slot> [party\|pc]`        | Stats, IVs/EVs, nature, ability, held item, XP, friendship and moves  |
| `-pokedex [species\|number]`                                        | Collected species and catalog entries                                 |
| `-t2pc <slots>`, `-t2party <slots>`                                 | Transfer distinct selected slots between party/PC                     |
| `-pswap <a> <b>`, `-nickname <slot> <name\|reset>`                  | Reorder or name party Pokémon                                         |
| `-learn <slot> [move name] [replace-slot]`                          | Explicit learning from unlocked supported level-up moves              |
| `-teach <slot> <machine> [replace-slot]`                            | Teach an owned compatible TM/HM; TMs are consumed, HMs reusable       |
| `-helditem <slot> <item\|remove>`                                   | Equip or return a held item                                           |
| `-evtrain <slot> <hp\|attack\|defense\|spattack\|spdefense\|speed>` | Up to eight EVs for 800 NC, once per hour per Pokémon                 |
| `-evolve <slot> [target]`                                           | Eligible level, friendship, gender, move, time or held-item evolution |
| `-useitem <item> <slot> [evolution-species]`                        | Healing, status cure, Rare Candy or a stone                           |
| `-previve <slot>`, `-heal center`                                   | Consume a Revive/Max Revive or use the free five-minute center        |
| `-gpm <slot> @trainer`                                              | Existing one-way gift command                                         |
| `-prelease <pc-slot> confirm`                                       | Permanently release a stored Pokémon                                  |
| `-bag` / `-inventory`, `-pokemart`, `-pbuy <item> [packs]`          | Pokémon inventory and authoritative shop prices                       |
| `-pdaily`, `-pachievements [claim]`                                 | Daily NC allowance and one-time RPG milestones                        |

`-party`, `-pc` and the starter list come with one picture of every Pokémon on the page. Each is numbered with the slot you use in commands and shows its level, types, HP, XP and status. `-party <slot>`, `-pokedex <species>`, catches, evolutions, eggs, gifts and trades have a picture too. Every battle turn has one: your Pokémon from behind, the opponent in front of it, both HP bars, and your EXP. If the artwork can't be loaded, the reply is still sent.

Parties hold six Pokémon, PCs 200 and egg boxes six. Moving/gifting a Pokémon must leave one party member. Immutable IDs, IVs/EVs, natures, nicknames, moves, held items and per-Pokémon cooldowns follow transfers. Rare Candy waits six hours per Pokémon; EV training caps each stat at 252 and the total at 510. Level-ups unlock moves without silently overwriting the trainer's selected four.

Supported held items include Leftovers, Oran/Lum Berries, type boosters, King's Rock, Everstone and trade catalysts. Berries consume themselves when activated in battle. Trade catalysts are consumed only by a successful eligible evolution. Everstone prevents evolution and gives a breeding mother a 50% nature-inheritance chance.

## Battles

A battle plays like the original games. The buttons are your Pokémon's own moves, then Bag, Pokémon and Run. If 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ suggests something else, such as a potion or a ball, that comes first. You can type everything too:

| Menu       | Typed command                                              | What it does                                                            |
| ---------- | ---------------------------------------------------------- | ----------------------------------------------------------------------- |
| ⚔️ Fight   | `-battle fight`, then `-battle fight <1-4>`                | Shows your moves and how well each works on this opponent, then attacks |
| 🎒 Bag     | `-battle bag`, then `-throw <ball>` or `-battle item <id>` | Throws a ball at a wild Pokémon, or uses medicine                       |
| 🔄 Pokémon | `-battle switch`, then `-battle switch <slot>`             | Sends in a teammate                                                     |
| 🏃 Run     | `-battle run`                                              | Leaves a wild Pokémon. It always works                                  |

Each menu has a picture as well: Fight shows your moves with their type and PP, and Pokémon shows your team. In a battle between two trainers the message is for both, so it has a Fight button that opens your own moves.

Opening a menu takes no time. Attacking, throwing a ball, using medicine and switching each take your turn, so the opponent moves too. Medicine for a teammate takes its slot, as in `-battle item revive 3`. The usual `-heal <potion>`, `-useitem <item>` and `-previve` work during a battle as well. You can't run from another trainer; `-battle forfeit` gives up.

### Catching

`-spawnpokemon` and `-explore` find a Pokémon for you alone. When one appears for the whole group, the first trainer to send `-catch` gets to battle it.

The chance to catch uses the original formula: the species' catch rate, how much HP it has lost, the ball, and its status. Sleep and freeze double the chance, and other conditions give 1.5×. `-battle bag` shows the chance for every ball you own.

Once a wild Pokémon is down to half its HP, a **🔴 Throw** button with your best ball and its chance appears beside your moves, both on the battle screen and in the Fight menu. If the chance is already 50% or more, it is there from the start.

A thrown ball has to hold through four checks. If it fails the first, the ball missed. If it fails a later one, the Pokémon breaks free after a few wobbles. The ball is used up either way.

### Battles between trainers

```text
-battle challenge @trainer
-battle accept
-battle status
-battle forfeit
-battle claim
-ranked @trainer
-ranked top
```

Both trainers pick in secret, then the turn plays. 🔵 is the challenger's side and 🔴 the other's. Items can't be used.

One encounter/match occupies a chat, and each trainer can reserve one across all chats. Invitations last two minutes; accepted battles expire after ten minutes of inactivity and stop at 100 rounds. Only the challenged trainer accepts/declines. Every participant locks one action per round; the engine resolves only after both choices arrive. A submitted action allows `battle claim` after ninety seconds of opponent silence. Reconnection restores the saved round, choices, HP and PP.

Wild encounters belong to their initiating trainer. The shorter `-catch`, `-catch fight <1–4>`, `-switch <slot>` and `-prun` use the same saved battle. Captures retain the actual encountered identity, level, IVs, nature, moves, HP/status and shiny result. A fainted wild Pokémon cannot be captured. Heal Balls restore successful catches.

Ranked matches require opponents within 400 Elo and fifteen levels of their strongest healthy Pokémon. A completed pairing has a thirty-minute ranked rematch cooldown. Results update both ratings atomically with K=32. PvP gives no NC, XP or egg steps; forfeiting cannot mint currency. Leaderboards tag trainers who are in the current group and show the saved name of anyone else.

Existing `-gym` / `-gymchallenge <type>` manage eight **group gyms**, distinct from campaign progression. Vacant gyms have level-25 NPC defenders; winning leaves a restored defender snapshot for future challenges. A badge pays once per trainer, group and type. Holders cannot challenge their own gym.

## Breeding and eggs

Visit Route 5 or Slateport and use `-daycare deposit <slot> <slot>` to deposit two compatible parents for 500 NC, keeping one party member. Parents require matching egg groups and opposite genders, or one Ditto. Undiscovered, legendary and mythical species cannot breed. `-daycare` shows status; `-daycare withdraw` returns both parents with their identity and items intact.

`-breed` costs 1,000 NC and requires thirty minutes plus 1,000 travel steps since deposit/previous breeding. The egg saves a level-5 child with three distinct IV stats inherited from random parents. Species follows the mother's base evolutionary line, or the non-Ditto parent. These saved choices do not reroll on restart or hatch.

Existing `-egg shop`, `-egg buy <normal|great|ultra|master|mystery>`, `-egg list`, `-egg step` and `-egg hatch <slot>` remain available. Bought eggs cost 1,500/3,500/8,000/14,000/2,000 NC and need 5,000/3,000/2,000/1,000/6,000 steps respectively. Shiny odds are 1/512, 1/256, 1/128, 1/64 and 1/400. Bought-egg species/shiny results save at purchase. Explicit steps add 100 once per minute across every chat; travel adds 100, catching 100 and a PvE victory 150. Hatchlings have usable moves.

## Trading, tournaments and cooperation

In a shared group, `-trade offer <own-party-slot> <their-party-slot> @trainer` creates a five-minute offer. The recipient uses the signed **Accept trade** button or `-trade accept`. Decline with `-trade decline`; the sender can `-trade cancel`. With several offers open, tag the trainer whose offer you mean. Acceptance checks the recipient, chat, immutable IDs and both Pokémon's saved attributes. A changed Pokémon requires fresh consent. Both party writes, eligible trade evolutions, consumed catalysts, offer removal and the receipt share one journal commit.

`-tournament create`, `join`, `start`, `battle` and `status` provide a saved, randomly seeded 2/4/8-player elimination bracket. The host starts registration; only the current pair can begin a match. The invited trainer accepts through normal battle commands. Actual wins/forfeits advance the bracket, draws require rematches. Unplayed pairs allow `tournament claim` after fifteen minutes; `tournament withdraw` concedes an unplayed match. An active match uses normal battle timeout/forfeit rules. The bracket lasts 24 hours; winning stores a career title count and gives no farmable currency reward.

Champions can use `-raid start` in a group for 500 NC, at most once per hour per group. Up to twelve trainers cooperate against a level-60 Rayquaza through the same battle engine. `-raid` displays current move commands/buttons. Each trainer uses their first healthy party member, with eight seconds between actions; the shared boss responds after each action. Boss HP, player HP/PP, status, weather and volatile turn state persist. Raids last twenty minutes or eighty actions. The boss cannot be captured.

On victory, each participant receives a durable pending 1,500 NC reward. `-raid claim` collects it once, even after reconnects or later raids. Pending rewards use small separate records, so a victory never rewrites twelve full PC collections in one transaction. Unclaimed rewards remain saved; a full NC wallet leaves the reward pending. RPG achievements include collection, exploration, Champion, Frontier and a claimed raid victory.

## Ruleset and data

This is an original chat RPG, with curated encounter tables, quests and balance. It is not a ROM emulator or an exact reproduction of either game's map or complete battle simulator.

- Real six-stat formulas, growth tables, IVs, natures, EV yields, STAB and dual-type effectiveness come from the pinned offline catalog of 1,025 species.
- Combat uses Generation III inspired critical/status rules: normal critical rate 1/16, critical damage 2×, paralysis quarter Speed/25% missed actions, burn/poison damage 1/8 HP, escalating Toxic, sleep 2–5 turns, freeze thaw probability 20%, and confusion self-hit probability 50%.
- Later-generation choices apply consistently: per-move physical/special categories, the current type chart including Fairy, 252 EVs per stat, 1/4,096 normal shiny odds, and Sturdy's full-HP survival. Base stats and learnsets use the pinned dataset's current values, not historical cartridge revisions.
- The catalog includes **283 supported moves** and the battle module implements **62 abilities**. Unsupported abilities are explicitly marked outside the ruleset in detailed stats. Specialized moves requiring unimplemented charge, terrain, transformation or similar systems do not enter learnsets. A species without a damaging supported level-up move receives Tackle.
- Implemented effects include major status, confusion, attraction, stages, priority/speed, PP/Struggle, multihit distributions, flinch, recoil/drain, healing, contact reactions, ability immunities, stat protection, entry effects, rain/sun/sand abilities, trapping and supported held-item effects. Battle choices and state guard against old-turn replay.
- NC rewards, ball variants/catch odds, field-HM travel, training cooldowns, healing between League matches, breeding costs and cooperative raids are explicit chat-game rules. Conditional evolution/form requirements outside the implemented rules are rejected rather than bypassed. Alternate forms are not separately collectible.

Catalog provenance: [pinned PokeAPI dataset](https://github.com/PokeAPI/pokeapi/tree/2bf639e5572812a67d2b94903fdcb9d095f5aeb2), with its license in `assets/pokemon-data.LICENSE.txt`. [pret's Emerald source](https://github.com/pret/pokeemerald) is a mechanics reference. Runtime play makes no Pokémon API requests. Pictures use the official artwork and battle sprites in [PokeAPI's sprites repository](https://github.com/PokeAPI/sprites), downloaded from GitHub or jsDelivr when first needed and kept in memory for a while. Only the species number is in the request. A maintainer can rebuild the gzip catalog using `python scripts/update-pokemon.py <PokeAPI-commit-SHA>`; review data changes before deploying them.

## Save safety

Trainer version 1 records upgrade additively to version 2 on game use. Pokémon IDs, existing balances, collections, items, badges and commands are retained. The campaign adds its own location, quest and badge fields. An unknown newer save version fails closed. No destructive SQL migration or external save import runs.

All game state uses the existing authenticated AES-256-GCM storage codec under `<session>:pokemon`. Keep `AUTH_KEY` outside database backups. The worker's session lease permits one writer, and the shared game store serializes transactions. Its encrypted write-ahead journal recovers interrupted multiplayer writes before reads. Bounded request receipts prevent duplicate delivery from applying rewards twice; a long replay returns an abbreviated result and asks for fresh status.

Recover on another host with the same database, session ID and `AUTH_KEY`, after stopping the previous worker. Game modules and the approximately 96 KB compressed catalog load on first use. Player lists and leaderboard results do not accumulate in RAM; there are no per-player background timers. Bot access modes, PM settings, bans, chat queues and rate limits still apply to every command and button.
