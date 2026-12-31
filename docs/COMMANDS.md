# Project 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ command guide

[Project overview](../README.md) · [Feature guides](../README.md#feature-guides) · [Index](../README.md#index)

Examples use the default `-` prefix. If your bot uses `/`, type `/ping` instead of `-ping`. Each linked account can have its own prefix and access rules.

## First reply

Send `-ping` to the linked account from a permitted chat. The expected reply is **Pong! 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ is here.** Then send `-menu` to see the commands installed on that bot.

If the bot stays silent, check **Active session → Overview** in the dashboard. Confirm that the bot is connected, then check **Settings** for its prefix and **Moderation** for private-chat access, bans and usage mode. In self mode, send the command from the linked account itself.

## Find a command

| Send                     | What to look for                                                                                  |
| ------------------------ | ------------------------------------------------------------------------------------------------- |
| `-menu`, `-help` or `-h` | The menu for the current installation.                                                            |
| `-menu categories`       | A list of categories. Append a page number to move through the list.                              |
| `-help pokemon`          | Commands in one category. `-menu pokemon` works too, and so does any category name from the list. |
| `-menu joinrequests`     | The command description, aliases, access requirements and plugin name.                            |
| `-alive`                 | Bot uptime and runtime information.                                                               |

For another command, replace `joinrequests` with its name, without a second prefix. The live menu updates when the operator installs or removes plugins.

Send a command on its own to see what it needs: `-buycard` replies `Use -buycard <market number or card name>. See -market.` Commands that only work in groups say so when you send them in a private chat. Commands this bot hasn't set up are left out of the menu.

If a command can't run or fails, 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ says why in the chat: missing details, a permission you don't have, a limit you've reached, a site that didn't answer or a message that is too long. If 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ was offline when you sent a command, it either runs the command once it's back or asks you to send it again. Commands more than 15 minutes old are ignored.

Mistyped a command? 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ suggests the closest one with your words kept, for example `-searcj what is json?` → "Did you mean `-search what is json?`". Tap **Yes, run** to run the corrected command, or **Menu** to browse. The picture, reply or tag you sent with it is kept too. In groups, only the person who typed it can tap **Yes, run**.

## Everyday examples

| Task                 | Example                                                                                                                                                                                                                                                                                                                                                        |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Set a reminder       | In a private chat, send `-remind in 2h submit report`. Check pending reminders with `-remind list`.                                                                                                                                                                                                                                                            |
| Respond to an event  | Send `-event list` in the group. If buttons are unavailable, use `-event rsvp <id> going`, replacing `<id>` with the event ID.                                                                                                                                                                                                                                 |
| Read group rules     | Send `-rules` in the group. Group admins can publish rules with `-rules set <text>`.                                                                                                                                                                                                                                                                           |
| Ask about a message  | Reply to a message with `-ai Summarize this in two sentences`. This sends the quoted text and your question to a configured AI provider.                                                                                                                                                                                                                       |
| Make a sound sticker | Reply to a video with `-s`. Videos with sound become sound stickers automatically. To add a different sound, reply to an audio or voice note with `-s`, then reply to a sticker, image, GIF or video with `-s` within 3 minutes. Send `-s mute` for a silent sticker. Sounds play for up to 8 seconds, and people need a recent WhatsApp version to hear them. |
| Find a video         | Use `-yts <search terms>` to browse results or `-play <search terms>` to choose MP3 or MP4. Use `-ytdl <URL>` for quality and delivery choices. Only download media you have permission to use.                                                                                                                                                                |

See [community workflows](DEPLOYMENT.md#community-workflows), [AI configuration](DEPLOYMENT.md#search-providers-and-group-chatbot) and [media delivery](DEPLOYMENT.md#youtube-downloads) for setup and permissions.

## Broadcast a photo

Only 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s mods can prepare a broadcast, in a private chat with 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟. Set `BROADCAST_GROUPS` in `.env` to one to ten comma-separated WhatsApp group IDs ending in `@g.us`, then restart the bot.

- Attach a photo and type `-broadcast preview Our meetup starts at 6 PM` as its caption.
- To reuse an existing photo, reply to it with `-broadcast preview` to keep its caption or `-broadcast preview New caption` to replace it.
- For text alone, send `-broadcast preview Our meetup starts at 6 PM` as a new message.

Check the photo, caption and group count. Tap **Send announcement** or type the confirmation command shown within two minutes. Each group receives the announcement without the preview instructions. 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ silently mentions every member, so everyone gets a notification without a visible list of tags. Groups are sent one at a time, with a random pause of 1 to 4 seconds between them. The result counts sends accepted by WhatsApp, not individual reads. Captions and text can contain up to 800 characters. View-once and disappearing photos are excluded.

## Games and collections

| Start here            | Next step                                                                                                                              |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `-pokemon`            | Open the [Pokémon RPG guide](POKEMON.md) before choosing a starter. Pokémon uses NC.                                                   |
| `-economy`            | Check `-wallet` for your separate NCR balance. `-store` lists every shop. See [economy and rewards](ECONOMY.md).                       |
| `-findcard Ellen Joe` | Inspect a result with `-cardinfo <id>`. Open `-deck` to manage your collection. See [collectible cards](ECONOMY.md#collectible-cards). |
| `-solitaire`          | Choose between a game file for your browser and playing here with buttons. See [Solitaire rules](SOLITARE.md#7-command-contract).      |
| `-menu chess`         | Check how to challenge a player. Use `-menu ttt` or `-menu connect4` for the other board games.                                        |

If an interactive control expires, request the current list or game status again. Some actions depend on the original player, turn, chat or permissions.
