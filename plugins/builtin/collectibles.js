import { runEconomy } from "./economy.js";

export default {
  name: "collectibles",
  commands: [
    {
      name: "creatorstats",
      description: "See your community card sales and creator earnings",
    },
    {
      name: "uploadcard",
      description: "Submit an original image for Community Card Store review",
    },
    {
      name: "uploadinfo",
      usage: "<number or name>",
      see: "myuploads",
      aliases: ["subinfo", "cardstatus"],
      description: "Check a submitted collectible’s status",
    },
    {
      name: "myuploads",
      aliases: ["mysubmissions"],
      description: "List your community card submissions",
    },
    {
      name: "approve",
      aliases: ["approvecard"],
      moderatorOnly: true,
      description: "Review and publish a pending card submission",
    },
    {
      name: "reject",
      aliases: ["rejectcard"],
      moderatorOnly: true,
      description: "Reject a pending card submission",
    },
    {
      name: "cstore",
      aliases: ["customstore", "custommarket", "cs", "cardshop"],
      description: "Browse approved community cards",
    },
    {
      name: "cbuy",
      usage: "<number or name>",
      see: "cstore",
      aliases: ["buycustom", "csbuy", "storebuy", "cstorebuy"],
      description: "Purchase a community card and pay its creator a royalty",
    },
    {
      name: "blackmarket",
      aliases: ["bm"],
      moderatorOnly: true,
      description: "Browse the rare collectible card shop",
    },
    {
      name: "eventshop",
      description: "Browse the rotating weekly collectible store",
    },
    {
      name: "eventbuy",
      description: "Buy a card from the weekly collectible shop",
    },
    {
      name: "t6shop",
      aliases: ["urshop"],
      description: "Browse the rotating Mazoku UR shop",
    },
    {
      name: "mazokushop",
      formerly: ["cardsshop"],
      description: "Browse the rotating Mazoku Special shop",
    },
    {
      name: "mazokubuy",
      usage: "<number or name>",
      see: "mazokushop",
      description: "Buy a UR or Special card from the Mazoku shops",
    },
    {
      name: "getcard",
      moderatorOnly: true,
      description: "Grant a card from 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟’s catalog to a player",
    },
    {
      name: "removecard",
      moderatorOnly: true,
      description: "Remove a player’s unlocked card after confirmation",
    },
    { name: "fixdeck", description: "Repair your deck’s order and references" },
    { name: "scout", description: "Collect a scout card for 1,000 NCR" },
    {
      name: "superscout",
      description: "Collect a rarer scout card for 5,000 NCR",
    },
    {
      name: "legendscout",
      description: "Collect a UR or Special scout card for 15,000 NCR",
    },
    {
      name: "scoutlist",
      aliases: ["gallery"],
      description: "Browse your scout roster",
    },
    {
      name: "scoutgift",
      usage: "<number or name> @player",
      see: "scoutlist",
      aliases: ["gchara"],
      description: "Gift a scout from your roster",
    },
    {
      name: "scoutswap",
      aliases: ["schara"],
      description: "Swap two positions in your scout roster",
    },
    {
      name: "carddrop",
      moderatorOnly: true,
      groupOnly: true,
      description: "Post a public card claim, or cancel it",
    },
    {
      name: "cardowners",
      description: "Count owned copies of a Mazoku card in this bot",
    },
    { name: "scouttop", description: "Rank players by cards scouted" },
    {
      name: "scoutbattle",
      groupOnly: true,
      description:
        "Challenge another player to a free or NCR-staked scout battle",
    },
    {
      name: "cards",
      aliases: ["mycards", "cardlist", "allcards", "mc"],
      description: "View your collectible cards",
    },
    {
      name: "coll",
      aliases: ["collection"],
      description:
        "View cards outside your active deck: coll <number> for details, coll page <number>",
    },
    { name: "deck", description: "View and manage up to five card decks" },
    {
      name: "cardinfo",
      aliases: ["shc"],
      description:
        "Card details by its number in your deck or collection, or by name",
    },
    {
      name: "cardcatalog",
      aliases: ["findcard", "mazoku", "cardsearch"],
      description: "Search Mazoku cards by name, rarity and page",
    },
    {
      name: "scard",
      aliases: [
        "scc",
        "searchcard",
        "searchcollection",
        "fcard",
        "filtercard",
        "fc",
      ],
      description: "Search your cards by name or rarity",
    },
    { name: "spawncard", description: "Find a card to claim using NCR" },
    {
      name: "spawnpack",
      description: "Find a ten-card pack with one UR or Special card",
    },
    {
      name: "claim",
      aliases: ["collect"],
      description: "Claim a pending collectible card",
    },
    { name: "claimpack", description: "Claim a pending collectible pack" },
    {
      name: "t2deck",
      aliases: ["t2d"],
      description: "Move a collectible card into your active deck",
    },
    {
      name: "t2coll",
      aliases: ["t2collection"],
      description: "Move a collectible card out of your active deck",
    },
    {
      name: "swapcard",
      usage: "<number> <number>",
      see: "deck",
      aliases: ["swap"],
      description: "Swap two active deck cards",
    },
    {
      name: "lockcard",
      usage: "<card number or name>",
      see: "deck",
      aliases: ["lc"],
      description: "Toggle a card’s transfer lock",
    },
    {
      name: "delcard",
      aliases: ["deletecard", "rmcard"],
      description: "Delete cards by name or number after you confirm",
    },
    {
      name: "gcard",
      usage: "<card number or name> @player",
      see: "deck",
      aliases: ["givecard", "giftcard", "gift"],
      description: "Gift a collectible to another player",
    },
    {
      name: "market",
      aliases: ["sales"],
      description: "Browse collectible listings from other players",
    },
    {
      name: "salecard",
      usage: "<card number or name> <price in NCR>",
      see: "market",
      aliases: ["sellcard"],
      description: "Prepare a card listing with an NCR price",
    },
    {
      name: "confirmsale",
      aliases: ["csale"],
      description: "Publish your pending card sale",
    },
    {
      name: "cancelsale",
      aliases: ["unsell"],
      description: "Cancel one of your card listings",
    },
    {
      name: "buycard",
      aliases: ["marketbuy"],
      usage: "<number or name>",
      see: "market",
      description: "Buy a listed card using NCR",
    },
    {
      name: "tradecard",
      aliases: ["tcard"],
      description: "Offer a public card swap or a private swap or NCR sale",
    },
    {
      name: "tradeconfirm",
      aliases: ["tcardconfirm"],
      description: "Accept an eligible card offer",
    },
    {
      name: "tradecancel",
      aliases: ["tcarddel", "tcarddelete"],
      description: "Cancel a card offer you can manage",
    },
    {
      name: "auction",
      aliases: ["auc"],
      description: "Run or settle a collectible card auction",
    },
    {
      name: "bid",
      usage: "<amount>",
      see: "auctioninfo",
      description: "Place an NCR bid on the group’s card auction",
    },
    {
      name: "auctioninfo",
      aliases: ["aucinfo"],
      description: "Show or settle the group’s card auction",
    },
    {
      name: "endauction",
      aliases: ["endauc"],
      description: "Cancel your auction before the first bid",
    },
  ],
  async run(context) {
    return runEconomy(context);
  },
};
