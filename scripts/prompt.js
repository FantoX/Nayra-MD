// Owner tool for 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s obfuscated system prompt.
//   npm run prompt:seal   prompt/nayra.txt -> src/core/persona.sealed.json
//   npm run prompt:open   src/core/persona.sealed.json -> prompt/nayra.txt
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { packPersona, unpackPersona } from "../src/core/persona-codec.js";

const plain = new URL("../prompt/nayra.txt", import.meta.url);
const sealed = new URL("../src/core/persona.sealed.json", import.meta.url);
const [action, flag] = process.argv.slice(2);

if (action === "seal") {
  const text = readFileSync(plain, "utf8").replace(/\r\n/g, "\n").trim();
  const prompt = packPersona(text);
  if (unpackPersona(prompt) !== text)
    throw new Error("Could not verify the sealed prompt. Nothing was changed.");
  writeFileSync(sealed, JSON.stringify({ prompt }, null, 2) + "\n");
  console.log(
    `Sealed ${text.length} characters into src/core/persona.sealed.json. Restart 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ to use it.`,
  );
} else if (action === "open") {
  const text = unpackPersona(JSON.parse(readFileSync(sealed, "utf8")).prompt);
  if (!text)
    throw new Error("The sealed prompt is missing or has been tampered with.");
  if (
    existsSync(plain) &&
    readFileSync(plain, "utf8").trim() !== text &&
    flag !== "--force"
  )
    throw new Error(
      "prompt/nayra.txt has unsealed edits. Seal them first, or run with --force to overwrite.",
    );
  mkdirSync(new URL(".", plain), { recursive: true });
  writeFileSync(plain, text + "\n");
  console.log("Wrote prompt/nayra.txt. Edit it, then run npm run prompt:seal.");
} else {
  console.error("Usage: node scripts/prompt.js seal | open [--force]");
  process.exitCode = 1;
}
