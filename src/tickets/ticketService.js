const {
  ActionRowBuilder,
  StringSelectMenuBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  AttachmentBuilder,
  ChannelType,
  PermissionsBitField,
} = require("discord.js");

const config = require("../config.json");
const {
  PANEL_SELECT_ID,
  CLOSE_TICKET_BUTTON_ID,
  CLAIM_TICKET_BUTTON_ID,
} = require("./constants");

// Catégories
const owner = { key: "owner", label: "Owner", description: "Tickets Owner", emoji: "👑" };
const gestion_staff = { key: "gestion_staff", label: "Gestion Staff", description: "Tickets Staff", emoji: "🛠️" };
const gestion_abus = { key: "gestion_abus", label: "Gestion Abus", description: "Tickets Abus", emoji: "⚠️" };
const animation = { key: "animation", label: "Animation", description: "Tickets Animation", emoji: "🎉" };
const game = { key: "game", label: "Game", description: "Tickets Game", emoji: "🎮" };

const CATEGORIES = [owner, gestion_staff, gestion_abus, animation, game];

/** Utils logs */
function logError(msg, err, extra = {}) {
  console.error(`[ticket:ERROR] ${msg}`, err?.stack || err?.message || err, extra);
}

/** Utils slug */
function slugifyUsername(name) {
  return (name || "").toLowerCase().replace(/[^a-z0-9-_]/g, "").slice(0, 20) || "user";
}

function slugifyShort(name, max = 12) {
  return (name || "").toLowerCase().replace(/[^a-z0-9-_]/g, "").slice(0, max) || "staff";
}

/** Catégorie */
function getCategoryMeta(ticketType) {
  return CATEGORIES.find((c) => c.key === ticketType);
}

/** Topic pour ticket */
function makeTopic(ticketType, userId) {
  return `TICKET|type=${ticketType}|user=${userId}|claimed=0|msg=0`;
}

function parseTopic(topic = "") {
  const out = {};
  topic.split("|").forEach(p => {
    const [k, v] = p.split("=");
    if (k && v) out[k.trim()] = v.trim();
  });
  return out;
}

/** Récupération du channel logs */
async function getLogsChannel(client) {
  try {
    const channel = await client.channels.fetch(config.logsChannelId);
    if (!channel || channel.type !== ChannelType.GuildText) return null;
    return channel;
  } catch (err) {
    logError("Impossible de récupérer le salon de logs", err);
    return null;
  }
}

/** Transcript */
function formatMessageForTranscript(message) {
  const ts = new Date(message.createdTimestamp || Date.now()).toISOString();
  const authorTag = message.author?.tag || "Unknown";
  const authorId = message.author?.id || "unknown";
  const attachments = message.attachments?.size
    ? ` | attachments: ${[...message.attachments.values()].map(a => a.url).join(", ")}`
    : "";
  return `[${ts}] ${authorTag} (${authorId}): ${message.content.replace(/\n/g, "\n  ")}${attachments}`;
}

async function buildTranscript(channel) {
  let messages = [];
  let lastId;
  while (true) {
    const batch = await channel.messages.fetch({ limit: 100, before: lastId }).catch(() => null);
    if (!batch || batch.size === 0) break;
    messages = messages.concat([...batch.values()]);
    lastId = batch.last().id;
    if (batch.size < 100) break;
  }
  messages.sort((a, b) => (a.createdTimestamp || 0) - (b.createdTimestamp || 0));
  const body = messages.length ? messages.map(formatMessageForTranscript).join("\n") : "Aucun message.";
  return `Transcript for #${channel.name} (${channel.id}) | total messages: ${messages.length}\n\n${body}`;
}

function transcriptToAttachment(transcriptText, channelName) {
  const safeName = `${channelName || "ticket"}-transcript.txt`.replace(/[^a-z0-9-_.]/gi, "_") || "transcript.txt";
  let buffer = Buffer.from(transcriptText || "Transcript vide.", "utf8");
  const maxSize = 7.5 * 1024 * 1024;
  while (buffer.length > maxSize) {
    transcriptText = transcriptText.slice(Math.floor(transcriptText.length * 0.2));
    buffer = Buffer.from(transcriptText, "utf8");
  }
  return new AttachmentBuilder(buffer, { name: safeName });
}

/** Buttons & panels */
function buildTicketPanelMessage() {
  const embed = new EmbedBuilder()
    .setTitle("Ouvrir un ticket")
    .setDescription("Choisis une catégorie ci-dessous")
    .setColor(0x2b2d31)
    .setImage(config.panelImageUrl || null);

  const menu = new StringSelectMenuBuilder()
    .setCustomId(PANEL_SELECT_ID)
    .setPlaceholder("Choisis une catégorie…")
    .addOptions(CATEGORIES.map(c => ({
      label: c.label,
      value: c.key,
      description: c.description,
      emoji: c.emoji,
    })));

  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(menu)] };
}

function buildTicketButtonsRow(disabledClaim = false) {
  const claim = new ButtonBuilder()
    .setCustomId(CLAIM_TICKET_BUTTON_ID)
    .setLabel("Claim")
    .setStyle(ButtonStyle.Primary)
    .setDisabled(disabledClaim);

  const close = new ButtonBuilder()
    .setCustomId(CLOSE_TICKET_BUTTON_ID)
    .setLabel("Fermer")
    .setStyle(ButtonStyle.Danger);

  return new ActionRowBuilder().addComponents(claim, close);
}

/** Vérif staff */
function memberIsStaffForTicket(member, ticketCfg) {
  const hasRole = ticketCfg.allowedRoleIds?.some(r => member.roles.cache.has(r)) || false;
  const isUser = ticketCfg.allowedUserIds?.includes(member.id) || false;
  const pingCan = config.pingRoleCanManage && ticketCfg.pingRoleId && member.roles.cache.has(ticketCfg.pingRoleId);
  return hasRole || isUser || pingCan;
}

/** Création ticket */
async function createTicketChannel(interaction, ticketType) {
  const guild = interaction.guild;
  const member = interaction.member;
  const meta = getCategoryMeta(ticketType);
  if (!meta) return interaction.reply({ content: "❌ Catégorie inconnue.", ephemeral: true });

  const ticketCfg = config.tickets?.[ticketType];
  if (!ticketCfg?.categoryId) return interaction.reply({ content: `❌ La catégorie ${ticketType} n'est pas configurée.`, ephemeral: true });

  const usernameSlug = slugifyUsername(member.user.username);
  const channelName = `${config.ticketNamePrefix}${usernameSlug}-${ticketType}`;

  const overwrites = [
    { id: guild.roles.everyone.id, deny: [PermissionsBitField.Flags.ViewChannel] },
    { id: member.id, allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.ReadMessageHistory, PermissionsBitField.Flags.AttachFiles, PermissionsBitField.Flags.EmbedLinks] },
    { id: guild.members.me.id, allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.ManageChannels, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.ReadMessageHistory] },
    ...(ticketCfg.allowedRoleIds || []).map(id => ({ id, allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.ReadMessageHistory] })),
    ...(ticketCfg.allowedUserIds || []).map(id => ({ id, allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.ReadMessageHistory] })),
    ...(config.pingRoleCanManage && ticketCfg.pingRoleId ? [{ id: ticketCfg.pingRoleId, allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.ReadMessageHistory] }] : [])
  ];

  const channel = await guild.channels.create({
    name: channelName,
    type: ChannelType.GuildText,
    parent: ticketCfg.categoryId,
    permissionOverwrites: overwrites,
    topic: makeTopic(ticketType, member.id),
  });

  const pingRole = ticketCfg.pingRoleId ? `<@&${ticketCfg.pingRoleId}>` : "";
  const pingContent = `${member} ${pingRole}`.trim();
  const createdAt = Math.floor(Date.now() / 1000);

  const infoEmbed = new EmbedBuilder()
    .setTitle(`🎫 Ticket - ${meta.label}`)
    .setColor(0x57f287)
    .addFields(
      { name: "👤 Auteur", value: `${member} (\`${member.id}\`)`, inline: false },
      { name: "📁 Catégorie", value: `\`${ticketType}\``, inline: true },
      { name: "🕒 Créé", value: `<t:${createdAt}:F>`, inline: true },
      { name: "🛡️ Claim par", value: "Non claim pour le moment.", inline: false }
    )
    .setFooter({ text: "Merci de décrire le problème clairement." });

  const sent = await channel.send({ content: pingContent, embeds: [infoEmbed], components: [buildTicketButtonsRow(false)] });
  await channel.setTopic(`TICKET|type=${ticketType}|user=${member.id}|claimed=0|msg=${sent.id}`);

  // Log création
  const logsChannel = await getLogsChannel(interaction.client);
  if (logsChannel) {
    const embed = new EmbedBuilder()
      .setTitle("Nouveau ticket créé")
      .setColor(0x57f287)
      .addFields(
        { name: "Ticket", value: `${channel.name} (\`${channel.id}\`)`, inline: false },
        { name: "Type", value: `\`${ticketType}\``, inline: true },
        { name: "Auteur", value: `${interaction.user} (\`${interaction.user.id}\`)`, inline: true },
        { name: "Lien", value: `${channel}`, inline: false }
      )
      .setTimestamp(new Date());

    logsChannel.send({ embeds: [embed] }).catch(console.error);
  }

  return interaction.reply({ content: `✅ Ton ticket a été créé : ${channel}`, ephemeral: true });
}

/** Claim ticket */
async function handleClaimTicket(interaction) {
  const channel = interaction.channel;
  if (!channel || channel.type !== ChannelType.GuildText) return interaction.reply({ content: "❌ Action impossible ici.", ephemeral: true });

  const info = parseTopic(channel.topic || "");
  const ticketType = info.type;
  const ownerId = info.user;
  const claimed = info.claimed;

  if (!ticketType || !ownerId) return interaction.reply({ content: "❌ Ce salon n'est pas reconnu comme ticket.", ephemeral: true });
  if (claimed && claimed !== "0") return interaction.reply({ content: `⚠️ Ce ticket est déjà pris en charge par <@${claimed}>.`, ephemeral: true });

  const ticketCfg = config.tickets?.[ticketType] || {};
  const member = interaction.member;
  if (!memberIsStaffForTicket(member, ticketCfg)) return interaction.reply({ content: "❌ Seul le staff autorisé peut claim ce ticket.", ephemeral: true });

  await interaction.deferUpdate();

  try {
    const oldEmbed = interaction.message.embeds[0];
    if (oldEmbed) {
      const embed = EmbedBuilder.from(oldEmbed);
      const fields = embed.data.fields || [];
      const claimValue = `${interaction.user} (\`${interaction.user.id}\`)`;
      let updated = false;
      const newFields = fields.map(f => {
        if (f.name.toLowerCase().includes("claim")) {
          updated = true;
          return { name: f.name, value: claimValue, inline: false };
        }
        return f;
      });
      if (!updated) newFields.push({ name: "🛡️ Claim par", value: claimValue, inline: false });
      embed.setFields(newFields);
      await interaction.message.edit({ embeds: [embed], components: [buildTicketButtonsRow(true)] });
    } else {
      await interaction.message.edit({ components: [buildTicketButtonsRow(true)] });
    }
  } catch (err) {
    logError("Impossible d'éditer l'embed claim", err);
    return interaction.followUp({ content: "❌ Le ticket n'a pas pu être claim.", ephemeral: true });
  }

  const newTopic = `TICKET|type=${ticketType}|user=${ownerId}|claimed=${member.id}|msg=${interaction.message.id}`;
  await channel.setTopic(newTopic).catch(() => {});
  const ownerSlug = channel.name.split("-")[1] || "user";
  const claimerSlug = slugifyShort(member.user.username, 12);
  const newName = `${config.ticketNamePrefix}${ownerSlug}-${ticketType}-${claimerSlug}`.slice(0, 90);
  await channel.setName(newName).catch(() => {});

  const logsChannel = await getLogsChannel(interaction.client);
  if (logsChannel) {
    const embed = new EmbedBuilder()
      .setTitle("Ticket claim")
      .setColor(0x5865f2)
      .addFields(
        { name: "Ticket", value: `${newName} (\`${channel.id}\`)`, inline: false },
        { name: "Type", value: `\`${ticketType}\``, inline: true },
        { name: "Auteur", value: `<@${ownerId}> (\`${ownerId}\`)`, inline: false },
        { name: "Claim par", value: `${interaction.user} (\`${interaction.user.id}\`)`, inline: false }
      )
      .setTimestamp(new Date());
    logsChannel.send({ embeds: [embed] }).catch(console.error);
  }
}

/** Close ticket */
async function handleCloseTicket(interaction) {
  const channel = interaction.channel;
  if (!channel || channel.type !== ChannelType.GuildText) return interaction.reply({ content: "❌ Action impossible ici.", ephemeral: true });

  const info = parseTopic(channel.topic || "");
  const ticketType = info.type;
  const ownerId = info.user;
  const claimerId = info.claimed && info.claimed !== "0" ? info.claimed : null;

  if (!ticketType || !ownerId) return interaction.reply({ content: "❌ Ce salon n'est pas reconnu comme ticket.", ephemeral: true });

  const ticketCfg = config.tickets?.[ticketType] || {};
  const member = interaction.member;
  const isOwner = member.id === ownerId;
  const isStaff = memberIsStaffForTicket(member, ticketCfg);

  if (!isOwner && !isStaff) return interaction.reply({ content: "❌ Tu n'as pas la permission de fermer ce ticket.", ephemeral: true });

  await interaction.reply({ content: "🗑️ Ticket en cours de fermeture...", ephemeral: true });

  const transcriptText = await buildTranscript(channel).catch(() => "Transcript indisponible.");
  const attachment = transcriptToAttachment(transcriptText, channel.name);

  const logsChannel = await getLogsChannel(interaction.client);
  if (logsChannel) {
    const embed = new EmbedBuilder()
      .setTitle("Ticket fermé")
      .setColor(0xed4245)
      .addFields(
        { name: "Ticket", value: `${channel.name} (\`${channel.id}\`)`, inline: false },
        { name: "Type", value: `\`${ticketType}\``, inline: true },
        { name: "Auteur", value: `<@${ownerId}> (\`${ownerId}\`)`, inline: false },
        { name: "Claim", value: claimerId ? `<@${claimerId}> (\`${claimerId}\`)` : "Non claim", inline: false },
        { name: "Fermé par", value: `${interaction.user} (\`${interaction.user.id}\`)`, inline: false },
        { name: "Cree", value: `<t:${Math.floor(channel.createdTimestamp / 1000)}:F>`, inline: true },
        { name: "Fermé", value: `<t:${Math.floor(Date.now() / 1000)}:F>`, inline: true }
      )
      .setTimestamp(new Date());

    logsChannel.send({ embeds: [embed], files: [attachment] }).catch(console.error);
  }

  setTimeout(() => channel.delete("Ticket fermé").catch(() => {}), 1500);
}

/** Rename ticket */
async function handleRenameTicket(interaction, newName) {
  const channel = interaction.channel;
  if (!channel || channel.type !== ChannelType.GuildText) return interaction.reply({ content: "❌ Action impossible ici.", ephemeral: true });

  const info = parseTopic(channel.topic || "");
  const ticketType = info.type;
  const ownerId = info.user;
  if (!ticketType || !ownerId) return interaction.reply({ content: "❌ Ce salon n'est pas reconnu comme ticket.", ephemeral: true });

  const ticketCfg = config.tickets?.[ticketType] || {};
  const member = interaction.member;
  const isOwner = member.id === ownerId;
  const isStaff = memberIsStaffForTicket(member, ticketCfg);

  if (!isOwner && !isStaff) return interaction.reply({ content: "❌ Tu n'as pas la permission de renommer ce ticket.", ephemeral: true });

  const oldName = channel.name;
  const safeName = newName.toLowerCase().replace(/[^a-z0-9-_]/g, "").slice(0, 90);
  await channel.setName(safeName).catch(() => {});

  const logsChannel = await getLogsChannel(interaction.client);
  if (logsChannel) {
    const embed = new EmbedBuilder()
      .setTitle("Ticket renommé")
      .setColor(0xf1c40f)
      .addFields(
        { name: "Ancien nom", value: oldName, inline: false },
        { name: "Nouveau nom", value: safeName, inline: false },
        { name: "Ticket", value: `${channel.id}`, inline: false },
        { name: "Action par", value: `${interaction.user} (\`${interaction.user.id}\`)`, inline: false }
      )
      .setTimestamp(new Date());

    logsChannel.send({ embeds: [embed] }).catch(console.error);
  }

  return interaction.reply({ content: ` Le ticket a été renommé en **${safeName}**.`, ephemeral: true });
}

module.exports = {
  buildTicketPanelMessage,
  createTicketChannel,
  handleClaimTicket,
  handleCloseTicket,
  handleRenameTicket,
};
