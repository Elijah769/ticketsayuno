const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("close")
        .setDescription("Ferme le ticket"),
    async execute(interaction) {
        const logChannel = interaction.guild.channels.cache.get("1456443478228602941");
        if (logChannel) {
            const embed = new EmbedBuilder()
                .setTitle("Ticket fermé")
                .addFields(
                    { name: "Utilisateur", value: `<@${interaction.user.id}>`, inline: true },
                    { name: "Ticket", value: `${interaction.channel.name}`, inline: true }
                )
                .setColor("Red")
                .setTimestamp();
            logChannel.send({ embeds: [embed] });
        }

        await interaction.reply({ content: "Le ticket sera fermé dans 5 secondes...", ephemeral: true });

        setTimeout(() => {
            interaction.channel.delete().catch(console.error);
        }, 5000);
    },
};
