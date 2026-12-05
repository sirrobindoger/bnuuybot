import { ApplicationCommandType, PermissionFlagsBits } from "discord.js";
import { DiscordCommand } from "../bot";
import { registeredEntries, syncWhitelist } from "../minecraft";
import { rconConfigured } from "../rcon";

// Puts everyone who used /register on the Minecraft server whitelist, for anyone /register couldn't add.
const MCSync : DiscordCommand = {
    GUILD_ID: process.env.GUILD_ID!,
    COMMAND_INFO: {
        name: "mcsync",
        description: "Add every registered Minecraft name to the server whitelist (admin)",
        type: ApplicationCommandType.ChatInput,
        defaultMemberPermissions: PermissionFlagsBits.Administrator
    },
    ON_INTERACTION: async (cmd) => {
        if (!rconConfigured()) {
            await cmd.reply({ephemeral: true, content: "RCON isn't set up: MC_RCON_HOST, MC_RCON_PORT and MC_RCON_PASSWORD go in bnuuybot's .env."});
            return;
        }
        const entries = registeredEntries();
        if (entries.length === 0) {
            await cmd.reply({ephemeral: true, content: "Nobody has registered yet."});
            return;
        }
        await cmd.deferReply({ephemeral: true});
        try {
            const results = await syncWhitelist(entries);
            const failed = results.filter((r) => !r.ok);
            await cmd.editReply([
                `${results.length - failed.length} of ${results.length} registered names are on the whitelist.`,
                ...failed.map((r) => `Not added: \`${r.name}\` (${r.edition})${r.unseen ? ": hasn't tried to join from Bedrock yet" : r.output ? `: ${r.output}` : ""}`)
            ].join("\n").slice(0, 2000));
        } catch (error) {
            await cmd.editReply(`Couldn't reach the server over RCON: ${(error as Error).message}`);
        }
    }
}

export default MCSync;
