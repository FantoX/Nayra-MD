import { modsOnly } from "../plugins/manifest.js";
import { commandAvailable } from "../plugins/requirements.js";
import { DEFAULT_BOT_NAME, botNameOf } from "./bot-name.js";

// What Nayra's chatbot may do with the bot's own commands.
//
// The chatbot can look commands up (find_commands) and run them for the user
// (run_command). A run goes through the normal dispatcher as if the user had
// typed it, so permissions, bans and limits are unchanged. Commands that only
// show information run straight away; anything that changes something is sent
// back as a "Run it" button the same user must tap. A few commands can never
// be run from chat.

const words = (text) => text.trim().split(/\s+/);

// Safe with any arguments: they only produce output (text, media, lookups).
const SAFE = new Set(
  words(`
    anime manga animechar topanime dbz narutochar animequote waifu neko husbando
    kitsune kakashi megumin shinobu
    menu ping alive support script pluginlist
    logo neon fire ice gold hotwheels
    weather define wiki lyrics github short
    convert currency base
    encode decode case style reverse count hash json
    calc time age days percent random pick flip roll password uuid say tts
    saybengali sayhindi sayjapanese saykorean saychinese sayindo
    truth dare fact couplepp
    kid simp thuglife triggered memebanner tweet
    bite blush bonk bully cringe cry cuddle dance facepalm feed glomp handhold
    happy highfive hug kiss kill laugh lick nom pat peck poke punch slap smile
    smug thumbsup tickle wave wink yeet animegif
    google yts ringtone stickers movie stickersearch wallpaper gif play
    translate crypto brainly urbandictionary subreddit technews animenews
    telesticker
    worldcup wcgroup wcteam wcmatch bundesliga
    sticker scrop steal smeme q toimg togif tomp4 circlevideo topng tojpg towebp
    topdf todocx toxlsx topptx pdftoimg resize compress qr tomp3 tovn tofile
    totext csv2json json2csv
    upscale emojimix
    advice joke why friendship ship grouppick
    admins groupinfo groupfeatures mods charlist
  `),
);

// Views: safe unless the first argument is a verb that changes something
// (deck create, quests claim, achievements claim, egg hatch …).
const VIEWS = new Set(
  words(`
    economy wallet bank streak streaktop cooldowns casinostats leaderboard
    casinotop achtop quiztop guildtop transactions loaninfo civilscore shop
    einventory profile exp relationstatus lovestory companion guildinfo
    achievements
    pokemon poketop pmap quests pachievements party pc pokemonstats iv pokedex
    bag pokemart adventure egg
    cards coll deck cardinfo cardcatalog scard scoutlist cardowners scouttop
    auctioninfo market creatorstats myuploads uploadinfo cstore eventshop
    t6shop mazokushop weeklychallenge
    rules faq
  `),
);
const CHANGES =
  /^(create|switch|rename|delete|del|remove|buy|sell|claim|set|add|reset|confirm|start|on|off|join|leave|cancel|accept|decline|give|use|send|transfer|deposit|withdraw|upgrade|hatch|step|release|trade|offer|lock|unlock|bid|end|edit|clear|enable|disable|--setpp|--removebg)$/i;

// Safe subcommands of commands that otherwise change things.
const SAFE_SUBCOMMANDS = {
  remind: ["list"],
  event: ["list"],
  announce: ["list"],
  lottery: ["status", "result", "tickets", "proof"],
  coinflip: ["status"],
  battle: ["status"],
  savedreply: ["list"],
};

// Never run from chat, even with a confirmation tap: server control,
// broadcasts and irreversible resets must be typed by a person.
export const AGENT_BLOCKED = new Set(
  words(`
    exec restart install uninstall pluginrelease setprefix plugins status
    broadcast leave join removebot stopbot startbot addbot switchbot
    unswitchbot getcmd resetpokemon resetprofile resetbio resetusername
    prelease delcard removecard modncr modsc groupcleanup revoke nowa block
    unblock pm mode bangroup unbangroup dmchatbot cmddeny cmdaccept cmdrules
    getlid resetspawns speedtest gethtml tourl revive
  `),
);

export function agentSafe(command, args = "") {
  const first = args.trim().split(/\s+/)[0] ?? "";
  if (SAFE.has(command)) return true;
  if (VIEWS.has(command)) return !first || !CHANGES.test(first);
  return Boolean(
    first && SAFE_SUBCOMMANDS[command]?.includes(first.toLowerCase()),
  );
}

const STOP = new Set(
  words(`
    a an the to of for in on at and or is are be me my i you it this that
    with how what can do does please nayra bot command commands use make get
  `),
);

const SYNONYMS = {
  song: ["play"],
  songs: ["play"],
  music: ["play"],
  sing: ["play"],
  listen: ["play"],
  youtube: ["play", "yts"],
  temperature: ["weather"],
  climate: ["weather"],
  rain: ["weather"],
  meaning: ["define"],
  dictionary: ["define"],
  word: ["define"],
  calculate: ["calc"],
  math: ["calc"],
  search: ["google"],
  wikipedia: ["wiki"],
  film: ["movie"],
  photo: ["sticker", "toimg"],
  picture: ["sticker", "toimg"],
  image: ["sticker", "toimg"],
  money: ["wallet", "bank"],
  balance: ["wallet"],
  coins: ["wallet"],
  reminder: ["remind"],
  language: ["translate"],
  voice: ["tts", "tovn"],
};

// Installed commands matching a request, best first, hiding commands the
// user isn't allowed to use. Gives the model enough to pick and explain one.
export function findCommands(
  registry,
  query,
  { isModerator = false, prefix = "-", available = commandAvailable } = {},
) {
  const terms = String(query ?? "")
    .toLowerCase()
    .split(/[^a-z0-9-]+/)
    .filter((term) => term.length > 1 && !STOP.has(term))
    .slice(0, 12);
  // Everyday words for what commands do: "song" finds play, "temperature"
  // finds weather.
  for (const term of [...terms])
    for (const extra of SYNONYMS[term] ?? [])
      if (!terms.includes(extra)) terms.push(extra);
  if (!terms.length) return [];
  const results = [];
  for (const plugin of registry.list?.() ?? [])
    for (const command of plugin.commands ?? []) {
      if (modsOnly(command) && !isModerator) continue;
      if (!available(command)) continue;
      const names = [command.name, ...(command.aliases ?? [])];
      const description = (command.description ?? "").toLowerCase();
      let score = 0;
      for (const term of terms) {
        if (names.includes(term)) score += 100;
        else if (names.some((name) => name.includes(term))) score += 30;
        if (new RegExp(`\\b${term.replace(/-/g, "\\-")}`).test(description))
          score += 12;
        if (plugin.id.includes(term)) score += 8;
      }
      if (score)
        results.push({
          score,
          command: `${prefix}${command.name}`,
          aliases: (command.aliases ?? []).slice(0, 4),
          description: command.description,
          ...(command.usage
            ? { usage: `${prefix}${command.name} ${command.usage}` }
            : {}),
          plugin: plugin.id,
          ...(command.groupOnly ? { groupsOnly: true } : {}),
          ...(modsOnly(command) ? { access: "mods" } : {}),
          runs: AGENT_BLOCKED.has(command.name)
            ? "user must type it"
            : agentSafe(command.name)
              ? "immediately"
              : "after the user taps Run it",
        });
    }
  return results
    .sort((a, b) => b.score - a.score || a.command.localeCompare(b.command))
    .slice(0, 8)
    .map(({ score: _score, ...result }) => result);
}

// Plain-language requests that name a command, such as "play heat waves",
// "weather of kolkata" or "kolkata weather", run that command directly
// without asking the AI. Only commands that just show something are routed
// this way; everything else, and anything ambiguous, goes to the AI, which
// can look commands up itself.

// Command names that are also everyday words ("time to go", "say what?").
// Messages starting with these are left to the AI.
const CHATTY = new Set(
  words(`
    why time say count random pick flip roll case style reverse hash age days
    percent base short json encode decode convert currency password uuid q kid
    simp thuglife triggered tweet memebanner friendship ship grouppick truth
    dare translate support script fire ice gold neon couplepp
  `),
);
// Reactions need someone to react to: a mention or a reply.
const REACTIONS = new Set(
  words(`
    bite blush bonk bully cringe cry cuddle dance facepalm feed glomp handhold
    happy highfive hug kiss kill laugh lick nom pat peck poke punch slap smile
    smug thumbsup tickle wave wink yeet
  `),
);
// Words that come after a request's command word and before its subject.
const CONNECTORS = {
  play: /^(?:me\s+)?(?:(?:the|a)\s+(?:song|track|music)\s+|(?:song|track|music)\s+)?(?:(?:called|named)\s+)?/i,
  weather: /^(?:like\s+)?(?:(?:of|in|at|for|today\s+in)\s+)?/i,
  define: /^(?:(?:of|for)\s+)?(?:(?:the\s+)?word\s+)?/i,
};
const CONNECTOR = /^(?:(?:of|for|about|on)\s+)?/i;
// After the command word, these mean it is the subject of a sentence ("music
// is life", "weather was nice"), not a request.
const SENTENCE =
  /^(?:is|are|was|were|am|be|been|so|too|very|really|sucks|isn'?t|aren'?t|wasn'?t|not|and|or|but|vs|i|you|we|they|he|she|it'?s|can|could|should|would|will|do|does|did|has|have|had|hai|ki|ka|er)\b/i;
const LEADING =
  /^(?:hey|hi|hello|yo|oi|ok|okay|nayra|bot|please|pls|plz|kindly|just|now|so|bro|can\s+(?:you|u)|could\s+(?:you|u)|would\s+(?:you|u)|will\s+(?:you|u)|i\s+want\s+to|i\s+wanna|i\s+want|let'?s|lets|show\s+me|show|tell\s+me|give\s+me|get\s+me|what'?s|whats|what\s+is|how'?s|hows|how\s+is|the|a|an|my)\b[\s,!.:;-]*/i;
const TRAILING =
  /[\s,]*(?:please|pls|plz|for\s+me|nayra|bot|thanks|thank\s+you|now)?[\s?!.,]*$/i;
// "kolkata weather", "heat waves lyrics", "kolkata ka weather".
const TRAILING_COMMANDS = new Set(
  words(`weather forecast lyrics lyric meaning wallpaper gif ringtone wiki`),
);

function distance(a, b) {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++)
      row[j] = Math.min(
        previous[j] + 1,
        row[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    previous = row;
  }
  return previous[b.length];
}

// The command a plain-language request asks for, as { command, args }, or
// null when the AI should decide. `hasTarget` is true when the message
// mentions or replies to someone other than Nayra.
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function stripBotAddress(text, botName) {
  const name = botNameOf(botName);
  if (name === DEFAULT_BOT_NAME) return text;
  const trimmed = name.trim();
  if (trimmed.length < 2) return text;
  const pattern = escapeRegex(trimmed);
  const leading = new RegExp(`^(?:${pattern})(?=[\\s,!.:;-]|$)`, "i");
  const trailing = new RegExp(`[\\s,]*(?:${pattern})[\\s?!.,]*$`, "i");
  let out = text.replace(leading, "").replace(/^[\s,!.:;-]+/, "");
  if (out !== text) return out;
  return text.replace(trailing, "").trim();
}

export function routeRequest(
  text,
  { registry, available = commandAvailable, hasTarget = false, botName } = {},
) {
  let request = String(text ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (!request || request.length > 300 || /[\r\n]/.test(text)) return null;
  for (let i = 0; i < 8; i++) {
    const stripped = stripBotAddress(request, botName);
    const next = stripped.replace(LEADING, "");
    if (next === request) break;
    request = next;
  }
  request = stripBotAddress(
    request.replace(TRAILING, "").trim(),
    botName,
  ).trim();
  if (!request) return null;
  const known = (word) => {
    const found = registry?.find?.(word);
    const command = found?.command;
    if (!command || command.name === "unknown" || !available(command))
      return null;
    return command.name;
  };
  const [first, ...rest] = request.split(" ");
  // Users sometimes keep the prefix: "@Nayra -play heat waves".
  const word = first.toLowerCase().replace(/^[^a-z0-9]+/, "");
  let command = word && !CHATTY.has(word) ? known(word) : null;
  let args = rest.join(" ");
  if (!command && rest.length) {
    const last = rest.at(-1).toLowerCase();
    if (TRAILING_COMMANDS.has(last)) {
      command = known(last);
      args = [first, ...rest.slice(0, -1)]
        .join(" ")
        .replace(/(?:'s|\s+(?:ka|ki|ke|er|r))$/i, "");
    }
  }
  if (!command && rest.length && word.length >= 5 && /^[a-z]+$/.test(word)) {
    // A typo in the command word, such as "wether kolkata".
    const limit = word.length >= 7 ? 2 : 1;
    let best = null;
    let tie = false;
    for (const name of SAFE) {
      if (CHATTY.has(name) || REACTIONS.has(name) || !known(name)) continue;
      const score = distance(word, name);
      if (score > limit) continue;
      if (!best || score < best.score) {
        best = { score, name };
        tie = false;
      } else if (score === best.score) tie = true;
    }
    if (best && !tie) command = best.name;
  }
  if (!command || CHATTY.has(command)) return null;
  if (REACTIONS.has(command) && !hasTarget) return null;
  if (SENTENCE.test(args)) return null;
  args = args
    .replace(CONNECTORS[command] ?? CONNECTOR, "")
    .trim()
    .slice(0, 200);
  if (!agentSafe(command, args) || AGENT_BLOCKED.has(command)) return null;
  return { command, args };
}
