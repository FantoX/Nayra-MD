export default {
  name: "greetings",
  commands: ["hello", "goodbye"],
  description: "Simple greetings",
  async run({ command, text, reply, botName = "Nayra" }) {
    switch (command) {
      case "hello":
        return reply(text ? `Hello, ${text}!` : `Hello from ${botName}!`);
      case "goodbye":
        return reply("See you soon!");
    }
  },
};
