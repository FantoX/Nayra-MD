// The Solitaire file Nayra sends: one HTML page with the rules, styles and
// script inside it, so it plays in any browser without the internet.
import { readFile } from "node:fs/promises";
import { createSolitaireRules } from "../../web/solitaire/rules.js";
import { botFileSlug, botNameOf, replaceBotName } from "../core/bot-name.js";

// Older phone browsers don't have these two.
const HELPERS = `if (!window.structuredClone) window.structuredClone = function (value) { return JSON.parse(JSON.stringify(value)); };
if (!Array.prototype.at) Object.defineProperty(Array.prototype, "at", { value: function (i) { return this[i < 0 ? this.length + i : i]; } });`;

let page;
export async function solitaireFile(botName = "Nayra") {
  const html = await (page ??= readFile(
    new URL("../../web/solitaire/offline.html", import.meta.url),
    "utf8",
  )
    .then((source) => {
      const rules = `${HELPERS}\n${createSolitaireRules}`;
      if (!source.includes("/* RULES */") || rules.includes("</script"))
        throw new Error("Invalid Solitaire page");
      return source.replace("/* RULES */", () => rules);
    })
    .catch((error) => {
      page = undefined;
      throw error;
    }));
  const name = botNameOf(botName);
  if (name === "Nayra") return Buffer.from(html);
  const safeHtml = name
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
  const safeJs = JSON.stringify(botFileSlug(name).toLowerCase() + "-solitaire");
  return Buffer.from(
    replaceBotName(html, safeHtml).replace(
      'var SAVE = "nayra-solitaire";',
      () => `var SAVE = ${safeJs};`,
    ),
  );
}
