const $ = (id) => document.getElementById(id);
const app = document.querySelector(".solitaire-app");
const suits = ["♠", "♥", "♣", "♦"];
const suitNames = ["Spades", "Hearts", "Clubs", "Diamonds"];
const ranks = [
  "A",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "10",
  "J",
  "Q",
  "K",
];
const rankNames = [
  "Ace",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "10",
  "Jack",
  "Queen",
  "King",
];
let model = null,
  selected = null,
  csrf = "",
  busy = false,
  stale = true,
  timer,
  signature = "",
  drag = null,
  suppressClick = false;
let session = new URL(location.href).searchParams.get("bot") ?? "";
let launch = /^([a-z0-9][a-z0-9-]{0,31})\.([A-Za-z0-9_-]{43})$/.exec(
  location.hash.slice(1),
);
if (launch) session = launch[1];
if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(session)) session = "";
history.replaceState(
  null,
  "",
  `/play/solitaire/${session ? `?bot=${encodeURIComponent(session)}` : ""}`,
);
function requestId() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  if (!globalThis.crypto?.getRandomValues)
    throw new Error("Update WhatsApp or use the browser play link.");
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = [...bytes].map((n) => n.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
const name = (card) =>
  `${rankNames[card % 13]} of ${suitNames[Math.floor(card / 13)]}`;
const say = (text, error = false) => {
  $("notice").textContent = text;
  $("notice").dataset.error = String(error);
};
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function actionButton(text, run, primary = false) {
  const button = el(
    "button",
    `button${primary ? " primary" : " secondary"}`,
    text,
  );
  button.type = "button";
  button.addEventListener("click", run);
  return button;
}
function dialog(title, text, actions = []) {
  const node = $("dialog");
  delete node.dataset.confirmation;
  if (node.open) node.close();
  $("dialog-title").textContent = title;
  $("dialog-text").textContent = text;
  $("dialog-actions").replaceChildren(
    actionButton("Close", () => node.close()),
    ...actions,
  );
  node.showModal();
  $("dialog-actions").firstElementChild.focus();
}
function lock() {
  app.setAttribute("aria-busy", String(busy));
  document
    .querySelectorAll(".game-controls button, .card-table button, [data-new]")
    .forEach((b) => {
      b.disabled = busy || stale || b.dataset.unavailable === "true";
    });
}
async function request(operation, data) {
  const response = await fetch(`/play/solitaire/api/${session}/${operation}`, {
    method: operation === "state" ? "GET" : "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: { "Content-Type": "application/json", "X-Game-CSRF": csrf },
    ...(operation !== "state" ? { body: JSON.stringify(data ?? {}) } : {}),
    signal: AbortSignal.timeout(12000),
  });
  let result;
  try {
    result = await response.json();
  } catch {
    throw Object.assign(
      new Error("The bot could not return your game. Reconnect shortly."),
      { status: response.status },
    );
  }
  if (!response.ok)
    throw Object.assign(
      new Error(result.error ?? "Could not reach your bot."),
      { status: response.status },
    );
  return result;
}
function schedule() {
  clearTimeout(timer);
  if (session && !document.hidden && !stale)
    timer = setTimeout(refresh, model?.pending ? 3000 : 10000);
}
function failure(error) {
  stale = true;
  selected = null;
  clearTimeout(timer);
  endDrag();
  say(
    error.status === 401
      ? error.message
      : `${error.message ?? "Connection interrupted."} Reconnect to check your saved board before another move.`,
    true,
  );
  $("connection").textContent =
    error.status === 401
      ? "Browser not connected"
      : "Connection needs checking";
  $("retry").hidden = !session || error.status === 401;
  if (error.status === 401 || !model || model.pending) {
    $("game").hidden = true;
    $("disconnect").hidden = true;
    $("access").hidden = false;
    $("approval").hidden = true;
    $("access-title").textContent = "Open a fresh play link";
    $("access-text").textContent =
      "Return to WhatsApp and request Solitaire play again. Your saved game stays with your bot.";
  }
  lock();
}
async function refresh() {
  if (!session || busy) return schedule();
  busy = true;
  lock();
  try {
    apply(await request("state"));
  } catch (error) {
    failure(error);
  } finally {
    busy = false;
    lock();
    schedule();
  }
}
function apply(result) {
  csrf = result.csrf ?? csrf;
  const old = model?.board,
    wasPending = model?.pending;
  model = result;
  stale = false;
  $("retry").hidden = true;
  if (result.pending) {
    $("access").hidden = false;
    $("approval").hidden = false;
    $("game").hidden = true;
    $("access-title").textContent = "Connect this browser";
    $("access-text").textContent =
      "One quick confirmation keeps your board yours, even if a play link is forwarded.";
    $("approval-command").textContent = result.command;
    $("connection").textContent = "Waiting for WhatsApp confirmation";
    document.title = `Connect browser · ${document.documentElement.dataset.botName || "Nayra"} Solitaire`;
    return;
  }
  $("access").hidden = true;
  $("game").hidden = false;
  $("disconnect").hidden = false;
  $("connection").textContent =
    `${session} · ${result.board ? `Draw ${result.board.mode} · Saved` : "Ready to deal"}`;
  document.title = `Solitaire · ${document.documentElement.dataset.botName || "Nayra"}`;
  if (wasPending) say("Your browser is connected. Your saved table is ready.");
  const nextSignature = JSON.stringify({
    ...result,
    csrf: undefined,
    message: undefined,
    board: result.board ? { ...result.board, elapsed: 0 } : null,
  });
  if (
    old?.id !== result.board?.id ||
    old?.revision !== result.board?.revision
  ) {
    selected = null;
    endDrag();
  }
  if (nextSignature !== signature) {
    signature = nextSignature;
    render();
  }
  updateSummary();
  if (result.message) say(result.message.replace(/[*_`]/g, ""));
  else if (result.board?.status === "won")
    say("All 52 cards placed. Your win and statistics are saved.");
  if (result.confirmation) showConfirmation(result.confirmation);
}
function updateSummary() {
  const b = model?.board;
  $("player").textContent = b?.label ?? "Your next deal";
  $("score").textContent = b
    ? `${b.foundations.reduce((n, f) => n + f.count, 0)}/52 · ${b.actions} action${b.actions === 1 ? "" : "s"} · ${Math.floor(b.elapsed / 60000)}m ${Math.floor(b.elapsed / 1000) % 60}s`
    : "";
  $("assistance").textContent = b
    ? `${b.assisted ? "Practice / assisted" : "Fresh / unassisted"} · ${b.status} · Pass ${b.redeals + 1}`
    : "Your PM and group tables stay separate.";
}
function card(value, pile, count, index, movable = true) {
  const node = el("button", "playing-card");
  node.type = "button";
  node.id = `card-${pile}-${index}`;
  node.dataset.pile = pile;
  node.dataset.from = pile;
  node.dataset.count = String(count);
  node.dataset.unavailable = String(!movable);
  if (value === null) {
    node.classList.add("empty-slot");
    node.textContent = pile.startsWith("F")
      ? suits[Number(pile[1]) - 1]
      : pile === "W"
        ? "—"
        : "K";
    node.setAttribute(
      "aria-label",
      `${pile}, empty${pile.startsWith("T") ? ", Kings only" : pile.startsWith("F") ? `, ${suitNames[Number(pile[1]) - 1]}` : " waste"}`,
    );
    delete node.dataset.from;
  } else {
    const suit = Math.floor(value / 13);
    node.classList.toggle("red", suit % 2 === 1);
    const corner = el("span", "card-corner");
    corner.append(
      el("span", "", ranks[value % 13]),
      el("span", "", suits[suit]),
    );
    node.append(corner, el("span", "card-symbol", suits[suit]));
    node.setAttribute(
      "aria-label",
      `${pile}: ${name(value)}${count > 1 ? ` and ${count - 1} cards below` : ""}`,
    );
  }
  node.setAttribute("aria-pressed", "false");
  return node;
}
function pile(id, label) {
  const node = el("div", "pile");
  node.dataset.pile = id;
  node.append(el("p", "pile-label", label));
  return node;
}
function render() {
  const focusId = document.activeElement?.id;
  const b = model.board,
    active = b?.status === "active";
  $("empty").hidden = !!b;
  $("table").hidden = !b;
  $("draw").dataset.unavailable = String(
    !active || (!b.stock && !b.wasteCount),
  );
  $("draw").textContent = b && !b.stock ? "Recycle" : "Draw";
  $("undo").dataset.unavailable = String(!model.undo);
  $("redo").dataset.unavailable = String(!model.redo);
  $("hint").dataset.unavailable = String(!active);
  if (!b) return;
  const upper = [],
    stock = pile("S", `S ${b.stock}`),
    slot = el("div", "pile-slot");
  const draw = el(
    "button",
    `playing-card ${b.stock ? "card-back" : "empty-slot"}`,
    b.stock ? "" : "↻",
  );
  draw.type = "button";
  draw.dataset.draw = "true";
  draw.dataset.unavailable = String(!active || (!b.stock && !b.wasteCount));
  draw.setAttribute(
    "aria-label",
    b.stock
      ? `Draw ${b.mode} from stock, ${b.stock} remaining`
      : `Recycle ${b.wasteCount} waste cards`,
  );
  slot.append(draw);
  stock.append(slot);
  upper.push(stock);
  const waste = pile("W", `W ${b.wasteCount}`),
    fan = el(
      "div",
      `pile-slot${b.mode === 3 && b.waste.length ? " waste-fan" : ""}`,
    );
  if (!b.waste.length) fan.append(card(null, "W", 1, 0, false));
  else
    b.waste.forEach((value, i) => {
      const top = i === b.waste.length - 1,
        node = card(value, "W", 1, i, active && top);
      node.style.setProperty("--fan-x", `${i * 5}px`);
      if (!top) {
        node.tabIndex = -1;
        node.setAttribute("aria-hidden", "true");
        delete node.dataset.from;
      }
      fan.append(node);
    });
  waste.append(fan);
  upper.push(waste, el("div", "table-spacer"));
  b.foundations.forEach((f, i) => {
    const id = `F${i + 1}`,
      node = pile(id, `${id} ${suits[i]}`),
      slot = el("div", "pile-slot");
    slot.append(card(f.top, id, 1, 0, active));
    node.append(slot);
    upper.push(node);
  });
  $("upper").replaceChildren(...upper);
  $("tableau").replaceChildren(
    ...b.tableau.map((t, col) => {
      const id = `T${col + 1}`,
        node = pile(id, id),
        stack = el("div", "tableau-stack");
      const shown = t.cards.slice(t.hidden),
        offset = t.hidden ? 24 : 0;
      const step =
        parseFloat(getComputedStyle(app).getPropertyValue("--card-step")) ||
        Math.max(25, Math.min(38, innerWidth * 0.048));
      const actualStep = Number.isFinite(step) && step > 0 ? step : 25;
      if (t.hidden) {
        const back = el("div", "playing-card card-back");
        back.style.setProperty("--card-y", "0px");
        back.setAttribute("aria-label", `${t.hidden} face-down cards`);
        stack.append(back, el("span", "hidden-count", String(t.hidden)));
      }
      shown.forEach((value, i) => {
        const node = card(value, id, shown.length - i, i, active);
        node.style.setProperty("--card-y", `${offset + i * actualStep}px`);
        stack.append(node);
      });
      if (!shown.length && !t.hidden)
        stack.append(card(null, id, 1, 0, active));
      const gap = parseFloat(getComputedStyle($("tableau")).columnGap) || 4;
      const width = Math.max(30, ($("tableau").clientWidth - 6 * gap) / 7);
      stack.style.height = `${offset + Math.max(0, shown.length - 1) * actualStep + width / 0.71 + 4}px`;
      node.append(stack);
      return node;
    }),
  );
  updateSelection();
  if (focusId) document.getElementById(focusId)?.focus({ preventScroll: true });
}
function matchingMoves() {
  return selected
    ? model.moves.filter(
        (m) => m.from === selected.from && m.count === selected.count,
      )
    : [];
}
function updateSelection() {
  const moves = matchingMoves();
  document.querySelectorAll(".card-table .playing-card").forEach((node) => {
    const on =
      selected &&
      node.dataset.from === selected.from &&
      Number(node.dataset.count) >= 1 &&
      Number(node.dataset.count) <= selected.count;
    node.classList.toggle("selected", !!on);
    node.setAttribute("aria-pressed", String(!!on));
  });
  document.querySelectorAll(".card-table .pile").forEach((node) =>
    node.classList.toggle(
      "drop-target",
      moves.some((m) => m.to === node.dataset.pile),
    ),
  );
  $("selection").textContent = selected
    ? `${selected.label} selected. ${moves.length ? "Tap a highlighted pile, or drag to it." : "No legal destination. Choose another card or draw."}`
    : "Tap a face-up card, then a highlighted destination. You can also drag cards.";
}
function activate(node) {
  if (busy || stale || !model?.board || model.board.status !== "active") return;
  const pile = node.closest("[data-pile]")?.dataset.pile;
  const move = matchingMoves().find((m) => m.to === pile);
  if (move) return perform(move.command.split(" "));
  const source = node.closest("[data-from]");
  if (!source || source.dataset.unavailable === "true") {
    selected = null;
    return updateSelection();
  }
  const from = source.dataset.from,
    count = Number(source.dataset.count);
  selected =
    selected?.from === from && selected.count === count
      ? null
      : { from, count, label: source.getAttribute("aria-label") };
  updateSelection();
}
async function perform(args) {
  if (busy || stale) return;
  busy = true;
  clearTimeout(timer);
  lock();
  endDrag();
  say("Saving…");
  const expected = model.board
    ? { id: model.board.id, revision: model.board.revision }
    : null;
  try {
    const result = await request("action", {
      args,
      expected,
      requestId: requestId(),
      sentAt: Date.now(),
    });
    apply(result);
    if (["stats", "top", "hint"].includes(args[0])) {
      const pagination =
        args[0] === "top" && /page (\d+)\/(\d+)/i.exec(result.message ?? "");
      const navigation = [];
      if (pagination && Number(pagination[2]) > 1) {
        const page = Number(pagination[1]),
          pages = Number(pagination[2]);
        for (const [label, next] of [
          ["Previous", page === 1 ? pages : page - 1],
          ["Next", page === pages ? 1 : page + 1],
        ])
          navigation.push(
            actionButton(label, () => {
              $("dialog").close();
              void perform(["top", args[1] ?? "1", String(next)]);
            }),
          );
      }
      dialog(
        args[0] === "stats"
          ? "Your statistics"
          : args[0] === "top"
            ? "Chat leaderboard"
            : "Hint · practice",
        (result.message ?? "").replaceAll("*", ""),
        navigation,
      );
    }
  } catch (error) {
    failure(error);
    if ([400, 409].includes(error.status)) {
      const message = error.message;
      try {
        apply(await request("state"));
        say(`${message} Your latest board is shown.`, true);
      } catch (refreshError) {
        failure(refreshError);
      }
    }
  } finally {
    busy = false;
    lock();
    schedule();
  }
}
function showConfirmation(pending) {
  if ($("dialog").open && $("dialog").dataset.confirmation === pending.token)
    return;
  const verb =
    pending.action === "quit"
      ? "End game"
      : pending.action === "restart"
        ? "Replay deal"
        : `Start Draw ${pending.mode}`;
  const text =
    pending.action === "quit"
      ? "End this attempt? It will count as abandoned."
      : pending.action === "restart"
        ? "Replace your progress with the same deal? This replay counts as assisted practice."
        : "Replace your current progress with a fresh deal? The unfinished attempt will count as abandoned.";
  dialog(verb, text);
  $("dialog-actions").replaceChildren(
    actionButton("Keep board", () => {
      $("dialog").close();
      void perform(["cancel"]);
    }),
    actionButton(
      verb,
      () => {
        $("dialog").close();
        void perform(["confirm", pending.token]);
      },
      true,
    ),
  );
  $("dialog").dataset.confirmation = pending.token;
  $("dialog-actions").firstElementChild.focus();
}
function menu() {
  const b = model?.board;
  dialog(
    "Your table",
    "New deals use a fresh shuffle. Hints, Undo, Auto finish and same-deal replays count as practice.",
    [
      actionButton("New Draw 1", () => {
        $("dialog").close();
        void perform(["new", "1"]);
      }),
      actionButton("New Draw 3", () => {
        $("dialog").close();
        void perform(["new", "3"]);
      }),
      ...(b
        ? [
            actionButton("Replay deal", () => {
              $("dialog").close();
              void perform(["restart"]);
            }),
          ]
        : []),
      ...(b?.status === "active"
        ? [
            actionButton("End game", () => {
              $("dialog").close();
              void perform(["quit"]);
            }),
          ]
        : []),
      ...(model?.auto
        ? [
            actionButton("Auto finish · practice", () => {
              $("dialog").close();
              void perform(["auto"]);
            }),
          ]
        : []),
      actionButton("My statistics", () => {
        $("dialog").close();
        void perform(["stats"]);
      }),
      actionButton("Draw 1 leaderboard", () => {
        $("dialog").close();
        void perform(["top", "1"]);
      }),
      actionButton("Draw 3 leaderboard", () => {
        $("dialog").close();
        void perform(["top", "3"]);
      }),
    ],
  );
}
$("table").addEventListener("click", (event) => {
  if (suppressClick) {
    suppressClick = false;
    return;
  }
  if (event.target.closest("[data-draw]")) return void perform(["draw"]);
  activate(event.target);
});
$("draw").addEventListener("click", () => void perform(["draw"]));
for (const action of ["undo", "redo", "hint"])
  $(action).addEventListener("click", () => void perform([action]));
$("more").addEventListener("click", menu);
document
  .querySelectorAll("[data-new]")
  .forEach((button) =>
    button.addEventListener(
      "click",
      () => void perform(["new", button.dataset.new]),
    ),
  );
$("help").addEventListener("click", () =>
  dialog(
    "How to play",
    "Move all 52 cards to the four suit foundations, Ace to King.\n\nTap an exposed card (or the first card of a run), then a highlighted destination. Dragging works too.\n\nColumns build down with alternating red and black cards. Empty columns accept only Kings. Only the top waste card is playable. Tap the stock to draw, then recycle when empty.\n\n" +
      "Use More for new deals, replay, statistics and leaderboards. Fresh unassisted wins qualify for this chat's ranking. Every accepted action is saved with your bot. " +
      "Undo, hints, replay and Auto finish mark the attempt as practice. A random deal may be unwinnable.",
  ),
);
$("retry").addEventListener("click", () => void refresh());
$("dialog").addEventListener("cancel", (event) => {
  if ($("dialog").dataset.confirmation && model?.confirmation && !busy) {
    event.preventDefault();
    $("dialog").close();
    void perform(["cancel"]);
  }
});
$("copy-approval").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText($("approval-command").textContent);
    say("Command copied. Send it in the same WhatsApp chat.");
  } catch {
    say("Select and copy the command above, then send it in WhatsApp.");
  }
});
$("disconnect").addEventListener("click", () =>
  dialog(
    "Disconnect browser",
    "Your saved game stays with your bot. A new WhatsApp play link will be needed to return.",
    [
      actionButton(
        "Disconnect",
        async () => {
          if (busy) return;
          busy = true;
          lock();
          try {
            await request("logout");
            model = null;
            csrf = "";
            $("game").hidden = true;
            $("disconnect").hidden = true;
            $("dialog").close();
            failure(
              Object.assign(
                new Error("Browser disconnected. Your game is saved."),
                { status: 401 },
              ),
            );
          } catch (error) {
            $("dialog").close();
            failure(error);
          } finally {
            busy = false;
            lock();
          }
        },
        true,
      ),
    ],
  ),
);
function endDrag() {
  if (drag?.ghost) drag.ghost.remove();
  drag = null;
}
$("table").addEventListener("pointerdown", (event) => {
  const node = event.target.closest("[data-from]");
  if (
    !node ||
    node.disabled ||
    busy ||
    stale ||
    (event.pointerType === "mouse" && event.button !== 0)
  )
    return;
  drag = {
    node,
    id: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    from: node.dataset.from,
    count: Number(node.dataset.count),
  };
});
document.addEventListener(
  "pointermove",
  (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    if (
      !drag.ghost &&
      Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 8
    )
      return;
    if (!drag.ghost) {
      selected = {
        from: drag.from,
        count: drag.count,
        label: drag.node.getAttribute("aria-label"),
      };
      updateSelection();
      const ghost = el("div", "drag-cards");
      const nodes = [
        ...drag.node.parentElement.querySelectorAll("[data-from]"),
      ].filter((n) => Number(n.dataset.count) <= drag.count);
      nodes.forEach((n, i) => {
        const clone = n.cloneNode(true);
        clone.removeAttribute("id");
        clone.setAttribute("aria-hidden", "true");
        clone.style.setProperty("--card-y", `${i * 24}px`);
        ghost.append(clone);
      });
      ghost.style.width = `${drag.node.getBoundingClientRect().width}px`;
      app.append(ghost);
      drag.ghost = ghost;
    }
    event.preventDefault();
    drag.ghost.style.left = `${event.clientX}px`;
    drag.ghost.style.top = `${event.clientY}px`;
  },
  { passive: false },
);
document.addEventListener("pointerup", (event) => {
  if (!drag || event.pointerId !== drag.id) return;
  const moved = !!drag.ghost;
  const destination = document
    .elementFromPoint(event.clientX, event.clientY)
    ?.closest("[data-pile]")?.dataset.pile;
  endDrag();
  if (moved) {
    suppressClick = true;
    setTimeout(() => {
      suppressClick = false;
    }, 0);
    const move = matchingMoves().find((m) => m.to === destination);
    if (move) void perform(move.command.split(" "));
    else say("That is not a legal destination. Your cards have not moved.");
  }
});
document.addEventListener("pointercancel", endDrag);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    selected = null;
    endDrag();
    updateSelection();
  }
});
document.addEventListener("visibilitychange", () => {
  clearTimeout(timer);
  if (!document.hidden && !stale) void refresh();
  else endDrag();
});
window.addEventListener("online", () => {
  if (session && !busy) void refresh();
});
window.addEventListener("offline", () =>
  failure(new Error("You appear to be offline.")),
);
let resize;
window.addEventListener("resize", () => {
  clearTimeout(resize);
  resize = setTimeout(() => {
    if (model?.board && !busy) render();
  }, 150);
});
async function start() {
  if (!session || busy) return;
  busy = true;
  say("Connecting to your table…");
  lock();
  try {
    const result = launch
      ? await request("claim", { ticket: launch[2] })
      : await request("state");
    launch = null;
    apply(result);
    say(
      result.pending
        ? "Confirm the command below in WhatsApp."
        : "Your saved table is ready.",
    );
  } catch (error) {
    launch = null;
    failure(error);
  } finally {
    busy = false;
    lock();
    schedule();
  }
}
if (session) await start();
