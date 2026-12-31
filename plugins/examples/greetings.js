export default {
  name: "greetings",
  commands: ["hello", "goodbye"],
  description: "Simple greetings",
  async run({ command, text, reply }) {
    switch (command) {
      case "hello":
        return reply(text ? `Hello, ${text}!` : "Hello from 𝝖m︩︪፝֟b︩︪𐐲፝֟𖹭︩︪𑂘e︪︩፝֟!");
      case "goodbye":
        return reply("See you soon!");
    }
  },
};
