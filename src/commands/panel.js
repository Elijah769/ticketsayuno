const { buildTicketPanelMessage } = require("../tickets/ticketService");

module.exports = async (client, message) => {
  const panel = buildTicketPanelMessage();
  await message.channel.send(panel);
};
