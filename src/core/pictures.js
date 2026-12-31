// Photos and artwork that go with replies. A picture is always optional: when
// it can't be fetched the reply is sent as text, so nothing here throws except
// when the command itself was stopped.
import { BoundedCache } from "./cache.js";
import { httpBytes } from "./http.js";
import { menuMedia } from "./menu-media.js";

const PHOTO_HOSTS = /(?:^|\.)(?:whatsapp\.net|fbcdn\.net)$/;
const ART_HOSTS =
  /(?:^|\.)(?:wikimedia\.org|mzstatic\.com|avatars\.githubusercontent\.com|opengraph\.githubassets\.com|coin-images\.coingecko\.com|static\.wikia\.nocookie\.net|s4\.anilist\.co|images\.weserv\.nl)$/;
const PHOTO_MS = 10 * 60_000;
const MAX_PICTURE = 8_388_608;

// A person's or group's WhatsApp photo, or undefined when there is none or
// their privacy settings hide it from 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟.
export async function whatsappPhoto(socket, jid, { signal, type = "image" }) {
  const address = await socket.profilePictureUrl?.(jid, type, 2500);
  signal.throwIfAborted();
  if (!address) return undefined;
  const url = new URL(address);
  if (!PHOTO_HOSTS.test(url.hostname) || url.port) return undefined;
  return httpBytes(url, { signal, timeout: 4000, max: MAX_PICTURE });
}

export class Pictures {
  constructor(logger, now = Date.now) {
    this.logger = logger;
    // null marks someone without a visible photo, so they aren't asked again.
    this.photos = new BoundedCache(64, PHOTO_MS, now);
  }
  async photo(socket, jid, signal) {
    if (!jid) return undefined;
    const known = this.photos.get(jid);
    if (known !== undefined) return known ?? undefined;
    try {
      const photo = await whatsappPhoto(socket, jid, { signal });
      this.photos.set(jid, photo ?? null);
      return photo;
    } catch (err) {
      signal.throwIfAborted();
      // WhatsApp's answer for a missing or hidden photo; anything else is a
      // passing problem worth another try next time.
      if ([401, 403, 404].includes(Number(err.data)))
        this.photos.set(jid, null);
      else this.logger?.debug?.({ err }, "profile_photo_unavailable");
      return undefined;
    }
  }
  forget(jid) {
    this.photos.del(jid);
  }
  prune() {
    this.photos.prune();
  }
  clear() {
    this.photos.clear();
  }
}

// Artwork from a lookup service (a poster, cover, avatar or logo) as a JPEG,
// or as it was sent with `raw`.
export async function artwork(source, { signal, log, raw = false } = {}) {
  if (!source) return undefined;
  try {
    const url = new URL(source);
    if (!ART_HOSTS.test(url.hostname)) return undefined;
    const data = await httpBytes(url, {
      signal,
      timeout: 5000,
      max: MAX_PICTURE,
    });
    if (raw) return data;
    const { default: sharp } = await import("sharp");
    return await sharp(data, { limitInputPixels: 40_000_000 })
      .rotate()
      .resize(1280, 1280, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 85 })
      .toBuffer();
  } catch (err) {
    signal?.throwIfAborted();
    log?.warn({ err }, "artwork_unavailable");
    return undefined;
  }
}

// A looping clip from assets/scenes as the picture part of a reply. The file is
// read once and WhatsApp keeps the upload for a while, so it is cheap to reuse.
export async function sceneClip(name, log) {
  if (!name) return {};
  try {
    const { data } = await menuMedia(`assets/scenes/${name}.mp4`);
    return { video: data };
  } catch (err) {
    log?.warn({ err, scene: name }, "scene_clip_failed");
    return {};
  }
}

// A picture drawn by reply-cards.js.
export async function card(name, args, { signal, log } = {}) {
  try {
    const cards = await import("./reply-cards.js");
    return await cards[name](...args);
  } catch (err) {
    signal?.throwIfAborted();
    log?.warn({ err, card: name }, "card_picture_failed");
    return undefined;
  }
}
