// Guilds, pet companions and the fictional dating story.
// Split out of the economy plugin; commands still run through the shared
// economy game (runEconomy), so balances and progress are unchanged.
import { runEconomy } from "./economy.js";

export default {
  name: "social",
  version: "1.0.0",
  commands: [
    { name: "guildcreate", description: "Found a guild for 500 NCR" },
    {
      name: "guildjoin",
      usage: "<guild name>",
      see: "guildtop",
      description: "Join a guild by its name or its place in guildtop",
    },
    { name: "guildleave", description: "Leave your current guild" },
    {
      name: "guildinfo",
      description: "View your guild or another one by name",
    },
    {
      name: "guilddonate",
      usage: "<amount>",
      see: "guildinfo",
      description: "Donate NCR to your guild for XP",
    },
    { name: "guildtop", description: "Show the highest-ranked guilds" },
    { name: "adopt", description: "Adopt a pet companion for 500 NCR" },
    { name: "companion", description: "Check your pet’s hunger and bond" },
    { name: "feedpet", description: "Feed your pet for 50 NCR" },
    {
      name: "playpet",
      description: "Play with your pet and increase its bond",
    },
    {
      name: "haigusha",
      description: "Meet a fictional character in 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟’s relationship game",
    },
    {
      name: "dating",
      aliases: ["startdating"],
      description: "Start dating the character you met with haigusha",
    },
    {
      name: "dateactivity",
      description: "Spend time with your fictional partner",
    },
    {
      name: "relationstatus",
      description: "Show the status of your fictional relationship",
    },
    { name: "marry", description: "Propose to your fictional partner" },
    { name: "breakup", description: "End a fictional dating story" },
    { name: "divorce", description: "End a fictional marriage story" },
    {
      name: "lovestory",
      description: "Read a recap of your fictional relationship",
    },
  ],
  async run(context) {
    return runEconomy(context);
  },
};
