import { ApplicationCommandType, AttachmentBuilder, PermissionFlagsBits } from "discord.js";
import { DiscordCommand } from "../bot";
import { loadRegistrations } from "../minecraft";

// Exports everyone who used /register, ready to drop into a Minecraft server.
const MCList : DiscordCommand = {
    GUILD_ID: process.env.GUILD_ID!,
    COMMAND_INFO: {
        name: "mclist",
        description: "Export registered Minecraft names for the whitelist (admin)",
        type: ApplicationCommandType.ChatInput,
        defaultMemberPermissions: PermissionFlagsBits.Administrator
    },
    ON_INTERACTION: async (cmd) => {
        const regs = Object.values(loadRegistrations());
        const java = regs.flatMap((r) => r.java ? [r.java] : []);
        const bedrock = regs.flatMap((r) => r.bedrock ? [r.bedrock.gamertag] : []);

        if (java.length + bedrock.length === 0) {
            await cmd.reply({ephemeral: true, content: "Nobody has registered yet."});
            return;
        }

        // whitelist.json for the server folder (Java players with a known UUID)
        const whitelist = java.filter((j) => j.uuid).map((j) => ({uuid: j.uuid, name: j.username}));
        // console commands cover everyone; bedrockwhitelist (BedrockSeen plugin) only works once that gamertag has tried to join
        const commands = [
            ...java.map((j) => `whitelist add ${j.username}`),
            ...bedrock.map((g) => `bedrockwhitelist ${g}`)
        ].join("\n");

        await cmd.reply({
            ephemeral: true,
            content: [
                `**${java.length}** Java, **${bedrock.length}** Bedrock registered.`,
                `\`whitelist.json\`: ${whitelist.length} Java players with a verified UUID, drop into the server folder.`,
                "`whitelist-commands.txt`: everyone, paste into the server console (Bedrock lines need the BedrockSeen plugin)."
            ].join("\n"),
            files: [
                new AttachmentBuilder(Buffer.from(JSON.stringify(whitelist, null, 2)), {name: "whitelist.json"}),
                new AttachmentBuilder(Buffer.from(commands + "\n"), {name: "whitelist-commands.txt"})
            ]
        });
    }
}

export default MCList;
