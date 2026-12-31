import { loadEnvFile } from "node:process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";
import { playOrigin } from "./games/solitaire-web.js";
import { aiProviders } from "./core/chatbot.js";
import { groqModels, resolveGroqKey } from "./core/groq.js";
import { proxyPeers } from "./web/proxy.js";
import { DEFAULT_BOT_NAME, isBotName } from "./core/bot-name.js";

export { DEFAULT_BOT_NAME, isBotName };

export function readEnvFile(path) {
  try {
    return parseEnv(readFileSync(path, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return {};
  }
}

export function loadEnvironment(path = ".env") {
  try {
    loadEnvFile(path);
    const file = readEnvFile(path);
    if (file.PREFIX !== undefined) process.env.PREFIX = file.PREFIX;
    if (file.BOT_NAME !== undefined) process.env.BOT_NAME = file.BOT_NAME;
    if (file.PANEL_PUBLIC_URL && file.PANEL_PROXY_TOKEN) {
      for (const key of [
        "PANEL_PUBLIC_URL",
        "PANEL_PROXY_TOKEN",
        "WEB_HOST",
        "WEB_PORT",
        "TRUST_PROXY",
        "TRUST_PROXY_IPS",
        "ALLOW_INSECURE_HTTP",
        "PLAYER_PORTAL_URL",
        "SOLITAIRE_PUBLIC_URL",
      ])
        if (file[key] !== undefined) process.env[key] = file[key];
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

export const isCommandPrefix = (value) =>
  typeof value === "string" &&
  value.length >= 1 &&
  value.length <= 8 &&
  !/\s/u.test(value);

export function readPanelConfig(env = process.env) {
  return readConfig({
    ...env,
    SESSION_ID: (env.SESSIONS ?? "main").split(",")[0].trim(),
  });
}

export function readConfig(env = process.env) {
  const boolean = (key, fallback = false) => {
    if (!["true", "false"].includes(env[key] ?? "false"))
      throw new Error(`${key} must be true or false`);
    return env[key] === undefined ? fallback : env[key] === "true";
  };
  const integer = (key, fallback, min = 1, max = 1_000_000) => {
    const value = Number(env[key] ?? fallback);
    if (!Number.isSafeInteger(value) || value < min || value > max)
      throw new Error(`Invalid ${key}`);
    return value;
  };
  const sessions = (env.SESSIONS ?? "main")
    .split(",")
    .map((value) => value.trim());
  if (
    sessions.length > 32 ||
    new Set(sessions).size !== sessions.length ||
    sessions.some((value) => !/^[a-z0-9][a-z0-9-]{0,31}$/.test(value))
  )
    throw new Error("SESSIONS must contain 1–32 unique lowercase names");
  const sessionId =
    env.SESSION_ID ?? (sessions.length === 1 ? sessions[0] : undefined);
  if (!sessions.includes(sessionId))
    throw new Error(
      "Use npm run start:pm2 for multiple sessions, or set SESSION_ID",
    );
  if (!/^[a-f0-9]{64}$/i.test(env.AUTH_KEY ?? ""))
    throw new Error(
      "AUTH_KEY must be 32 random bytes in hex; run npm run setup",
    );
  if (
    (env.ADMIN_TOKEN ?? "").length < 32 ||
    (env.ADMIN_TOKEN ?? "").length > 256 ||
    /\s/.test(env.ADMIN_TOKEN)
  )
    throw new Error(
      "ADMIN_TOKEN must contain 32-256 characters without whitespace; run npm run setup",
    );
  const dbDriver = env.DB_DRIVER ?? "sqlite";
  if (!["sqlite", "postgres", "mongodb"].includes(dbDriver))
    throw new Error("DB_DRIVER must be sqlite, postgres or mongodb");
  if (
    dbDriver === "postgres" &&
    !/^postgres(?:ql)?:\/\//.test(env.DATABASE_URL ?? "")
  )
    throw new Error("Set DATABASE_URL for PostgreSQL");
  if (
    dbDriver === "mongodb" &&
    !/^mongodb(?:\+srv)?:\/\//.test(env.MONGODB_URI ?? "")
  )
    throw new Error("Set MONGODB_URI for MongoDB");
  const rawBotName = env.BOT_NAME;
  const botName =
    rawBotName === undefined || rawBotName.trim() === ""
      ? DEFAULT_BOT_NAME
      : rawBotName.trim();
  if (!isBotName(botName))
    throw new Error(
      "BOT_NAME must be 1–40 printable characters without control characters",
    );
  const prefix = env.PREFIX ?? "-";
  if (!isCommandPrefix(prefix))
    throw new Error("PREFIX must be 1–8 non-space characters");
  const menuMedia = (env.MENU_MEDIA ?? "assets/nayra-intro.mp4").trim();
  if (
    menuMedia &&
    !/^https:\/\/[^\s]+$/i.test(menuMedia) &&
    !/^assets\/[\w-][\w.-]*\.(?:png|jpe?g|webp|gif|mp4)$/i.test(menuMedia)
  )
    throw new Error(
      "MENU_MEDIA must be an image or MP4 in assets/, an https URL, or empty",
    );
  const phoneList = (key, alias) => {
    const raw =
      env[key] ?? (alias && (env[alias] ?? env[alias.toUpperCase()])) ?? "";
    const numbers = raw
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
    if (numbers.some((value) => !/^[1-9]\d{6,14}$/.test(value)))
      throw new Error(`${key} must use international digits`);
    return new Set(numbers.map((number) => number + "@s.whatsapp.net"));
  };
  if (!["true", "false"].includes(env.CONNECT_ON_START ?? "false"))
    throw new Error("CONNECT_ON_START must be true or false");
  if (!["true", "false"].includes(env.ALLOW_INSECURE_HTTP ?? "false"))
    throw new Error("ALLOW_INSECURE_HTTP must be true or false");
  const logLevel = env.LOG_LEVEL ?? "info";
  const logFormat = env.LOG_FORMAT ?? "pretty";
  if (!["pretty", "json"].includes(logFormat))
    throw new Error("LOG_FORMAT must be pretty or json");
  const chatbotModel = env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  if (
    !/^gemini-[a-z0-9.-]{1,72}$/.test(chatbotModel) ||
    /[\r\n]/.test(env.GEMINI_API_KEY ?? "")
  )
    throw new Error("Invalid GEMINI_MODEL or GEMINI_API_KEY");
  const pluginGithubUser = env.PLUGIN_GITHUB_USER ?? "FantoX";
  if (!/^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/i.test(pluginGithubUser))
    throw new Error("Invalid PLUGIN_GITHUB_USER");
  if (
    !["fatal", "error", "warn", "info", "debug", "trace", "silent"].includes(
      logLevel,
    )
  )
    throw new Error("Invalid LOG_LEVEL");
  const autoMessageScope = env.AUTO_MESSAGE_SCOPE ?? "pm";
  if (!["pm", "group", "all"].includes(autoMessageScope))
    throw new Error("AUTO_MESSAGE_SCOPE must be pm, group or all");
  const autoReactEmojis = (env.AUTO_REACT_EMOJIS ?? "❤️,👍,🔥")
    .split(",")
    .map((value) => value.trim());
  const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  if (
    autoReactEmojis.length > 20 ||
    autoReactEmojis.some(
      (value) =>
        value.length > 32 ||
        [...segmenter.segment(value)].length !== 1 ||
        !/[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u.test(
          value,
        ) ||
        /\p{Cc}/u.test(value),
    )
  )
    throw new Error(
      "AUTO_REACT_EMOJIS must contain 1–20 comma-separated emoji",
    );
  const providers = aiProviders(env);
  const panelPublicUrl = env.PANEL_PUBLIC_URL
    ? playOrigin(env.PANEL_PUBLIC_URL, "PANEL_PUBLIC_URL")
    : undefined;
  const panelProxyToken = env.PANEL_PROXY_TOKEN || "";
  const trustProxy = boolean("TRUST_PROXY");
  if (panelProxyToken && !/^[a-f0-9]{64}$/.test(panelProxyToken))
    throw new Error(
      "PANEL_PROXY_TOKEN must be 32 random bytes written as lowercase hex.",
    );
  if (
    panelPublicUrl &&
    (!trustProxy || !panelProxyToken || env.ALLOW_INSECURE_HTTP === "true")
  )
    throw new Error(
      "PANEL_PUBLIC_URL requires TRUST_PROXY=true, a PANEL_PROXY_TOKEN and ALLOW_INSECURE_HTTP=false.",
    );
  return {
    sessionId,
    sessions,
    botName,
    prefix,
    pluginGithubUser,
    owners: phoneList("OWNER_NUMBERS"),
    adminToken: env.ADMIN_TOKEN,
    authKey: env.AUTH_KEY,
    dbDriver,
    logLevel,
    logFormat,
    reviveDebug: boolean("REVIVE_DEBUG"),
    chatbotLogText: boolean("CHATBOT_LOG_TEXT"),
    // On by default; set CHATBOT_WEB_SEARCH=false to turn it off.
    chatbotWebSearch: env.CHATBOT_WEB_SEARCH?.trim().toLowerCase() !== "false",
    // On by default; set CHATBOT_COMMANDS=false to stop the chatbot using commands.
    chatbotCommands: env.CHATBOT_COMMANDS?.trim().toLowerCase() !== "false",
    chatbotKey: env.GEMINI_API_KEY?.trim() ?? "",
    chatbotModel,
    aiProviders: providers,
    voiceAi: boolean("AI_VOICE_ENABLED"),
    groupSchedules: boolean("ENABLE_GROUP_SCHEDULES"),
    groqKey: resolveGroqKey(env),
    groqModels: groqModels(env),
    pmChatbotAllowed: boolean("ALLOW_PM_CHATBOT"),
    pmAutoReplyList: phoneList("PM_AUTO_REPLY_LIST", "pmautoreplylist"),
    pmAutoReplyException: phoneList(
      "PM_AUTO_REPLY_EXCEPTION",
      "pmautoreplyexception",
    ),
    sqlitePath: resolve(env.SQLITE_PATH ?? "./data/nayra.sqlite"),
    databaseUrl: env.DATABASE_URL,
    mongodbUri: env.MONGODB_URI,
    mongodbDatabase: env.MONGODB_DATABASE ?? "nayra",
    webHost: env.WEB_HOST ?? "127.0.0.1",
    webPort: integer("WEB_PORT", 3210, 1, 65535),
    panelPublicUrl,
    panelProxyToken,
    trustedProxyPeers: proxyPeers(env.TRUST_PROXY_IPS),
    playerPortalUrl: env.PLAYER_PORTAL_URL
      ? playOrigin(env.PLAYER_PORTAL_URL, "PLAYER_PORTAL_URL")
      : undefined,
    solitairePublicUrl: env.SOLITAIRE_PUBLIC_URL
      ? playOrigin(env.SOLITAIRE_PUBLIC_URL)
      : "",
    connectOnStart: env.CONNECT_ON_START === "true",
    autoStatusView: boolean("AUTO_STATUS_VIEW"),
    autoStatusReact: boolean("AUTO_STATUS_REACT"),
    autoReadMessages: boolean("AUTO_READ_MESSAGES"),
    autoReactMessages: boolean("AUTO_REACT_MESSAGES"),
    autoRejectCalls: boolean("AUTO_REJECT_CALLS"),
    autoTyping: boolean("AUTO_TYPING", true),
    markOnlineOnConnect: boolean("MARK_ONLINE_ON_CONNECT"),
    autoMessageScope,
    autoReactEmojis,
    autoActionRate: integer("AUTO_ACTION_RATE", 10, 1, 60),
    userRate: integer("USER_RATE", 10, 1, 1000),
    rateWindowMs: 60_000,
    outboundRate: integer("OUTBOUND_RATE", 20),
    outboundWindowMs: integer("OUTBOUND_WINDOW_MS", 60_000),
    maxConcurrent: integer("MAX_CONCURRENT_COMMANDS", 4, 1, 32),
    // 0 means commands may run as long as they need, which is the default.
    commandTimeoutMs: ["", "0"].includes((env.COMMAND_TIMEOUT_MS ?? "").trim())
      ? 0
      : integer("COMMAND_TIMEOUT_MS", 0, 100, 3_600_000),
    menuMedia,
    authCheckpointMs: integer("AUTH_CHECKPOINT_MS", 60_000, 5000, 3600_000),
    trustProxy,
    allowInsecureHttp: env.ALLOW_INSECURE_HTTP === "true",
  };
}
