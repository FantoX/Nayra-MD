import { randomBytes, createHash } from "node:crypto";
import { GameStore } from "../storage/game-store.js";
import { CommandError } from "./moderation.js";
import { botNameOf, botPossessive } from "./bot-name.js";
import { pickRow } from "./pick.js";
import { afterWords, oneLine } from "./typed-text.js";

const minute = 60_000,
  day = 1440 * minute,
  week = 7 * day;
const id = () => randomBytes(6).toString("hex");
const fail = (message) => {
  throw new CommandError(message);
};
const votes = { going: "Going", maybe: "Maybe", no: "Can't go" };
const groupId = /^\d{5,30}(?:-\d{1,20})?@g\.us$/;
const clean = (value, limit) => {
  if (typeof value !== "string") fail("Enter text.");
  const text = value.trim().replace(/[\p{Cc}\p{Bidi_Control}]/gu, " ");
  if (!text || text.length > limit) fail(`Enter 1–${limit} characters.`);
  return text;
};
// The same for texts that may have several lines.
const cleanLines = (value, limit) => {
  if (typeof value !== "string") fail("Enter text.");
  const text = value
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[\p{Cc}\p{Bidi_Control}]/gu, " ").trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!text || text.length > limit) fail(`Enter 1–${limit} characters.`);
  return text;
};
// Fri, 1 Jan 2027, 6:30 pm (Asia/Kolkata), in the zone someone chose or else
// the one this computer is set to.
const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const clock = (time, zone = localZone()) =>
  `${new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(time)} (${zone})`;
// The next free number in a chat's list. It stays with the row, so cancelling
// one item doesn't renumber the rest.
const nextNumber = (rows) => Math.max(0, ...rows.map((row) => row.no ?? 0)) + 1;
// Rows saved before they had numbers get one the first time they are listed.
function numberRows(rows) {
  let changed = false;
  for (const row of rows)
    if (!row.no) {
      row.no = nextNumber(rows);
      changed = true;
    }
  return changed;
}
const alike = (rows, row) =>
  rows.filter((r) => r.chat === row.chat && r.kind === row.kind);

function wallTime(date, time, zone) {
  if (
    !/^\d{4}-\d\d-\d\d$/.test(date) ||
    !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) ||
    !zone
  )
    fail(
      "Write the date as YYYY-MM-DD, the time as HH:MM and a time zone such as Asia/Kolkata.",
    );
  const local = Date.parse(`${date}T${time}:00Z`);
  if (
    !Number.isFinite(local) ||
    new Date(local).toISOString().slice(0, 10) !== date
  )
    fail("Enter a valid calendar date.");
  let fmt;
  try {
    fmt = new Intl.DateTimeFormat("sv-SE", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    fail("That time zone isn't known. Use one such as Asia/Kolkata.");
  }
  const options = [local - day, local, local + day].map((sample) => {
    const wall = Date.parse(fmt.format(sample).replace(" ", "T") + ":00Z");
    return local + sample - wall;
  });
  const match = options
    .filter((at) => fmt.format(at) === `${date} ${time}`)
    .sort((a, b) => a - b)[0];
  if (match === undefined)
    fail("That local time does not exist in this time zone.");
  return match;
}

function nextWeek(row, now) {
  const first = Date.parse(row.date + "T00:00:00Z");
  for (let n = Math.max(1, Math.floor((now - row.at) / week)); ; n++) {
    const date = new Date(first + n * week).toISOString().slice(0, 10);
    try {
      const at = wallTime(date, row.time, row.zone);
      if (at > now) return { date, at };
    } catch (error) {
      if (!(error instanceof CommandError)) throw error;
    }
  }
}

const eventHint = (prefix, action) =>
  `Send ${prefix}event ${action} <number>${action === "rsvp" ? " <going|maybe|no>" : ""} with a number from ${prefix}event list.`;

export class CommunityWorkflows {
  constructor(store, config, now = Date.now, alert = () => {}) {
    this.botName = botNameOf(config);
    this.db = new GameStore(store, config, "community-workflows");
    this.now = now;
    this.alert = alert;
  }
  change(key, work, signal) {
    return this.db.transaction(async (tx) => {
      const rows = (await tx.get(key)) ?? [];
      return work(rows, (value = rows) => tx.set(key, value));
    }, signal);
  }
  addJob(row) {
    return this.change("jobs", (rows, save) => {
      const keep = rows.filter(
        (r) => !r.finishedAt || r.finishedAt > this.now() - 30 * day,
      );
      if (
        keep.length >= 96 ||
        keep.filter((r) => r.chat === row.chat && !r.finishedAt).length >= 10
      )
        fail(
          "The delivery queue is full. Cancel an existing job or try later.",
        );
      const existing = keep.find((r) => r.id === row.id);
      if (existing) return existing;
      numberRows(alike(keep, row));
      row.no = nextNumber(alike(keep, row));
      keep.push(row);
      save(keep);
      return row;
    });
  }
  jobs(chat, kind) {
    return this.change("jobs", (rows, save) => {
      const found = rows.filter(
        (r) =>
          (chat ? r.chat === chat : r.kind !== "personal") &&
          (!kind || r.kind === kind),
      );
      if (chat && kind && numberRows(found)) save();
      return found;
    });
  }
  // `job` is its ID, or in a chat also its number or the start of its text.
  cancelJob(job, chat, kind) {
    return this.change("jobs", (rows, save) => {
      const here = rows.filter(
        (r) =>
          (chat ? r.chat === chat : r.kind !== "personal") &&
          (!kind || r.kind === kind),
      );
      const row = chat
        ? pickRow(
            here.filter((r) => !r.finishedAt),
            job,
            (r) => r.text,
          )
        : here.find((r) => r.id === job);
      if (!row || row.finishedAt || row.lease > this.now())
        fail(
          chat
            ? "I couldn't find that one, or it's being sent right now."
            : "That job is unavailable or being submitted.",
        );
      row.finishedAt = this.now();
      row.status = "cancelled";
      save();
      return row;
    });
  }
  claim() {
    return this.change("jobs", (rows, save) => {
      const now = this.now();
      const row = rows.find(
        (r) => !r.finishedAt && (r.retryAt ?? r.at) <= now && !(r.lease > now),
      );
      if (!row) return null;
      row.lease = now + minute;
      row.status = "submitting";
      save();
      return { ...row };
    });
  }
  async complete(row, outcome) {
    const failed = await this.change("jobs", (rows, save) => {
      const current = rows.find(
        (r) => r.id === row.id && r.lease === row.lease,
      );
      if (!current) return false;
      const now = this.now();
      current.lease = null;
      current.lastRun = { at: now, due: row.at, status: outcome };
      if (
        outcome === "deferred" ||
        (outcome === "failed" && (current.attempts ?? 0) < 2)
      ) {
        if (outcome === "failed")
          current.attempts = (current.attempts ?? 0) + 1;
        current.status = "pending";
        current.retryAt = now + (current.attempts ?? 1) * minute;
        save();
        return false;
      }
      if (current.repeat) {
        Object.assign(current, nextWeek(current, now), {
          status: "pending",
          attempts: 0,
          retryAt: null,
        });
      } else {
        current.status = outcome;
        current.finishedAt = now;
      }
      save();
      return outcome === "failed";
    });
    if (failed)
      this.alert("scheduled_job_failed", { job: row.id, kind: row.kind });
  }
  async deliver(send) {
    for (let i = 0; i < 2; i++) {
      const row = await this.claim();
      if (!row) return;
      let outcome;
      try {
        const messageId = createHash("sha256")
          .update(`community:${row.id}:${row.at}`)
          .digest("hex")
          .slice(0, 32)
          .toUpperCase();
        outcome = await send(row, messageId);
      } catch {
        outcome = "failed";
      }
      await this.complete(row, outcome);
    }
  }
  schedulePlan(chat, { date, time, zone, text, repeat = false }) {
    if (!groupId.test(chat)) fail("Choose a WhatsApp group.");
    const at = wallTime(date, time, zone);
    if (at <= this.now() || at > this.now() + 366 * day)
      fail("Schedule within the next year.");
    return {
      id: id(),
      chat,
      at,
      date,
      time,
      zone,
      text: cleanLines(text, 700),
      repeat: repeat === true,
      kind: "announcement",
      status: "pending",
    };
  }
  async schedule(chat, input) {
    return this.addJob(this.schedulePlan(chat, input));
  }
  async answers(chat, type, key, value) {
    if (!groupId.test(chat) || !["rules", "faq", "saved"].includes(type))
      fail("Choose a group and answer type.");
    const name = type === "rules" ? "rules" : String(key ?? "").toLowerCase();
    if (name && !/^[a-z0-9][a-z0-9-]{0,23}$/.test(name))
      fail("Use a short name with letters, digits or hyphens.");
    return this.change("answers", (rows, save) => {
      const here = rows.filter((r) => r.chat === chat && r.type === type);
      if (value === undefined)
        return name
          ? here.find((r) => r.name === name)?.text
          : here.map((r) => r.name).sort();
      if (!name) fail("Choose a name for this answer.");
      const keep = rows.filter(
        (r) => !(r.chat === chat && r.type === type && r.name === name),
      );
      if (value !== null) {
        if (
          keep.length >= 96 ||
          (here.length >= 12 && !here.some((r) => r.name === name))
        )
          fail("The saved-answer limit has been reached.");
        keep.push({ chat, type, name, text: cleanLines(value, 600) });
      }
      save(keep);
      return true;
    });
  }
  async report(chat, reporter, quoted, reason) {
    const result = await this.change("reports", (rows, save) => {
      if (!quoted?.id || !groupId.test(chat))
        fail("Reply to a group message with the reason for the report.");
      const now = this.now();
      const keep = rows.filter((row) => row.time > now - 30 * day);
      const existing = keep.find(
        (row) =>
          row.chat === chat &&
          row.reporter === reporter &&
          row.message === quoted.id,
      );
      if (existing) return { id: existing.id, created: false };
      if (
        keep.length >= 96 ||
        keep.filter((r) => r.reporter === reporter && r.time > now - day)
          .length >= 5
      )
        fail(
          "The report limit has been reached. Contact a group admin if urgent.",
        );
      const report = {
        id: id(),
        chat,
        reporter,
        message: quoted.id,
        subject: quoted.sender,
        excerpt: quoted.text?.slice(0, 500) ?? "",
        reason: clean(reason, 350),
        status: "open",
        time: now,
      };
      keep.push(report);
      save(keep);
      return { id: report.id, created: true };
    });
    if (result.created)
      this.alert("moderation_report_received", { report: result.id });
    return result.id;
  }
  async prune() {
    const now = this.now();
    if ((this.lastPrune ?? -Infinity) + 60 * minute > now) return;
    await this.reports();
    this.lastPrune = now;
  }
  reports(action, reportId, actor) {
    return this.change("reports", (rows, save) => {
      const keep = rows.filter((row) => row.time > this.now() - 30 * day);
      if (keep.length !== rows.length) save(keep);
      if (!action) return keep.reverse();
      if (!["assign", "resolve"].includes(action))
        fail("Choose assign or resolve.");
      const row = keep.find((item) => item.id === reportId);
      if (!row || row.status === "resolved") fail("The report is unavailable.");
      if (action === "assign" && row.assignee && row.assignee !== actor)
        fail("This report is already assigned.");
      row.assignee ??= actor;
      row.status = action === "assign" ? "assigned" : "resolved";
      save(keep);
      return row;
    });
  }
  async event(c, action, args) {
    if (action === "create") {
      await c.group.requireAdmin(false);
      const [date, time, zone, ...title] = args;
      if (!zone) fail("Use event create YYYY-MM-DD HH:MM Area/City <title>.");
      const remind = title.at(-1) === "--remind";
      if (remind) title.pop();
      const at = wallTime(date, time, zone);
      if (
        at <= this.now() + (remind ? 30 * minute : 0) ||
        at > this.now() + 366 * day
      )
        fail(
          "Pick a future event date within one year. A reminder needs at least 30 minutes.",
        );
      const item = {
        id: id(),
        chat: c.chat,
        title: clean(title.join(" "), 110),
        at,
        zone,
        choices: {},
      };
      await this.db.transaction(async (tx) => {
        const rows = ((await tx.get("events")) ?? []).filter(
          (r) => r.at > this.now() - 7 * day,
        );
        if (
          rows.length >= 64 ||
          rows.filter((r) => r.chat === c.chat).length >= 8
        )
          fail("This session has too many events.");
        if (remind) {
          const jobs = ((await tx.get("jobs")) ?? []).filter(
            (r) => !r.finishedAt || r.finishedAt > this.now() - 30 * day,
          );
          if (
            jobs.length >= 96 ||
            jobs.filter((r) => r.chat === c.chat && !r.finishedAt).length >= 10
          )
            fail("The delivery queue is full.");
          jobs.push({
            id: item.id,
            chat: c.chat,
            at: at - 30 * minute,
            kind: "event",
            status: "pending",
            text: `Reminder: ${item.title} starts at ${clock(at, zone)}.`,
          });
          tx.set("jobs", jobs);
        }
        const here = rows.filter((r) => r.chat === c.chat);
        numberRows(here);
        item.no = nextNumber(here);
        rows.push(item);
        tx.set("events", rows);
      }, c.signal);
      return item;
    }
    if (action === "cancel") {
      await c.group.requireAdmin(false);
      return this.db.transaction(async (tx) => {
        const rows = (await tx.get("events")) ?? [];
        const here = rows.filter(
          (r) => r.chat === c.chat && r.at > this.now() - 7 * day,
        );
        numberRows(here);
        const item = pickRow(here, args.join(" "), (r) => r.title);
        if (!item) fail(`Which event? ${eventHint(c.prefix, "cancel")}`);
        tx.set(
          "events",
          rows.filter((r) => r !== item),
        );
        // Its reminder goes with it.
        tx.set(
          "jobs",
          ((await tx.get("jobs")) ?? []).filter(
            (r) => r.id !== item.id || r.finishedAt,
          ),
        );
        return item;
      }, c.signal);
    }
    if (!["list", "show", "rsvp"].includes(action))
      fail("Use event create, list, show, rsvp or cancel.");
    // "event rsvp 1 going", or "event rsvp going" when there is one event.
    const choice = action === "rsvp" ? args.at(-1)?.toLowerCase() : undefined;
    const wanted = (action === "rsvp" ? args.slice(0, -1) : args).join(" ");
    return this.change(
      "events",
      (rows, save) => {
        const here = rows.filter(
          (r) => r.chat === c.chat && r.at > this.now() - 7 * day,
        );
        if (numberRows(here)) save();
        if (action === "list") return here;
        const open = here.filter((r) => r.at > this.now());
        const item = wanted
          ? pickRow(here, wanted, (r) => r.title)
          : open.length === 1
            ? open[0]
            : undefined;
        if (!item)
          fail(
            here.length
              ? `Which event? ${eventHint(c.prefix, action)}`
              : "There are no events in this group.",
          );
        if (action === "rsvp") {
          if (item.at <= this.now() || !Object.hasOwn(votes, choice))
            fail("Choose going, maybe or no before the event starts.");
          if (
            !Object.hasOwn(item.choices, c.actor) &&
            Object.keys(item.choices).length >= 1024
          )
            fail("The RSVP list is full.");
          item.choices[c.actor] = choice;
          save();
        }
        return item;
      },
      c.signal,
    );
  }
  async jobView(c, action, args) {
    const personal = c.command === "remind";
    const kind = personal ? "personal" : "announcement";
    const label = personal ? "Reminders" : "Announcements";
    const jobs = (await this.jobs(c.chat, kind)).filter(
      (r) => !personal || !r.finishedAt,
    );
    const command = `${c.prefix}${c.command}`;
    if (action === "show") {
      const job = pickRow(jobs, args.join(" "), (r) => oneLine(r.text));
      if (!job)
        fail(
          `Send ${command} show <number> with a number from ${command} list.`,
        );
      return {
        text: `${personal ? "⏰ *REMINDER*" : "📣 *ANNOUNCEMENT*"}\n\n💬 ${job.text}\n\n🔢 *Number:* ${job.no}\n🕒 *When:* ${clock(job.at, job.zone)}\n📌 *Status:* ${job.status}${job.repeat ? "\n🔁 *Repeats:* weekly" : ""}`,
        fallbackText:
          !job.finishedAt && `Cancel it: ${command} cancel ${job.no}`,
        buttons: [
          ...(!job.finishedAt && !(job.lease > this.now())
            ? [
                {
                  text: personal ? "Cancel reminder" : "Cancel announcement",
                  command: `${c.command} cancel ${job.id}`,
                },
              ]
            : []),
          { text: "Back to list", command: `${c.command} list` },
        ],
      };
    }
    const recent = jobs.slice(-12).reverse();
    if (!recent.length)
      return {
        text: personal
          ? "No pending reminders."
          : "No scheduled announcements.",
      };
    const size = 8;
    const shown = (page) => recent.slice((page - 1) * size, page * size);
    const pages = Math.ceil(recent.length / size);
    const page = Number(args[0] ?? 1);
    if (!Number.isSafeInteger(page) || page < 1 || page > pages)
      fail(`Choose a page from 1 to ${pages}.`);
    return {
      text: `${personal ? "⏰" : "📣"} *${label.toUpperCase()}*${pages > 1 ? ` · page ${page}/${pages}` : ""}\n\n${shown(
        page,
      )
        .map(
          (job) =>
            `${job.no}. ${job.text.length > 60 ? `${oneLine(job.text).slice(0, 59).trimEnd()}…` : oneLine(job.text)}\n     🕒 ${clock(job.at, job.zone)}${personal ? "" : ` · ${job.status}`}`,
        )
        .join(
          "\n",
        )}\n\n💡 \`${command} show <number>\` · \`${command} cancel <number>\``,
      fallbackText: "",
      listTitle: personal ? "Choose reminder" : "Choose announcement",
      sections: [
        {
          title: label,
          rows: shown(page).map((job) => ({
            text: `${job.no}. ${oneLine(job.text)}`.slice(0, 40),
            description: `${clock(job.at, job.zone)} · ${job.status}`,
            command: `${c.command} show ${job.id}`,
          })),
        },
      ],
      buttons: [
        ...(page > 1
          ? [{ text: "Previous", command: `${c.command} list ${page - 1}` }]
          : []),
        ...(page < pages
          ? [{ text: "Next", command: `${c.command} list ${page + 1}` }]
          : []),
      ],
    };
  }
  // What to cancel: what was typed, or the only thing there is.
  async onlyJob(c, args, kind) {
    if (args.length) return args.join(" ");
    const open = (await this.jobs(c.chat, kind)).filter((r) => !r.finishedAt);
    if (open.length === 1) return open[0].id;
    fail(
      open.length
        ? `Which one? Send ${c.prefix}${c.command} cancel <number> with a number from ${c.prefix}${c.command} list.`
        : "There's nothing to cancel.",
    );
  }
  async handle(c) {
    const [action, ...args] = c.args;
    const prefix = c.prefix;
    const typed = c.rawText ?? c.args.join(" ");
    if (c.command === "remind") {
      if (c.isGroup)
        fail(`Set personal reminders in a private chat with ${this.botName}.`);
      if (action === "list" || action === "show")
        return this.jobView(c, action, args);
      if (action === "cancel") {
        await this.cancelJob(
          await this.onlyJob(c, args, "personal"),
          c.chat,
          "personal",
        );
        return { text: "Reminder cancelled." };
      }
      const [, amount, unit] =
        /^([1-9]\d{0,4})([mhd])$/.exec(args[0] ?? "") ?? [];
      const delay =
        Number(amount) * ({ m: minute, h: 60 * minute, d: day }[unit] ?? 0);
      if (action !== "in" || !delay || delay > 30 * day)
        fail(
          `Use ${prefix}remind in 2h <text>, ${prefix}remind list, or ${prefix}remind cancel <number>.`,
        );
      const row = await this.addJob({
        id: id(),
        chat: c.chat,
        at: this.now() + delay,
        text: cleanLines(afterWords(typed, 2), 500),
        kind: "personal",
        status: "pending",
      });
      return {
        text: `⏰ *REMINDER SET*\n\n💬 ${row.text}\n🕒 *When:* ${clock(row.at)}\n\n💡 \`${prefix}remind list\` · \`${prefix}remind cancel ${row.no}\``,
        fallbackText: "",
        buttons: [
          { text: "My reminders", command: "remind list" },
          { text: "Cancel it", command: `remind cancel ${row.id}` },
        ],
      };
    }
    if (c.command === "announce") {
      await c.group.requireAdmin(false);
      if (action === "cancel") {
        await this.cancelJob(
          await this.onlyJob(c, args, "announcement"),
          c.chat,
          "announcement",
        );
        return { text: "Announcement cancelled." };
      }
      if (action === "list" || action === "show")
        return this.jobView(c, action, args);
      const [date, time, zone] = args;
      if (!["at", "weekly", "preview"].includes(action))
        fail(
          `Use ${prefix}announce <at|weekly> YYYY-MM-DD HH:MM Area/City <text>.`,
        );
      const plan = this.schedulePlan(c.chat, {
        date,
        time,
        zone,
        text: afterWords(typed, 4),
        repeat: action === "weekly",
      });
      if (action === "preview")
        return {
          text: `📣 *ANNOUNCEMENT PREVIEW*\n\n💬 ${plan.text}\n🕒 *First delivery:* ${clock(plan.at, zone)}`,
        };
      const row = await this.addJob(plan);
      return {
        text: `📣 *ANNOUNCEMENT SCHEDULED*\n\n💬 ${row.text}\n🕒 *When:* ${clock(row.at, zone)}${row.repeat ? "\n🔁 *Repeats:* weekly" : ""}\n\n💡 \`${prefix}announce list\` · \`${prefix}announce cancel ${row.no}\``,
      };
    }
    if (["report", "modreport"].includes(c.command)) {
      await this.report(c.chat, c.actor, c.quoted, c.args.join(" "));
      return {
        text: `📬 Thanks. ${botPossessive(this.botName)} mods have your report.`,
      };
    }
    if (c.command === "event") {
      const result = await this.event(c, action ?? "list", args);
      if (action === "cancel")
        return { text: `🗑️ Cancelled *${result.title}*.` };
      if (Array.isArray(result))
        return result.length
          ? {
              text: `📅 *GROUP EVENTS*\n\n${result
                .map(
                  (r) =>
                    `${r.no}. *${r.title}*\n     🕒 ${clock(r.at, r.zone)}`,
                )
                .join("\n")}\n\n💡 \`${prefix}event show <number>\``,
              fallbackText: "",
              listTitle: "Choose event",
              public: true,
              sections: [
                {
                  title: "Events",
                  rows: result.map((r) => ({
                    text: `${r.no}. ${r.title}`.slice(0, 40),
                    description: clock(r.at, r.zone),
                    command: `event show ${r.id}`,
                  })),
                },
              ],
            }
          : {
              text: `No events in this group yet. Admins can add one with ${prefix}event create YYYY-MM-DD HH:MM Area/City <title>.`,
            };
      const tally = Object.entries(votes)
        .map(
          ([key, label]) =>
            `${{ going: "✅", maybe: "🤔", no: "❌" }[key] ?? "▸"} *${label}:* ${Object.values(result.choices).filter((v) => v === key).length}`,
        )
        .join("\n");
      const base = `📅 *${result.title}*\n🕒 ${clock(result.at, result.zone)}\n\n${tally}`;
      if (action === "rsvp" || result.at <= this.now()) return { text: base };
      return {
        public: true,
        text: `${base}\n\n💡 \`${prefix}event rsvp ${result.no} <going|maybe|no>\``,
        fallbackText: "",
        buttons: Object.entries(votes).map(([key, text]) => ({
          text,
          command: `event rsvp ${result.id} ${key}`,
        })),
      };
    }
    const type = c.command === "savedreply" ? "saved" : c.command;
    const clears = type === "rules" && action === "clear";
    if (clears || ["set", "remove"].includes(action)) {
      await c.group.requireAdmin(false);
      const key = type === "rules" ? "" : args.shift();
      await this.answers(
        c.chat,
        type,
        key,
        action === "set" ? afterWords(typed, type === "rules" ? 1 : 2) : null,
      );
      return { text: action === "set" ? "Saved." : "Removed." };
    }
    const result = await this.answers(c.chat, type, action);
    const command = `${prefix}${c.command}`;
    return {
      text: Array.isArray(result)
        ? (result.length &&
            `${type === "faq" ? "❓ *FAQ*" : "💾 *SAVED REPLIES*"}\n\n${result.map((name) => `▸ \`${command} ${name}\``).join("\n")}`) ||
          `Nothing saved yet. Admins can add one with ${command} set <name> <text>.`
        : result
          ? // A saved reply is posted exactly as it was written.
            `${{ rules: "📜 *GROUP RULES*\n\n", faq: `❓ *${action}*\n\n` }[type] ?? ""}${result}`
          : type === "rules"
            ? `No rules yet. Admins can add them with ${command} set <text>.`
            : action
              ? `Nothing is saved under "${action}". See ${command} for the list.`
              : `Nothing saved yet. Admins can add one with ${command} set <name> <text>.`,
    };
  }
}
