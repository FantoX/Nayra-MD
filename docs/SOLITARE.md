# Solitaire — logical requirements

**Project:** Project 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟  
**Bot-facing name:** 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟  
**Game:** Single-player Klondike Solitaire / Patience  
**Status:** Implemented locally; acceptance contract and operating rules  
**Date:** 2 November 2026

## 1. Goal and scope

Add a persistent Solitaire game that people can play in two ways: with buttons and a board picture in the chat, or in any browser with one self-contained HTML file. `-solitaire` on its own asks which one they want.

The game includes Draw 1 and Draw 3, saved games, legal moves, hints, undo/redo, same-deal restart, automatic finishing of an eligible endgame, personal statistics, and a written board when the picture can't be sent. It works in private chats and groups, subject to the bot's existing usage policy.

The exact 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ rules below are the product contract. Klondike implementations differ on stock passes, partial sequences, and foundation returns; those choices must not depend on an unspecified library default. [Bicycle's Klondike guide](https://lb.bicyclecards.com/how-to-play/klondike) provides the basic deal and building rules; [Brainium's Draw 3 guide](https://brainium.helpshift.com/hc/en/3-solitaire/faq/541-what-is-draw-3-in-solitaire/) describes the stock/waste behavior used here.

Leaderboards are scoped to the current chat and bot account, with separate Draw 1 and Draw 3 rankings; section 18 defines the ranking contract.

No wagers, entry fees, economy transfers, Pokémon currency, reward farming, cross-chat public ranking, daily challenge, full-deal solver, or dashboard game screen are included. Section 19 covers the browser file and the optional hosted version that shares the saved game.

## 2. Game ownership and chat scope

- One active board per **bot session + chat + player**. Several people can play independent games in the same group.
- A player's PM board, each group board, and boards on other bot accounts are independent.
- Use 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s resolved canonical player identity, including its PN/LID mapping. Do not create separate saves for alternate identifiers of the same account. If identity cannot be resolved safely, ask the player to retry; do not assign a guessed owner.
- Only the board's player can change its cards, undo/redo, restart, finish automatically, or abandon it. Group admin status does not permit arbitrary moves on another player's board.
- Help and generic start controls remain usable by everyone allowed to use the bot. Existing shared group menus must not gain a global source-user lock.
- A tap on another player's gameplay control must never modify either player's board. Give a concise explanation and the command to open/start the tapper's own game.
- Group board messages are visible to the group. The first group start explains this. Face-down cards remain hidden from everyone, including the player.
- Targeted spectator lookup is outside the initial command set; people can view the public board messages already sent in their group.

## 3. Deck, shuffle and initial deal

| Item            | Required behavior                                                                    |
| --------------- | ------------------------------------------------------------------------------------ |
| Deck            | Exactly 52 distinct cards; four suits; ranks Ace through King; no jokers             |
| Colors          | Hearts/diamonds red; clubs/spades black                                              |
| Rank            | Ace = 1, Jack = 11, Queen = 12, King = 13; no rank wrapping                          |
| Shuffle         | Fisher–Yates with `node:crypto.randomInt`; no biased modulo or `Math.random` shuffle |
| Tableau         | Seven columns, `T1` through `T7`, containing 1 through 7 cards                       |
| Visibility      | Only the top card of each initial column is face up                                  |
| Stock           | The remaining 24 cards, face down                                                    |
| Waste           | Initially empty                                                                      |
| Foundations     | Four empty, fixed-suit piles                                                         |
| Replay material | Store the original shuffled deal privately so restart reproduces it exactly          |

The initial position contains 28 tableau cards: 21 face down and 7 face up. Persist the new game before sending its first board. A restart reuses the saved deal; a new game shuffles a different deal. Random deals are not guaranteed to be winnable.

## 4. Pile names and card notation

| Label     | Meaning                                                        |
| --------- | -------------------------------------------------------------- |
| `S`       | Stock; accessed with Draw/Recycle rather than a placement move |
| `W`       | Waste; only its current top card is playable                   |
| `F1`      | Spades foundation                                              |
| `F2`      | Hearts foundation                                              |
| `F3`      | Clubs foundation                                               |
| `F4`      | Diamonds foundation                                            |
| `T1`–`T7` | Tableau columns, left to right                                 |

These labels are used inside the bot and are still accepted when typed. Players see plain words instead: cards as `7♣`, columns by their number from 1 to 7, `waste` for the open card and `home` for the foundations. Every card belongs to exactly one home pile, so nobody has to choose a foundation.

Within stored pile arrays, order is **bottom to top**; the last element is the top card. This convention applies consistently to stock, waste, foundations, history and tests.

## 5. Legal placement rules

### Tableau

- Build downward by one rank, alternating colors. A black 7 may receive a red 6.
- Move one exposed card or a valid face-up suffix of a tableau column. Every card above the selected card moves with it; no gaps or cards left floating behind.
- The whole moved suffix must already be descending and alternating. Partial suffix moves are permitted in 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s variant.
- An empty tableau accepts a King, alone or at the bottom of a valid moved suffix.
- Never select or reveal a face-down card directly. When a move exposes a face-down tableau top, flip it automatically within the same saved action.
- A column must not retain a face-down top when it contains cards.

### Foundations

- Each fixed-suit foundation starts with its Ace and builds upward by one rank to King.
- Only one exposed tableau top or waste top can move to a foundation at a time. Moving a suffix directly to a foundation is invalid.
- Moving the top foundation card back to a tableau is allowed when ordinary tableau placement rules permit it. Only one foundation card moves at a time.
- Foundation-to-foundation moves are invalid.

### Validation

Reject an empty source, invalid pile, impossible count, same-source/destination move, face-down selection, incorrect rank/color/suit, or an unsupported source/destination combination. Rejection leaves all piles, counters, history and revision unchanged. An error must not disclose the identity of a hidden card.

## 6. Draw 1, Draw 3 and recycling

- **Draw 1 is the default.** Draw 3 is selected when starting a new game. The mode cannot change midway through a deal.
- Draw removes up to the selected number of stock cards, one at a time from the stock top, and appends them to waste in that order.
- Example: drawing `A`, then `B`, then `C` makes `C` the playable waste top. Playing it exposes `B`, then `A`. Older waste cards become playable as they reach the top.
- If fewer than three stock cards remain in Draw 3, draw only those remaining cards. Never pad a packet or recycle automatically inside that packet.
- Only the waste top is selectable. Showing a fanned packet must not make its covered cards selectable.
- When stock is empty and waste is nonempty, allow unlimited recycling. Set stock to the reverse of the waste array and clear waste; never reshuffle it.
- With bottom-to-top arrays, waste `[A, B, C]` becomes stock `[C, B, A]`, so `A` is drawn first on the next pass.
- `draw` on empty stock performs **recycling only**, then shows the replenished stock. Another Draw action deals cards. The button label changes to Recycle while this is the applicable action.
- `recycle`/`redeal` explicitly performs the same recycle operation and is rejected while stock still contains cards.
- When both stock and waste are empty, Draw/Recycle is unavailable. Tableau/foundation play can continue.
- A recycle increments the redeal count once. Initial access to stock is pass 1; the displayed pass is `redeals + 1`.

These are 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s unlimited-pass practice rules, consistent with [Brainium's documented non-Vegas recycling behavior](https://brainium.helpshift.com/hc/en/3-solitaire/faq/541-what-is-draw-3-in-solitaire/).

## 7. Command contract

The canonical command is `solitaire`; aliases are `solitare`, `patti`, and `patience`, provided registry validation finds no collision. Examples use the default `-` prefix; every generated instruction and fallback must use the configured prefix.

| Command                               | Behavior                                                                  |
| ------------------------------------- | ------------------------------------------------------------------------- |
| `-solitaire`                          | Ask how to play: in the browser or with buttons                           |
| `-solitaire file`                     | Send the playable HTML file; `html`, `browser` and `download` do the same |
| `-solitaire play`                     | Start a Draw 1 game with buttons, or continue the saved one               |
| `-solitaire <number>`                 | Play that move from the numbered list                                     |
| `-solitaire move <from> <to> [count]` | Move cards, for example `move 7 4`, `move waste 4` or `move 7 home`       |
| `-solitaire draw`                     | Draw cards, or turn the pile over when it is empty                        |
| `-solitaire hint`                     | Suggest one useful move using visible information                         |
| `-solitaire undo` / `redo`            | Go one step back or forward                                               |
| `-solitaire auto`                     | Finish a game whose cards are all open                                    |
| `-solitaire status`                   | Show the saved board without changing it                                  |
| `-solitaire menu`                     | New games, replay, give up, statistics, ranking and help as buttons       |
| `-solitaire new [1\|3]`               | Start a freshly shuffled deal; without a number it is Draw 1              |
| `-solitaire restart`                  | Play the same deal again                                                  |
| `-solitaire quit`                     | Give up the game                                                          |
| `-solitaire confirm`                  | Say yes to the last question (new game, restart or giving up)             |
| `-solitaire stats`                    | Show the player's own statistics                                          |
| `-solitaire top [1\|3] [page]`        | This chat's ranking; `leaderboard` and `leaderboards` are aliases         |
| `-solitaire help`                     | Rules, typed commands and how long games are kept                         |

When the count is left out, the bot works out how many cards belong together. Counts from 1 to 13 are accepted for moves between columns. Commands and labels are case-insensitive; an invalid move is refused with a useful example and never reinterpreted as a different move.

## 8. Buttons and mobile interaction

- A board message has up to ten buttons: the best moves first, by card name (`6♣ → 7♦`), then Draw, Undo, More moves and Menu. **Finish for me** appears when every card is open.
- Moves that achieve nothing, such as moving a King from one empty column to another, are left out of the buttons. They can still be typed.
- `-solitaire` alone shows two buttons: **Play in browser** and **Play with buttons**. It never starts or replaces a game by itself.
- Every state-changing button carries a signed, chat/session-bound, compact game ID and revision guard. No ID is ever shown in the text.
- Verify actor ownership in the game service even though group interaction tokens are shared. Text commands and button commands must reach the same rule engine.
- Reject stale, expired, copied-to-another-chat and previous-game controls without mutation, and say how to open the current board.
- On phones that hide buttons, the message lists the same moves by number.

## 9. Legal moves, hints and blocked positions

- Generate placements from the same validator used to apply them. The list must not contain an action the engine would reject at the same revision.
- Include legal waste moves, exposed tableau suffix moves, tableau-to-foundation moves, and permitted foundation returns. Offer Draw/Recycle when applicable.
- Order moves by how useful they are, and keep that order stable while the board is unchanged, so a number always means the same move.
- Hints use only the public position. Never inspect hidden tableau identities, stock order or future draws to choose a hint.
- Prefer a move that reveals a tableau card, then an available Ace/foundation move, then another useful placement, then Draw/Recycle. Describe this as a legal suggestion, not a guarantee of the best solution.
- Hint requests do not change cards or gameplay revision, but increment a persisted hint-use counter and set the attempt's assisted flag.
- No immediate placement does not prove a deal is lost. Suggest Draw/Recycle when available. Do not automatically end a board from a shallow search or a repeated stock pass.

## 10. Undo, redo, counters and assistance

- Retain at most **64 gameplay history entries in total** across undo and redo. Store positions or reversible deltas within the state byte limit.
- A placement, its automatic flip, a Draw packet, a recycle, or one Auto-finish batch is one history action.
- Undo/redo restores piles and the historical redeal count exactly. A new forward action clears the redo branch.
- Game revision, total accepted-action count, hint/undo-use counters, assisted flag, request receipts and result bookkeeping are monotonic metadata; undo must never rewind them.
- Every accepted card-changing command, including undo/redo, increments the accepted-action count once. Refresh, help, the menu and the move list do not.
- Undo, a hint, same-deal restart/replay, or Auto finish marks the attempt assisted permanently. Normal automatic tableau flips do not. Remembered information must not become an unassisted result after redo or restarting a previously seen deal.
- Undo/redo is allowed only while the attempt is active. A completed, abandoned or expired result cannot be rewritten by an old Undo button.
- If history is exhausted or evicted, explain the limit; never reconstruct a guessed earlier position.

## 11. Win, automatic finish and game lifecycle

### Lifecycle

| State     | Meaning and permitted actions                                                    |
| --------- | -------------------------------------------------------------------------------- |
| No board  | Help, stats and starting a new game                                              |
| Active    | Legal gameplay, views, hints and confirmed replacement/quit                      |
| Won       | All 52 cards on valid foundations; view result, new game or replay deal          |
| Abandoned | Player confirmed quitting or replacing an unfinished attempt                     |
| Expired   | 30 days without a successful gameplay action; view expiry notice and start again |

There is no chess-style turn timeout. Disconnecting, restarting a worker, or stopping PM usage does not itself lose a game. Idle expiry is checked from persisted timestamps on access or bounded maintenance; status polling must not prolong it.

### Completion

- Win only when all four foundations contain their complete Ace-to-King suit, with no cards remaining elsewhere.
- Commit the final board, terminal state, completion timestamp and statistics together. Record a win once, including after duplicate delivery, restart or journal replay.
- Do not reveal unplayed hidden cards because the player quits or the attempt expires.
- `auto` is permitted only when stock and waste are empty and all remaining tableau cards are face up. Use ordinary legal foundation moves until won; never teleport cards or bypass validation.
- Treat the eligible Auto-finish batch as one atomic action, with a maximum of 52 card transfers and one final image. If preconditions fail, leave the board unchanged.
- Elapsed time is wall-clock time from the attempt's start to the result; it includes inactivity and downtime. It is informational, not a ranked speed score.

### Replacement and confirmation

- Starting a new deal over an active board, restarting the same deal, or quitting requires confirmation naming the player/action and consequence.
- Store a bounded confirmation intent with a 60-second expiry, actor, chat, game ID, expected revision and requested mode/action.
- A move, different game, different actor or expired intent invalidates that confirmation. Cancellation preserves the current board.
- Restart preserves the original deal and mode but creates a new attempt/game ID. Archive the previous attempt's outcome in aggregate statistics; old controls cannot target the replacement.

## 12. Dynamic board image requirements

### Rendering pipeline

- Generate images locally from the committed position using **SVG/vector drawing and the existing `sharp` dependency**, following `src/games/board-image.js`.
- Render a fresh board after new/restart, accepted placement, Draw/Recycle, undo/redo, Auto finish, and explicit status. Also show the final board on completion or confirmed abandonment without exposing hidden faces.
- Do not require an image-generation service, AI API key, remote card-art API, browser renderer or a new database for card drawing.
- Use a deterministic public projection: hidden cards become backs/counts before entering the renderer. The renderer must not receive hidden identities or the original deal.
- Build suits and ranks with reliable vector assets or a bundled, appropriately licensed font. Missing host fonts must not produce blank cards on Linux or Windows.
- No external SVG references, remote image loads or user-controlled SVG markup. Escape/cap any player label included in the image.

### Required contents

| Region    | Information                                                                     |
| --------- | ------------------------------------------------------------------------------- |
| Draw pile | Red card back with the number of cards left, or an empty place to turn over     |
| Waste     | The open card; Draw 3 fans the covered cards behind it                          |
| Home      | Four piles with their suit and current top card                                 |
| Columns   | Numbered 1 to 7, open cards with large ranks and suits, red backs, empty places |
| Last move | A gold outline around the cards that moved                                      |
| Caption   | Draw mode, cards home out of 52, number of moves, time and the last move        |

### Layout and output limits

- Use a calm card-table layout: neutral or deep-green playing surface, high-contrast light card faces, clear red/black suits and stable pile positions.
- The board is 1080px wide. Its height grows with long columns. Never crop the playable top card or shrink ranks until unreadable.
- Space face-up overlaps to keep each rank and suit visible. A legal column has at most six original hidden cards plus thirteen face-up cards; validate the full supported geometry.
- Keep images below 3 megapixels. If rendering or sending fails, send the written board instead.
- At 320/390px WhatsApp-style preview sizes, pile labels and the active waste card must remain distinguishable; test opened-image readability as well as the thumbnail.
- No continuous animation or background image regeneration. One command produces at most one board image.

## 13. Text fallback and delivery failures

- The written board lists every column, the open card, the home piles and the numbered moves. Face-down cards use a placeholder, never their identity.
- Image-render failure must not erase a saved move or stop the game service. Log a safe event and send the bounded text view.
- Commit before rendering/sending. If WhatsApp delivery fails after commit, do not apply the move again or roll back the board; the player can recover with status.
- If storage fails before a confirmed commit, do not announce success. If durability is uncertain, direct the player to status before repeating the move.
- Duplicate request IDs return a receipt/current status without another shuffle, move, history entry, statistic update or expensive render loop. A bounded receipt cache is not permanent deduplication: gameplay messages older than its two-minute acceptance window must be rejected as stale using their validated original delivery timestamp. Fresh status requests remain available. Pass that timestamp through the dispatcher if the current context does not expose it.
- Invalid commands, stale buttons and blocked/unauthorized actions return a concise error rather than generating another full board image.

## 14. Persistence, integrity and recovery

Reuse the encrypted `GameStore` and the selected SQLite, PostgreSQL or MongoDB adapter. Namespace: `<sessionId>:solitaire`; game key: `p:<hash(chat, canonical-player)>`. Player statistics use `s:<hash(player)>`; chat/player aggregates use `c:<hash(chat, player)>`; leaderboard indexes use `l:<hash(chat)>:<mode>`. All values, including names and ranking records, are encrypted using the existing codec.

The persisted record needs:

- Schema/rules version, opaque game/attempt ID, bot session, chat and canonical owner.
- Draw mode, lifecycle state, revision and original private shuffled deal.
- Current stock, waste, four foundations and seven tableau columns with explicit visibility.
- Bounded undo/redo history, recent request receipts and pending confirmation intent.
- Start/update/end timestamps, last accepted gameplay timestamp, fresh/restart/replay origin, redeals, accepted actions, hint/undo counts and assistance flag.
- Result bookkeeping sufficient to prevent duplicate statistics settlement.

Separate aggregate statistics by player, bot session and draw mode. Persist attempts started, won, abandoned, expired, restarts and assisted/unassisted wins. Do not create an unbounded per-move or per-attempt archive.

Required invariants on creation, load and every accepted transition:

1. Every card ID is valid and occurs exactly once across all live piles: total 52.
2. Original deal is a permutation of the same 52-card deck.
3. Foundations are contiguous ascending ranks of their fixed suit.
4. Each tableau's face-down portion precedes its face-up portion, with no hidden top; its face-up portion is a valid descending alternating sequence.
5. Counts, timestamps, revision, owner/chat identifiers, mode and history sizes are valid and bounded. Only supported schema/rules versions are accepted.
6. Rendering/public views cannot expose stock order or hidden tableau identities.

Use the existing serialized transaction/journal path for a complete transition and result settlement. Validate a candidate copy before publishing it; a failed move must not mutate a loaded state object in place.

Before accepting another command, recover any durable journal. Abort/cancellation before the durable write leaves no action; after the durable write, complete recovery and use receipts to prevent duplication. Corrupt/unsupported saves receive a safe recovery message, not a silently shuffled replacement.

Retain at most one current/final board slot per player/chat. Terminal board/history data becomes eligible for removal after 30 days while bounded aggregate statistics remain. Expire active boards after 30 days of gameplay inactivity. Check logical expiry on access and remove obsolete records through a shared bounded maintenance pass. The implementation reads at most eight records and changes at most one board per pass, without per-game timers or loading every save into RAM. Physical cleanup resumes after downtime; do not promise an exact deletion deadline while the bot is stopped.

## 15. Security, rate limits and resource bounds

- Existing public/private/self mode, PM enable/disable, bans, actor resolution, group membership checks and command/outbound rate limits remain authoritative.
- PM commands must not call a group-only metadata path. In groups, verify membership using existing helpers when required.
- Persist through 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s existing encryption; do not invent another key format or store raw cards in an unencrypted side file.
- Log command/action outcome, bot session, ordinary safe source/sender metadata, duration and renderer failures. Never log complete game records, hidden cards, original shuffle, credentials or ordinary chat messages.
- Guard both duplicate request IDs and game revisions. Serialize competing operations so two simultaneous moves cannot consume the same waste card.
- Lazy-load the game service/renderer. Do not retain every active board or generated image in a process-wide map.
- Cap a game/history record at **256 KiB serialized**, with at most 64 history entries and 128 recent receipts. Keep receipts for two minutes, matching the bounded replay pattern of current board games; refuse excess receipt traffic before mutation.
- Keep the existing total encrypted transaction/journal byte limit. Bounded aggregate updates must fit with the board; reject oversized candidates before commit.
- Serialize Solitaire image renders per worker with a bounded queue of at most four waiting jobs. Cancel queued work when its command expires. On renderer saturation, send the saved text view instead.
- Release SVG/image buffers after delivery. No per-game interval, browser process, temporary media accumulation or asset download during play.
- Use existing command deadlines and cancellation. Do not increase global timeouts, remove throttles or add a mandatory npm package just for Solitaire.

## 16. 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ integration

| File                             | Responsibility                                                                            |
| -------------------------------- | ----------------------------------------------------------------------------------------- |
| `plugins/builtin/board-games.js` | Add Solitaire metadata/aliases and dispatch while retaining chess/ttt behavior            |
| `src/games/solitaire-rules.js`   | Pure rules, position validation, legal moves and hidden-card-safe public projection       |
| `src/games/solitaire.js`         | Persistent coordinator, confirmations, statistics, rankings and cleanup                   |
| `src/games/solitaire-image.js`   | Board picture                                                                             |
| `src/games/solitaire-file.js`    | Builds the playable HTML file from `web/solitaire/offline.html` and the shared rules      |
| `src/storage/game-store.js`      | Reuse encrypted transactions, serialization and journal recovery                          |
| `src/core/dispatcher.js`         | Lazy trusted Solitaire capability, actor/chat context and existing budgets/error handling |
| `src/core/interactive.js`        | Reuse signed controls and phone-safe text fallbacks                                       |

Solitaire uses a separate trusted `solitaireGame()` dispatcher capability. It checks group membership only in groups, allowing PM play without calling group metadata. Chess/ttt retain their existing group membership, opponent and turn checks.

The board-games plugin routes Solitaire to its own renderer and preserves the chess/ttt renderer, menu discovery and existing game failure guidance.

The chat game reuses the existing generic database adapters and requires no schema migration. The browser file uses no database or endpoint. `SOLITAIRE_PUBLIC_URL` applies only to the optional hosted browser play. Loading trusted capability changes in an existing worker requires a reboot; encrypted games resume afterward.

## 17. Acceptance and verification plan

| Area          | Required evidence before implementation is called complete                                                                                                                               |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Deal          | Seeded test fixtures produce 52 unique cards, 28 tableau/24 stock, 21 hidden/7 visible; production shuffle uses crypto randomness                                                        |
| Placement     | Legal/illegal alternating colors, every rank boundary, empty-column Kings, partial suffixes, automatic flips, foundations and foundation returns                                         |
| Waste         | Draw 1/3, one/two-card final packets, newly exposed waste tops, multiple passes, and exact recycle order without reshuffling                                                             |
| Parsing       | Alias/case/custom-prefix support; bad counts, unknown piles, extra arguments and same-pile moves leave state unchanged                                                                   |
| Ownership     | Independent PM/group/user/bot saves; PN/LID identity resolution; unauthorized clicks and cross-chat/session replay cannot mutate a game                                                  |
| Interactions  | Button cap and label length, token-size limits, stale revisions, expired controls and the numbered list for phones without buttons                                                       |
| History       | Undo/redo of placement, flip, Draw and recycle; branch clearing; bounded history; monotonic revision, counters and assisted status                                                       |
| Lifecycle     | Confirm/cancel/expired replacement intent, same-deal restart, fresh shuffle, terminal guards and 30-day expiry/retention                                                                 |
| Completion    | Exact 52-card win, eligible Auto finish, ineligible Auto rejection, once-only result settlement and no wallet changes                                                                    |
| Recovery      | Storage failure, interrupted journal, corrupt saves, concurrent requests, duplicate delivery inside the receipt window, rejection of older replayed writes and successful restart/resume |
| Rendering     | Empty piles, all suits/ranks including 10, hidden stacks, worst-height columns, full stock/waste, nearly finished/won boards and highlighted actions                                     |
| Media safety  | Byte/pixel/queue caps, safe SVG labels, no hidden-card leak, missing asset/font behavior, rendering failure and text fallback                                                            |
| Delivery      | Failed image upload does not replay a move; subsequent status matches committed state; cancellation respects the durable-write boundary                                                  |
| Compatibility | SQLite restart tests; PostgreSQL/MongoDB tests when available; Linux/Windows rendering; actual WhatsApp delivery checked separately when authorized                                      |
| Regression    | Existing chess/ttt, Pokémon, economy, menus, moderation, rate limits and source-aware command logging still work                                                                         |

Use deterministic, injectable randomness/time only in tests. Include generated valid action sequences that preserve the 52-card invariant, plus adversarial/corrupt positions. Check rendered PNG dimensions/metadata and inspect representative images; test logical/public card contents rather than relying solely on byte-identical image snapshots.

A release requires a playable typed-command path and working image fallback even if a phone hides native controls. Report local tests, browser/phone emulation and actual WhatsApp/device validation as separate evidence.

## 18. Database leaderboards and fair ranking

- `top [1|3] [page]` reads this bot account's current chat only. A group never receives PM statistics or the identity of players from another group. In PM the ranking contains only results in that private chat.
- Rank **fresh, unassisted wins**. Undo, hints, same-deal restart/replay and Auto finish mark the attempt as assisted permanently. Practice wins remain visible in personal statistics but do not increase ranked wins.
- Sort by ranked wins descending, then fewest actions in a ranked personal-best game, then the elapsed time of that best-action game, then stable canonical identity for exact ties. Different draw modes never compete in the same table.
- Keep a persisted encrypted top-50 index per chat/mode and paginate ten entries at a time. Stored per-chat/player aggregates retain ranked totals and personal bests even when a player drops outside the top 50, so a later qualifying win re-enters with the correct totals.
- Commit final game state, personal statistics, chat statistics and the ranking index in the same journal-backed transaction. Duplicate delivery and interrupted journal cleanup cannot award a second win.
- Names are capped/sanitized and derive from the player's available display name, with a masked-number fallback. Rankings do not print raw phone IDs or message bodies.
- Personal `stats` aggregates that player's results across this bot account's chats; only the requesting player can read that personal view. The leaderboard exposes only the current chat's ranked totals and personal-best performance.
- No coins, payouts, entry charges or win-rate rewards are attached to rankings. A persisted save or database copy is not a client-editable result submission.
- Normal player commands cannot clear rankings or rewrite another player's statistics. Corrupt ranking data fails safely instead of being silently reset.

## 19. Playing in a browser

### The game file

- `-solitaire file` sends `Nayra-Solitaire.html`, an ordinary document of about 42 KB. It opens in any browser on Android, iPhone, Windows, macOS or Linux and works without internet.
- The file contains its own styles, script and the same Klondike rules as the chat game (`web/solitaire/rules.js`). It loads nothing from the internet and sends nothing anywhere.
- Players can tap, drag or use the keyboard. Draw 1, Draw 3, undo, hints, new game, playing a deal again and automatic finishing are included. All seven columns fit on a 320px wide phone, in portrait and landscape.
- The current game and the best results are saved by the browser on that device. They are separate from the chat game and never count for a ranking, because a file on someone's own device can be edited.
- Some file previews, such as the one on iPhone, don't run scripts. The page says so and explains how to open it in a browser; the message with the file also points to `-solitaire play`.

### The hosted version (optional)

`-solitaire web` opens the saved chat game in a browser. It needs `SOLITAIRE_PUBLIC_URL`, a reachable HTTPS address and approval in the same chat, and it keeps its cookie, policy and CSRF rules. The bot works without it.

### Why there is no game inside the chat bubble

An earlier version sent the game as an experimental WhatsApp message. On 12 November 2026 updated Android and iPhone apps showed it as a message that can't be viewed, and the same happened on WhatsApp Web. It was removed in December 2026.
