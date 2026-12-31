// The Solitaire file 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ sends: one HTML page with the rules, styles and
// script inside it, so it plays in any browser without the internet.
import { readFile } from "node:fs/promises";
import { createSolitaireRules } from "../../web/solitaire/rules.js";

// Older phone browsers don't have these two.
const HELPERS = `if (!window.structuredClone) window.structuredClone = function (value) { return JSON.parse(JSON.stringify(value)); };
if (!Array.prototype.at) Object.defineProperty(Array.prototype, "at", { value: function (i) { return this[i < 0 ? this.length + i : i]; } });`;

let page;
export function solitaireFile() {
  page ??= readFile(
    new URL("../../web/solitaire/offline.html", import.meta.url),
    "utf8",
  )
    .then((html) => {
      const rules = `${HELPERS}\n${createSolitaireRules}`;
      if (!html.includes("/* RULES */") || rules.includes("</script"))
        throw new Error("Invalid Solitaire page");
      return Buffer.from(html.replace("/* RULES */", () => rules));
    })
    .catch((error) => {
      page = undefined;
      throw error;
    });
  return page;
}
