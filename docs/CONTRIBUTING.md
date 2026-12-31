# Contributing plugins

A 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ plugin is one ES-module JavaScript file. Publish it as a Gist or any public HTTPS URL that returns the file's text. No JSON manifest, archive, repository clone, or plugin subfolder is required.

```js
export default {
  name: "greetings",
  commands: ["hello", "goodbye"],
  description: "Simple greetings",
  async run({ command, text, reply, signal }) {
    signal.throwIfAborted();
    switch (command) {
      case "hello":
        return reply(text ? `Hello, ${text}!` : "Hello!");
      case "goodbye":
        return reply("See you soon!");
    }
  },
};
```

One of 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s mods installs it with `-install <url>` and removes it with `-uninstall greetings`. Use the configured bot prefix if it differs from `.`. A Gist containing several JavaScript files needs a raw file URL, file anchor, or `?file=greetings.js` selector.

## Metadata

- `name`: unique lowercase plugin name, up to 48 characters; letters, numbers and hyphens, beginning with a letter.
- `commands`: up to 128 command names or command objects. A command starts with a letter and contains up to 32 lowercase letters, numbers or hyphens.
- `description`: optional default description for the plugin's commands, up to 200 characters.
- `version`: optional `major.minor.patch` string, default `1.0.0`.
- `moderatorOnly` and `groupOnly`: optional boolean defaults for every command. `moderatorOnly` limits a command to 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s mods. The older `ownerOnly` still works and means the same.
- `run(context)`: the handler. Multiple commands can share a switch or ordinary conditionals.

Command objects can also carry these optional fields. The dispatcher and the menu apply them, so the handler doesn't need to:

- `usage`: the arguments the command needs, for example `"<market number or card name>"`. A call with no arguments gets `Use -buycard <market number or card name>.` instead of running. Add `see: "market"` to point to a related command, and `quoteInput: true` when a replied-to message can stand in for the arguments.
- `requires`: host settings the command needs, for example `["GIPHY_API_KEY"]`. Use `"A|B"` for either one, `"NAME=value"` for an exact value, or `"@groqKey"` for a field of the bot configuration. Until they're set, the command is hidden from the menu, suggestions and the AI assistant, and replies that it isn't set up. Setting names are never shown to users.
- `listed: false`: keeps a variant, such as a shortcut for one language or style, out of the menu listing. It still works, and `-menu <name>` still describes it.
- `formerly`: old names that still work after a rename. The first use each day shows the new name.

Aliases and individual permissions use command objects:

```js
commands: [
  { name: "hello", aliases: ["hi"], description: "Say hello" },
  {
    name: "greeting-settings",
    description: "Configure greetings",
    moderatorOnly: true,
  },
];
```

The handler receives the canonical command name: `hi` reaches `run()` as `command: "hello"`. Metadata must be literal strings, booleans, arrays and objects. Computed metadata and spreads in the default export are rejected so registration never needs to execute the plugin. Put executable logic in `run()` or module helpers. Use Node built-ins or dependencies already installed by the operator; the installer does not run npm or fetch supporting files.

## Handler context

| Value                                                                     | Purpose                                                                                                                                                                      |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `command`, `args`, `text`, `prefix`                                       | Canonical command, argument array, joined arguments, configured prefix                                                                                                       |
| `sender`, `chat`, `isGroup`, `isOwner`, `isModerator`, `isSelf`           | Message identity and access context; phone numbers and linked IDs are resolved without equating their digits. `isOwner` is an older name for `isModerator`                   |
| `reply(text, { mentions })`                                               | Up to two text replies, each at most 4,000 characters, with optional user JIDs to mention, within the account's reply budget                                                 |
| `interactive({ text, buttons, sections, image, video, mentions })`        | Quick replies, readable text choices, HTTPS links, copy buttons, media Buffers and typed alternatives using the same reply budget                                            |
| `media()`                                                                 | Downloads the image, sticker, video, audio or document sent with the command or replied to. Returns `{ kind, data, size, mimetype, fileName, animated, seconds }` or `null`. |
| `senderName`                                                              | The sender's WhatsApp display name (up to 64 characters, control characters removed), or an empty string                                                                     |
| `sendFile({ type, data, mimetype, fileName, caption, ptt, gifPlayback })` | Sends a Buffer as an `image`, `sticker`, `video`, `audio` or `document`, with a caption of up to 4,000 characters; counts as one of the two replies                          |
| `quoted`, `mentions`, `targetIds()`                                       | Quoted message ID/sender/text, mentioned user JIDs, and resolved target identities from a reply, mention, or international number                                            |
| `group`                                                                   | Permission-checked group actions, or `null` in private chats                                                                                                                 |
| `signal`                                                                  | Aborts on timeout or shutdown; pass it to fetch and check it during long work                                                                                                |
| `db.get(key)`, `db.set(key, value)`, `db.delete(key)`                     | Account/plugin-scoped JSON storage encrypted with `AUTH_KEY`; values up to 64 KiB (legacy plaintext remains readable)                                                        |
| `log`                                                                     | Structured plugin logger; keep credentials and message contents out of logs                                                                                                  |
| `getPlugins()`                                                            | Current registered plugin metadata                                                                                                                                           |

Do not start background loops or retain complete message histories. Clean up any resources you create. In-process JavaScript cannot be forcibly interrupted: cancellation is cooperative. Uninstalling removes routing and disables the supplied reply helper for that plugin; it cannot undo arbitrary background side effects.

## Interactive replies

Single-file plugins can send buttons without importing a helper or accessing the socket:

```js
export default {
  name: "shortcuts",
  commands: ["shortcuts"],
  async run({ interactive }) {
    return interactive({
      text: "Where would you like to go?",
      buttons: [
        { text: "Bot menu", command: "menu" },
        { text: "Pokémon guide", command: "pokemon" },
      ],
    });
  },
};
```

Use **canonical commands without a prefix**; 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ adds the active account prefix to the visible typed alternatives. A command button follows the same dispatcher, bans, modes, metadata permissions, group-admin checks, message deduplication, and rate limits as a typed command. Display labels never execute as commands. Responses in native-flow, legacy button, list, and template containers are accepted only when their ID was signed by 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ for that account and chat.

Supported button descriptors contain `text` and exactly one of:

- `command`: up to 96 characters, such as `party 1` or `menu category group`.
- `url`: an HTTPS URL without embedded credentials; it opens in the user's client.
- `copy`: a nonempty value up to 1,024 characters, such as an authorized group invite URL.

𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ leaves out a button that would only repeat the command that produced the reply. Set `again: true` on the button to keep it, for example for a daily action that isn't ready yet.

Use up to three buttons. `sections` renders up to ten numbered text choices across three headings. Add `listTitle` (up to 20 characters) to send those choices as tappable quick replies instead. 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ never sends WhatsApp's native list selector: only Android shows it, while iPhone hides the message and WhatsApp Web shows an error. For the same reason, link and copy buttons are typed in the text when the message also has command buttons, and copy buttons are always typed in groups. With no buttons, 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ sends an ordinary text or media message:

```js
await interactive({
  text: "Choose a topic.",
  sections: [
    {
      title: "Explore",
      rows: [
        { text: "Group tools", command: "menu category group" },
        { text: "Games", command: "pokemon" },
      ],
    },
  ],
  buttons: [{ text: "Back", command: "menu" }],
});
```

Labels are limited to 40 characters and row descriptions to 72. Body text plus automatically generated typed alternatives must fit 4,000 characters. `image` and `video` accept mutually exclusive Buffers. Baileys prepares these Buffers for upload.

Every group member can click command buttons, including buttons on another participant's reply. Each command runs as the person who clicks and checks their current permissions and game state; handlers must authorize changes against that identity. Group buttons do not bind to the original requester, and older recipient-bound group buttons follow the same policy. In private chats, buttons normally belong to the requester; set top-level or per-button `public: true` for shared controls, or per-button `user` to a normalized user JID for a specific recipient. Numbered rows show ordinary text commands; they do not create callbacks. URL and copy buttons operate locally and cannot be restricted to one person once posted in a group; publish only values everyone in that chat may see.

Callback IDs are authenticated, stateless, and expire after 15 minutes. They do not contain phone numbers. Old controls prompt the user to request a fresh menu; altered IDs or IDs copied into another account/chat are ignored. Pokémon controls additionally validate the saved encounter, turn, invitation phase, or egg ID before mutating game state.

Messages include typed alternatives even when a client accepts but hides buttons. A failed interactive relay falls back to text once; both attempts consume reply/outbound limits, and cancellation or exhaustion prevents the fallback. Do not add another automatic resend around `interactive()`. Button rendering depends on the receiving WhatsApp version; text commands remain usable.

## Group plugins

Group plugins remain one file. Set `groupOnly: true` and use the provided actions:

```js
export default {
  name: "close-chat",
  groupOnly: true,
  commands: ["close-chat"],
  async run({ group, reply }) {
    await group.announcement(true);
    await reply("Only admins can send messages now.");
  },
};
```

`group.info()` returns a copy of fresh metadata, and `group.requireAdmin(requireBotAdmin = true)` accepts the group's admins, and 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s mods where 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ is an admin. `group.participants("promote" | "demote" | "remove")` resolves the message target and protects 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s mods and the group's creator from removal and demotion. Other actions are `subject(text)`, `description(text)`, `announcement(closed)`, `invite(revoke = false)`, `deleteQuoted()`, `picture()`, and `leave()`. `leave()` requires one of 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s mods. All mutations check the command's cancellation signal and share the account's outgoing action budget; each command can perform at most two mutations and two replies.

`group.settings()` reads group features; `group.setFeature("welcome" | "antilink" | "antidel" | "chatbotgc", enabled)` requires group-admin access, with bot-admin access also needed for anti-link. `group.setAntilinkAction("delete" | "kick" | "both")` chooses what anti-link does with a member's link; 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s mods, group admins and the group's creator are never removed, and neither is anyone who sends a link inside a 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ command. Group chatbot also requires host Gemini configuration. The built-in group handler supplies the live event processing. Built-in moderator mutations and source-file export are reserved for the built-in moderator plugin. Generic `media()` excludes view-once content; explicit revival is handled only by the built-in core command.

`group.joinRequests()` returns current pending `{ jid, requestedAt }` applicants to group admins. `group.joinRequest("approve" | "reject", jid)` rechecks the pending list, resolves verified identities and validates WhatsApp's result; `group.joinApproval(enabled)` changes the WhatsApp join-approval setting. All three require the sender and bot to be WhatsApp group admins. Mutations retain cancellation and action-budget checks.

The `pokemon()` and `economy()` capabilities belong only to their trusted built-ins. Their engines share `src/storage/game-store.js` for encrypted serialized/journaled writes, using separate `pokemon` and `economy` namespaces. Third-party plugins continue to use their own scoped `db` and single-file entry format. New game commands must validate against the clicking actor and persist nonce/turn state for actions that cannot safely repeat; public group buttons do not provide ownership checks themselves.

## Official discovery

The official account is configured through `PLUGIN_GITHUB_USER`, default `FantoX`. `-pluginlist` reads that account's public GitHub Gists and includes JavaScript files whose Gist description mentions `𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟` or whose filename ends in `.nayra.js` / `.nayra.mjs`.

For inclusion in the official account, submit your plugin for maintainer review. A third-party Gist remains directly installable by URL without appearing in the official catalog. Discovery does not download or execute listed code. The catalog scans at most 500 Gists and caches results for five minutes; it never needs a GitHub token.

Do not publish credentials. Review the source before installation. Download validation, command collision checks and optional SHA-256 verification protect installation integrity; they do not make third-party JavaScript a sandbox.

## Runtime changes

Uninstall the old name, then install its replacement URL. Each version gets a content-addressed file, so Node can import the new content without restarting. Unchanged content reuses the same module. Node retains previously imported modules until process restart; 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ caps this at 512 loaded versions and asks for a restart at that limit.

Plugins are shared by accounts running from the same installation. Their saved `db` values remain separate by account. Uninstalling a plugin preserves its saved data.

## 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s system prompt

𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s system prompt is maintained by the project owner and stored obfuscated in `src/core/persona.sealed.json`. Pull requests that change it are not accepted. If you think the prompt should change, open an issue describing the behaviour you want.

If the file is edited or damaged, 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ ignores it, uses a short basic prompt instead and logs a warning at startup.

For the owner:

1. `npm run prompt:open` writes the current prompt to `prompt/nayra.txt`. Git ignores this file.
2. Edit `prompt/nayra.txt`.
3. `npm run prompt:seal` writes the new obfuscated prompt. Commit `src/core/persona.sealed.json` and restart 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟.
