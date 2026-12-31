// The project's GitHub page in numbers, for the repo command.
import { panel, row } from "../economy/format.js";

export const REPO = "FantoX/Nayra-MD";
export const REPO_URL = `https://github.com/${REPO}`;
const API = `https://api.github.com/repos/${REPO}`;
// GitHub answers 60 requests an hour without a login; one report takes five.
const FRESH_MS = 10 * 60_000;
const RETRY_MS = 60_000;
let cached;

async function ask(path, signal) {
  const timeout = AbortSignal.timeout(4000);
  const response = await fetch(`${API}${path}`, {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    headers: { "User-Agent": "Nayra-MD", Accept: "application/json" },
    redirect: "error",
  });
  if (response.ok) return { data: await response.json(), response };
  await response.body?.cancel();
  return { status: response.status };
}

// How many items a list has, read from one item per page and the number of
// the last page.
async function countOf(path, signal) {
  const { data, response } = await ask(`${path}per_page=1`, signal);
  if (!Array.isArray(data)) return undefined;
  const last = response.headers
    .get("link")
    ?.match(/[?&]page=(\d+)[^>]*>;\s*rel="last"/)?.[1];
  return last ? Number(last) : data.length;
}

const number = (value) =>
  Number.isFinite(value) ? value.toLocaleString("en-US") : undefined;
const day = (value) =>
  Number.isNaN(Date.parse(value))
    ? undefined
    : new Date(value).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      });
const size = (kilobytes) =>
  Number.isFinite(kilobytes)
    ? `${(kilobytes / 1024).toFixed(kilobytes < 10_240 ? 2 : 0)} MB`
    : undefined;
function ago(value, now) {
  const minutes = Math.floor((now - Date.parse(value)) / 60_000);
  if (!Number.isFinite(minutes)) return undefined;
  if (minutes < 2) return "just now";
  if (minutes < 60) return `${minutes} minutes ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} ${days === 1 ? "day" : "days"} ago`;
  return day(value);
}
// Only what GitHub answered is shown.
const fact = (icon, label, value) =>
  value === undefined || value === null ? null : row(icon, label, value);

async function report(signal, now) {
  const main = await ask("", signal);
  const repo = main.data;
  if (repo?.full_name !== REPO || repo.private !== false)
    return { missing: main.status === 404 };
  const optional = (work) =>
    work.catch(() => {
      signal?.throwIfAborted();
    });
  const [pulls, people, commits, release] = await Promise.all([
    optional(countOf("/pulls?state=open&", signal)),
    optional(countOf("/contributors?", signal)),
    optional(countOf("/commits?", signal)),
    optional(ask("/releases/latest", signal)),
  ]);
  // GitHub counts pull requests as issues too.
  const issues = repo.open_issues_count;
  return {
    blocks: [
      [
        "📊 *Repository*",
        fact("⭐", "Stars", number(repo.stargazers_count)),
        fact("🍴", "Forks", number(repo.forks_count)),
        fact("👀", "Watching", number(repo.subscribers_count)),
        pulls === undefined
          ? fact("🐞", "Open issues and pull requests", number(issues))
          : fact("🐞", "Open issues", number(Math.max(0, issues - pulls))),
        fact("🔀", "Open pull requests", number(pulls)),
        fact("👥", "Contributors", number(people)),
        fact("📝", "Commits", number(commits)),
      ],
      [
        "📦 *Project*",
        fact("🏷️", "Latest release", release?.data?.tag_name),
        fact("💻", "Language", repo.language),
        fact("📜", "License", repo.license?.name ?? "Not specified"),
        fact("💾", "Size", size(repo.size)),
        fact("📅", "Created", day(repo.created_at)),
        fact("🕐", "Last update", ago(repo.pushed_at ?? repo.updated_at, now)),
      ],
    ],
  };
}

import { DEFAULT_BOT_NAME, botNameOf } from "./bot-name.js";

export async function repositoryText({
  signal,
  now = Date.now(),
  botName = DEFAULT_BOT_NAME,
} = {}) {
  const name = botNameOf(botName);
  let result = cached?.until > now ? cached.result : null;
  if (!result) {
    result = {};
    try {
      result = await report(signal, now);
    } catch {
      // Without GitHub the link still helps.
      signal?.throwIfAborted();
    }
    cached = { result, until: now + (result.blocks ? FRESH_MS : RETRY_MS) };
  }
  const heading =
    name === DEFAULT_BOT_NAME
      ? ["🎀 *PROJECT NAYRA*", "_Open source on GitHub_"]
      : [
          `🎀 *${name.toUpperCase()}*`,
          "_Powered by Project Nayra · Open source on GitHub_",
        ];
  return panel(
    heading,
    ...(result.blocks ?? [
      result.missing
        ? "🔒 _The repository isn't public yet. Its stars, forks and issues show up here as soon as it is._"
        : "📡 _GitHub didn't answer, so the numbers are missing this time._",
    ]),
    [
      `🔗 ${REPO_URL}`,
      result.blocks && "⭐ _Like Project Nayra? A star on GitHub helps a lot._",
    ],
  );
}
