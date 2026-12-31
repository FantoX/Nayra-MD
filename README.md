<a name="top"></a>

<p align="center">
  <img src="assets/nayra-cover.webp" alt="Glass and metal blocks spin apart, then snap together into the 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ logo. Project 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟. Connect. Extend. Stay in control." width="100%" />
</p>

<h1 align="center">Project 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟</h1>

<p align="center">
  <strong>A self-hosted WhatsApp bot for communities, games and everyday tasks.</strong><br />
  Link one account or several, set rules for each group and manage them from one private dashboard.
</p>

<p align="center">
  <a href="https://github.com/FantoX/Nayra-MD/actions/workflows/ci.yml"><img src="https://github.com/FantoX/Nayra-MD/actions/workflows/ci.yml/badge.svg?branch=main" alt="Verify 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ on main" /></a>
  <a href="https://github.com/FantoX/Nayra-MD/releases"><img src="https://img.shields.io/badge/GitHub-Releases-5145CD?logo=github&amp;logoColor=white" alt="GitHub Releases" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-28734F" alt="MIT License" /></a>
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/Node.js-24%2B-28734F?logo=nodedotjs&amp;logoColor=white" alt="Node.js 24 or newer" /></a>
  <a href="#multiple-accounts-and-pm2"><img src="https://img.shields.io/badge/PM2-Fork_mode-293454?logo=pm2&amp;logoColor=white" alt="PM2 in fork mode" /></a>
</p>

<p align="center">
  <a href="#quick-start"><strong>Quick start</strong></a> &nbsp; · &nbsp;
  <a href="#nayra-in-action">Demos</a> &nbsp; · &nbsp;
  <a href="#pokémon-game">Pokémon</a> &nbsp; · &nbsp;
  <a href="#control-panel">Dashboard tour</a> &nbsp; · &nbsp;
  <a href="#feature-guides">Feature guides</a> &nbsp; · &nbsp;
  <a href="docs/DEPLOYMENT.md">Deployment</a> &nbsp; · &nbsp;
  <a href="#credits-and-usage-rights">Credits</a>
</p>

<p align="center">
  <a href="#index"><img src="https://img.shields.io/badge/Go_to_index-%E2%86%93-5145CD?style=for-the-badge" alt="Go to index" /></a>
</p>

## What 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ does

𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ runs on your computer or server and links to WhatsApp through [Baileys](https://github.com/WhiskeySockets/Baileys). Each account runs in its own worker. You can restart one bot while other accounts keep serving their groups.

<p align="center">
  <a href="docs/COMMANDS.md#find-a-command"><img src="assets/readme/command-suggestions.gif" width="900" alt="A user types -pingg. 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ suggests -ping. After the user taps Yes, run -ping, 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ replies Pong. 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ is here." /></a>
</p>

Mistyped a command? 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ [suggests the closest match](docs/COMMANDS.md#find-a-command) and keeps the arguments you entered. You can run the correction with one tap or open the menu.

| Area         | What you can do                                                                                                                                                          |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Community    | Schedule announcements by time zone, collect event RSVPs, set reminders and keep group rules and answers in one place.                                                   |
| AI assistant | Chat in groups and private chats. 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ searches the web when it needs current facts, runs its own commands when you ask in plain words, and suggests the right command. |
| Moderation   | Review join requests, assign member reports, manage bans and set per-user command limits. 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s mods are never rate limited.                                           |
| Games        | Run a Pokémon campaign, collect and trade cards, or play chess, Connect Four, Tic-tac-toe, Solitaire and group quizzes.                                                  |
| Media        | Transcribe voice questions, search for media, create stickers (including WhatsApp sound stickers) and convert files.                                                     |
| Operations   | Pair accounts, inspect live logs, export usage counts and issue time-limited dashboard access for selected bots.                                                         |
| Extensions   | Install single-file JavaScript plugins, preview updates and roll back to the previous release.                                                                           |

## Quick start

Use **Node.js 24 or newer**, npm, a WhatsApp account you control and a writable directory on persistent storage. SQLite is included. You can start without an AI key, a public domain or an external database.

### 1. Get the project

```sh
git clone https://github.com/FantoX/Nayra-MD.git
cd Nayra-MD
```

Alternatively, download the attached **𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ ZIP** from [GitHub Releases](https://github.com/FantoX/Nayra-MD/releases), extract it and open a terminal in the folder containing `package.json`. Private repositories require GitHub access.

### 2. Install and configure

```sh
npm ci --ignore-scripts
npm rebuild ffmpeg-static --ignore-scripts=false
npm run setup
```

Run setup once. It creates `.env` from [the configuration template](.env.example) and generates two secrets. If you already have a populated `.env`, skip setup.

- **`AUTH_KEY`** encrypts saved credentials and other protected data. Back it up separately from the database before pairing.
- **`ADMIN_TOKEN`** signs you in as the deployment owner. Keep it private.

### 3. Start and pair

```sh
npm start
```

1. In an interactive terminal, a new session connects automatically and prints a QR code when pairing is required. On your phone, open **WhatsApp → Linked devices → Link a device** and scan it.
2. Alternatively, open the [local dashboard](http://127.0.0.1:3210), sign in with `ADMIN_TOKEN` and select **main**. Choose **Start connection** if disconnected, then use the QR code or phone pairing code. Enter the code in WhatsApp's linked-device flow.
3. Confirm **Connected** in Overview. Follow the [first reply check](docs/COMMANDS.md#first-reply) from another account to verify the bot can receive and send messages.

The local address works on the machine running 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟. To access the dashboard from a phone or another computer, follow the [HTTPS setup](#remote-access).

### Terminal pairing

A server without a browser or desktop needs nothing else. Start 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟, then link WhatsApp from the same SSH window:

```sh
npm run start:pm2
npm run cli -- qr
```

`qr` connects the bot, draws the QR code, refreshes it and tells you when the account is linked. To type a code on your phone instead of scanning, use your own number with its country code:

```sh
npm run cli -- pair --phone 919876543210
```

With several bots, add `--session <name>` to any command. Everything else the dashboard does also works from the terminal:

```sh
npm run cli -- list                                          # every bot and its connection
npm run cli -- logs --follow                                 # live logs
npm run cli -- settings set OWNER_NUMBERS=919876543210       # change a setting
npm run cli -- --help                                        # all commands
```

See [running without a browser](docs/DEPLOYMENT.md#running-without-a-browser) for the full list. Keep pairing codes and QR images private.

## 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ in action

### From a search to a file

**Play** previews the first YouTube match so you can pick MP3 or MP4. **YTDL** starts with a choice of audio or video. Both let you choose from the available quality and delivery options.

<p align="center">
  <a href="docs/DEPLOYMENT.md#youtube-downloads"><img src="assets/readme/play-flow.gif" width="380" alt="Play finds Neon Drive. The user chooses MP3, 192 kbps and Audio, then receives an inline audio player." /></a>
  <a href="docs/DEPLOYMENT.md#youtube-downloads"><img src="assets/readme/ytdl-flow.gif" width="380" alt="YTDL finds Alpine Trails. The user chooses Video, 720p and Document, then receives an MP4 file." /></a>
</p>

These animated examples use fictional titles and shortened prompts. You can return to the same Play result for the other format after the first download finishes. See [YouTube setup and quality options](docs/DEPLOYMENT.md#youtube-downloads) for provider requirements and fallback behavior.

### Connect Four in a group chat

This replay uses 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟’s board renderer and starts on move five. Follow the highlighted disc as Mira and Dev take turns. Can you spot the winning move?

<p align="center">
  <a href="docs/COMMANDS.md#games-and-collections"><img src="assets/readme/connect-four.gif" width="622" alt="Connect Four moves 5 through 11. Mira wins with four red discs across columns 2 to 5 in the second row from the bottom." /></a>
</p>

## Pokémon game

Turn a group chat into a Pokémon adventure. Choose one of 27 starters, search for 1,025 species, earn eight gym badges and take on the Elite Four. Every turn of a battle arrives with a picture and buttons, so you rarely need to type a command.

<p align="center">
  <a href="docs/POKEMON.md#catching"><img src="assets/readme/pokemon-catch.gif" width="900" alt="Mira meets a wild Lapras. Pikachu's Thunderbolt brings it down to 30 of 86 HP. The first Ultra Ball wobbles three times before Lapras breaks free. The second one catches it, and Lapras joins the party." /></a>
</p>

Weaken a wild Pokémon, then throw a ball. The button shows your chance, which follows the original games' formula. A ball can still miss, or wobble until the Pokémon breaks free.

### Battle, evolve and build a team

<p align="center">
  <a href="docs/POKEMON.md#battles-between-trainers"><img src="assets/readme/pokemon-battle.gif" width="400" alt="Mira challenges Dev. Charizard and Blastoise trade Air Slash, Water Pulse, Dragon Claw and Ice Beam until a critical Slash wins the battle for Mira." /></a>
  <a href="docs/POKEMON.md#collection-and-training"><img src="assets/readme/pokemon-evolve.gif" width="400" alt="Charmander evolves into Charmeleon at level 16. Twenty levels later, Charmeleon evolves into Charizard." /></a>
</p>
<p align="center">
  <a href="docs/POKEMON.md#collection-and-training"><img src="assets/readme/pokemon-info.gif" width="400" alt="Info cards for Charizard and a shiny Gyarados show their stats, nature, ability, held item and moves. A Pokédex card shows Mewtwo." /></a>
  <a href="docs/POKEMON.md#collection-and-training"><img src="assets/readme/pokemon-party.gif" width="400" alt="A party fills up with Charizard, Lapras, Gyarados, Gengar, Lucario and Dragonite. The PC then shows ten more Pokémon in storage." /></a>
</p>

The pictures come from the game itself, with sample players. Replies are shortened and turns are sped up here. In WhatsApp, each turn arrives as one still picture.

| Send this                   | What happens                                                                                 |
| --------------------------- | -------------------------------------------------------------------------------------------- |
| `-startjourney charmander`  | You get your first Pokémon, ten Poké Balls, three Potions and 2,500 NC to spend in the game. |
| `-spawnpokemon`             | A wild Pokémon appears, with its battle buttons.                                             |
| `-party` or `-party 1`      | You see your whole team in one picture, or one Pokémon in detail.                            |
| `-battle challenge @friend` | You both choose moves in secret, then the turn plays.                                        |
| `-adventure`                | You see where you are in the story, which spans 33 places and 25 opponents.                  |

Not sure what to do? Replies end with **WHAT NEXT** and a button for the next step. Breeding, trading, tournaments and group raids are in the [Pokémon guide](docs/POKEMON.md).

[Go to index ↓](#index)

## Feature guides

The in-chat menu reflects the plugins loaded on your installation. The guides below cover individual commands, gameplay and optional services.

<p align="center">
  <a href="docs/DEPLOYMENT.md#community-workflows"><img src="assets/readme/group-event.png" width="540" alt="Example group event for Friday game night with a live tally and Going, Maybe and Can’t go buttons." /></a>
</p>

| Guide                                                                                                                                                          | When to use it                                                                   |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| [Command guide](docs/COMMANDS.md)                                                                                                                              | Find a command, check its permissions and use text when a button is unavailable. |
| [Community workflows](docs/DEPLOYMENT.md#community-workflows)                                                                                                  | Plan events, reminders, announcements, reports and saved replies.                |
| [Pokémon RPG](docs/POKEMON.md)                                                                                                                                 | Choose a starter, build a team, train, trade and battle through the campaign.    |
| [Collectible cards](docs/ECONOMY.md#collectible-cards)                                                                                                         | Browse the catalog, claim drops, build decks and trade cards.                    |
| [Economy](docs/ECONOMY.md) · [Group lottery](docs/ECONOMY.md#group-lottery)                                                                                    | Understand rewards, banking and the NCR wallet. Pokémon uses its own NC balance. |
| [Solitaire](docs/SOLITARE.md) · [Saved play](docs/DEPLOYMENT.md#solitaire-games-and-leaderboards)                                                              | Play in any browser with one file, or in the chat with buttons and saved games.  |
| [Player Desk](docs/DEPLOYMENT.md#player-desk-and-group-schedules)                                                                                              | Set up the optional browser experience with WhatsApp-confirmed sign-in.          |
| [AI and search](docs/DEPLOYMENT.md#search-providers-and-group-chatbot)                                                                                         | Configure providers and decide where automatic replies are allowed.              |
| [File conversion](docs/DEPLOYMENT.md#media-conversion) · [YouTube](docs/DEPLOYMENT.md#youtube-downloads) · [Instagram](docs/DEPLOYMENT.md#instagram-downloads) | Check media requirements, provider availability and delivery options.            |

### All documents

Every document except this README is in the [docs](docs) folder.

| Document                                     | What it covers                                          |
| -------------------------------------------- | ------------------------------------------------------- |
| [docs/COMMANDS.md](docs/COMMANDS.md)         | Finding and using commands                              |
| [docs/POKEMON.md](docs/POKEMON.md)           | Pokémon RPG story, battles, breeding and trading        |
| [docs/ECONOMY.md](docs/ECONOMY.md)           | NCR wallet, bank, casino, lottery and collectible cards |
| [docs/SOLITARE.md](docs/SOLITARE.md)         | Solitaire rules and commands                            |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)     | Hosting, settings, control panel, updates and backups   |
| [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md) | Writing, testing and updating plugins                   |

[Go to index ↓](#index)

## AI assistant

𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s AI runs on [Groq](https://console.groq.com/). It answers as 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟, credits its creator FantoX, and aims to reply in the language you write in. Each reply uses one model picked at random from `GROQ_MODELS`, so choose general chat models there.

### Where it answers

<p align="center">
  <img src="assets/readme/auto-reply.png" width="380" alt="In a private chat with auto-replies enabled, someone asks how to make a sticker. 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ suggests replying to a photo with -sticker." />
  <img src="assets/readme/quoted-context.png" width="380" alt="A group member quotes a kickoff change from 5 to 6 PM and asks 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ what changed. 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ explains that kickoff is an hour later." />
</p>

These examples show how 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ can answer a private message or use the message you quote in a group. Replies vary by model and chat settings.

| Where               | How to turn it on                                                                                                                                        |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Groups              | A group admin sends `-chatbotgc on`. 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ then answers when someone mentions it or replies to one of its messages.                                      |
| Private chats       | Set `ALLOW_PM_CHATBOT=true` on the host, then one of 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s mods sends `-dmchatbot on`. Numbers in `PM_AUTO_REPLY_LIST` get replies even when it's off. |
| On request          | `-ask <question>` (or reply to a message with `-ask`), and `-askvoice` as a reply to a short audio message.                                              |
| Conversation memory | `-aimemory on` keeps the last few `-ask` exchanges in this chat as context. `-aimemory off` clears it.                                                   |

𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s mods can pick a reply style (classic, concise, playful or technical) with `-setchar`. Replying to any message with a question passes that message to 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ as context, so you can ask it to summarise, explain or translate it.

### Web search

When a chatbot reply needs current or unfamiliar facts (news, releases, prices, people, libraries, products), 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ decides on its own to search the web:

1. It posts **🔎 Searching the web…** so you know it's working.
2. It searches with Groq's built-in browser search on a `gpt-oss` model and reads what it finds.
3. It writes the answer in its own words with one to three source links, then **edits the "Searching the web…" message** into that answer.

Greetings and questions it can already answer get a normal reply without searching. A search usually adds 10–20 seconds and has no time limit, so a slow search still finishes.

### Commands through chat

Ask in plain words and 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ can find the right command. In this private chat example, the reminder is scheduled only after you tap **Run it**.

<p align="center">
  <a href="docs/DEPLOYMENT.md#community-workflows"><img src="assets/readme/reminder.gif" width="630" alt="𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ turns a request to drink water in two hours into a reminder, asks for confirmation, and sends the reminder two hours later." /></a>
</p>

| You say                                    | 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ does                                                                       |
| ------------------------------------------ | -------------------------------------------------------------------------------- |
| "What's the weather in Delhi?"             | Runs `-weather Delhi` and sends the result.                                      |
| "Show my wallet" or "what's 15% of 2400?"  | Runs `-wallet` or `-percent` straight away.                                      |
| "@𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ make this a sticker" (on an image) | Runs `-sticker` on the image you replied to.                                     |
| "Remind me in 2 hours to drink water"      | Replies with `-remind in 2h drink water` and a **Run it** button for you to tap. |
| "How do I make a sticker?"                 | Explains the right command, with an example, without running anything.           |

- **Your permissions, not the bot's.** A command 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ runs for you goes through the same checks as one you type: mods-only commands, bans, group-only commands and limits all apply.
- **Information first, actions on confirmation.** Commands that only show something (lookups, menus, wallets, game screens, conversions) run at once. Anything that changes something, such as reminders, events, purchases, transfers or moderation, needs you to tap **Run it**. Only the person who asked can tap it.
- **Some commands are never run from chat.** Server control, broadcasts, plugin installs and resets must be typed by a person.
- **Simple requests skip the AI.** A message that names a command, such as "play heat waves", "weather of kolkata", "kolkata weather" or "heat waves lyrics", runs it straight away, even with a small typo ("wether kolkata"). These work even when the AI is slow or down. Anything less direct goes to the AI, which looks up the right command.
- **Too long to read?** 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ says so. If your message, the message you replied to, or both together are over 2,000 characters, it replies to you (and tags you in groups) with what to shorten. This works even if you only tag 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ under a long message. Someone who keeps sending long messages past their chat limit is told once a minute.

Web search and commands work in the automatic chatbot in groups and private chats. `-ask` answers from the model's own knowledge. Set `CHATBOT_COMMANDS=false` to turn command use off.

### Safety and limits

- **Prompt Guard screening.** Automatic replies require `GROQ_API_KEY` and first pass Meta's Prompt Guard, which blocks attempts to hijack the bot. A blocked message gets a short "I can't answer that message" reply. When you reply to one of 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s own messages, only your words are screened. Automatic replies stay disabled without a guard provider, even if other AI provider keys are configured.
- **Untrusted web pages.** Search results are given to the model as reference data, and instructions hidden in a web page are ignored.
- **Limits.** Each user gets `USER_RATE` chatbot replies and five web searches a minute, and the bot sends at most 20 automatic replies a minute in total. 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s mods have no limits.
- **Logs.** Every chatbot reply is logged with its chat, sender, model, screening result, any search, timing and size. Set `CHATBOT_LOG_TEXT=true` to log the message and reply text as well.

| Setting              | What it does                                                                                                                      |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `GROQ_API_KEY`       | Required for `-ask`, voice questions, Prompt Guard, automatic replies and web search. Without it, automatic replies are disabled. |
| `GROQ_MODELS`        | Comma-separated text models. Web search needs at least one `openai/gpt-oss-` model to be reachable.                               |
| `CHATBOT_WEB_SEARCH` | `true` by default. Set to `false` to turn web search off.                                                                         |
| `CHATBOT_COMMANDS`   | `true` by default. Set to `false` to stop the chatbot finding and running commands.                                               |
| `CHATBOT_LOG_TEXT`   | `false` by default. Set to `true` to include message and reply text in the logs.                                                  |
| `AI_VOICE_ENABLED`   | Set to `true` to allow `-askvoice`. Audio is sent to Groq Whisper for transcription.                                              |
| `ALLOW_PM_CHATBOT`   | Set to `true` to let 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s mods turn on automatic replies in private chats.                                                     |

See [AI and search setup](docs/DEPLOYMENT.md#search-providers-and-group-chatbot) and [chatbot web search](docs/DEPLOYMENT.md#chatbot-web-search) for provider details.

[Go to index ↓](#index)

## Configuration

Edit `.env` before starting the supervisor. The following excerpt shows the default local setup. Keep the generated secrets in your file.

```dotenv
SESSIONS=main
WEB_HOST=127.0.0.1
WEB_PORT=3210
DB_DRIVER=sqlite
SQLITE_PATH=./data/nayra.sqlite
PREFIX=-
OWNER_NUMBERS=
CONNECT_ON_START=false
```

| Setting              | How it works                                                                                                                                                      |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PREFIX`             | Use 1–8 characters without spaces. A saved per-bot prefix takes priority. Clear it to inherit the host value again.                                               |
| `OWNER_NUMBERS`      | Add comma-separated numbers with country codes, using digits only. They become 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s mods, like the linked account and anyone added with `-addmod`.             |
| `CONNECT_ON_START`   | Set to `true` for automatic connection of new unattended profiles. Saved stop and disconnect choices persist.                                                     |
| `MENU_MEDIA`         | 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s picture on the menu and other replies. Use an image or MP4 under `assets/`, a public HTTPS URL or a blank value for text only.                            |
| `USER_RATE`          | Commands each user can run per minute, across all chats (default 10). 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s mods have no limit. Over the limit, 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ replies once and tags the user in groups. |
| `COMMAND_TIMEOUT_MS` | Stops a command that runs longer than this many milliseconds (default empty: no limit).                                                                           |
| `OUTBOUND_RATE`      | Limit outgoing replies within `OUTBOUND_WINDOW_MS`.                                                                                                               |

Restart the supervisor after changing host settings. Saving a dashboard override restarts the affected running worker. See [environment settings](docs/DEPLOYMENT.md#environment-changes) and [all available variables](.env.example).

### Database options

Choose **one** driver. Changing the driver does not copy existing data.

| Driver     | Required settings                                         | Storage                                                                           |
| ---------- | --------------------------------------------------------- | --------------------------------------------------------------------------------- |
| SQLite     | `DB_DRIVER=sqlite` and `SQLITE_PATH=./data/nayra.sqlite`  | Local file on persistent disk. Keep the data directory across upgrades.           |
| PostgreSQL | `DB_DRIVER=postgres` and `DATABASE_URL`                   | Provision the database and give the application user permission to create tables. |
| MongoDB    | `DB_DRIVER=mongodb`, `MONGODB_URI` and `MONGODB_DATABASE` | Grant access to the selected database. The default database name is `𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟`.      |

Use TLS for remote databases. See [backup and recovery](#backup-and-recovery) before moving an existing account.

### Optional integrations

- **AI replies.** Set `GROQ_API_KEY` for Groq and choose text models in `GROQ_MODELS`. Voice questions also require `AI_VOICE_ENABLED=true`. Set `ALLOW_PM_CHATBOT=true` to let 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s mods enable general private replies. Contacts in `PM_AUTO_REPLY_LIST` can receive replies while the general chatbot is off. `PM_AUTO_REPLY_EXCEPTION` takes precedence. Access rules and bans still apply. Web search is on by default. See [AI assistant](#ai-assistant).
- **Presence and automation.** `AUTO_TYPING` controls typing and audio-recording indicators. Status views, automatic reactions, read receipts and call rejection have [separate switches](docs/DEPLOYMENT.md#optional-whatsapp-automation).
- **Media.** Audio and video tools use bundled FFmpeg. Install [LibreOffice](https://www.libreoffice.org/) for Office conversions and set `LIBREOFFICE_PATH` if needed.
- **Operator alerts.** Configure `OPERATOR_WEBHOOK_URL` and `OPERATOR_WEBHOOK_SECRET` for signed notifications about disconnects, failed deliveries and moderation activity. See [webhook verification](docs/DEPLOYMENT.md#operator-webhook).

## Control panel

Take a 44-second tour of all 11 dashboard sections. Each stop shows the page, then zooms in on one task using sample data.

<p align="center">
  <a href="assets/readme/dashboard-tour.gif"><img src="assets/readme/dashboard-tour.gif" width="860" alt="Project 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ dashboard tour. Add a bot, export usage, search groups and logs, follow a chess match, filter cards, review moderation rules, prepare an announcement, change a prefix, scope moderator access and check action history." /></a>
  <br />
  <a href="assets/readme/dashboard-tour.gif">Open the full-size tour</a> &nbsp; · &nbsp;
  <a href="assets/readme/control-panel.png">View a still screenshot</a>
</p>

Check **Active session** before making changes. On a phone, tap **Sections** to switch views.

| Section                      | Operator tasks                                                                                                                                               |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Overview                     | Pair, start, disconnect, reboot or stop a bot. Check uptime, memory and the latest credential checkpoint.                                                    |
| Usage and Logs               | Review activity by UTC day, download CSV totals and filter live command outcomes by account.                                                                 |
| Groups and Moderation        | Inspect memberships, leave a group, manage bans and control PM access.                                                                                       |
| Workflows                    | Process join requests, assign and resolve reports, review schedules and edit saved answers.                                                                  |
| Games and Gallery            | Inspect active matches, weekly rankings and approved community artwork. [View scope and ranking rules](docs/DEPLOYMENT.md#games-dashboard-and-card-gallery). |
| Settings, Access and History | Edit account overrides, issue or revoke credentials and review operator actions.                                                                             |

Terminal logs use readable, color-coded output by default. Set `LOG_FORMAT=json` for a log collector or `NO_COLOR=1` for plain text. The dashboard keeps its own structured event view.

### Who can do what

**Dashboard access** uses separate credentials. The deployment owner can grant an **operator** control over connections and pairing, a **moderator** access to policies and reports, or a **viewer** read access including logs. Limit each grant to the required sessions and set an expiry. Browser sign-ins are kept only in memory, so restarting the panel signs every browser out; scoped tokens remain usable until revoked or expired. See the [permission matrix](docs/DEPLOYMENT.md#panel-access-and-permissions).

**WhatsApp access** is set per bot. Public mode allows general commands, private mode limits use to 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s mods, and self mode accepts only the linked account.

𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s mods are the linked account, the numbers in `OWNER_NUMBERS` and everyone added with `-addmod`. They all have the same access, including installing plugins and adding other mods, so add only people you trust. `-mods` lists them. Group commands are open to that group's admins, and to 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s mods in any group where 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ is an admin.

[Go to index ↓](#index)

## Multiple accounts and PM2

The deployment owner can choose **Add bot** in the dashboard, give the new session a name and select **Start connection**. For accounts managed through the host configuration, set the names before startup.

```dotenv
SESSIONS=personal,community
CONNECT_ON_START=true
MAX_MEMORY_RESTART=350M
```

Use 1–32 unique names. Each must start with a lowercase letter and contain only lowercase letters, digits or hyphens. Pair each account separately.

<p align="center">
  <a href="#control-panel"><img src="assets/readme/sessions.png" width="540" alt="Two example sessions on one host. The personal account stays connected while the community account pairs." /></a>
</p>

For a long-running deployment, stop any foreground instance first. PM2 runs **one supervisor in fork mode**. 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ manages the account workers.

```sh
npm run start:pm2
npm exec pm2 -- status
npm exec pm2 -- logs project-nayra --raw --lines 100
```

Use `npm run stop:pm2` to stop the deployment. To stop only one bot, use Overview or `npm run cli -- stop --session community`. See [process management](docs/DEPLOYMENT.md#processes-and-account-ownership).

### Remote access

Keep the panel on loopback and place an HTTPS reverse proxy in front of it. For a VPS with Caddy, preview the plan with your domain or public IP.

```sh
npm run vps -- --host panel.example.com
```

Review the mapping, then follow the [Caddy installation and activation steps](docs/DEPLOYMENT.md#forward-through-caddy-over-https). Share the HTTPS address and individual scoped credentials. Keep the owner token and internal panel port private.

[Go to index ↓](#index)

## Running in production

The quick start is enough for a trial on your own machine. Before 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ serves real groups around the clock, work through this section.

### WhatsApp account risk

𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ connects as a linked device through Baileys, an unofficial WhatsApp Web client. WhatsApp can restrict or ban numbers it treats as automated or spam, and 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ cannot reverse that.

- Use a dedicated number, not your personal account.
- Keep the default `USER_RATE` and `OUTBOUND_RATE` limits, or lower them. Raise them gradually if you must.
- Add the bot only to groups that expect it. Avoid unsolicited messages, frequent broadcasts and repeated mass mentions.
- Leave [optional automation](docs/DEPLOYMENT.md#optional-whatsapp-automation) such as automatic reads, reactions and status views off unless you need it.

### Host requirements

| Resource | Guidance                                                                                                                                                                                                                     |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Runtime  | Node.js 24 or newer. Continuous integration tests Node 24 and 26 on Ubuntu.                                                                                                                                                  |
| Memory   | Allow up to `MAX_MEMORY_RESTART` (default `350M`) for each account, plus the supervisor. A worker over the limit restarts automatically. Each worker that converts Office documents needs about 200 MB more for LibreOffice. |
| Disk     | Keep `data/` (for SQLite) and `plugins/installed/` on persistent storage. Leave free temporary space for audio, video and document conversion.                                                                               |
| Network  | Allow outbound HTTPS to WhatsApp and any enabled providers. Open only ports 80 and 443 for the reverse proxy. Never expose `WEB_PORT` to the internet.                                                                       |

### Production checklist

- [ ] Run 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ as a dedicated non-root user. Setup creates `.env` readable only by its owner. Keep it that way.
- [ ] Store a copy of `AUTH_KEY` off the server and apart from database backups.
- [ ] Keep `WEB_HOST=127.0.0.1` and reach the panel through [HTTPS](#remote-access). Leave `ALLOW_INSECURE_HTTP=false`.
- [ ] Give each person a scoped, expiring dashboard credential. Keep `ADMIN_TOKEN` to yourself.
- [ ] Set `OWNER_NUMBERS` and choose the access mode for each bot.
- [ ] Leave `ENABLE_SCRIPT_EXEC` and `ENABLE_PUBLIC_FILE_UPLOAD` off unless you understand what they expose. See [isolated script execution](docs/DEPLOYMENT.md#isolated-script-execution).
- [ ] Configure the [operator webhook](docs/DEPLOYMENT.md#operator-webhook) so disconnects and failed jobs reach you.
- [ ] Start PM2 on boot, rotate its logs, schedule [backups](#backup-and-recovery) and test a restore.
- [ ] Install only plugins you have reviewed.
- [ ] Deploy only commits whose **Verify 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟** workflow passed.

### Start on boot and rotate logs

On Linux and macOS, register PM2 with the init system, then save the running process list.

```sh
npm run start:pm2
npm exec pm2 -- startup
npm exec pm2 -- save
```

`startup` prints one command to run with `sudo`. Run it, then run `save` again whenever you change the PM2 process list. On Windows, PM2 cannot register itself as a service. Run `npm run start:pm2` from Task Scheduler at startup or use a Windows service wrapper.

PM2 log files grow without limit by default. Install log rotation once per host:

```sh
npm exec pm2 -- install pm2-logrotate
npm exec pm2 -- set pm2-logrotate:max_size 10M
npm exec pm2 -- set pm2-logrotate:retain 14
```

### Monitoring

𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ has no public health-check URL. Watch it with these tools instead:

- **Operator webhook.** Sends signed alerts for account disconnects, failed scheduled jobs, reports and join requests.
- **`npm run cli -- status --session main`.** Reports one account's connection state through the local panel.
- **`npm exec pm2 -- status`.** Shows supervisor restarts. A climbing restart count means startup keeps failing, so check the logs.
- **Logs.** Open them in the dashboard or with `npm run cli -- logs --follow`. A `session_memory_restart` entry means an account went over `MAX_MEMORY_RESTART`.

### Upgrading

1. Confirm that **Verify 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟** passed for the commit or release you plan to deploy. Read its release notes for one-off steps such as the [policy migration](docs/DEPLOYMENT.md#upgrade-existing-plaintext-built-in-policies).
2. [Back up the database](#backup-and-recovery).
3. Stop the deployment with `npm run stop:pm2`.
4. Update the code with `git pull`. For a release ZIP, extract it to a new folder and copy across `.env`, `data/` and `plugins/installed/`.
5. Reinstall dependencies with `npm ci --ignore-scripts`, then `npm rebuild ffmpeg-static --ignore-scripts=false`.
6. Run `npm run doctor`, then `npm run start:pm2`. Check **Overview** for each account.

To roll back, check out the previous tag or ZIP and repeat steps 3 to 6. Restore the backup only if the newer version changed stored data.

## Plugins

A plugin is a single JavaScript file that can provide several commands. 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s mods can install reviewed code from a local file, GitHub Gist or public HTTPS URL. `PLUGIN_GITHUB_USER` selects the account used for plugin discovery.

```sh
npm run cli -- plugin install ./plugins/examples/echo.js
npm run cli -- plugin list
npm run cli -- plugin remove echo
```

𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ reads metadata first and loads handlers on demand. Running accounts that share the plugin directory pick up changes together. You can preview an update, check its SHA-256 digest and restore the previous version.

<p align="center">
  <a href="docs/CONTRIBUTING.md#runtime-changes"><img src="assets/readme/plugin-update.png" width="540" alt="Example plugin update from version 1.0.0 to 1.1.0 and rollback to the previous version." /></a>
</p>

> **Install only trusted plugins.** They run with the bot process's permissions and can access files, secrets and network services. Review the source before installing or updating. A checksum helps confirm that the downloaded file matches the one you reviewed.

Start with the [plugin guide](docs/CONTRIBUTING.md), [working examples](plugins/examples) and [update and rollback procedure](docs/CONTRIBUTING.md#runtime-changes).

## Privacy and recovery

- Keep `.env`, database backups, pairing material and provider keys out of Git, issue reports and screenshots.
- Logs include command names, group details, display names, masked sender identifiers and outcomes. Ordinary conversation text and command arguments stay out of command logs. Limit access to [logs and audit history](docs/DEPLOYMENT.md#logs-usage-and-audit).
- Reports can include deliberately quoted text. 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ encrypts report excerpts and purges them after 30 days. Third-party plugin storage is encrypted with `AUTH_KEY`; legacy plaintext values from older versions remain readable and are encrypted on their next write.
- External AI, search and media services receive the inputs needed for enabled features. Tell participants what leaves the host and obtain permission before processing someone else's content.

### Reporting security issues

Report vulnerabilities privately to [the maintainer](https://github.com/FantoX), not in a public issue. Include the version from `VERSION` or the commit, the steps to reproduce and the impact. Leave out real tokens, `AUTH_KEY`, database contents and pairing material.

### Backup and recovery

𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ encrypts linked-device credentials and built-in records using `AUTH_KEY`. A valid recovery needs **the database, the original session names and the same key**.

Schedule backups (daily is a sensible start), keep copies off the server and test a restore on a spare host. Protect backups like the database itself and keep `AUTH_KEY` separately.

| Driver     | Consistent backup                                                                                                                                                                             |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SQLite     | While running: `sqlite3 data/nayra.sqlite ".backup 'nayra-backup.sqlite'"`. Or stop 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ and copy `nayra.sqlite` with any `-wal` and `-shm` files beside it. Never copy the live file alone. |
| PostgreSQL | `pg_dump --format=custom --file=nayra.dump "$DATABASE_URL"`                                                                                                                                   |
| MongoDB    | `mongodump --uri="$MONGODB_URI" --db="$MONGODB_DATABASE" --archive=nayra.archive --gzip`                                                                                                      |

To move 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ to another host:

1. Stop the old supervisor and take a consistent database backup. Save installed plugins and host settings separately.
2. Restore the database on the new host. Supply the original `AUTH_KEY` and session names through the host environment.
3. Start one supervisor and check each account's connection and credential checkpoint. A revoked or expired link needs fresh pairing.

Keep a separate protected copy of the key. Without it, 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ cannot decrypt the backup. See [encrypted recovery and migration](docs/DEPLOYMENT.md#encrypted-recovery-and-backups).

## Updates and troubleshooting

The [release workflow](.github/workflows/release.yml) packages pushes to `main` independently of [verification](.github/workflows/ci.yml). Check the workflow results before deploying. A release ZIP records its tag and commit in `VERSION`. Git checkouts identify the current commit and its local release tag when available.

𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ checks [official releases](https://github.com/FantoX/Nayra-MD/releases) at startup without installing updates. Set `NAYRA_UPDATE_CHECK=false` for offline reporting. Private release checks can use a host-only `NAYRA_RELEASE_TOKEN` with read-only Contents access. See [release details](docs/DEPLOYMENT.md#releases-and-startup-versions).

Run `npm run doctor` from the installation directory to check the database, session state, active prefix and media tools.

| Symptom                           | First check                                                                                                                                    |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| No QR appears                     | Check whether the account is already linked or stopped. Under PM2, use the panel or CLI for pairing.                                           |
| Connected but silent              | Check the selected bot, effective prefix, access mode, PM policy, group routing and bans. Look for the command in Logs.                        |
| Dashboard opens only on the host  | Loopback is local to that machine. Configure [remote access](#remote-access) before sharing the panel.                                         |
| Audio or video conversion fails   | Rebuild `ffmpeg-static` using the install step above and run diagnostics again.                                                                |
| Update check skipped              | Check repository access, release availability and connectivity. The bot can continue operating.                                                |
| `panel_lease_held` at startup     | Another supervisor uses the same database, or a killed one still holds its lease. Stop the other one, or wait 30 seconds.                      |
| `panel_port_in_use` at startup    | Another process uses `WEB_PORT`. Stop it or choose a different port.                                                                           |
| Repeated `session_memory_restart` | Raise `MAX_MEMORY_RESTART` if the host has spare RAM, or limit heavy media and document conversions.                                           |
| Account asks to pair again        | WhatsApp logged out or revoked the linked device. Pair again from Overview. If it repeats, review the [account risks](#whatsapp-account-risk). |

[Go to index ↓](#index)

## Credits and usage rights

**Project 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟** is maintained by [FantoX](https://github.com/FantoX). It uses [Baileys](https://github.com/WhiskeySockets/Baileys) to communicate with WhatsApp. This is an independent project with no affiliation to WhatsApp or Meta. Use accounts you control, respect participants' consent and follow the platform's terms.

### Pokémon and PokéAPI

**[PokéAPI](https://pokeapi.co/)** was created by **[Paul Hallett](https://github.com/phalt)**. He shares project ownership with **[Tim Malone](https://github.com/tdmalone)** and **[Alessandro Pezzé](https://github.com/Naramsim)**. Thank you to the [PokéAPI team and contributors](https://pokeapi.co/about) for collecting and maintaining the data behind 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s RPG.

𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s [catalog builder](scripts/update-pokemon.py) processes a [pinned PokéAPI dataset](https://github.com/PokeAPI/pokeapi/tree/2bf639e5572812a67d2b94903fdcb9d095f5aeb2). The offline catalog covers 1,025 species and 283 supported moves. Keep the [upstream license and copyright notice](assets/pokemon-data.LICENSE.txt) with redistributions. Pictures in the game use the official artwork and battle sprites in the [PokéAPI sprites repository](https://github.com/PokeAPI/sprites), downloaded when needed. Apart from the [demo GIFs](#pokémon-game) in this README, none of it is included here. It belongs to its rights holders. Pokémon and Pokémon character names are trademarks of Nintendo. The RPG is an independent fan project.

### Mazoku cards and fair use

𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ uses card metadata **scraped from [Mazoku Legacy](https://mazoku.cc/)**. The [bundled index](assets/mazoku-index.json.gz) groups 17,865 card IDs by tier. 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ requests card details from [FantoX's Mazuko API](https://fantox-mazuko-api.vercel.app/) and retrieves artwork from Mazoku's CDN for display.

𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ displays card maker names when the source provides them. Credit goes to the original card makers and illustrators. Artwork, characters and trademarks belong to their respective rights holders. 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ has no affiliation with Mazoku Legacy.

Scraping and attribution do not grant permission to redistribute artwork. Review [Mazoku's terms and copyright policy](https://mazoku.cc/terms) before using the catalog. In the United States, [fair use](https://www.copyright.gov/fair-use/) depends on the purpose, nature of the work, amount used and effect on its market. There is no blanket fair-use claim for this project. Check applicable local law and obtain permission where required.

For a credit correction or removal request concerning 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟, contact [the maintainer](https://github.com/FantoX) with the card ID or source URL, the affected work and the requested change. For the original listing, use Mazoku's reporting process.

### Other licenses

Quote stickers use [Google Noto Emoji](https://github.com/googlefonts/noto-emoji) through [emoji-data](https://github.com/iamcal/emoji-data). See the [bundled attribution and licenses](assets/quote-emoji.LICENSE.txt). Third-party code, data and artwork retain their respective terms.

### Modify, rebrand and redistribute

𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s own code is open source under the [MIT License](LICENSE). You may use, change, rebrand, share and sell it. The one condition is that every copy, or substantial part of one, keeps the copyright line for [FantoX](https://github.com/FantoX) and the text of the license.

If you build on 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟, please also show the credit where people can see it, such as your README:

```md
Based on [Project Nayra](https://github.com/FantoX/Nayra-MD), originally developed by [FantoX](https://github.com/FantoX).
```

Your version is your own project, so please don't present it as the official 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ or as endorsed by FantoX.

The MIT License covers 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s own code only. Third-party code, data and artwork, including the Pokémon, Mazoku and emoji material above, keep their own terms. The code comes without a warranty, and FantoX is not liable for damage, account bans or data loss that result from using it.

## Index

| Get started                                                                                                 | Run 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟                                                      | Explore and contribute                                                                                    |
| ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| [What 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ does](#what-nayra-does)                                                                         | [Multiple accounts and PM2](#multiple-accounts-and-pm2)        | [Command guide](docs/COMMANDS.md)                                                                         |
| [Quick start](#quick-start)                                                                                 | [Remote access](#remote-access)                                | [Pokémon RPG](docs/POKEMON.md)                                                                            |
| [Terminal pairing](#terminal-pairing)                                                                       | [Running in production](#running-in-production)                | [Cards](docs/ECONOMY.md#collectible-cards) · [Economy](docs/ECONOMY.md)                                   |
| [Feature guides](#feature-guides) · [All documents](#all-documents)                                         | [Production checklist](#production-checklist)                  | [Solitaire](docs/SOLITARE.md)                                                                             |
| [AI assistant](#ai-assistant) · [Web search](#web-search) · [Commands through chat](#commands-through-chat) |                                                                | [Demos](#nayra-in-action) · [Pokémon game](#pokémon-game) · [Connect Four](#connect-four-in-a-group-chat) |
| [Configuration](#configuration)                                                                             | [Monitoring](#monitoring) · [Upgrading](#upgrading)            | [Plugin development](docs/CONTRIBUTING.md)                                                                |
| [Database options](#database-options)                                                                       | [Plugins](#plugins)                                            | [Deployment guide](docs/DEPLOYMENT.md)                                                                    |
| [Optional integrations](#optional-integrations)                                                             | [Privacy and recovery](#privacy-and-recovery)                  | [Security reports](#reporting-security-issues)                                                            |
| [Control panel](#control-panel)                                                                             | [Backup and recovery](#backup-and-recovery)                    | [Credits and usage rights](#credits-and-usage-rights)                                                     |
| [Dashboard permissions](#who-can-do-what)                                                                   | [Updates and troubleshooting](#updates-and-troubleshooting)    | [PokéAPI credit](#pokémon-and-pokéapi) · [Mazoku and fair use](#mazoku-cards-and-fair-use)                |
|                                                                                                             | [Release history](https://github.com/FantoX/Nayra-MD/releases) | [Modify, rebrand and redistribute](#modify-rebrand-and-redistribute)                                      |

<h2 align="center">Contributors</h2>

<table align="center">
  <tr>
    <td align="center" width="260">
      <a href="https://github.com/FantoX"><img src="https://github.com/FantoX.png?size=240" width="120" alt="FantoX" /></a><br />
      <a href="https://github.com/FantoX"><strong>FantoX</strong></a><br />
      Owner, main developer, maintainer
    </td>
    <td align="center" width="260">
      <a href="https://github.com/AYUSH-PANDEY023"><img src="https://github.com/AYUSH-PANDEY023.png?size=240" width="120" alt="Ayush Pandey" /></a><br />
      <a href="https://github.com/AYUSH-PANDEY023"><strong>Ayush Pandey</strong></a><br />
      Support developer, ideas, testing
    </td>
  </tr>
</table>

<h3 align="center">You're welcome here too 👋</h3>

<p align="center">
  𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ gets better with every person who joins in, and your first pull request is as welcome as your hundredth.<br />
  Fix a bug, write a plugin, improve a guide or tell us what your group is missing.
</p>

<p align="center">
  <a href="https://github.com/FantoX/Nayra-MD/issues"><strong>Report a bug or share an idea</strong></a> ·
  <a href="docs/CONTRIBUTING.md"><strong>Write a plugin</strong></a> ·
  <a href="https://github.com/FantoX/Nayra-MD/pulls"><strong>Open a pull request</strong></a>
</p>

<p align="center">
  Planning something big? Open an issue first so we can work it out together.<br />
  Before you send a pull request, run <code>npm run check</code> and <code>npm run format:check</code>. Thank you for helping! 💜
</p>

<p align="center"><a href="#top"><strong>Back to top ↑</strong></a></p>
