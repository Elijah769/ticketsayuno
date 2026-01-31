const {
  PANEL_SELECT_ID,
  CLOSE_TICKET_BUTTON_ID,
  CLAIM_TICKET_BUTTON_ID,
} = require("../tickets/constants");

const {
  createTicketChannel,
  handleCloseTicket,
  handleClaimTicket,
} = require("../tickets/ticketService");

module.exports = async (client, interaction) => {
  try {
    if (!interaction.guild) return;

    // Menu déroulant -> création ticket
    if (interaction.isStringSelectMenu()) {
      if (interaction.customId !== PANEL_SELECT_ID) return;

      const ticketType = interaction.values?.[0];
      if (!ticketType) {
        return interaction.reply({ content: "❌ Sélection invalide.", ephemeral: true });
      }
      return await createTicketChannel(interaction, ticketType);
    }

    // Boutons
    if (interaction.isButton()) {
      if (interaction.customId === CLOSE_TICKET_BUTTON_ID) {
        return await handleCloseTicket(interaction);
      }
      if (interaction.customId === CLAIM_TICKET_BUTTON_ID) {
        return await handleClaimTicket(interaction);
      }
    }
  } catch (err) {
    console.error(err);
    if (interaction.isRepliable()) {
      interaction.reply({ content: "❌ Une erreur est survenue.", ephemeral: true }).catch(() => {});
    }
  }
};
