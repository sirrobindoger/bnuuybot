import { ApplicationCommandType, AttachmentBuilder, PermissionFlagsBits } from "discord.js";
import { DiscordCommand } from "../bot";
import { loadRegistrations } from "../minecraft";

// Exports everyone who used /register, ready to drop into a Minecraft server.
const MCList : DiscordCommand = {
    GUILD_ID: process.env.GUILD_ID!,
    COMMAND_INFO: {
        name: "mclist",
        description: "Export registered Minecraft usernames for the whitelist (admin)",
        type: ApplicationCommandType.ChatInput,
        defaultMemberPermissions: PermissionFlagsBits.Administrator
    },
    ON_INTERACTION: async (cmd) => {
        const regs = Object.values(loadRegistrations());

        if (regs.length === 0) {
            await cmd.reply({ephemeral: true, content: "Nobody has registered yet."});
            return;
        }

        // whitelist.json for the server folder (only entries with a known UUID)
        const withUuid = regs.filter((r) => r.uuid).map((r) => ({uuid: r.uuid, name: r.username}));
        // console commands work for everyone, including entries without a UUID
        const commands = regs.map((r) => `whitelist add ${r.username}`).join("\n");

        await cmd.reply({
            ephemeral: true,
            content: `**${regs.length}** registered. \`whitelist.json\` has ${withUuid.length} with a verified UUID; \`whitelist-commands.txt\` covers all of them (paste into the server console).`,
            files: [
                new AttachmentBuilder(Buffer.from(JSON.stringify(withUuid, null, 2)), {name: "whitelist.json"}),
                new AttachmentBuilder(Buffer.from(commands + "\n"), {name: "whitelist-commands.txt"})
            ]
        });
    }
}

export default MCList;
