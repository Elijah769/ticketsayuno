const config = require("../config.json");
const handlePanelCommand = require("../commands/panel");

module.exports = async (client, message) => {
  try {
    if (!message.guild) return;
    if (message.author.bot) return;

    const prefix = config.prefix || ";";
    if (!message.content.startsWith(prefix)) return;

    const args = message.content.slice(prefix.length).trim().split(/\s+/);
    const command = (args.shift() || "").toLowerCase();

    if (command === "panel") {
      // Optionnel : forcer un salon spécifique
      if (config.panelAllowedChannelId && message.channel.id !== config.panelAllowedChannelId) {
        return message.reply("❌ Tu ne peux pas utiliser cette commande ici.");
      }
      await handlePanelCommand(client, message);
    }
  } catch (err) {
    console.error(err);
    message.reply("❌ Erreur lors de l'exécution de la commande.").catch(() => {});
  }
};
