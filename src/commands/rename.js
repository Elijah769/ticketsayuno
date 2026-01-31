const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("rename")
        .setDescription("Renomme le ticket")
        .addStringOption(option =>
            option.setName("nom")
                  .setDescription("Nouveau nom du ticket")
                  .setRequired(true)
        ),
    async execute(interaction) {
        const newName = interaction.options.getString("nom");

        try {
            await interaction.channel.setName(newName);
            await interaction.reply({ content: `Le ticket a été renommé en **${newName}**`, ephemeral: true });
        } catch {
            return interaction.reply({ content: "Impossible de renommer ce canal.", ephemeral: true });
        }

        const logChannel = interaction.guild.channels.cache.get("1456443478228602941");
        if (logChannel) {
            const embed = new EmbedBuilder()
                .setTitle("Ticket renommé")
                .addFields(
                    { name: "Utilisateur", value: `<@${interaction.user.id}>`, inline: true },
                    { name: "Ticket", value: `${interaction.channel.name}`, inline: true },
                    { name: "Nouveau nom", value: newName, inline: false }
                )
                .setColor("Yellow")
                .setTimestamp();
            logChannel.send({ embeds: [embed] });
        }
    },
};
