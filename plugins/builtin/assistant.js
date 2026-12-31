import { aiCommandPrompt, aiPrompt } from "../../src/core/ai-persona.js";
import { botNameOf, botPossessive } from "../../src/core/bot-name.js";

export default {
  name: "assistant",
  commands: [
    {
      name: "ask",
      requires: ["@groqKey"],
      aliases: ["ai", "chat"],
      description: "Ask Nayra directly or reply to a message or caption",
    },
    {
      name: "greet",
      description: "Greet Nayra and open its menu",
    },
    {
      name: "aimemory",
      description:
        "Manage optional AI context in this chat: aimemory on|off|status",
    },
    {
      name: "askvoice",
      requires: ["@groqKey", "@voiceAi"],
      description: "Ask a question by replying to a short audio message",
    },
  ],
  async run(ctx) {
    const { command, args, prefix, botName, reply, signal, log, senderName } =
      ctx;
    const bot = botNameOf(botName);
    if (command === "greet") {
      const message =
        "👋 Hi " +
        (senderName || "there") +
        `! Open the menu to browse ${botPossessive(bot)} commands.`;
      return ctx.interactive
        ? ctx.interactive({
            ...(await ctx.banner?.()),
            text: message,
            fallbackText: prefix + "menu",
            buttons: [{ text: "Menu", command: "menu" }],
          })
        : reply(message + "\n" + prefix + "menu");
    }
    if (command === "aimemory") {
      const mode = args[0] ?? "status";
      if (!["on", "off", "status"].includes(mode) || args.length > 1)
        return reply("Use " + prefix + "aimemory on|off|status.");
      const enabled = ctx.aiMemory(mode);
      return reply(
        enabled
          ? "AI context is enabled here. It retains up to three recent question-and-answer pairs for 30 minutes. Send " +
              prefix +
              "aimemory off to clear it."
          : "AI context is off in this chat.",
      );
    }
    if (!ctx.aiAvailable) return reply("AI answers aren't set up on this bot.");
    if (command === "askvoice" && !ctx.aiVoice)
      return reply("Voice questions aren't set up on this bot.");
    let answer;
    try {
      let question;
      if (command === "askvoice") {
        const request = (ctx.rawText ?? ctx.text).trim();
        if (request.length > 1000)
          return reply("Keep your question within 1,000 characters.");
        const audio = await ctx.media({ disk: true });
        if (audio?.kind !== "audio")
          return reply("Reply to a short voice note or audio file.");
        question = await ctx.aiTranscribe(audio);
        if (!question)
          return reply(
            "Reply to a clear voice note or supported audio file up to 25 MB.",
          );
        if (request) question = aiPrompt(request, question);
      } else {
        const { prompt, error } = aiCommandPrompt(ctx);
        if (error) return reply(error);
        question = prompt;
      }
      answer = await ctx.aiReply(question);
    } catch (err) {
      signal.throwIfAborted();
      log.warn({ err }, "assistant_answer_failed");
      return reply(`${bot} couldn't get an AI answer. Try again shortly.`);
    }
    return reply(answer);
  },
};
