require("dotenv").config();
const { Client, GatewayIntentBits, Partials } = require("discord.js");

const messageCreate = require("./handlers/messageCreate");
const interactionCreate = require("./handlers/interactionCreate");

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent
  ],
  partials: [Partials.Channel],
});

client.once("ready", () => {
  console.log(` Connecté en tant que ${client.user.tag}`);
});

client.on("messageCreate", (message) => messageCreate(client, message));
client.on("interactionCreate", (interaction) => interactionCreate(client, interaction));

client.login(process.env.TOKEN);
