const byId = (id) => document.getElementById(id);
const view = byId("workspace");
const verify = byId("verify");
const notice = byId("notice");
const result = byId("result");
const signOut = byId("sign-out");
const confirm = byId("confirm");
const purchase = byId("purchase");
let csrf = "";
let base;
let timer;
let busy = false;
let order;
let retry;
let signedIn = false;

function requestId() {
  if (typeof globalThis.crypto?.randomUUID === "function")
    return globalThis.crypto.randomUUID();
  if (typeof globalThis.crypto?.getRandomValues === "function") {
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = [...bytes]
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  return `req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

async function api(operation, data) {
  const response = await fetch(base + operation, {
    method: operation === "state" ? "GET" : "POST",
    headers: { "Content-Type": "application/json", "X-Game-CSRF": csrf },
    ...(operation === "state" ? {} : { body: JSON.stringify(data ?? {}) }),
    signal: AbortSignal.timeout(15_000),
  });
  const payload = await response.json();
  if (!response.ok)
    throw Object.assign(new Error(payload.error || "This request failed."), {
      status: response.status,
    });
  return payload;
}
function stop(message) {
  clearTimeout(timer);
  csrf = "";
  signedIn = false;
  signOut.hidden = true;
  view.hidden = true;
  verify.hidden = true;
  notice.textContent = message;
}
async function poll() {
  try {
    const state = await api("state");
    csrf = state.csrf;
    verify.hidden = !state.pending;
    if (state.pending) {
      byId("code").textContent =
        typeof state.command === "string" ? state.command : "";
      notice.textContent = "Waiting for your WhatsApp confirmation.";
      timer = setTimeout(poll, 2400);
    } else {
      signOut.hidden = false;
      view.hidden = false;
      signedIn = true;
      notice.textContent = "Signed in from WhatsApp.";
      await act("profile");
    }
  } catch (error) {
    if (error.status === 409 || error.status === 429) {
      notice.textContent = "Waiting for the bot. This page will retry.";
      timer = setTimeout(poll, 4000);
    } else stop(error.message + " Request a fresh login link in WhatsApp.");
  }
}
async function act(command, args = []) {
  if (busy || !signedIn) return;
  const key = JSON.stringify([command, ...args]);
  const id = retry?.key === key ? retry.id : requestId();
  busy = true;
  const buttons = [...view.querySelectorAll("button")];
  for (const button of buttons) button.disabled = true;
  result.textContent = "Working…";
  try {
    const data = await api("action", { command, args, id });
    retry = undefined;
    result.textContent =
      typeof data?.text === "string" && data.text
        ? data.text
        : "The action completed.";
  } catch (error) {
    retry = !error.status || error.status >= 500 ? { key, id } : undefined;
    if (error.status === 401)
      stop("Your session expired. Request a fresh login link in WhatsApp.");
    result.textContent = error.message;
  } finally {
    for (const button of buttons) button.disabled = false;
    busy = false;
    if (signedIn) byId("response-heading").focus();
  }
}
function buttonsFor(container, actions) {
  for (const [caption, command, ...args] of actions) {
    const control = document.createElement("button");
    control.type = "button";
    control.className = "button secondary";
    control.textContent = caption;
    control.addEventListener("click", () => void act(command, args));
    byId(container).append(control);
  }
}
buttonsFor("views", [
  ["Profile", "profile"],
  ["Wallet", "wallet"],
  ["Cards", "cards"],
  ["Deck", "deck"],
  ["Pokémon party", "party"],
  ["Pokédex", "pokedex"],
  ["Market", "market"],
  ["Shop", "shop"],
]);
buttonsFor("activities", [
  ["Daily reward", "daily"],
  ["Weekly reward", "weekly"],
  ["Weekly challenge", "challenge"],
  ["Claim challenge reward", "claim-weekly"],
  ["Hunt", "hunt"],
  ["Fishing", "fishing"],
  ["Pull", "fishing", "pull"],
  ["Reel", "fishing", "reel"],
  ["Slack", "fishing", "slack"],
]);
purchase.addEventListener("submit", (event) => {
  event.preventDefault();
  const item = byId("item").value.trim();
  if (!item) return;
  order = { command: byId("order").value, item };
  byId("purchase-description").textContent =
    "Buy " + item + " at its current listed game price?";
  confirm.showModal();
});
confirm.addEventListener("close", () => {
  if (confirm.returnValue === "buy" && order)
    void act(order.command, [order.item]);
  confirm.returnValue = "";
  order = undefined;
});
signOut.addEventListener("click", async () => {
  if (busy) return;
  signOut.disabled = true;
  try {
    await api("logout");
    stop(
      `Signed out. Ask ${document.documentElement.dataset.botName || "Nayra"} for a new link to return.`,
    );
  } catch (error) {
    notice.textContent = error.message;
  } finally {
    signOut.disabled = false;
  }
});
byId("copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(byId("code").textContent);
    notice.textContent = "Command copied. Paste it into the same chat.";
  } catch {
    notice.textContent = "Select the displayed command and copy it manually.";
  }
});
const launch = /^#([a-z0-9][a-z0-9-]{0,31})\.([A-Za-z0-9_-]{43})$/.exec(
  location.hash,
);
if (launch) {
  const [, session, ticket] = launch;
  history.replaceState(
    null,
    "",
    location.pathname + "?session=" + encodeURIComponent(session),
  );
  base = "/play/player/api/" + session + "/";
  try {
    const state = await api("claim", { ticket });
    csrf = state.csrf;
    void poll();
  } catch (error) {
    stop(error.message + " Request a fresh login link in WhatsApp.");
  }
} else {
  const session = new URLSearchParams(location.search).get("session");
  if (/^[a-z0-9][a-z0-9-]{0,31}$/.test(session ?? "")) {
    base = "/play/player/api/" + session + "/";
    void poll();
  }
}
