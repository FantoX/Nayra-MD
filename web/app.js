const $ = (id) => document.getElementById(id);
const botName = document.documentElement.dataset.botName || "Nayra";
const productName = botName === "Nayra" ? "Project Nayra" : botName;
const csvSlug =
  botName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "nayra";
const sections = {
  overview: [
    "Session overview",
    "Connection, runtime, and recovery at a glance.",
  ],
  usage: [
    "Daily command usage",
    "A daily view of group and private-chat commands. Counts use UTC.",
  ],
  groups: [
    "WhatsApp groups",
    "See where this session is active and manage its group access.",
  ],
  games: [
    "Games & leaderboards",
    "See active matches and top players for a group on this bot.",
  ],
  gallery: [
    "Card gallery",
    "Browse approved cards for this bot by title, creator and rarity.",
  ],
  moderation: [
    "Moderation",
    "One policy, shared by the dashboard and WhatsApp commands.",
  ],
  workflows: [
    "Community workflows",
    "Schedule announcements, review reports and manage saved group answers.",
  ],
  logs: [
    "Live session logs",
    "Search commands and errors by sender, group, or event.",
  ],
  environment: [
    "Environment",
    "Review operational overrides for this account before saving and restarting.",
  ],
  access: [
    "Panel access",
    "Give each person only the sessions and permissions they need.",
  ],
  audit: [
    "Activity history",
    "Persistent records of panel actions, including their outcomes.",
  ],
};
const needs = {
  environment: "environment",
  access: "accounts",
  workflows: "moderate",
  games: "groups",
};
const sectionNames = {
  overview: "Overview",
  usage: "Usage",
  groups: "Groups",
  games: "Games",
  gallery: "Gallery",
  moderation: "Moderation",
  workflows: "Workflows",
  logs: "Logs",
  environment: "Settings",
  access: "Access",
  audit: "History",
};
const sectionGroups = [
  ["Monitor", ["overview", "usage", "groups", "logs"]],
  ["Community", ["games", "gallery"]],
  ["Manage", ["moderation", "workflows", "environment", "access", "audit"]],
];
const state = {
  actor: null,
  csrf: null,
  sessions: [],
  selected: "",
  view: "overview",
  epoch: 0,
  controller: null,
  stream: null,
  streamRetry: null,
  streamAttempt: 0,
  poll: null,
  busy: false,
  stale: true,
  dirty: false,
  logRows: [],
  logSnapshot: null,
  logSearch: "",
  logFilter: "all",
  logConnected: false,
  loadedView: null,
  data: null,
  current: null,
  secret: null,
  phoneDraft: "",
  pairingMethod: "qr",
  pairingTimer: null,
  dialogAction: null,
  dialogFocus: null,
  day: new Date().toISOString().slice(0, 10),
  gameFilter: {
    session: "",
    group: "",
    kind: "",
    week: 0,
    draw: 1,
    period: "weekly",
  },
  galleryFilter: { q: "", creator: "", tier: "", page: 1 },
};
const can = (permission) => state.actor?.permissions.includes(permission);
const dateTime = (value) =>
  value
    ? new Date(value).toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "Not yet";
const memory = (value) =>
  Number.isFinite(value) ? `${(value / 1024 / 1024).toFixed(1)} MiB` : "—";
const text = (value) =>
  value === null || value === undefined ? "—" : String(value);
function node(tag, props = {}, children = []) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === "text") element.textContent = text(value);
    else if (key === "class") element.className = value;
    else if (key.startsWith("on"))
      element.addEventListener(key.slice(2).toLowerCase(), value);
    else if (
      ["disabled", "checked", "hidden", "open", "readOnly"].includes(key)
    )
      element[key] = Boolean(value);
    else element.setAttribute(key, value);
  }
  for (const child of [children].flat())
    if (child !== null && child !== undefined)
      element.append(
        typeof child === "string" ? document.createTextNode(child) : child,
      );
  return element;
}
const button = (
  label,
  handler,
  { intent = "secondary", permission, disabled = false, mutation = false } = {},
) =>
  node("button", {
    type: "button",
    class: `button ${intent}`,
    text: label,
    disabled: disabled || (permission && !can(permission)),
    ...(permission || mutation ? { "data-mutation": "" } : {}),
    onclick: handler,
  });
const help = (message) => node("p", { class: "help", text: message });
// Card tiers 1 to 6 as players see them in the chat.
const cardRarities = ["C", "R", "SR", "SSR", "UR", "UR+"];
function panel(title, description, children = []) {
  return node("section", { class: "panel" }, [
    node("div", { class: "section-heading" }, node("h2", { text: title })),
    description ? help(description) : null,
    ...children,
  ]);
}
function empty(title, description, action) {
  return node("div", { class: "panel empty-state" }, [
    node("h2", { text: title }),
    node("p", { text: description }),
    action,
  ]);
}
function notice(message, error = false) {
  $("notice").textContent = message;
  $("notice").classList.toggle("error", error);
}
function fieldError(input, error, message) {
  input.setAttribute("aria-invalid", String(Boolean(message)));
  error.textContent = message;
  if (message) input.focus();
}
async function api(
  path,
  { method = "GET", data, signal = state.controller?.signal } = {},
) {
  const response = await fetch(path, {
    method,
    credentials: "same-origin",
    signal,
    headers: {
      ...(method !== "GET"
        ? {
            "Content-Type": "application/json",
            "X-CSRF-Token": state.csrf ?? "",
          }
        : {}),
    },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  let value;
  try {
    value = await response.json();
  } catch {
    throw new Error(
      "The server did not return a valid response. Try refreshing.",
    );
  }
  if (response.status === 401 && path !== "/api/login") {
    lock(false);
    throw new Error("Your access expired. Sign in again.");
  }
  if (!response.ok) {
    const error = new Error(
      value.error ?? "The action could not be completed.",
    );
    error.status = response.status;
    throw error;
  }
  return value;
}
const endpoint = (operation) =>
  `/api/sessions/${encodeURIComponent(state.selected)}/${operation}`;
function clearPairing() {
  clearTimeout(state.pairingTimer);
  const image = $("qr-image");
  if (image) {
    image.removeAttribute("src");
    image.hidden = true;
  }
  if ($("qr-placeholder")) $("qr-placeholder").hidden = false;
  if ($("qr-frame")) $("qr-frame").dataset.code = "false";
  if ($("pair-expiry")) $("pair-expiry").hidden = true;
  const code = $("pair-code");
  if (code) code.textContent = "—";
  for (const data of [state.data, state.current])
    if (data) {
      data.qr = null;
      data.code = null;
    }
}
function clearSecrets() {
  state.secret = null;
  state.phoneDraft = "";
  state.pairingMethod = "qr";
  $("token").value = "";
  $("token").type = "password";
  $("show-token").textContent = "Show";
  $("show-token").setAttribute("aria-pressed", "false");
  clearPairing();
}
function lock(announce = true) {
  state.epoch++;
  state.controller?.abort();
  clearInterval(state.poll);
  closeStream();
  state.actor = null;
  state.csrf = null;
  state.logRows = [];
  state.logSnapshot = null;
  state.logSearch = "";
  state.logFilter = "all";
  state.logConnected = false;
  state.loadedView = null;
  state.dirty = false;
  state.busy = false;
  clearSecrets();
  state.data = null;
  state.current = null;
  if ($("action-dialog").open) $("action-dialog").close();
  $("dialog-fields").replaceChildren();
  $("add-bot").hidden = true;
  $("sections-toggle").setAttribute("aria-expanded", "false");
  $("console").hidden = true;
  $("unlock-panel").hidden = false;
  $("lock").hidden = true;
  $("identity").hidden = true;
  $("view-content").replaceChildren();
  document.title = `${productName} · Control panel`;
  if (announce) $("unlock-error").textContent = "Signed out.";
  $("token").focus();
}
const sectionPath = (id) =>
  `?session=${encodeURIComponent(state.selected)}&view=${id}`;
function openSection(event, id) {
  if (
    event.button ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  )
    return;
  event.preventDefault();
  void navigate(state.selected, id).then(() => {
    if (state.view === id && !$("action-dialog").open) $("view-title").focus();
  });
}
function sectionLink(id, label, props = {}) {
  return node("a", {
    ...props,
    href: sectionPath(id),
    text: label,
    onclick: (event) => openSection(event, id),
  });
}
function navigation() {
  $("section-nav").replaceChildren(
    ...sectionGroups.map(([label, ids]) =>
      node("div", { class: "nav-group" }, [
        node("p", { class: "nav-group-label", text: label }),
        ...ids
          .filter((id) => !needs[id] || can(needs[id]))
          .map((id) =>
            sectionLink(id, sectionNames[id], {
              "data-section": id,
              ...(id === state.view ? { "aria-current": "page" } : {}),
            }),
          ),
      ]),
    ),
  );
}
const sessionStatus = (item) =>
  (item?.lifecycle === "running" ? item.state : item?.lifecycle) ?? "loading";
const statusLabel = (item) => {
  const value = sessionStatus(item).replaceAll("-", " ");
  return value.charAt(0).toUpperCase() + value.slice(1);
};
function renderSessionPicker() {
  const select = $("session-select");
  if (
    [...select.options].map((item) => item.value).join() !==
    state.sessions.map((item) => item.session).join()
  )
    select.replaceChildren(
      ...state.sessions.map((item) => node("option", { value: item.session })),
    );
  for (const [index, item] of state.sessions.entries()) {
    const label = `${item.session} · ${statusLabel(item)}`;
    if (select.options[index].textContent !== label)
      select.options[index].textContent = label;
  }
  select.value = state.selected;
  const linked = state.sessions.filter(
    (item) => item.state === "connected",
  ).length;
  $("session-summary").textContent =
    `${state.sessions.length} session${state.sessions.length === 1 ? "" : "s"} · ${linked} connected${state.sessions.length >= 32 ? " · Bot limit reached" : ""}`;
  $("add-bot").hidden = !can("sessions");
  $("add-bot").disabled =
    state.busy || state.stale || state.sessions.length >= 32;
}
function setHeader() {
  $("console").dataset.view = state.view;
  $("overview-logs").hidden = state.view !== "overview";
  $("overview-logs").href = sectionPath("logs");
  const [title, description] = sections[state.view] ?? sections.overview;
  $("view-title").textContent = title;
  $("view-description").textContent = description;
  $("view-eyebrow").textContent = state.selected
    ? `Bot · ${state.selected}`
    : "Bots";
  document.title = `${title} · ${state.selected} · ${productName}`;
  const current = state.sessions.find(
    (item) => item.session === state.selected,
  );
  $("state").textContent = statusLabel(current);
  $("state").dataset.state = sessionStatus(current);
  $("permission-note").hidden = state.actor?.role !== "viewer";
  $("permission-note").textContent =
    "Read-only access. Ask the deployment owner for permission to take actions.";
}
async function showDialog({
  title,
  description,
  label,
  danger = false,
  run,
  fields = [],
  initialFocus,
  eyebrow = "Review action",
}) {
  state.dialogFocus = document.activeElement;
  state.dialogAction = run;
  $("dialog-title").textContent = title;
  $("dialog-description").textContent = description;
  $("dialog-eyebrow").textContent = eyebrow;
  $("dialog-fields").replaceChildren(...fields);
  $("action-dialog").dataset.entry = String(fields.length > 0);
  $("dialog-commit").textContent = label;
  $("dialog-commit").className = `button ${danger ? "danger" : "primary"}`;
  $("dialog-error").textContent = "";
  $("dialog-commit").disabled = false;
  $("dialog-cancel").disabled = false;
  $("action-dialog").showModal();
  (initialFocus ?? $("dialog-cancel")).focus();
}
function closeDialog() {
  if (state.busy) return;
  $("action-dialog").close();
  state.dialogAction = null;
  $("dialog-fields").replaceChildren();
  state.dialogFocus?.focus();
  renderSessionPicker();
}
async function perform(path, data = {}, success = "Changes saved.") {
  if (state.busy || state.stale)
    throw new Error("Wait for the panel to refresh before taking an action.");
  state.busy = true;
  const controls = [
    ...$("dialog-fields").querySelectorAll("input, select, textarea"),
    ...$("view-content").querySelectorAll("button, input, select, textarea"),
  ].filter((control) => !control.disabled);
  for (const control of controls) control.disabled = true;
  $("view-content").setAttribute("aria-busy", "true");
  try {
    const result = await api(path, { method: "POST", data, signal: undefined });
    if (success) notice(success);
    return result;
  } finally {
    state.busy = false;
    for (const control of controls)
      if (control.isConnected) control.disabled = false;
    $("view-content").setAttribute("aria-busy", "false");
  }
}
function addBot() {
  if (!can("sessions") || state.busy || state.stale) return;
  const actor = state.actor;
  if (state.dirty)
    return notice(
      "Save your changes or refresh this section before adding a bot.",
      true,
    );
  const input = node("input", {
    id: "bot-name",
    type: "text",
    required: "",
    maxlength: "32",
    autocomplete: "off",
    autocapitalize: "none",
    spellcheck: "false",
    "aria-describedby": "bot-name-help bot-name-error",
    "aria-invalid": "false",
  });
  const error = node("p", {
    id: "bot-name-error",
    class: "field-error",
    role: "alert",
  });
  input.addEventListener("input", () => fieldError(input, error, ""));
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && event.isComposing) event.preventDefault();
  });
  void showDialog({
    title: "Add bot",
    eyebrow: "New bot",
    label: "Add bot",
    initialFocus: input,
    description:
      "Give this bot a unique name. Next, choose Start connection to link its WhatsApp account with a QR or pairing code.",
    fields: [
      node("label", { for: input.id, text: "Bot name" }),
      input,
      node("p", {
        id: "bot-name-help",
        class: "help",
        text: "1–32 lowercase letters, digits or hyphens. For example: community-bot.",
      }),
      error,
    ],
    run: async () => {
      const name = input.value.trim();
      if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(name)) {
        fieldError(
          input,
          error,
          "Enter 1–32 lowercase letters, digits or hyphens, starting with a letter or digit.",
        );
        return false;
      }
      try {
        await perform(
          "/api/sessions",
          { name },
          `Bot ${name} added. Choose Start connection to link its WhatsApp account.`,
        );
        if (state.actor !== actor) return;
      } catch (err) {
        if ([400, 409].includes(err.status)) {
          fieldError(input, error, err.message);
          return false;
        }
        throw err;
      }
      const list = await api("/api/sessions", { signal: undefined });
      if (state.actor !== actor) return;
      state.sessions = list.sessions;
      state.actor.sessions = list.sessions.map((item) => item.session);
      state.dialogFocus = $("session-select");
      await navigate(name, "overview");
    },
  });
}
function confirmAction(
  title,
  description,
  label,
  path,
  data = {},
  danger = false,
) {
  void showDialog({
    title,
    description,
    label,
    danger,
    run: async () => {
      await perform(path, data, `${label} completed.`);
      state.dirty = false;
      await loadView();
    },
  });
}
async function navigate(session, view, replace = false) {
  if (state.busy) return notice("Wait for the current action to finish.");
  if (state.dirty)
    return showDialog({
      title: "Discard unsaved changes?",
      description:
        "Your changes have not been saved. Stay here to finish, or discard them before moving on.",
      label: "Discard changes",
      run: async () => {
        state.dirty = false;
        await navigate(session, view, replace);
      },
    });
  const switchSession = session !== state.selected || !state.stream;
  clearSecrets();
  state.selected = session;
  state.view = Object.hasOwn(sections, view) ? view : "overview";
  const query = `?session=${encodeURIComponent(state.selected)}&view=${state.view}`;
  if (replace) history.replaceState(null, "", query);
  else history.pushState(null, "", query);
  renderSessionPicker();
  navigation();
  $("sections-toggle").setAttribute("aria-expanded", "false");
  setHeader();
  if (switchSession) connectStream();
  await loadView();
}
function closeStream() {
  clearTimeout(state.streamRetry);
  state.streamRetry = null;
  state.stream?.close();
  state.stream = null;
}
function parseStreamJSON(event, valid) {
  try {
    const value = JSON.parse(event.data);
    return valid(value) ? value : null;
  } catch {
    return null;
  }
}
const isLogRow = (row) =>
  Boolean(row) &&
  typeof row === "object" &&
  !Array.isArray(row) &&
  Number.isFinite(row.id) &&
  (typeof row.event === "string" || typeof row.msg === "string");
const isSessionRow = (row) =>
  Boolean(row) && typeof row === "object" && typeof row.session === "string";
function connectStream() {
  closeStream();
  state.logRows = [];
  state.logSnapshot = null;
  state.logSearch = "";
  state.logFilter = "all";
  state.logConnected = false;
  state.streamAttempt = 0;
  const selected = state.selected;
  const connect = () => {
    if (!state.actor || state.selected !== selected) return;
    const stream = new EventSource(
      `/api/events?session=${encodeURIComponent(selected)}`,
    );
    state.stream = stream;
    stream.addEventListener("history", (event) => {
      if (stream !== state.stream) return;
      const rows = parseStreamJSON(event, Array.isArray);
      if (!rows) return;
      state.logRows = rows.filter(isLogRow).slice(-500);
      if (state.logSnapshot) renderLogState();
      else renderLogs();
    });
    stream.addEventListener("log", (event) => {
      if (stream !== state.stream) return;
      const row = parseStreamJSON(event, isLogRow);
      if (!row) return;
      if (row.id <= (state.logRows.at(-1)?.id ?? 0)) return;
      state.logRows.push(row);
      if (state.logRows.length > 500) state.logRows.shift();
      if (state.logSnapshot) renderLogState();
      else renderLogs();
    });
    stream.addEventListener("sessions", (event) => {
      if (stream !== state.stream) return;
      const sessions = parseStreamJSON(
        event,
        (value) => Array.isArray(value) && value.every(isSessionRow),
      );
      if (!sessions) return;
      state.sessions = sessions;
      state.actor.sessions = sessions.map((item) => item.session);
      renderSessionPicker();
      setHeader();
    });
    stream.addEventListener("expired", () => {
      if (stream === state.stream) lock(false);
    });
    stream.onerror = () => {
      if (stream !== state.stream) return;
      state.logConnected = false;
      renderLogState();
      stream.close();
      if (state.stream === stream) state.stream = null;
      const delay =
        Math.min(30_000, 1000 * 2 ** Math.min(state.streamAttempt++, 5)) +
        Math.floor(Math.random() * 500);
      state.streamRetry = setTimeout(() => {
        state.streamRetry = null;
        if (state.actor && state.selected === selected && !state.stream)
          connect();
      }, delay);
    };
    stream.onopen = () => {
      if (stream !== state.stream) return;
      state.streamAttempt = 0;
      state.logConnected = true;
      renderLogState();
    };
  };
  connect();
}
async function loadView({ quiet = false } = {}) {
  if (
    !state.actor ||
    state.busy ||
    (quiet &&
      ($("action-dialog").open ||
        ["workflows", "games", "gallery"].includes(state.view)))
  )
    return;
  state.controller?.abort();
  state.controller = new AbortController();
  const epoch = ++state.epoch;
  const key = `${state.selected}:${state.view}`;
  const sameView = key === state.loadedView;
  $("refresh").disabled = true;
  $("view-content").setAttribute("aria-busy", "true");
  if (!sameView) {
    state.loadedView = null;
    state.stale = true;
    renderSessionPicker();
    notice("");
    $("view-content").replaceChildren(
      empty(
        "Loading session data",
        "Reading the current state from your deployment.",
      ),
    );
  }
  try {
    if (needs[state.view] && !can(needs[state.view])) {
      state.stale = false;
      return $("view-content").replaceChildren(
        empty(
          "This section needs additional access",
          "Your current panel role cannot manage this setting.",
          button("Open session overview", () =>
            navigate(state.selected, "overview"),
          ),
        ),
      );
    }
    let data;
    if (state.view === "overview") data = await api(endpoint("status"));
    else if (state.view === "moderation") data = await api(endpoint("policy"));
    else if (state.view === "usage") {
      const day = encodeURIComponent(state.day);
      const daily = await api(`${endpoint("usage")}?day=${day}`);
      const weekly = await api(`${endpoint("usage-week")}?day=${day}`);
      data = { ...daily, weekly: weekly.rows };
    } else if (state.view === "games") {
      const filter = state.gameFilter;
      if (filter.session !== state.selected) {
        filter.session = state.selected;
        filter.group = "";
        filter.week = 0;
      }
      const { groups } = await api(endpoint("groups")).catch((error) => {
        if (error.status === 409) return { groups: [] };
        throw error;
      });
      if (epoch !== state.epoch) return;
      filter.group = groups.some((group) => group.id === filter.group)
        ? filter.group
        : (groups[0]?.id ?? "");
      const detail = filter.group
        ? await api(
            endpoint("games") +
              "?" +
              new URLSearchParams({ group: filter.group, week: filter.week }),
          )
        : null;
      data = { groups, detail };
    } else if (state.view === "gallery") {
      const params = new URLSearchParams(state.galleryFilter);
      data = await api(endpoint("gallery") + "?" + params);
      if (epoch === state.epoch) state.galleryFilter.page = data.page;
    } else if (state.view === "workflows") {
      const path = endpoint("workflows");
      const schedules = await api(path);
      const reports = await api(path + "?kind=reports");
      const groups = await api(endpoint("groups")).catch((error) => {
        if (error.status === 409) return { groups: [] };
        throw error;
      });
      data = {
        schedules: schedules.rows,
        reports: reports.rows,
        groups: groups.groups,
      };
    } else if (state.view === "groups")
      data = await api(`${endpoint("groups")}?refresh=true`);
    else if (state.view === "environment")
      data = await api(endpoint("environment"));
    else if (state.view === "access") data = await api("/api/access");
    else if (state.view === "audit")
      data = await api(`/api/audit?day=${encodeURIComponent(state.day)}`);
    else
      data = await api(
        `/api/logs?session=${encodeURIComponent(state.selected)}`,
      );
    if (epoch !== state.epoch || !state.actor) return;
    state.stale = false;
    for (const control of document.querySelectorAll("[data-stale-disabled]")) {
      control.disabled = false;
      control.removeAttribute("data-stale-disabled");
    }
    state.data = data;
    const preserveFocus =
      quiet &&
      sameView &&
      state.view === "overview" &&
      data.state === state.current?.state &&
      data.lifecycle === state.current?.lifecycle &&
      document.activeElement?.closest(
        "#phone-form, #plugin-directory, .inline-details, .method-switch",
      );
    if (state.view === "overview") {
      state.current = data;
      state.sessions = state.sessions.map((row) =>
        row.session === state.selected
          ? { ...row, state: data.state, lifecycle: data.lifecycle }
          : row,
      );
    }
    if (state.view === "logs" && sameView && $("log-lines")) {
      mergeLogRows(data.rows ?? []);
      renderLogs();
    } else if (!preserveFocus && (!quiet || !state.dirty)) renderView(data);
    if (state.view === "overview") refreshPairing(data);
    state.loadedView = key;
    renderSessionPicker();
    setHeader();
    $("freshness").textContent =
      `Updated ${new Date().toLocaleTimeString()} · ${Intl.DateTimeFormat().resolvedOptions().timeZone}`;
    if ($("notice").classList.contains("error")) notice("");
  } catch (error) {
    if (error.name === "AbortError" || epoch !== state.epoch || !state.actor)
      return;
    state.stale = error.status !== 409;
    if (state.stale) {
      clearPairing();
      for (const control of $("view-content").querySelectorAll(
        'button[data-mutation]:not(:disabled), button[type="submit"]:not(:disabled)',
      )) {
        control.disabled = true;
        control.setAttribute("data-stale-disabled", "");
      }
    }
    renderSessionPicker();
    notice(error.message, true);
    if (!sameView || error.status === 409) {
      state.loadedView = null;
      $("view-content").replaceChildren(
        empty(
          state.view === "groups" && error.status === 409
            ? "Connect to load your groups"
            : "Could not load this section",
          error.message,
          button("Try again", () => loadView()),
        ),
      );
    } else {
      $("freshness").textContent =
        "Refresh failed. Showing the last loaded data.";
    }
  } finally {
    if (epoch === state.epoch) {
      $("refresh").disabled = false;
      $("view-content").setAttribute("aria-busy", "false");
    }
  }
}
function refreshPairing(data) {
  clearTimeout(state.pairingTimer);
  const image = $("qr-image");
  if (!image || !data) return;
  const remaining = Number(data.expiresAt) - Date.now();
  const qr = remaining > 0 && data.qr;
  const code = remaining > 0 && data.code;
  image.hidden = !qr;
  if (qr) image.src = qr;
  else image.removeAttribute("src");
  $("qr-frame").dataset.code = String(Boolean(qr));
  $("qr-placeholder").hidden = Boolean(qr);
  $("pair-code").textContent = code || "— — — —";
  $("pair-expiry").hidden = remaining <= 0;
  $("pair-expiry").textContent =
    remaining > 0 ? `Pairing expires ${dateTime(data.expiresAt)}.` : "";
  $("pair-submit").disabled = remaining <= 0 || state.stale || state.busy;
  if (remaining > 0) {
    state.pairingTimer = setTimeout(() => refreshPairing(data), remaining + 1);
  }
}
function facts(items) {
  return node(
    "dl",
    { class: "facts" },
    items.map(([label, value]) =>
      node("div", {}, [
        node("dt", { text: label }),
        node("dd", { text: value }),
      ]),
    ),
  );
}
function renderOverview(data) {
  const prefix = data.prefix ?? "-";
  const running = data.lifecycle === "running";
  const blocked = state.stale || state.busy;
  const lifecycle = can("lifecycle")
    ? node(
        "div",
        { class: "action-bar" },
        running
          ? [
              button(
                "Restart worker",
                () =>
                  confirmAction(
                    `Restart ${state.selected}?`,
                    "Active commands will stop while this worker restarts.",
                    "Restart worker",
                    endpoint("reboot"),
                  ),
                { permission: "lifecycle", disabled: blocked },
              ),
              button(
                "Stop worker",
                () =>
                  confirmAction(
                    `Stop ${state.selected}?`,
                    "Disconnect and stop this worker. Credentials and bot data stay saved.",
                    "Stop worker",
                    endpoint("stop"),
                    {},
                    true,
                  ),
                {
                  permission: "lifecycle",
                  intent: "danger-outline",
                  disabled: blocked,
                },
              ),
            ]
          : [
              button(
                "Start worker",
                () =>
                  confirmAction(
                    `Start ${state.selected}?`,
                    "Start this account's isolated process. Its saved connection preference is preserved.",
                    "Start worker",
                    endpoint("start"),
                  ),
                { permission: "lifecycle", disabled: blocked },
              ),
            ],
      )
    : null;
  const recovery = node(
    "details",
    {
      id: "recovery-details",
      class: "inline-details",
      open: $("recovery-details")?.open ?? false,
    },
    [
      node("summary", { text: "Encrypted recovery" }),
      facts([
        ["Auth encryption", "AES-256-GCM"],
        ["Restored this connection", data.auth?.restored ? "Yes" : "Not yet"],
        ["Last credential save", dateTime(data.auth?.lastSavedAt)],
      ]),
      help(
        "To move hosts, first stop this worker. Use the same database, session name, and AUTH_KEY on the new host.",
      ),
    ],
  );
  const runtime = panel(
    "Session runtime",
    running ? `Worker running · PID ${text(data.pid)}` : statusLabel(data),
    [
      node(
        "dl",
        { class: "runtime-counts" },
        [
          ["Completed", data.stats?.processed ?? 0],
          ["Dropped", data.stats?.dropped ?? 0],
          ["Failed", data.stats?.failed ?? 0],
        ].map(([label, value]) =>
          node("div", {}, [
            node("dt", { text: label }),
            node("dd", { text: Number(value).toLocaleString() }),
          ]),
        ),
      ),
      facts([
        ["Command prefix", prefix],
        ["Database", data.database],
        ["Memory · RSS", memory(data.memory?.rss)],
        [
          "Uptime",
          running
            ? `${Math.floor(data.uptime / 60)}m ${data.uptime % 60}s`
            : "Stopped",
        ],
        ["Process restarts", data.restarts ?? 0],
      ]),
      lifecycle,
      recovery,
    ],
  );
  const children = [];
  if (data.lastError)
    children.push(
      node("div", { class: "overview-error" }, [
        node("p", {
          class: "notice error",
          text: `Worker needs attention · ${data.lastError}`,
        }),
        sectionLink("logs", "Open logs"),
      ]),
    );
  children.push(
    node("div", { class: "overview-grid" }, [renderPairing(data), runtime]),
    renderPluginDirectory(data, prefix, running, blocked),
  );
  return children;
}
function renderPluginDirectory(data, prefix, running, blocked) {
  const prior = $("plugin-directory");
  const opened = new Set(
    [...(prior?.querySelectorAll("li details[open]") ?? [])].map(
      (row) => row.dataset.plugin,
    ),
  );
  const search = node("input", {
    id: "plugin-search",
    type: "search",
    placeholder: "Plugin or command",
    "aria-label": "Search installed plugins and commands",
    value: $("plugin-search")?.value ?? "",
    oninput: filter,
  });
  const clear = button("Clear search", () => {
    search.value = "";
    filter();
    search.focus();
  });
  const rows = (data.plugins ?? []).map((plugin) => {
    const names = plugin.commands.flatMap((command) => {
      if (typeof command === "string") return [command];
      return [command?.name, ...(command?.aliases ?? [])].filter(Boolean);
    });
    return node(
      "li",
      { "data-search": [plugin.id, ...names].join(" ").toLowerCase() },
      [
        node(
          "details",
          { "data-plugin": plugin.id, open: opened.has(plugin.id) },
          [
            node("summary", {}, [
              node("strong", { text: plugin.id }),
              node("span", {
                text: `${plugin.commands.length} commands · ${plugin.loaded ? "loaded" : "on demand"}`,
              }),
            ]),
            node(
              "div",
              { class: "plugin-commands" },
              names.map((name) => node("code", { text: `${prefix}${name}` })),
            ),
          ],
        ),
      ],
    );
  });
  const status = help("");
  function filter() {
    const value = search.value.trim().toLowerCase();
    const query = value.startsWith(prefix) ? value.slice(prefix.length) : value;
    let visible = 0;
    for (const row of rows) {
      row.hidden = !row.dataset.search.includes(query);
      if (!row.hidden) visible++;
    }
    clear.hidden = !search.value;
    status.textContent = visible
      ? `${visible} of ${rows.length} plugins`
      : rows.length
        ? "No plugins or commands match."
        : "No plugins are installed.";
  }
  filter();
  return node(
    "details",
    {
      id: "plugin-directory",
      class: "panel plugin-directory",
      open: prior?.open ?? false,
    },
    [
      node("summary", {}, [
        node("strong", { text: "Installed plugins" }),
        node("span", { class: "small-label", text: String(rows.length) }),
      ]),
      node("div", { class: "table-toolbar" }, [
        node("div", { class: "search-field" }, [search, clear]),
        can("lifecycle")
          ? button(
              "Reload plugins",
              async () => {
                try {
                  await perform(
                    endpoint("reload"),
                    {},
                    "Plugin list reloaded.",
                  );
                  await loadView();
                } catch (error) {
                  notice(error.message, true);
                }
              },
              { permission: "lifecycle", disabled: !running || blocked },
            )
          : null,
      ]),
      status,
      node("ul", { class: "plugin-list" }, rows),
    ],
  );
}
function renderPairing(data) {
  const allowed = can("pair");
  const waiting = data.state === "awaiting-pairing";
  const connected = data.state === "connected";
  const connecting = ["connecting", "reconnecting"].includes(data.state);
  const blocked = state.stale || state.busy;
  const disconnect = () =>
    button(
      "Disconnect",
      () =>
        confirmAction(
          `Disconnect ${state.selected}?`,
          "Stop its WhatsApp connection while keeping the worker and encrypted credentials available.",
          "Disconnect",
          endpoint("disconnect"),
        ),
      { permission: "pair", disabled: blocked },
    );
  if (!waiting || !allowed) {
    const startConnection =
      allowed &&
      !connected &&
      !connecting &&
      button(
        "Start connection",
        async () => {
          try {
            await perform(endpoint("connect"), {}, "Connection started.");
            await loadView();
          } catch (error) {
            notice(error.message, true);
          }
        },
        { intent: "primary", permission: "pair", disabled: blocked },
      );
    return panel("WhatsApp connection", null, [
      node("div", { class: "connection-band", "data-state": data.state }, [
        node("div", { class: "connection-title" }, [
          node("span", { class: "status-dot", "aria-hidden": "true" }),
          node("strong", {
            text: connected
              ? "Connected to WhatsApp"
              : waiting
                ? "Waiting for device pairing"
                : connecting
                  ? "Connecting to WhatsApp"
                  : "WhatsApp is offline",
          }),
        ]),
        help(
          connected
            ? "This linked device can receive commands."
            : waiting
              ? "Ask an owner or operator to link this bot."
              : connecting
                ? "The worker is opening its WhatsApp connection."
                : allowed
                  ? "Start a connection to restore this device or pair it again."
                  : "Ask an owner or operator to connect this bot.",
        ),
      ]),
      node("div", { class: "pair-actions" }, [
        startConnection || null,
        allowed && (connected || connecting) ? disconnect() : null,
      ]),
      connected && can("logout")
        ? node(
            "details",
            {
              id: "device-details",
              class: "inline-details",
              open: $("device-details")?.open ?? false,
            },
            [
              node("summary", { text: "Linked device options" }),
              help(
                "Logging out removes this device’s saved WhatsApp credentials.",
              ),
              button(
                "Log out linked device",
                () =>
                  confirmAction(
                    `Log out ${state.selected}?`,
                    "WhatsApp will revoke this linked device and its saved credentials will be removed. Pairing again will be required. Bot policies and usage remain saved.",
                    "Log out device",
                    endpoint("logout"),
                    { confirmed: true },
                    true,
                  ),
                {
                  intent: "danger-outline",
                  permission: "logout",
                  disabled: blocked,
                },
              ),
            ],
          )
        : null,
    ]);
  }
  const image = node("img", {
    id: "qr-image",
    width: "256",
    height: "256",
    alt: "Scan this QR code in WhatsApp Linked devices",
    hidden: true,
  });
  const qrPanel = node("div", { id: "qr-panel", class: "pairing-stage" }, [
    node(
      "div",
      {
        class: "qr-frame",
        "data-code": "false",
        id: "qr-frame",
      },
      [
        image,
        node(
          "div",
          {
            id: "qr-placeholder",
            class: "qr-placeholder",
          },
          [
            node("strong", { text: "Waiting for a QR code" }),
            help("Keep this page open or link with a phone number."),
          ],
        ),
      ],
    ),
    help(
      "Open Linked devices from Settings or the ⋮ menu in WhatsApp. Tap Link a device.",
    ),
  ]);
  const phoneError = node("p", {
    id: "phone-error",
    class: "field-error",
    role: "alert",
  });
  const phone = node("input", {
    id: "phone",
    type: "tel",
    inputmode: "numeric",
    autocomplete: "tel",
    placeholder: "919876543210",
    "aria-describedby": "phone-help phone-error",
    value: state.phoneDraft,
    oninput() {
      state.phoneDraft = phone.value;
    },
  });
  const phoneForm = node(
    "form",
    {
      id: "phone-form",
      novalidate: "",
      hidden: true,
      class: "phone-panel",
      onsubmit: async (event) => {
        event.preventDefault();
        const value = phone.value.trim();
        if (!/^[1-9]\d{6,14}$/.test(value))
          return fieldError(
            phone,
            phoneError,
            "Enter 7–15 international digits, without + or spaces.",
          );
        fieldError(phone, phoneError, "");
        const submit = $("pair-submit");
        submit.disabled = true;
        try {
          await perform(
            endpoint("pair"),
            { phone: value },
            "Pairing code created.",
          );
          phone.value = "";
          state.phoneDraft = "";
          await loadView({ quiet: true });
        } catch (error) {
          fieldError(phone, phoneError, error.message);
        } finally {
          if (submit.isConnected) refreshPairing(state.current);
        }
      },
    },
    [
      node("label", { for: "phone", text: "WhatsApp phone number" }),
      phone,
      node("p", {
        id: "phone-help",
        class: "help",
        text: "Include the country code. In WhatsApp, tap Linked devices, Link a device, then Link with phone number.",
      }),
      phoneError,
      node("button", {
        id: "pair-submit",
        type: "submit",
        class: "button primary",
        text: "Get pairing code",
        disabled: true,
      }),
      node("div", { class: "code-box" }, [
        node("span", { class: "small-label", text: "Pairing code" }),
        node("output", {
          id: "pair-code",
          text: "— — — —",
          "aria-live": "polite",
        }),
      ]),
    ],
  );
  const qrButton = button("Scan QR code", () => choose("qr"));
  const phoneButton = button("Use phone number", () => choose("phone"));
  qrButton.setAttribute("aria-pressed", "true");
  phoneButton.setAttribute("aria-pressed", "false");
  function choose(method) {
    state.pairingMethod = method;
    qrPanel.hidden = method !== "qr";
    phoneForm.hidden = method !== "phone";
    qrButton.setAttribute("aria-pressed", String(method === "qr"));
    phoneButton.setAttribute("aria-pressed", String(method === "phone"));
  }
  choose(state.pairingMethod);
  return panel(
    "WhatsApp connection",
    "Link this bot through WhatsApp on your primary phone.",
    [
      node(
        "div",
        {
          class: "method-switch",
          role: "group",
          "aria-label": "Pairing method",
        },
        [qrButton, phoneButton],
      ),
      qrPanel,
      phoneForm,
      node("div", { class: "pair-actions" }, [disconnect()]),
      node("p", {
        id: "pair-expiry",
        class: "help",
        hidden: true,
      }),
    ],
  );
}
function searchableTable({
  title,
  columns,
  rows,
  rowCells,
  emptyText,
  controls = [],
  onFilter,
}) {
  let page = 0;
  let query = "";
  const input = node("input", {
    type: "search",
    placeholder: "Search this list",
    "aria-label": `Search ${title}`,
    autocomplete: "off",
  });
  const clear = button("Clear search", () => {
    input.value = "";
    query = "";
    clear.hidden = true;
    page = 0;
    draw();
    input.focus();
  });
  clear.hidden = true;
  const count = node("p", { class: "help", role: "status" });
  const table = node("table", {}, [
    node("caption", { class: "visually-hidden", text: title }),
    node(
      "thead",
      {},
      node(
        "tr",
        {},
        columns.map((label) => node("th", { scope: "col", text: label })),
      ),
    ),
  ]);
  const tbody = node("tbody");
  table.append(tbody);
  const previous = button("Previous", () => {
    page--;
    draw();
  });
  const next = button("Next", () => {
    page++;
    draw();
  });
  const pageText = node("span", { class: "help" });
  function draw() {
    const filtered = rows.filter(
      (row) =>
        JSON.stringify(row).toLowerCase().includes(query) &&
        (!onFilter || onFilter(row)),
    );
    const pages = Math.max(1, Math.ceil(filtered.length / 40));
    page = Math.min(page, pages - 1);
    tbody.replaceChildren();
    for (const row of filtered.slice(page * 40, (page + 1) * 40))
      tbody.append(
        node(
          "tr",
          {},
          rowCells(row).map((cell, index) =>
            node(
              "td",
              { "data-label": columns[index] },
              typeof cell === "string" ? node("span", { text: cell }) : cell,
            ),
          ),
        ),
      );
    if (!filtered.length)
      tbody.append(
        node(
          "tr",
          {},
          node("td", {
            colspan: String(columns.length),
            class: "empty-cell",
            text: query
              ? "No matching records. Clear the search to see everything."
              : emptyText,
          }),
        ),
      );
    count.textContent = filtered.length
      ? `${page * 40 + 1}–${Math.min((page + 1) * 40, filtered.length)} of ${filtered.length}`
      : "0 records";
    previous.disabled = page === 0;
    next.disabled = page >= pages - 1;
    pageText.textContent = `Page ${page + 1} of ${pages}`;
  }
  input.addEventListener("input", () => {
    query = input.value.trim().toLowerCase();
    clear.hidden = !input.value;
    page = 0;
    draw();
  });
  draw();
  return panel(title, null, [
    node("div", { class: "table-toolbar" }, [
      node("div", { class: "search-field" }, [input, clear]),
      ...controls,
    ]),
    count,
    node(
      "div",
      { class: "table-scroll", tabindex: "0", "aria-label": `${title} table` },
      table,
    ),
    node("nav", { class: "pagination", "aria-label": `${title} pages` }, [
      previous,
      pageText,
      next,
    ]),
  ]);
}
function userInput(id, label, hint) {
  const error = node("p", {
    id: `${id}-error`,
    class: "field-error",
    role: "alert",
  });
  const input = node("input", {
    id,
    type: "text",
    autocomplete: "off",
    spellcheck: "false",
    "aria-describedby": `${id}-help ${id}-error`,
  });
  return {
    input,
    error,
    nodes: [
      node("label", { for: id, text: label }),
      input,
      node("p", { id: `${id}-help`, class: "help", text: hint }),
      error,
    ],
  };
}
function userTarget(value) {
  const trimmed = value.trim().replace(/^\+/, "");
  if (/^[1-9]\d{6,14}$/.test(trimmed)) return `${trimmed}@s.whatsapp.net`;
  if (/^\d{1,20}@(?:s\.whatsapp\.net|lid)$/.test(trimmed)) return trimmed;
  return null;
}
function policyAction(operation, target, enabled) {
  return { operation, target, enabled };
}
function renderModeration(data) {
  const mode = node("select", { id: "usage-mode" }, [
    node("option", { value: "public", text: "Public · everyone" }),
    node("option", {
      value: "private",
      text: "Private · owners and moderators",
    }),
    node("option", { value: "self", text: "Self · linked bot account only" }),
  ]);
  mode.value = data.mode;
  mode.disabled = !can("moderate");
  const modeForm = node(
    "form",
    {
      novalidate: "",
      onsubmit(event) {
        event.preventDefault();
        confirmAction(
          "Change usage mode?",
          `${state.selected} will use ${mode.value} mode. In self mode, only commands from the linked bot account are accepted.`,
          "Save mode",
          endpoint("policy"),
          { operation: "mode", value: mode.value },
        );
      },
    },
    [
      node("label", { for: "usage-mode", text: "Who can use commands" }),
      mode,
      node("button", {
        type: "submit",
        class: "button primary",
        text: "Save mode",
        disabled: !can("moderate") || state.stale,
      }),
    ],
  );
  const modes = panel(
    "Bot access",
    "Owners inherit moderator permissions. Self mode is limited to the bot's own WhatsApp number.",
    [
      modeForm,
      node("hr"),
      node("div", { class: "setting-row" }, [
        node("div", {}, [
          node("strong", {
            text: `Private-chat commands are ${data.pmEnabled ? "enabled" : "disabled"}`,
          }),
          help(
            "Owners and moderators retain PM management access so they can change this setting back.",
          ),
        ]),
        button(
          data.pmEnabled ? "Disable PM commands" : "Enable PM commands",
          () =>
            confirmAction(
              "Change private-chat access?",
              `${data.pmEnabled ? "Disable" : "Enable"} ordinary PM commands for this account. Group commands are unchanged.`,
              "Save PM access",
              endpoint("policy"),
              { operation: "pm", value: !data.pmEnabled },
            ),
          { permission: "moderate", disabled: state.stale },
        ),
      ]),
    ],
  );
  const target = userInput(
    "ban-target",
    "User to ban",
    "Enter international digits or a WhatsApp user ID. A bot ban blocks commands; it does not remove group membership.",
  );
  const form = node(
    "form",
    {
      novalidate: "",
      onsubmit(event) {
        event.preventDefault();
        const id = userTarget(target.input.value);
        if (!id)
          return fieldError(
            target.input,
            target.error,
            "Enter a valid international phone number or user ID.",
          );
        fieldError(target.input, target.error, "");
        confirmAction(
          "Ban this user?",
          `Block ${id} from using this session's bot commands. Owners and moderators are protected.`,
          "Ban user",
          endpoint("policy"),
          policyAction("ban-user", id, true),
          true,
        );
      },
    },
    [
      ...target.nodes,
      node("button", {
        type: "submit",
        class: "button primary",
        text: "Ban user",
        disabled: !can("moderate") || state.stale,
      }),
    ],
  );
  const users = searchableTable({
    title: "Banned users",
    columns: ["User", "Action"],
    rows: data.bannedUsers,
    rowCells: (id) => [
      id,
      button(
        "Unban",
        async () => {
          try {
            await perform(
              endpoint("policy"),
              policyAction("ban-user", id, false),
              "User unbanned.",
            );
            await loadView();
          } catch (error) {
            notice(error.message, true);
          }
        },
        { permission: "moderate", disabled: state.stale },
      ),
    ],
    emptyText: "No users are banned for this session.",
  });
  const groups = searchableTable({
    title: "Banned groups",
    columns: ["Group ID", "Action"],
    rows: data.bannedGroups,
    rowCells: (id) => [
      id,
      button(
        "Unban group",
        async () => {
          try {
            await perform(
              endpoint("policy"),
              policyAction("ban-group", id, false),
              "Group unbanned.",
            );
            await loadView();
          } catch (error) {
            notice(error.message, true);
          }
        },
        { permission: "moderate", disabled: state.stale },
      ),
    ],
    emptyText: "No groups are banned. Open the Groups section to ban one.",
  });
  const children = [
    modes,
    can("moderate") ? panel("Ban a user", null, [form]) : null,
    users,
    groups,
  ];
  if (can("roles")) {
    const mod = userInput(
      "mod-target",
      "New moderator",
      "Only the deployment owner can appoint or remove bot moderators.",
    );
    const modForm = node(
      "form",
      {
        novalidate: "",
        onsubmit(event) {
          event.preventDefault();
          const id = userTarget(mod.input.value);
          if (!id)
            return fieldError(
              mod.input,
              mod.error,
              "Enter a valid phone number or WhatsApp user ID.",
            );
          confirmAction(
            "Appoint a moderator?",
            `${id} will be able to manage bans, usage modes, and PM access through WhatsApp for this account.`,
            "Appoint moderator",
            endpoint("policy"),
            policyAction("moderator", id, true),
          );
        },
      },
      [
        ...mod.nodes,
        node("button", {
          type: "submit",
          class: "button primary",
          text: "Appoint moderator",
        }),
      ],
    );
    children.push(
      panel(
        "Appoint a bot moderator",
        "Panel access is granted separately in the Panel access section.",
        [modForm],
      ),
      searchableTable({
        title: "Bot moderators",
        columns: ["User", "Action"],
        rows: data.moderators,
        rowCells: (id) => [
          id,
          button(
            "Remove moderator",
            () =>
              confirmAction(
                "Remove moderator access?",
                `${id} will lose moderator permissions for this bot. Configured owners retain owner access.`,
                "Remove moderator",
                endpoint("policy"),
                policyAction("moderator", id, false),
                true,
              ),
            { intent: "danger-outline" },
          ),
        ],
        emptyText: "No additional moderators. Configured owners keep access.",
      }),
    );
  }
  return children.filter(Boolean);
}
function renderGroups(data) {
  return [
    node("div", { class: "summary-strip" }, [
      node("strong", {
        text: `${data.count} group${data.count === 1 ? "" : "s"}`,
      }),
      node("span", { text: `Inventory fetched ${dateTime(data.fetchedAt)}` }),
    ]),
    searchableTable({
      title: "Current group membership",
      columns: ["Group", "Members", "Bot access", "Actions"],
      rows: data.groups,
      rowCells: (group) => [
        node("div", {}, [
          node("strong", { text: group.name }),
          node("code", { class: "subline", text: group.id }),
        ]),
        String(group.members),
        group.banned ? "Banned" : "Allowed",
        node("div", { class: "row-actions" }, [
          button(
            group.banned ? "Unban" : "Ban",
            () =>
              confirmAction(
                `${group.banned ? "Unban" : "Ban"} this group?`,
                `${group.banned ? "Restore" : "Disable"} public bot commands in ${group.name}. The account stays in the group.`,
                group.banned ? "Unban group" : "Ban group",
                endpoint("policy"),
                policyAction("ban-group", group.id, !group.banned),
                !group.banned,
              ),
            { permission: "moderate" },
          ),
          button(
            "Leave",
            () =>
              confirmAction(
                `Leave ${group.name}?`,
                `The bot will exit ${group.id}. Rejoining may require an invitation from a group admin. Other groups are unchanged.`,
                "Leave group",
                endpoint("groups/leave"),
                { group: group.id, confirmed: true },
                true,
              ),
            { permission: "groups", intent: "danger-outline" },
          ),
        ]),
      ],
      emptyText: "This account is not currently in any WhatsApp groups.",
    }),
  ];
}
function dayControl() {
  const input = node("input", {
    id: "usage-day",
    type: "date",
    value: state.day,
    max: new Date().toISOString().slice(0, 10),
    "aria-describedby": "day-help",
  });
  input.addEventListener("change", () => {
    if (input.value) {
      state.day = input.value;
      void loadView();
    }
  });
  return node("div", { class: "date-control" }, [
    node("label", { for: "usage-day", text: "UTC date" }),
    input,
    node("span", {
      id: "day-help",
      class: "help",
      text: "Daily boundaries are midnight UTC.",
    }),
  ]);
}
function renderUsage(data) {
  const stats = node(
    "div",
    { class: "metric-grid" },
    [
      ["Group commands", data.summary.group.processed],
      ["PM commands", data.summary.pm.processed],
      ["Failed commands", data.summary.group.failed + data.summary.pm.failed],
      [
        "Rate-limited commands",
        data.summary.group.dropped + data.summary.pm.dropped,
      ],
    ].map(([label, value]) =>
      node("div", { class: "metric" }, [
        node("span", { text: label }),
        node("strong", { text: value }),
      ]),
    ),
  );
  const table = searchableTable({
    title: "Commands by chat",
    columns: ["Chat", "Type", "Completed", "Failed", "Rate limited", "Action"],
    rows: data.rows,
    rowCells: (row) => [
      row.chat.startsWith("other-")
        ? "Other chats · capacity rollup"
        : row.chat,
      row.kind === "group" ? "Group" : "PM",
      String(row.processed),
      String(row.failed),
      String(row.dropped),
      row.kind === "pm" && !row.chat.startsWith("other-")
        ? button(
            "Ban user",
            () =>
              confirmAction(
                "Ban this user?",
                `Block ${row.chat} from bot commands for this session.`,
                "Ban user",
                endpoint("policy"),
                policyAction("ban-user", row.chat, true),
                true,
              ),
            { permission: "moderate" },
          )
        : node("span", { text: "—" }),
    ],
    emptyText: "No command usage has been recorded for this date.",
  });
  const children = [
    dayControl(),
    stats,
    help(
      "Completed and failed commands are counted after execution. Rate limits count known commands dropped before execution. Counters flush every 15 seconds and on clean shutdown.",
    ),
    table,
  ];
  if (data.overflowDropped)
    children.splice(
      2,
      0,
      help(
        `${data.overflowDropped} additional events could not be counted while the pending usage buffer was full.`,
      ),
    );
  if (data.next)
    children.push(
      button("Load more chats", async () => {
        try {
          const more = await api(
            `${endpoint("usage")}?day=${data.day}&after=${encodeURIComponent(data.next)}`,
          );
          state.data = {
            ...more,
            weekly: data.weekly,
            rows: [...data.rows, ...more.rows],
          };
          renderView(state.data);
        } catch (error) {
          notice(error.message, true);
        }
      }),
    );
  if (data.weekly) {
    const rows = data.weekly.map((row) => [
      row.day,
      row.group.processed,
      row.pm.processed,
      row.group.failed + row.pm.failed,
      row.group.dropped + row.pm.dropped,
    ]);
    children.push(
      panel("Seven-day summary", "UTC counts ending on the selected date.", [
        ...rows.map(([day, group, pm, failed, dropped]) =>
          help(
            `${day} · ${group} group · ${pm} PM · ${failed} failed · ${dropped} rate limited`,
          ),
        ),
        button("Export CSV", () => {
          const csv = [
            "date,group_completed,pm_completed,failed,rate_limited",
            ...rows.map((row) => row.join(",")),
          ].join("\n");
          const url = URL.createObjectURL(
            new Blob([csv], { type: "text/csv;charset=utf-8" }),
          );
          const a = node("a", {
            href: url,
            download: `${csvSlug}-weekly-usage.csv`,
          });
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        }),
      ]),
    );
  }
  return children;
}
const gameNames = {
  chess: "Chess",
  ttt: "Tic-tac-toe",
  connect4: "Connect Four",
  pokemon: "Pokémon",
};
const labeled = (label, control) =>
  node("label", { class: "dashboard-filter" }, [
    node("span", { text: label }),
    control,
  ]);
function filterSelect(label, options, selected, onChange) {
  const select = node(
    "select",
    {},
    options.map(([value, name]) =>
      node("option", {
        value,
        text: name,
        ...(String(selected) === String(value) ? { selected: "" } : {}),
      }),
    ),
  );
  if (onChange) select.addEventListener("change", () => onChange(select.value));
  return labeled(label, select);
}
const utcDate = (time) => new Date(time).toISOString().slice(0, 10);
function rankList(rows, score, emptyText) {
  if (!rows.length) return help(emptyText);
  return node(
    "ol",
    { class: "rank-list" },
    rows.map((row) =>
      node("li", {}, [
        node("span", { class: "rank-player", text: row.name }),
        node("span", { class: "rank-score", text: score(row) }),
      ]),
    ),
  );
}
function renderGames({ groups, detail }) {
  if (!detail)
    return [
      empty(
        "No groups available",
        "Connect this bot and join a WhatsApp group to see its matches and rankings.",
      ),
    ];
  const { matches, activity, pokemon, solitaire, period } = detail;
  const filter = state.gameFilter;
  const list = node("div", { class: "match-list", "aria-live": "polite" });
  const displayMatches = () => {
    const rows = matches.filter(
      (match) => !filter.kind || match.kind === filter.kind,
    );
    list.replaceChildren(
      ...(rows.length
        ? rows.map((match) =>
            node("article", { class: "match-card" }, [
              node("div", { class: "match-title" }, [
                node("h3", { text: gameNames[match.kind] }),
                node("span", {
                  class: "match-status",
                  "data-match-state": match.status,
                  text:
                    match.status === "pending"
                      ? "Awaiting acceptance"
                      : "In progress",
                }),
              ]),
              node("p", {
                class: "match-players",
                text: match.players.join(" vs "),
              }),
              help(
                `${detail.group.name} · ${match.mode ? match.mode.replaceAll("-", " ") + " · " : ""}${match.kind === "pokemon" ? "Round" : "Moves"} ${match.progress}`,
              ),
              node("dl", { class: "match-details" }, [
                node("dt", { text: "Last move" }),
                node("dd", {
                  text: match.lastMove
                    ? match.lastMove +
                      (match.lastMoveAt
                        ? " · " + dateTime(match.lastMoveAt)
                        : "")
                    : match.lastMoveAt
                      ? dateTime(match.lastMoveAt)
                      : "No moves yet",
                }),
                node("dt", {
                  text: match.status === "pending" ? "Accept by" : "Expires",
                }),
                node("dd", { text: dateTime(match.deadline) }),
                match.next ? node("dt", { text: "Next player" }) : null,
                match.next ? node("dd", { text: match.next }) : null,
              ]),
            ]),
          )
        : [help("No active matches for this selection.")]),
    );
  };
  displayMatches();
  const dates = `${utcDate(period.start)} to ${utcDate(period.end - 1)} UTC`;
  const solitaireList = node("div", {});
  const displaySolitaire = () => {
    const draw = solitaire[filter.draw];
    const lifetime = filter.period === "lifetime";
    const rows = lifetime ? draw.lifetime : draw.weekly.rows;
    solitaireList.replaceChildren(
      rankList(
        rows,
        (row) =>
          `${row.wins} wins · ${row.bestActions} actions · ${Math.floor(row.bestMs / 1000)}s best`,
        "No unassisted wins in this period.",
      ),
      ...(!lifetime && draw.weekly.limited
        ? [help("Some results were beyond the weekly ranking limit.")]
        : []),
    );
  };
  displaySolitaire();
  return [
    panel("Filters", null, [
      node("div", { class: "dashboard-filters" }, [
        filterSelect(
          "Group",
          groups.map((group) => [group.id, group.name || group.id]),
          filter.group,
          (value) => {
            filter.group = value;
            void loadView();
          },
        ),
        filterSelect(
          "Game",
          [["", "All games"], ...Object.entries(gameNames)],
          filter.kind,
          (value) => {
            filter.kind = value;
            displayMatches();
          },
        ),
        filterSelect(
          "Ranking week",
          Array.from({ length: detail.supportedWeeks }, (_, i) => [
            i,
            i ? `${i} ${i === 1 ? "week" : "weeks"} ago` : "This week",
          ]),
          filter.week,
          (value) => {
            filter.week = Number(value);
            void loadView();
          },
        ),
      ]),
    ]),
    panel("Active matches", null, [list]),
    node("div", { class: "game-leaderboards" }, [
      panel("Top active players", dates, [
        rankList(
          activity.rows,
          (row) => `${row.commands} commands`,
          "No eligible group activity in this period.",
        ),
        activity.limited
          ? help("Some activity was beyond the weekly ranking limit.")
          : null,
      ]),
      panel("Ranked Pokémon", dates, [
        rankList(
          pokemon.rows,
          (row) =>
            `${row.wins} W · ${row.losses} L · ${row.ratingChange >= 0 ? "+" : ""}${row.ratingChange} Elo`,
          "No completed ranked battles in this group for the selected week.",
        ),
        pokemon.limited
          ? help("Some results were beyond the weekly ranking limit.")
          : null,
      ]),
      panel(
        "Solitaire",
        "Unassisted wins. Weekly ranking uses the selected UTC week.",
        [
          node("div", { class: "dashboard-filters" }, [
            filterSelect(
              "Draw mode",
              [
                [1, "Draw 1"],
                [3, "Draw 3"],
              ],
              filter.draw,
              (value) => {
                filter.draw = Number(value);
                displaySolitaire();
              },
            ),
            filterSelect(
              "Solitaire period",
              [
                ["weekly", "Selected week"],
                ["lifetime", "All time"],
              ],
              filter.period,
              (value) => {
                filter.period = value;
                displaySolitaire();
              },
            ),
          ]),
          solitaireList,
        ],
      ),
    ]),
  ];
}
function renderGallery(data) {
  const filter = state.galleryFilter;
  const title = node("input", {
    type: "search",
    maxlength: 80,
    value: filter.q,
  });
  const creator = node("input", {
    type: "search",
    maxlength: 80,
    value: filter.creator,
  });
  const tierOptions = [
    ["", "All rarities"],
    ...cardRarities.map((name, i) => [i + 1, name]),
  ];
  const tier = filterSelect("Rarity", tierOptions, filter.tier);
  const page = (number) => {
    filter.page = number;
    void loadView();
  };
  const form = node(
    "form",
    { id: "gallery-filter", class: "dashboard-filters" },
    [
      labeled("Card title", title),
      labeled("Creator", creator),
      tier,
      node("button", {
        type: "submit",
        class: "button primary",
        text: "Search cards",
      }),
    ],
  );
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    filter.q = title.value.trim();
    filter.creator = creator.value.trim();
    filter.tier = tier.querySelector("select").value;
    page(1);
  });
  return [
    panel("Find cards", null, [form]),
    panel(
      "Approved cards",
      data.total
        ? `${data.total} ${data.total === 1 ? "card" : "cards"}`
        : null,
      [
        data.cards.length
          ? node(
              "div",
              { class: "approved-gallery" },
              data.cards.map((card) =>
                node("figure", { class: "approved-card" }, [
                  card.jpeg
                    ? node("img", {
                        src: "data:image/jpeg;base64," + card.jpeg,
                        alt: card.name,
                        loading: "lazy",
                        decoding: "async",
                      })
                    : node("div", {
                        class: "approved-card-empty",
                        text: "Artwork unavailable",
                      }),
                  node("figcaption", {}, [
                    node("strong", { text: card.name }),
                    node("span", {
                      class: "help",
                      text: `${cardRarities[card.tier - 1] ?? "Special"} · ${card.creator}`,
                    }),
                  ]),
                ]),
              ),
            )
          : help(
              filter.q || filter.creator || filter.tier
                ? "No approved cards match these filters."
                : "No approved cards for this bot yet.",
            ),
        data.pages > 1
          ? node(
              "nav",
              { class: "pagination", "aria-label": "Gallery pages" },
              [
                button("Previous", () => page(data.page - 1), {
                  disabled: data.page <= 1,
                }),
                node("span", {
                  class: "help",
                  text: `Page ${data.page} of ${data.pages}`,
                }),
                button("Next", () => page(data.page + 1), {
                  disabled: data.page >= data.pages,
                }),
              ],
            )
          : null,
      ],
    ),
  ];
}

function renderWorkflows(data) {
  const path = endpoint("workflows");
  const group = node("select", { "aria-label": "WhatsApp group" }, [
    node("option", { value: "", text: "Choose a group" }),
    ...data.groups.map((g) =>
      node("option", { value: g.id, text: g.name || g.id }),
    ),
  ]);
  const submit = async (operation, values = {}, refresh = true) => {
    try {
      const response = await perform(
        path,
        { operation, chat: group.value, ...values },
        operation === "schedule-preview" ? "" : "Saved.",
      );
      if (refresh && state.view === "workflows") await loadView();
      return response;
    } catch (error) {
      if (error.name !== "AbortError") notice(error.message, true);
    }
  };
  const field = (name, input) =>
    node("label", {}, [node("span", { text: name }), input]);
  const date = node("input", { type: "date", required: true });
  const time = node("input", { type: "time", required: true });
  const zone = node("input", {
    value: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
  const repeat = node("input", { type: "checkbox" });
  const message = node("textarea", { maxlength: 700, rows: 3 });
  const announcementValues = () => ({
    date: date.value,
    time: time.value,
    zone: zone.value,
    repeat: repeat.checked,
    text: message.value,
  });
  const schedule = panel(
    "Scheduled announcements",
    "Dates and times use the selected IANA time zone.",
    [
      field("Date", date),
      field("Time", time),
      field("Time zone", zone),
      field("Repeat weekly", repeat),
      field("Announcement", message),
      button(
        "Preview delivery time",
        async () => {
          const preview = await submit(
            "schedule-preview",
            announcementValues(),
            false,
          );
          if (preview)
            notice(
              "First delivery · " +
                new Date(preview.at).toISOString() +
                " · " +
                preview.zone,
            );
        },
        { mutation: true },
      ),
      button(
        "Schedule announcement",
        () =>
          submit("schedule", {
            date: date.value,
            time: time.value,
            zone: zone.value,
            repeat: repeat.checked,
            text: message.value,
          }),
        { intent: "primary", mutation: true },
      ),
      ...data.schedules.map((job) =>
        node("div", { class: "panel" }, [
          node("strong", { text: job.text }),
          help(
            `${data.groups.find((g) => g.id === job.chat)?.name ?? job.chat} · ${dateTime(job.at)} · ${job.status}`,
          ),
          job.lastRun
            ? help(
                `Last attempt · ${job.lastRun.status} · ${dateTime(job.lastRun.at)}`,
              )
            : null,
          !job.finishedAt
            ? button("Cancel job", () => submit("cancel", { id: job.id }), {
                mutation: true,
              })
            : null,
        ]),
      ),
    ],
  );
  const requests = node("div");
  const inbox = panel(
    "Moderation inbox",
    "Submitted reports are retained for up to 30 days.",
    [
      button("Load join requests for this group", async () => {
        const chat = group.value;
        try {
          const { rows } = await api(
            `${path}?kind=requests&chat=${encodeURIComponent(chat)}`,
          );
          if (group.value !== chat) return;
          requests.replaceChildren(
            ...(rows.length
              ? rows.map((row) =>
                  node("div", { class: "panel" }, [
                    node("strong", { text: row.jid }),
                    ...["approve", "reject"].map((action) =>
                      button(
                        action === "approve" ? "Approve" : "Reject",
                        () => {
                          if (group.value !== chat) return;
                          const label =
                            action === "approve" ? "Approve" : "Reject";
                          confirmAction(
                            label + " join request?",
                            row.jid,
                            label,
                            path,
                            {
                              operation: action,
                              jid: row.jid,
                              chat,
                              confirmed: true,
                            },
                            action === "reject",
                          );
                        },
                        { mutation: true },
                      ),
                    ),
                  ]),
                )
              : [help("No pending requests.")]),
          );
        } catch (error) {
          notice(error.message, true);
        }
      }),
      requests,
      ...data.reports.map((report) =>
        node("div", { class: "panel" }, [
          node("strong", { text: report.reason }),
          help(
            `${data.groups.find((g) => g.id === report.chat)?.name ?? report.chat} · ${report.status} · ${dateTime(report.time)}`,
          ),
          report.excerpt ? node("blockquote", { text: report.excerpt }) : null,
          help(
            `Reporter ${report.reporter} · Message author ${report.subject ?? "unknown"}${report.assignee ? " · Assigned to " + report.assignee : ""}`,
          ),
          report.status === "open"
            ? button(
                "Assign to me",
                () => submit("assign", { id: report.id }),
                { mutation: true },
              )
            : null,
          report.status !== "resolved"
            ? button("Resolve", () => submit("resolve", { id: report.id }), {
                mutation: true,
              })
            : null,
        ]),
      ),
    ],
  );
  const kind = node("select", { "aria-label": "Answer type" }, [
    node("option", { value: "rules", text: "Rules" }),
    node("option", { value: "faq", text: "FAQ" }),
    node("option", { value: "saved", text: "Saved reply" }),
  ]);
  const key = node("input", { maxlength: 24, placeholder: "e.g. links" });
  const answer = node("textarea", { maxlength: 600, rows: 4 });
  const names = help("");
  const answers = panel(
    "Saved group answers",
    "Rules need no name. FAQ and saved replies are looked up by name in chat.",
    [
      field("Answer type", kind),
      field("Name", key),
      field("Answer", answer),
      button("Load saved answers", async () => {
        const chat = group.value,
          type = kind.value,
          name = key.value;
        try {
          const { value } = await api(
            path +
              "?" +
              new URLSearchParams({ kind: "answer", chat, type, key: name }),
          );
          if (
            chat === group.value &&
            type === kind.value &&
            name === key.value
          ) {
            answer.value = typeof value === "string" ? value : "";
            names.textContent = Array.isArray(value)
              ? value.join(", ") || "No entries."
              : "";
          }
        } catch (error) {
          notice(error.message, true);
        }
      }),
      button(
        "Save answer",
        () =>
          submit(
            "answer",
            { kind: kind.value, key: key.value, value: answer.value },
            false,
          ),
        { intent: "primary", mutation: true },
      ),
      button(
        "Remove answer",
        () => {
          confirmAction(
            "Remove this saved answer?",
            "The answer will be removed from this group's commands.",
            "Remove",
            path,
            {
              operation: "answer",
              chat: group.value,
              kind: kind.value,
              key: key.value,
              value: null,
            },
            true,
          );
        },
        { mutation: true },
      ),
      names,
    ],
  );
  group.addEventListener("change", () => {
    requests.replaceChildren();
    answer.value = "";
    names.textContent = "";
  });
  return [panel("Group", null, [group]), schedule, inbox, answers];
}

function mergeLogRows(history) {
  const rows = new Map(
    [...history, ...state.logRows].map((row) => [row.id, row]),
  );
  state.logRows = [...rows.values()].sort((a, b) => a.id - b.id).slice(-500);
}
function logEventLabel(event) {
  const labels = {
    api_request_failed: "Dashboard request failed",
    session_connected: "WhatsApp connected",
    session_disconnected: "WhatsApp disconnected",
    session_worker_ready: "Bot worker ready",
  };
  return (
    labels[event] ??
    event.charAt(0).toUpperCase() + event.slice(1).replaceAll("_", " ")
  );
}
function renderLogState() {
  const status = $("log-state");
  if (!status) return;
  const lastShown = state.logSnapshot?.at(-1)?.id ?? 0;
  const pending = state.logSnapshot
    ? state.logRows.filter((row) => row.id > lastShown).length
    : 0;
  status.textContent = state.logSnapshot
    ? `Paused${pending ? ` · ${pending} new` : ""}`
    : state.logConnected
      ? "Live"
      : "Reconnecting";
  status.dataset.state =
    state.logConnected && !state.logSnapshot ? "connected" : "";
}
const atLogEnd = (scroller) =>
  scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= 24;
function renderLogs(jump = false) {
  const scroller = $("log-lines");
  if (state.view !== "logs" || !scroller) return;
  const follow = jump || atLogEnd(scroller);
  const viewTop = scroller.getBoundingClientRect().top;
  const anchor = follow
    ? null
    : [...scroller.children].find(
        (row) => row.getBoundingClientRect().bottom > viewTop,
      );
  const anchorTop = anchor?.getBoundingClientRect().top;
  const scrollTop = scroller.scrollTop;
  const query = state.logSearch.trim().toLowerCase();
  const filter = state.logFilter;
  const matching = (state.logSnapshot ?? state.logRows).filter(
    (row) =>
      (filter === "all" ||
        (filter === "commands" ? row.command : row.level >= Number(filter))) &&
      (!query ||
        JSON.stringify(row).toLowerCase().includes(query) ||
        logEventLabel(row.event).toLowerCase().includes(query)),
  );
  const rows = matching.slice(-250);
  scroller.replaceChildren(
    ...(rows.length
      ? rows.map((row) => {
          const details = [
            ["Bot", row.session === "panel" ? "Control panel" : row.session],
          ];
          if (row.chatType)
            details.push([
              row.chatType === "group" ? "Group" : "PM",
              [row.chatName, row.chatId].filter(Boolean).join(" · ") ||
                "Not recorded",
            ]);
          if (row.senderName || row.senderId)
            details.push([
              "Sender",
              [row.senderName, row.senderId].filter(Boolean).join(" · "),
            ]);
          return node(
            "div",
            {
              class: "log-line",
              "data-event-id": row.id,
              "data-level":
                row.level >= 50
                  ? "error"
                  : row.level >= 40
                    ? "warning"
                    : "info",
            },
            [
              node("time", {
                text: new Date(row.time).toLocaleTimeString(),
                datetime: row.time,
              }),
              node("span", {
                class: "log-level",
                text:
                  row.level >= 50 ? "ERROR" : row.level >= 40 ? "WARN" : "INFO",
              }),
              node("div", { class: "log-entry" }, [
                node("code", {
                  text: [
                    row.command
                      ? `${row.prefix ?? ""}${row.invokedAs ?? row.command}`
                      : null,
                    logEventLabel(row.event),
                    row.plugin,
                    row.traceId ? `#${row.traceId}` : null,
                    row.provider,
                    row.stage,
                    row.revive,
                    row.database,
                    Number.isInteger(row.pluginCount)
                      ? `${row.pluginCount} plugins`
                      : null,
                    Number.isInteger(row.workerPid)
                      ? `PID ${row.workerPid}`
                      : null,
                    Number.isInteger(row.rssMiB)
                      ? `RSS ${row.rssMiB} MiB / limit ${row.limitMiB} MiB · JS heap ${row.heapMiB} MiB`
                      : null,
                    Number.isInteger(row.activeCommands)
                      ? `${row.activeCommands} active jobs`
                      : null,
                    Number.isInteger(row.attempt)
                      ? `attempt ${row.attempt}`
                      : null,
                    Number.isInteger(row.delayMs)
                      ? `in ${row.delayMs} ms`
                      : null,
                    Number.isInteger(row.exitCode)
                      ? `exit ${row.exitCode}`
                      : null,
                    row.error,
                    row.errorCode,
                    row.action,
                    row.reason,
                    row.httpStatus
                      ? `HTTP ${row.httpStatus}${row.method ? ` ${row.method}` : ""}`
                      : null,
                    Number.isInteger(row.durationMs)
                      ? `${row.durationMs} ms`
                      : null,
                    Number.isInteger(row.replies)
                      ? `${row.replies} reply ${row.replies === 1 ? "attempt" : "attempts"}`
                      : null,
                    row.via,
                  ]
                    .filter(
                      (value) =>
                        value !== undefined && value !== null && value !== "",
                    )
                    .join(" · "),
                }),
                node(
                  "dl",
                  { class: "log-details" },
                  details.map(([label, value]) =>
                    node("div", {}, [
                      node("dt", { text: label }),
                      node("dd", { text: value }),
                    ]),
                  ),
                ),
              ]),
            ],
          );
        })
      : [
          help(
            query || filter !== "all"
              ? "No events match this filter."
              : "No events yet. New events will appear here.",
          ),
        ]),
  );
  if (follow) scroller.scrollTop = scroller.scrollHeight;
  else {
    const replacement = [...scroller.children].find(
      (row) =>
        anchor?.dataset.eventId &&
        row.dataset.eventId === anchor.dataset.eventId,
    );
    if (replacement)
      scroller.scrollTop += replacement.getBoundingClientRect().top - anchorTop;
    else scroller.scrollTop = scrollTop;
  }
  $("log-jump").disabled = atLogEnd(scroller);
  $("log-count").textContent =
    matching.length > rows.length
      ? `Latest ${rows.length} of ${matching.length} matching events`
      : `${rows.length} ${rows.length === 1 ? "event" : "events"}`;
  renderLogState();
}
function logsView() {
  const search = node("input", {
    id: "log-search",
    type: "search",
    placeholder: "Command, sender, group, or error",
    value: state.logSearch,
    oninput() {
      state.logSearch = search.value;
      clear.hidden = !search.value;
      renderLogs(true);
    },
  });
  const clear = button("Clear search", () => {
    search.value = "";
    state.logSearch = "";
    clear.hidden = true;
    search.focus();
    renderLogs(true);
  });
  clear.hidden = !state.logSearch;
  const level = node(
    "select",
    {
      id: "log-level",
      onchange() {
        state.logFilter = level.value;
        renderLogs(true);
      },
    },
    [
      node("option", { value: "all", text: "All events" }),
      node("option", { value: "commands", text: "Commands only" }),
      node("option", { value: "40", text: "Warnings and errors" }),
      node("option", { value: "50", text: "Errors only" }),
    ],
  );
  level.value = state.logFilter;
  const pause = button(
    state.logSnapshot ? "Resume display" : "Pause display",
    () => {
      state.logSnapshot = state.logSnapshot ? null : state.logRows.slice();
      pause.textContent = state.logSnapshot
        ? "Resume display"
        : "Pause display";
      renderLogs(!state.logSnapshot);
    },
  );
  const jump = button("Jump to latest", () => {
    const scroller = $("log-lines");
    scroller.focus({ preventScroll: true });
    scroller.scrollTop = scroller.scrollHeight;
  });
  jump.id = "log-jump";
  return [
    panel("Live event stream", null, [
      node("div", { class: "log-toolbar" }, [
        node("div", {}, [
          node("label", { for: "log-search", text: "Search log events" }),
          node("div", { class: "search-field" }, [search, clear]),
        ]),
        node("div", {}, [
          node("label", { for: "log-level", text: "Event type" }),
          level,
        ]),
      ]),
      node("div", { class: "log-status-row" }, [
        node("div", { class: "log-status" }, [
          node("span", { id: "log-state", class: "status-badge" }),
          node("span", { id: "log-count", class: "help" }),
        ]),
        node("div", { class: "log-actions" }, [pause, jump]),
      ]),
      node("div", {
        id: "log-lines",
        class: "log-lines",
        tabindex: "0",
        role: "region",
        "aria-label": "Live session log entries",
        onscroll(event) {
          jump.disabled = atLogEnd(event.target);
        },
      }),
      help(
        state.actor?.role === "owner"
          ? "Shows bot and control panel events. Message text and credentials are excluded."
          : "Message text and credentials are excluded.",
      ),
    ]),
  ];
}
function renderEnvironment(data) {
  const errors = node("p", {
    class: "field-error",
    role: "alert",
    id: "environment-error",
  });
  const inputs = [];
  const form = node("form", {
    novalidate: "",
    onsubmit(event) {
      event.preventDefault();
      const changed = inputs.filter(
        (input) => input.value !== input.defaultValue,
      );
      if (!changed.length) {
        notice("No environment changes to save.");
        return;
      }
      const values = Object.fromEntries(
        changed.map((input) => [input.name, input.value]),
      );
      for (const input of changed) {
        if (!input.name.startsWith("PM_AUTO_REPLY_")) continue;
        const numbers = input.value
          .split(",")
          .map((n) => n.trim())
          .filter(Boolean);
        if (numbers.some((n) => !/^[1-9]\d{6,14}$/.test(n)))
          return fieldError(
            input,
            errors,
            "Enter 7–15 digits per number, including the country code. Separate numbers with commas.",
          );
        values[input.name] = [...new Set(numbers)].join(",");
      }
      const prefixInput = inputs.find((input) => input.name === "PREFIX");
      if (
        prefixInput &&
        prefixInput.value &&
        !/^\S{1,8}$/.test(prefixInput.value)
      )
        return fieldError(
          prefixInput,
          errors,
          "Use 1 to 8 characters without spaces, or leave it blank to use the .env prefix.",
        );
      const invalid = inputs.find(
        (input) =>
          /(?:RATE|WINDOW_MS|TIMEOUT_MS|CONCURRENT_COMMANDS|CHECKPOINT_MS|MAX_MB)$/.test(
            input.name,
          ) &&
          // An empty command time limit means there is none.
          !(input.name === "COMMAND_TIMEOUT_MS" && !input.value.trim()) &&
          (!/^\d+$/.test(input.value) || Number(input.value) < 1),
      );
      if (invalid)
        return fieldError(
          invalid,
          errors,
          "Enter positive whole numbers for command limits and intervals.",
        );
      void showDialog({
        title: `Save and restart ${state.selected}?`,
        description:
          "The listed overrides will be encrypted in the database and this running worker will restart to apply them. Host keys and database credentials stay unchanged.",
        label: "Save and restart",
        run: async () => {
          await perform(
            endpoint("environment"),
            { values, revision: data.revision },
            "Environment overrides saved.",
          );
          state.dirty = false;
          await loadView();
        },
      });
    },
  });
  const fields = node("div", { class: "form-grid" });
  for (const entry of data.fields) {
    const input = node("input", {
      id: `env-${entry.key}`,
      name: entry.key,
      value: entry.value,
      type: "text",
      autocomplete: "off",
      spellcheck: "false",
      "aria-describedby": "environment-error",
    });
    inputs.push(input);
    const source = `${entry.key}${entry.overridden ? " · override" : " · deployment default"}`;
    const note = help(source);
    if (entry.key.startsWith("PM_AUTO_REPLY_")) {
      input.placeholder = "919123456789,14155550123";
      input.maxLength = 2048;
      note.id = input.id + "-note";
      input.setAttribute("aria-describedby", note.id + " environment-error");
      note.textContent =
        source +
        ". " +
        (entry.key === "PM_AUTO_REPLY_LIST"
          ? "Reply even when the all-PM chatbot is off. Use international digits separated by commas. PM access rules still apply."
          : "Never auto-reply to these numbers, even on the PM auto-reply list. Commands still work. Use international digits separated by commas.");
    }
    if (entry.key === "COMMAND_TIMEOUT_MS") input.placeholder = "No limit";
    if (entry.key === "PREFIX") {
      const defaultPrefix = entry.defaultValue ?? entry.value;
      input.value = entry.overridden ? entry.value : "";
      input.placeholder = "Use deployment prefix";
      note.id = "env-prefix-note";
      input.setAttribute(
        "aria-describedby",
        "env-prefix-note environment-error",
      );
      const preview = () => {
        const effective = input.value || defaultPrefix;
        note.textContent = input.value
          ? `Dashboard override · ${effective}menu. Clear and save to use the deployment prefix ${defaultPrefix}.`
          : `Inherits the deployment prefix · ${effective}menu. Edit PREFIX in .env and restart this bot, or enter a value here.`;
      };
      input.maxLength = 8;
      input.addEventListener("input", preview);
      preview();
    }
    input.defaultValue = input.value;
    fields.append(
      node("div", { class: "field" }, [
        node("label", { for: input.id, text: entry.label }),
        input,
        note,
      ]),
    );
  }
  form.append(
    fields,
    errors,
    node("button", {
      class: "button primary",
      type: "submit",
      text: "Review and save overrides",
    }),
  );
  return [
    panel(
      "Operational environment",
      "These per-account overrides survive host changes with the same database and key. Editing values does not expose secrets or rewrite your .env file.",
      [form],
    ),
    panel(
      "Protected host configuration",
      "Change encryption keys, database location, session names, and owner sign-in credentials on the host during a reviewed migration.",
      [
        facts(
          data.protected.map((entry) => [
            entry.key,
            entry.configured ? "Configured · hidden" : "Not configured",
          ]),
        ),
      ],
    ),
  ];
}
function renderAccess(data) {
  const label = userInput(
    "grant-label",
    "Person or purpose",
    "Use a recognizable label, for example Weekend moderator.",
  );
  const role = node("select", { id: "grant-role" }, [
    node("option", {
      value: "viewer",
      text: "Viewer · read status, usage, groups, logs",
    }),
    node("option", {
      value: "moderator",
      text: "Moderator · bot policy and bans",
    }),
    node("option", {
      value: "operator",
      text: "Operator · workers, pairing, group exits",
    }),
  ]);
  const days = node("input", {
    id: "grant-days",
    type: "number",
    min: "1",
    max: "365",
    value: "30",
    inputmode: "numeric",
  });
  const choices = state.actor.sessions.map((id) =>
    node("label", { class: "checkbox-label" }, [
      node("input", {
        type: "checkbox",
        name: "grant-session",
        value: id,
        checked: id === state.selected,
      }),
      node("span", { text: id }),
    ]),
  );
  const form = node(
    "form",
    {
      novalidate: "",
      onsubmit(event) {
        event.preventDefault();
        const sessions = [
          ...form.querySelectorAll('input[name="grant-session"]:checked'),
        ].map((input) => input.value);
        const duration = Number(days.value);
        if (
          !label.input.value.trim() ||
          label.input.value.length > 60 ||
          !sessions.length ||
          !Number.isInteger(duration) ||
          duration < 1 ||
          duration > 365
        )
          return fieldError(
            label.input,
            label.error,
            "Enter a label, choose a session, and set an expiry from 1 to 365 days.",
          );
        void showDialog({
          title: "Create this access grant?",
          description: `${label.input.value.trim()} receives ${role.value} access to ${sessions.join(", ")} for ${duration} days. They cannot manage owner settings or create other grants.`,
          label: "Create access token",
          run: async () => {
            const result = await perform(
              "/api/access",
              {
                label: label.input.value.trim(),
                role: role.value,
                sessions,
                days: duration,
              },
              "Scoped access created. Copy the token once, then keep it private.",
            );
            state.secret = result.token;
            state.dirty = false;
            state.data.accounts.push(result.account);
            renderView(state.data);
          },
        });
      },
    },
    [
      ...label.nodes,
      node("div", { class: "form-grid" }, [
        node("div", {}, [
          node("label", { for: "grant-role", text: "Panel role" }),
          role,
        ]),
        node("div", {}, [
          node("label", { for: "grant-days", text: "Expires after (days)" }),
          days,
        ]),
      ]),
      node("fieldset", {}, [
        node("legend", { text: "Allowed sessions" }),
        node("div", { class: "session-choices" }, choices),
      ]),
      node("button", {
        class: "button primary",
        type: "submit",
        text: "Review access grant",
      }),
    ],
  );
  const output = [];
  if (state.secret) {
    const secret = node("input", {
      id: "issued-token",
      type: "password",
      value: state.secret,
      readOnly: true,
      autocomplete: "off",
      "aria-label": "New access token",
    });
    const show = button("Show token", () => {
      secret.type = secret.type === "password" ? "text" : "password";
      show.textContent =
        secret.type === "password" ? "Show token" : "Hide token";
      show.setAttribute("aria-pressed", String(secret.type === "text"));
    });
    show.setAttribute("aria-pressed", "false");
    const copy = button("Copy token", async () => {
      try {
        await navigator.clipboard.writeText(secret.value);
        notice(
          "Access token copied. Share it privately with its intended user.",
        );
      } catch {
        secret.type = "text";
        secret.select();
        notice(
          "Clipboard access was denied. The token is selected so you can copy it manually.",
          true,
        );
      }
    });
    output.push(
      panel(
        "Copy this token once",
        "It cannot be recovered after leaving this section. Revoke and issue a new grant if it is lost.",
        [
          node("div", { class: "secret-field" }, [secret, show]),
          node("div", { class: "row-actions" }, [
            copy,
            button("Dismiss token", () => {
              state.secret = null;
              secret.value = "";
              renderView(state.data);
            }),
          ]),
        ],
      ),
    );
  }
  output.push(
    panel(
      "Create a scoped grant",
      "Viewer is the default. Owner access stays with the deployment token and cannot be granted here.",
      [form],
    ),
    searchableTable({
      title: "Panel access grants",
      columns: ["Label", "Role", "Sessions", "Expires", "Action"],
      rows: data.accounts,
      rowCells: (account) => [
        account.label,
        account.role,
        account.sessions.join(", "),
        dateTime(account.expires),
        account.revoked
          ? node("span", { text: "Revoked" })
          : button(
              "Revoke",
              () =>
                confirmAction(
                  `Revoke ${account.label}?`,
                  "This token and its signed-in panel sessions will lose access. A new grant is required to restore it.",
                  "Revoke access",
                  `/api/access/${account.id}/revoke`,
                  {},
                  true,
                ),
              { intent: "danger-outline" },
            ),
      ],
      emptyText:
        "No scoped access grants. The deployment owner is available through the host token.",
    }),
  );
  return output;
}
function renderAudit(data) {
  const children = [
    dayControl(),
    searchableTable({
      title: "Panel action history",
      columns: ["Time", "Actor", "Session", "Action", "Outcome"],
      rows: data.rows,
      rowCells: (row) => [
        dateTime(row.time),
        `${row.actor} (${row.role})`,
        row.session,
        `${row.action}${row.target ? ` · ${row.target}` : ""}`,
        row.outcome,
      ],
      emptyText: "No panel actions were recorded for this UTC date.",
    }),
  ];
  if (data.next)
    children.push(
      button("Load more activity", async () => {
        try {
          const more = await api(
            `/api/audit?day=${state.day}&after=${encodeURIComponent(data.next)}`,
          );
          state.data = {
            ...more,
            weekly: data.weekly,
            rows: [...data.rows, ...more.rows],
          };
          renderView(state.data);
        } catch (error) {
          notice(error.message, true);
        }
      }),
    );
  return children;
}
function renderView(data) {
  const renderers = {
    overview: renderOverview,
    moderation: renderModeration,
    groups: renderGroups,
    usage: renderUsage,
    workflows: renderWorkflows,
    games: renderGames,
    gallery: renderGallery,
    logs: logsView,
    environment: renderEnvironment,
    access: renderAccess,
    audit: renderAudit,
  };
  $("view-content").replaceChildren(...renderers[state.view](data));
  if (state.view === "logs") {
    mergeLogRows(data.rows ?? []);
    renderLogs(true);
  }
}
async function start(actor, csrf) {
  state.actor = actor;
  state.csrf = csrf;
  state.stale = false;
  $("unlock-panel").hidden = true;
  $("console").hidden = false;
  $("lock").hidden = false;
  $("identity").hidden = false;
  $("identity").textContent = `${actor.role} · ${actor.label}`;
  $("token").value = "";
  const list = await api("/api/sessions", { signal: undefined });
  state.sessions = list.sessions;
  const params = new URLSearchParams(location.search);
  const selected = actor.sessions.includes(params.get("session"))
    ? params.get("session")
    : actor.sessions[0];
  await navigate(selected, params.get("view") ?? "overview", true);
  clearInterval(state.poll);
  state.poll = setInterval(() => {
    if (document.hidden || state.busy || state.dirty || !state.actor) return;
    if (["overview", "moderation"].includes(state.view))
      void loadView({ quiet: true });
  }, 10000);
}
$("unlock-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const token = $("token").value.trim();
  if (token.length < 32)
    return fieldError(
      $("token"),
      $("unlock-error"),
      "Enter your complete access token.",
    );
  fieldError($("token"), $("unlock-error"), "");
  $("unlock-submit").disabled = true;
  try {
    const result = await api("/api/login", {
      method: "POST",
      data: { token },
      signal: undefined,
    });
    await start(result.actor, result.csrf);
  } catch (error) {
    fieldError($("token"), $("unlock-error"), error.message);
  } finally {
    $("unlock-submit").disabled = false;
  }
});
$("show-token").addEventListener("click", () => {
  const visible = $("token").type === "password";
  $("token").type = visible ? "text" : "password";
  $("show-token").textContent = visible ? "Hide" : "Show";
  $("show-token").setAttribute("aria-pressed", String(visible));
});
$("lock").addEventListener("click", async () => {
  try {
    await api("/api/logout", { method: "POST", data: {}, signal: undefined });
  } catch {}
  lock();
});
$("session-select").addEventListener("change", () => {
  void navigate($("session-select").value, state.view);
});
$("add-bot").addEventListener("click", addBot);
$("overview-logs").addEventListener("click", (event) =>
  openSection(event, "logs"),
);
const sectionsToggle = $("sections-toggle");
sectionsToggle.addEventListener("click", () => {
  const open = sectionsToggle.getAttribute("aria-expanded") === "true";
  sectionsToggle.setAttribute("aria-expanded", String(!open));
});
sectionsToggle.closest(".rail").addEventListener("keydown", (event) => {
  if (
    event.key !== "Escape" ||
    !sectionsToggle.getClientRects().length ||
    sectionsToggle.getAttribute("aria-expanded") !== "true"
  )
    return;
  sectionsToggle.setAttribute("aria-expanded", "false");
  sectionsToggle.focus();
});
for (const type of ["input", "change"])
  $("view-content").addEventListener(type, (event) => {
    const form = event.target.closest("form");
    if (form && !["phone-form", "gallery-filter"].includes(form.id))
      state.dirty = true;
  });
$("refresh").addEventListener("click", () => {
  if (state.dirty)
    return showDialog({
      title: "Reload these settings?",
      description:
        "Unsaved field changes will be discarded and replaced with the server's current values.",
      label: "Reload settings",
      run: async () => {
        state.dirty = false;
        await loadView();
      },
    });
  void loadView();
});
$("dialog-cancel").addEventListener("click", closeDialog);
$("action-dialog").addEventListener("cancel", (event) => {
  event.preventDefault();
  closeDialog();
});
$("dialog-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (state.busy || !state.dialogAction) return;
  $("dialog-commit").disabled = true;
  $("dialog-cancel").disabled = true;
  $("dialog-form").setAttribute("aria-busy", "true");
  try {
    const completed = await state.dialogAction();
    if (completed === false) return;
    $("action-dialog").close();
    state.dialogAction = null;
    $("dialog-fields").replaceChildren();
    if (state.dialogFocus?.isConnected) state.dialogFocus.focus();
    else $("view-title").focus();
  } catch (error) {
    $("dialog-error").textContent = error.message;
  } finally {
    $("dialog-commit").disabled = false;
    $("dialog-cancel").disabled = false;
    $("dialog-form").setAttribute("aria-busy", "false");
  }
});
window.addEventListener("popstate", () => {
  const params = new URLSearchParams(location.search);
  if (state.actor)
    void navigate(
      state.actor.sessions.includes(params.get("session"))
        ? params.get("session")
        : state.selected,
      params.get("view") ?? "overview",
      true,
    );
});
window.addEventListener("beforeunload", (event) => {
  if (state.dirty) event.preventDefault();
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && state.actor && !state.dirty)
    void loadView({ quiet: true });
});
try {
  const result = await api("/api/me", { signal: undefined });
  await start(result.actor, result.csrf);
} catch {
  $("token").focus();
}
