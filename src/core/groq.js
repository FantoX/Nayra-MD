import { httpJson } from "./http.js";
import { recordCodec } from "../storage/crypto.js";
import giveaway from "./groq-default.json" with { type: "json" };

export function resolveGroqKey(env, sealed = giveaway.sealed) {
  if (/[\r\n]/.test(env.GROQ_API_KEY ?? ""))
    throw new Error("Invalid GROQ_API_KEY");
  const personal = env.GROQ_API_KEY?.trim();
  if (personal) return personal;
  const unlock = env.GROQ_GIVEAWAY_UNLOCK_KEY?.trim();
  if (!unlock) return "";
  try {
    const key = recordCodec(unlock, "𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟:groq-giveaway").decode(
      sealed,
      "groq",
    );
    if (typeof key === "string" && /^gsk_[a-zA-Z0-9_-]+$/.test(key)) return key;
  } catch {}
  throw new Error(
    "Cannot unlock the Groq giveaway. Check GROQ_GIVEAWAY_UNLOCK_KEY.",
  );
}

const api = "https://api.groq.com/openai/v1";
const defaults = "openai/gpt-oss-20b,openai/gpt-oss-120b,qwen/qwen3.8-27b";
const pmGuard = "meta-llama/llama-prompt-guard-2-22m";
const groupGuard = "meta-llama/llama-prompt-guard-2-86m";

export function groqModels(env) {
  const raw = env.GROQ_MODELS?.trim() || env.GROQ_MODEL?.trim() || defaults;
  const models = [
    ...new Set(
      raw
        .split(",")
        .map((id) => id.trim())
        .filter(Boolean),
    ),
  ];
  if (
    !models.length ||
    models.some((id) => !/^[a-z0-9_.:/-]{1,160}$/i.test(id))
  )
    throw new Error(
      "GROQ_MODELS must contain comma-separated Groq text model IDs.",
    );
  const text = models.filter(
    (id) => !/guard|whisper|orpheus|(?:^|[-/])tts(?:-|$)/i.test(id),
  );
  if (!text.length)
    throw new Error("GROQ_MODELS needs at least one text generation model.");
  return text;
}

const cooldowns = new WeakMap();
// timeout: null gives each model as long as it needs (web research).
async function request(config, models, signal, run, timeout = 5200) {
  if (!cooldowns.has(config)) cooldowns.set(config, new Map());
  const blocked = cooldowns.get(config);
  let lastError;
  for (const model of models) {
    signal?.throwIfAborted();
    if (blocked.get(model) > Date.now()) continue;
    try {
      const deadline = timeout === null ? null : AbortSignal.timeout(timeout);
      const attempt =
        deadline && signal
          ? AbortSignal.any([signal, deadline])
          : (deadline ?? signal);
      const result = await run(model, attempt);
      signal?.throwIfAborted();
      return result;
    } catch (error) {
      signal?.throwIfAborted();
      if (error.status === 401 || error.status === 413) throw error;
      if (error.status === 429) {
        const seconds = Number(error.retryAfter);
        const until =
          seconds > 0 && Number.isFinite(seconds)
            ? Date.now() + Math.ceil(seconds * 1000)
            : Date.parse(error.retryAfter);
        blocked.set(model, until > Date.now() ? until : Date.now() + 60_000);
      } else if ([403, 404, 410].includes(error.status)) {
        blocked.set(model, Date.now() + 300_000);
      }
      lastError = error;
    }
  }
  throw lastError ?? new Error("Groq models are cooling down");
}

async function completion(config, signal, body, options) {
  return (await completionMessage(config, signal, body, options))?.content;
}

async function completionMessage(config, signal, body, { unlimited } = {}) {
  const output = await httpJson(api + "/chat/completions", {
    method: "POST",
    signal,
    ...(unlimited ? { timeout: null } : {}),
    // Browser search responses include the text of every page it read.
    max: body.tools?.some((tool) => tool.type === "browser_search")
      ? 4_194_304
      : 65_536,
    headers: {
      Authorization: "Bearer " + config.groqKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  return output.choices?.[0]?.message;
}

// `trace` (optional) records which model answered, for the chatbot log.
// With `tools`, a model may call one instead of answering; the result is then
// { call: { id, name, args, raw } } rather than the reply text.
// unlimited: no time limit, for answers that follow a web search.
export function groqReply(
  config,
  messages,
  signal,
  trace,
  { tools, unlimited = false } = {},
) {
  const models = [...config.groqModels];
  for (let i = models.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [models[i], models[j]] = [models[j], models[i]];
  }
  return request(
    config,
    models,
    signal,
    async (model, attempt) => {
      const message = await completionMessage(
        config,
        attempt,
        {
          model,
          messages,
          max_completion_tokens: 1024,
          ...(model.startsWith("openai/gpt-oss-") && {
            reasoning_effort: "low",
          }),
          ...(model === "qwen/qwen3.8-27b" && { reasoning_effort: "none" }),
          ...(tools?.length && { tools, tool_choice: "auto" }),
        },
        { unlimited },
      );
      // A call to one of the offered tools comes back as { call } so the caller
      // can run it and continue the conversation.
      const offered = new Set((tools ?? []).map((tool) => tool.function?.name));
      const call = message?.tool_calls?.find((item) =>
        offered.has(item?.function?.name),
      );
      if (call) {
        let args;
        try {
          args = JSON.parse(call.function.arguments || "{}");
        } catch {
          args = {};
        }
        if (trace) trace.model = model;
        const id =
          typeof call.id === "string" && call.id
            ? call.id
            : `call_${Math.random().toString(36).slice(2, 10)}`;
        return {
          call: {
            id,
            name: call.function.name,
            args: args && typeof args === "object" ? args : {},
            raw: {
              id,
              type: "function",
              function: {
                name: call.function.name,
                arguments: call.function.arguments || "{}",
              },
            },
          },
        };
      }
      const answer = message?.content;
      if (typeof answer !== "string" || !answer.trim())
        throw new Error("Groq returned no answer");
      if (trace) trace.model = model;
      return answer.trim().slice(0, 3500);
    },
    unlimited ? null : undefined,
  );
}

// Models with Groq's built-in browser_search tool (run on Groq's side).
const searchModels = (config) => {
  const configured = config.groqModels.filter(
    (id) => id.startsWith("openai/gpt-oss-") && !id.includes("safeguard"),
  );
  return configured.length
    ? configured
    : ["openai/gpt-oss-120b", "openai/gpt-oss-20b"];
};

// Searches the web for `query` and returns plain research notes for the
// question, with source URLs. Browser search reads several pages, so it has
// no time limit of its own; the caller's signal can still stop it.
export function groqWebResearch(config, query, question, signal, trace) {
  return request(
    config,
    searchModels(config),
    signal,
    async (model, attempt) => {
      const notes = await completion(
        config,
        attempt,
        {
          model,
          messages: [
            {
              role: "system",
              content:
                "You are a web research assistant. Search the web, then write concise factual notes that answer the question: key facts, names, versions and dates, each with the source URL it came from. Plain text only, no tables. Report only what the sources say.",
            },
            {
              role: "user",
              content: `Search query: ${query}\n\nQuestion: ${question}`,
            },
          ],
          tools: [{ type: "browser_search" }],
          tool_choice: "required",
          reasoning_effort: "low",
          max_completion_tokens: 2048,
        },
        { unlimited: true },
      );
      if (typeof notes !== "string" || !notes.trim())
        throw new Error("Web search returned no results");
      if (trace) trace.searchModel = model;
      // Drop Groq's inline citation markers such as 【2†L6-L10】.
      return notes
        .replace(/【[^】]*】/g, "")
        .trim()
        .slice(0, 6000);
    },
    null,
  );
}

function* guardInputs(prompt) {
  let part = "",
    bytes = 0;
  for (const char of prompt) {
    const size = Buffer.byteLength(char);
    if (bytes + size > 460) {
      yield part;
      part = Array.from(part).slice(-24).join("");
      bytes = Buffer.byteLength(part);
    }
    part += char;
    bytes += size;
  }
  if (part) yield part;
}

// `trace` (optional) records the Prompt Guard model and verdict.
export async function allowAutoReply(prompt, config, signal, isGroup, trace) {
  const guards = isGroup ? [groupGuard, pmGuard] : [pmGuard, groupGuard];
  for (const content of guardInputs(prompt)) {
    const allowed = await request(
      config,
      guards,
      signal,
      async (model, attempt) => {
        const result = await completion(config, attempt, {
          model,
          messages: [{ role: "user", content }],
        });
        const value =
          typeof result === "string" ? result.trim().toLowerCase() : result;
        if (trace) trace.guard = model;
        if (value === "benign" || value === "safe") return true;
        if (["malicious", "unsafe", "injection", "jailbreak"].includes(value))
          return false;
        const score =
          typeof value === "number" || (typeof value === "string" && value)
            ? Number(value)
            : NaN;
        if (!Number.isFinite(score) || score < 0 || score > 1)
          throw new Error("Unrecognized Groq prompt classification");
        return score < 0.5;
      },
    );
    if (!allowed) {
      if (trace) trace.verdict = "blocked";
      return false;
    }
  }
  if (trace) trace.verdict = "passed";
  return true;
}

export function transcribeVoice(form, config, signal) {
  return request(
    config,
    ["whisper-large-v3-turbo", "whisper-large-v3"],
    signal,
    async (model, attempt) => {
      form.set("model", model);
      const result = await httpJson(api + "/audio/transcriptions", {
        method: "POST",
        signal: attempt,
        max: 32_768,
        headers: { Authorization: "Bearer " + config.groqKey },
        body: form,
      });
      return typeof result.text === "string"
        ? result.text.trim().slice(0, 1000)
        : null;
    },
  );
}
