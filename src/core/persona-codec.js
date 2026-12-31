import { createHash, randomBytes } from "node:crypto";
import { deflateRawSync, inflateRawSync } from "node:zlib";

// 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s system prompt is kept in the repository in obfuscated form, so it
// can't be read or casually edited in a fork. It is compressed, mixed with a
// keystream derived from a per-encoding salt, reversed and checked by a
// digest: an edited blob fails the check and is ignored. This is
// obfuscation, not secrecy, since the bot itself must be able to read it.

const SEED = createHash("sha256")
  .update("nayra\u0000persona\u0000FantoX/Nayra-MD\u0000v1")
  .digest();
const VERSION = "np1";

function keystream(salt, length) {
  const out = Buffer.alloc(length);
  for (let block = 0, offset = 0; offset < length; block++) {
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(block);
    const chunk = createHash("sha256")
      .update(SEED)
      .update(salt)
      .update(counter)
      .digest();
    offset += chunk.copy(out, offset);
  }
  return out;
}

const digest = (text) =>
  createHash("sha256")
    .update(SEED)
    .update(text, "utf8")
    .digest()
    .subarray(0, 12);

function mix(data, salt) {
  const stream = keystream(salt, data.length);
  const out = Buffer.alloc(data.length);
  for (let i = 0; i < data.length; i++)
    out[i] = (data[i] ^ stream[i] ^ ((i * 151 + 89) & 0xff)) & 0xff;
  return out;
}

// An array of short lines, for the JSON file.
export function packPersona(text) {
  if (typeof text !== "string" || !text.trim())
    throw new Error("The prompt is empty");
  const salt = randomBytes(16);
  const body = mix(
    deflateRawSync(Buffer.from(text, "utf8"), { level: 9 }),
    salt,
  ).reverse();
  const blob = `${VERSION}.${Buffer.concat([salt, digest(text), body]).toString("base64url")}`;
  return blob.match(/.{1,76}/g);
}

// The prompt, or null when the blob is missing, damaged or edited.
export function unpackPersona(lines) {
  try {
    const blob = Array.isArray(lines) ? lines.join("") : "";
    const [version, payload] = blob.split(".");
    if (version !== VERSION || !payload) return null;
    const raw = Buffer.from(payload, "base64url");
    if (raw.length < 29) return null;
    const salt = raw.subarray(0, 16);
    const check = raw.subarray(16, 28);
    const body = Buffer.from(raw.subarray(28)).reverse();
    const text = inflateRawSync(mix(body, salt), {
      maxOutputLength: 256 * 1024,
    }).toString("utf8");
    return digest(text).equals(check) && text.trim() ? text : null;
  } catch {
    return null;
  }
}
