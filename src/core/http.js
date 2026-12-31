import { setTimeout as delay } from "node:timers/promises";

// Sent with every request, unless the caller sets its own User-Agent.
export const GOOGLEBOT =
  "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
// These services answer 403 to a Googlebot outside Google's network, so they
// get 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟'s own name.
const REFUSES_GOOGLEBOT =
  /(?:^|\.)(?:espn\.com|nekos\.best|wiki[mp]edia\.org)$/;
const userAgent = (host) =>
  REFUSES_GOOGLEBOT.test(host) ? "Project-Nayra/0.1" : GOOGLEBOT;

export async function httpBytes(
  source,
  // timeout: null leaves the request to the caller's signal alone. `first`
  // stops after that many bytes and returns what has arrived.
  { signal, max = Infinity, first, hosts, timeout = 8_000, ...options } = {},
) {
  const url = new URL(source);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    (hosts && !hosts.includes(url.hostname))
  )
    throw new Error("Untrusted service URL");
  const response = await fetch(url, {
    ...options,
    headers: { "User-Agent": userAgent(url.hostname), ...options.headers },
    redirect: "error",
    signal:
      timeout === null
        ? signal
        : signal
          ? AbortSignal.any([signal, AbortSignal.timeout(timeout)])
          : AbortSignal.timeout(timeout),
  });
  return readBody(response, max, first);
}

// Asks once more when a small free service is waking up or busy.
export async function twice(request, signal, wait = 2_500) {
  try {
    return await request();
  } catch (error) {
    signal?.throwIfAborted();
    if (error.status && error.status !== 429 && error.status < 500) throw error;
    await delay(wait, undefined, { signal });
    return request();
  }
}

// Reads an answer up to `max` bytes, or throws for an error status.
export async function readBody(response, max = Infinity, first = Infinity) {
  const chunks = [];
  let size = 0;
  try {
    if (!response.ok)
      throw Object.assign(new Error("Remote service unavailable"), {
        code: "HTTP_STATUS",
        status: response.status,
        retryAfter: response.headers.get("retry-after"),
      });
    if (Number(response.headers.get("content-length")) > max)
      throw Object.assign(new Error("Remote response too large"), {
        code: "MEDIA_LIMIT",
      });
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > max) throw new Error("Remote response too large");
      chunks.push(chunk);
      if (size >= first) break;
    }
    return Buffer.concat(chunks, size);
  } finally {
    if (!response.body?.locked) await response.body?.cancel().catch(() => {});
  }
}

export async function httpJson(source, { max = 1_048_576, ...options } = {}) {
  return JSON.parse(
    (await httpBytes(source, { ...options, max })).toString("utf8"),
  );
}
