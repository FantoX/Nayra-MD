import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

try {
  const template = await readFile(
    new URL("../.env.example", import.meta.url),
    "utf8",
  );
  await writeFile(
    ".env",
    template
      .replace("ADMIN_TOKEN=", `ADMIN_TOKEN=${randomBytes(32).toString("hex")}`)
      .replace("AUTH_KEY=", `AUTH_KEY=${randomBytes(32).toString("hex")}`),
    { flag: "wx", mode: 0o600 },
  );
  console.log(
    [
      "Created .env with private random credentials. Review it first.",
      "",
      "Start 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟ and link WhatsApp without leaving the terminal:",
      "  npm run start:pm2",
      "  npm run cli -- qr                        scan a QR code",
      "  npm run cli -- pair --phone 919876543210 or type a code on your phone",
    ].join("\n"),
  );
} catch (error) {
  console.error(
    error.code === "EEXIST"
      ? ".env already exists; it was preserved."
      : "Could not create .env. Check file permissions.",
  );
  process.exitCode = 1;
}
