import {
  createHash,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";
import { CommandError } from "../core/moderation.js";
import { botNameOf, botPossessive } from "../core/bot-name.js";

const hash = (s) => createHash("sha256").update(s).digest("hex");
const secret = () => randomBytes(32).toString("base64url");
const fail = (status, message) => {
  throw Object.assign(new CommandError(message), { status });
};
const validSecret = (s) =>
  typeof s === "string" && /^[A-Za-z0-9_-]{43}$/.test(s);
const same = (a, b) =>
  validSecret(a) &&
  validSecret(b) &&
  timingSafeEqual(Buffer.from(a), Buffer.from(b));
export function playOrigin(value, setting = "SOLITAIRE_PUBLIC_URL") {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw new Error(
      setting + " must be an HTTPS origin without a path or credentials",
    );
  return url.origin;
}

export class SolitaireWebAccess {
  constructor(config, { now = Date.now, player = false } = {}) {
    this.config = config;
    this.now = now;
    this.player = player;
    this.links = new Map();
    this.browsers = new Map();
  }
  prune() {
    const now = this.now();
    for (const [key, link] of this.links)
      if (link.expires <= now) this.links.delete(key);
    for (const [key, browser] of this.browsers)
      if (browser.expires <= now || browser.lastUsed + 30 * 60_000 <= now)
        this.browsers.delete(key);
  }
  async issue(context) {
    this.prune();
    if (!/^[1-9]\d{6,14}@s\.whatsapp\.net$/.test(context.actor ?? ""))
      fail(
        400,
        "Your phone identity is not available yet. Try after contacts sync.",
      );
    let origin = this.player
      ? this.config.playerPortalUrl
      : this.config.solitairePublicUrl;
    if (!origin)
      fail(
        503,
        this.player
          ? "Ask the bot owner to configure PLAYER_PORTAL_URL for browser sign-in."
          : `Set SOLITAIRE_PUBLIC_URL to ${botPossessive(this.config)} public HTTPS origin for browser play. \`solitaire file\` and \`solitaire play\` work without it.`,
      );
    origin = playOrigin(
      origin,
      this.player ? "PLAYER_PORTAL_URL" : "SOLITAIRE_PUBLIC_URL",
    );
    for (const [key, link] of this.links)
      if (
        link.context.actor === context.actor &&
        link.context.chat === context.chat
      )
        this.links.delete(key);
    if (this.links.size + this.browsers.size >= 512)
      fail(429, "Touch play is busy. Try again in a few minutes.");
    const ticket = secret();
    this.links.set(hash(ticket), {
      context: {
        actor: context.actor,
        senderIds: context.senderIds,
        chat: context.chat,
        isGroup: context.isGroup,
        senderName: context.senderName,
      },
      expires: this.now() + 5 * 60_000,
    });
    if (this.player)
      return {
        text: "Open your private Player Desk link within five minutes, then send the verification command shown there in this chat.",
        buttons: [
          {
            text: "Open Player Desk",
            url:
              origin + "/play/player/#" + this.config.sessionId + "." + ticket,
          },
        ],
      };
    return {
      text: `*${botNameOf(this.config)} · Touch Solitaire*\nOpen your personal play link within 5 minutes. The page shows a short command to confirm in this WhatsApp chat before your board is unlocked.\n\nTap a card, then its destination, or drag it. Chat commands and touch play share the same saved board and rankings. Do not share your confirmation code.`,
      buttons: [
        {
          text: "Play Solitaire",
          url: `${origin}/play/solitaire/#${this.config.sessionId}.${ticket}`,
        },
      ],
    };
  }
  claim(ticket) {
    this.prune();
    if (!validSecret(ticket))
      fail(
        401,
        "This play link is invalid or expired. Request a fresh Solitaire play link in WhatsApp.",
      );
    const key = hash(ticket),
      link = this.links.get(key);
    if (!link)
      fail(
        401,
        "This play link was used or expired. Request a fresh Solitaire play link in WhatsApp.",
      );
    this.links.delete(key);
    const token = secret(),
      csrf = secret();
    let code;
    do {
      code = String(randomInt(10_000_000, 100_000_000));
    } while (
      [...this.browsers.values()].some((b) => !b.approved && b.code === code)
    );
    this.browsers.set(hash(token), {
      ...link,
      approved: false,
      code,
      csrf,
      created: this.now(),
      lastUsed: this.now(),
    });
    return {
      token,
      csrf,
      pending: true,
      command: this.confirmCommand(code),
      expires: link.expires,
    };
  }
  approve(code, context) {
    this.prune();
    if (!/^\d{8}$/.test(code ?? ""))
      fail(400, "Use the confirmation command shown on your browser page.");
    const browser = [...this.browsers.values()].find(
      (b) =>
        !b.approved &&
        b.code === code &&
        b.context.actor === context.actor &&
        b.context.chat === context.chat,
    );
    if (!browser)
      fail(
        401,
        "That play confirmation expired or belongs to another player/chat. Open a fresh play link.",
      );
    for (const [key, other] of this.browsers)
      if (
        other !== browser &&
        other.context.actor === context.actor &&
        other.context.chat === context.chat
      )
        this.browsers.delete(key);
    browser.approved = true;
    browser.expires = this.now() + 4 * 60 * 60_000;
    browser.lastUsed = this.now();
    return {
      text: this.player
        ? "Your Player Desk browser is signed in. Return to that tab."
        : "Your Solitaire browser is connected. Return to it; your saved board will open automatically. Other sessions for this board have been disconnected.",
    };
  }
  get(token, csrf, write = false) {
    this.prune();
    const browser = validSecret(token) ? this.browsers.get(hash(token)) : null;
    if (!browser)
      fail(
        401,
        "Touch play expired. Request a fresh Solitaire play link in WhatsApp. Your saved game is safe.",
      );
    if (write && !same(browser.csrf, csrf))
      fail(403, "Reload the play page before trying that action.");
    browser.lastUsed = this.now();
    return browser;
  }
  pending(browser) {
    return {
      pending: true,
      csrf: browser.csrf,
      command: this.confirmCommand(browser.code),
      expires: browser.expires,
    };
  }
  confirmCommand(code) {
    return (
      this.config.prefix +
      (this.player ? "login " : "solitaire connect ") +
      code
    );
  }
  revoke(token) {
    if (validSecret(token)) this.browsers.delete(hash(token));
  }
  close() {
    this.links.clear();
    this.browsers.clear();
  }
}
