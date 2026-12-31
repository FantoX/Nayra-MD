# Project 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ · Economy

The economy uses **𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ Credits (NCR)**. Pokémon uses **𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ Coins (NC)**. These wallets, inventories, rewards and database namespaces are separate. Neither currency represents money or supports cash-out.

Commands use your configured `PREFIX`; examples use the default `-`.

```text
-economy
-bonus
-daily
-wallet
-work developer
-fishing
-mine
-sell all
-deposit 1000
```

## Commands

| Commands                                                                      | Behavior                                                                         |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `-economy`, `-economy odds`, `-economy stats`                                 | Guide, exact casino payouts, aggregate saved-account statistics                  |
| `-wallet` / `-bal`, `-bank`, `-profile`                                       | Wallet, savings/capacity, debt, net worth, career and game credit score          |
| `-bonus`                                                                      | One-time 2,500 NCR welcome grant                                                 |
| `-daily`, `-weekly`, `-monthly`                                               | Persisted reward cooldowns across every chat and restart                         |
| `-streak`, `-streaktop`                                                       | Current/best daily streak and leaderboard                                        |
| `-deposit <amount\|all\|half>`, `-withdraw <amount\|all\|half>`               | Move NCR between wallet and unlocked bank savings                                |
| `-bankupgrade`, `-bankupgrade confirm`                                        | Preview/buy 20,000 additional bank capacity; ten upgrades maximum                |
| `-interest`                                                                   | Claim accrued bank interest into the wallet                                      |
| `-give <amount> @user` / `-pay`, `-transfer`                                  | Atomic transfer; a reply also selects the recipient                              |
| `-transactions [page]`                                                        | Last 24 balance changes, eight per page, with who was involved                   |
| `-work [job]`, `-work jobs`, `-work cancel`                                   | Persistent five-question paid shift                                              |
| `-fishing`, `-fish`, `-fishing cancel`                                        | Turn-based fishing with fish energy, line tension, progress and rod condition    |
| `-mine`, `-hunt`                                                              | Gather resources every five/ten minutes                                          |
| `-shop`, `-buy <item> [quantity]`                                             | Exact authoritative prices; tools equip automatically                            |
| `-einventory` / `-inv`                                                        | Economy tools/resources; `-inventory` and `-bag` retain the Pokémon inventory    |
| `-sell <item\|all> [quantity\|all]`                                           | Sell gathered resources; `sell all` keeps purchased gear/consumables             |
| `-use shield`, `-use mysterybox`                                              | Consume an owned shield or mystery box                                           |
| `-mysterybox`                                                                 | Open an owned box or spend 1,000 NCR for one                                     |
| `-civilscore`, `-loan [amount]`, `-loaninfo`, `-loanpay <amount\|all>`        | Secured game loans, credit tiers and repayment                                   |
| `-coinflip <bet> <heads\|tails>`, `-gamble <bet> <left\|right>`               | Coin and left/right wagering games                                               |
| `-slot <bet>`, `-roulette <bet> <red\|black\|even\|odd\|0–36>`                | Reels or a 37-pocket wheel                                                       |
| `-poker <bet>`, `-poker`                                                      | Saved five-card hand against the house; resume and reveal without another charge |
| `-scratchcard`, `-scratchcard buy`                                            | Preview exact odds, then buy one fixed-price 500 NCR card                        |
| `-coinflip challenge <bet> @user`, `-coinflip accept`, `-coinflip cancel`     | Group player wagers with held stakes and automatic expiry refunds                |
| `-lottery start`, `-lottery buy <1–10>`, `-lottery status`, `-lottery result` | Group-funded five-minute draws with weighted tickets and automatic payouts       |
| `-lottery tickets [page] [last]`, `-lottery proof [last]`                     | Ticket manifest and reproducible seed-commitment proof                           |
| `-casinostats`, `-cooldowns`, `-claimrewards`                                 | Completed-round statistics, saved readiness, and queued reward collection        |
| `-leaderboard`, `-casinotop`                                                  | Top ten net wealth/net casino profits; tags players who are in the group         |
| `-robmode on\|off`, `-rob @user`                                              | Optional group-only wallet robbery game                                          |
| `-achievements [claim]`                                                       | One-time rewards for completed career goals                                      |
| `-modncr <amount>`                                                            | Mods only: add NCR to your own wallet, up to the 1 billion NCR wallet limit      |
| `-modsc <+/-amount> @player`                                                  | Mods only: add or remove up to 100,000 NCR for another player                    |

## Rewards and play

Daily starts at 1,500 NCR, adds 100 per additional streak day up to 2,000 extra, and grants a 1,000 bonus every seventh streak day. Claim after 24 hours and within 48 hours of the previous claim to retain the streak. Weekly pays 8,000 every seven days; monthly pays 30,000 every thirty days.

Work offers courier, barista, developer and mechanic roles. A shift has five arithmetic tasks with three choices. Each correct answer pays 150–250 NCR, plus 25% with a laptop. A wrong answer ends the shift while retaining completed pay. Wait eight seconds between answers; new shifts have a five-minute cooldown and expire after ten minutes. Resume through `-work` after reconnecting.

Prompts reflect the chosen role; developer shifts also include binary-to-decimal questions. Expired daily streaks show zero until a fresh daily claim; the best streak stays saved. `cooldowns` reports readiness across rewards, work, gathering, interest, loans and random games.

Fishing requires both 100% progress and zero fish energy. Reeling hard is faster but stresses the line and rod; pulling is safer; slack releases tension while sacrificing progress. A broken rod, tension of 100, forty actions or ten-minute expiry ends the trip. Wait eight seconds between actions and five minutes between starts. Bait improves the catch pool; a reinforced rod adds five progress per pull/reel. Catches enter inventory; selling pays their displayed NCR value. `-fishing` resumes a saved trip.

Old or copied work/fishing controls cannot advance another player's state or repeat a completed turn. Group buttons act on the clicking player's account; typed alternatives remain visible when a phone hides buttons. Bot access modes, bans and rate limits still apply. Other group activity may require waiting beyond a game's minimum turn delay.

## Bank and loans

Initial bank capacity is 20,000 NCR. Upgrade number `n` costs `3,000 × n`. Interest accrues on the actual saved balance and elapsed time at 2% per day. The first claim requires at least one whole NCR to have accrued; subsequent claims wait 24 hours. Each claim pays at most 500 NCR and clears the accumulated interest. Idle accrual is capped at seven days per settlement. Depositing immediately before a claim does not receive a full day's interest.

`deposit all` fills only available bank space; `withdraw all` respects unlocked collateral and wallet space. Explicit amounts still reject insufficient capacity. Upgrade preview buttons include the current bank level, so an older preview cannot silently buy another upgrade. Transfers accept an amount before or after the mention and still write both players atomically.

Loans require twice their principal in bank collateral, locked until full repayment. Bronze/Silver/Gold require Civil Scores of 400/550/700, allow 5,000/20,000/50,000 NCR, and charge 15%/10%/7% once. The minimum principal is 1,000 NCR; borrowing has a one-day cooldown. XP and timely full repayments raise the game score; late repayments lower it.

Debt is due after 72 hours. On the next successful account action after that deadline, remaining debt is collected from bank collateral. Partial repayment does not release collateral. Net worth and wealth rankings subtract outstanding debt. A loan is game currency backed by saved game funds.

## Random games and robbery

Bets are 10–10,000 NCR, with one eight-second cooldown shared across casino commands. Payouts include the original stake:

| Game           | Outcome                                                                                                                                    |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Coinflip       | 50% win; 1.9× stake                                                                                                                        |
| Left/right     | Each side 45%; house outcome 10%; correct choice pays 2×                                                                                   |
| Slots          | Five equally likely symbols on three reels; triple 12×, exactly one pair 1×, otherwise zero                                                |
| Roulette       | 0–36 equally likely; number 36×, color/parity 2×; zero loses color/parity bets                                                             |
| Poker vs house | One shuffled 52-card deck deals ten distinct cards. Winning hand returns floor(1.9× stake); tied hands return the stake; loss returns zero |
| Scratchcard    | Fixed cost 500 NCR; 60% returns zero, 25% returns 500, 10% returns 1,000, 4% returns 2,500, 1% returns 10,000                              |

Poker saves both hands before showing any cards. Reveal one card from each hand at a time or reveal all; reveals cost nothing and cannot reroll the deal. Copied or old controls cannot advance another player's hand. Unfinished hands settle on the next successful account action after ten minutes. The hand evaluator uses standard five-card rankings, kickers, ace-low straights and suit-independent ties; this is a house comparison game, without betting rounds or discards.

Scratchcards share the eight-second casino cooldown and also have a saved fifteen-second scratchcard cooldown. They can lose their full cost. Casino statistics retain earlier aggregate totals and add a per-game breakdown for rounds completed after this upgrade. Casino rankings include losses; an active poker stake enters the statistics when the hand settles.

Player coinflip challenges work in any group. The challenger's stake is held immediately; the invited opponent pays only when accepting. Either participant can cancel before acceptance. A fair random winner receives both stakes with no fee, so the match conserves NCR. Challenges expire after two minutes and refund the held stake automatically. `coinflip @user <bet>`, `--accept` and `--decline` retain the older syntax; normal `coinflip <bet> heads|tails` remains the house game. Each group has one pending coinflip challenge, with at most 64 pending challenges per bot account.

A mystery box costs 1,000 NCR or consumes an owned box. Outcomes: 55% yields 200–600, 35% yields 800–1,200, 9% yields 1,500–3,000, and 1% yields 10,000 NCR. A wallet must have room for the maximum possible payout before any wager/box is accepted.

Robbery is off by default and requires both players to opt in. Both need at least 500 wallet NCR. Success probability is 35%; the transfer is 10% of the losing wallet, bounded to 100–1,000 NCR. Failure compensates the target from the attacker's wallet. Savings are protected. Attempts and victim protection last thirty minutes; shields last 24 hours and also prevent the shielded user from attacking.

## Group lottery

A round lasts five minutes. Tickets cost 100 NCR; each player can hold at most ten, with at most 64 players in a round and 64 active or unannounced rounds per account. Every ticket purchase is debited atomically with its saved entry; the winner receives the entire ticket pool. An empty round closes without charging anyone. A single entrant receives their ticket funds back as the prize. Tickets are weighted equally; no round has a house fee or a minted bonus.

Starting a round publishes `SHA-256(seed)` before purchases. The random 32-byte seed is encrypted in storage and revealed only after closing. The ordered manifest is compact JSON containing `[full SHA-256 player ID, ticket count]` entries. These hashes can be matched to the player's own ID; phone numbers are not listed in the manifest. `lottery tickets` lists the players with their ticket numbers. `lottery tickets full` and `lottery proof full` show the hashes, commitment and seed needed to check a draw, and `last` selects the most recently completed draw when a newer round is open.

To verify a completed draw, concatenate the lowercase hex seed, round ID, compact manifest and decimal counter with colons. SHA-256 uses UTF-8 text, including the seed's hex text. Start the counter at zero. Interpret the digest as an unsigned 256-bit integer; reject it if it is at least `floor(2^256 / ticketCount) × ticketCount`, incrementing the counter and hashing again. Otherwise the zero-based winning index is `digest mod ticketCount`. Allocate consecutive ticket ranges in manifest order. Displayed ticket numbers are one-based. This avoids modulo bias and keeps the winner fixed across retries and restarts.

The worker checks saved lotteries and expired coinflip challenges every fifteen seconds, including while WhatsApp is disconnected. Startup also checks overdue draws and refunds. Credits commit before announcements; delivery errors do not repeat payouts or prevent other groups' announcements. Connected announcements use the normal outgoing rate budget and retry the same message ID after failure. Banned groups receive no automatic announcement, but their saved payouts/refunds still settle. A new lottery round waits until the previous round's announcement has been sent or suppressed for a banned group.

Lottery prizes, poker payouts and coinflip returns/refunds that exceed wallet space remain in a separate encrypted pending reward balance. They count toward net worth. Make wallet space and use `claimrewards` to collect them; partial collection is supported, and the remainder stays saved. Ticket purchases, consent, settlement, queued rewards and replay receipts use the same account transaction journal. No Pokémon NC is charged or awarded.

## Collectible cards

𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ uses the [Mazuko API](https://fantox-mazuko-api.vercel.app/) for new catalog cards. Use `-findcard Ellen Joe --tier=SR` for name search or `-cardcatalog --tier=UR` to browse a rarity. `-cardinfo` accepts a card name, or `d2` and `c5` for deck slot 2 and collection card 5. A name searches your own cards first and shows where each copy is (deck slot or collection number), then falls back to the catalog.

`-spawncard` offers a random card for 200 NCR. Add a rarity to choose one: `C`, `R`, `SR`, `SSR`, `UR` or `S` (any Special card). `-spawnpack` offers ten distinct catalog cards for 3,500 NCR, including one UR or Special card. The shown price is charged when the player claims the offer in the original chat.

`-store` lists every shop with what it sells and how to buy there. `-eventshop`, `-t6shop` and `-mazokushop` show weekly stock; buy from the Mazoku shops with `-mazokubuy` (`-mazokushop` was `-cardsshop`). Every shop is one numbered picture, and you buy with the number or the card's name. The market, trades and auctions work the same way: a listing keeps its number until it closes, so `-buycard 3` always means the card you saw. `-deck` supports named decks and a custom background. Claimed cards fill your active deck first, up to 12 cards, and the rest go to your collection (`-coll`). `-deck` and `-coll` show the cards as one numbered picture, with the same numbers in the text. Use those numbers to move cards: `-t2deck <number>` takes one from your collection and `-t2coll <slot>` puts one back. Send several numbers to move several cards. `-deck <slot>` and `-coll <number>` show one card's details: name, rarity, source, location, lock status and card makers, with buttons to move or lock it. Use `-coll page <number>` to page through the collection. `-tradecard` (or `-tcard`) handles collectible swaps and NCR sales; `-tr` now means `-translate`. `-trade` is the Pokémon trade command.

Decks, wallets, older 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ cards and community submissions use the existing economy store. Catalog failures leave wallet balances and pending claims intact. Cached tier selection uses the bundled index. After replacing the Mazuko dataset, regenerate it with `node scripts/build-mazoku-index.js path/to/cards.json` and reload the workers.

## Persistence

Accounts use the existing encrypted database adapter under `<session>:economy`; Pokémon remains under `<session>:pokemon`. No new service or dependency is required. Keep the original database, session ID and `AUTH_KEY` to recover balances on another host, with only one worker holding that session's lease.

Balance changes, recipient writes and replay receipts commit through the shared encrypted write-ahead journal. Interrupted writes recover before the next operation. Request receipts and cooldowns prevent duplicate delivery from repeating a payment or reward. Recent receipt text is bounded; replaying a long view asks for fresh status. Each profile retains at most 128 recent receipts and 24 balance-change entries. Inventory counts cap at 9,999; wallets cap at one billion NCR. Leaderboards stream database pages and retain only ten results in memory. No per-player background timer runs.
