import { ApplicationCommandOptionType, ApplicationCommandType } from "discord.js";
import { DiscordCommand } from "../bot";
import { loadRegistrations, lookupMojang, saveRegistration, USERNAME_PATTERN } from "../minecraft";

const Register : DiscordCommand = {
    //GUILD_ID: process.env.GUILD_ID,
    COMMAND_INFO: {
        name:"register",
        description: "Add your Minecraft username to the server whitelist list",
        type: ApplicationCommandType.ChatInput,
        options: [
            {
                name: "username",
                description: "Your Minecraft (Java Edition) username",
                type: ApplicationCommandOptionType.String,
                required: true,
                minLength: 3,
                maxLength: 16
            }
        ]
    },
    ON_INTERACTION: async (cmd) => {
        const input = cmd.options.getString("username", true).trim();

        if (!USERNAME_PATTERN.test(input)) {
            await cmd.reply({ephemeral: true, content: "Minecraft usernames are 3-16 characters: letters, numbers and underscores only."});
            return;
        }

        await cmd.deferReply({ephemeral: true});

        const account = await lookupMojang(input);
        if (account === null) {
            await cmd.editReply(`No Minecraft Java account is named \`${input}\`. Check the spelling and try again.`);
            return;
        }
        const username = account?.name ?? input;

        const registrations = loadRegistrations();
        const takenBy = Object.entries(registrations).find(([id, reg]) => (
            id !== cmd.user.id && reg.username.toLowerCase() === username.toLowerCase()
        ));
        if (takenBy) {
            await cmd.editReply(`\`${username}\` is already registered by someone else. Ask a mod if that's wrong.`);
            return;
        }

        const previous = registrations[cmd.user.id];
        if (previous && previous.username.toLowerCase() === username.toLowerCase() && (previous.uuid || !account)) {
            await cmd.editReply(`You're already registered as \`${previous.username}\`.`);
            return;
        }

        saveRegistration(cmd.user.id, {
            username,
            uuid: account?.uuid,
            discordTag: cmd.user.tag,
            registeredAt: Date.now()
        });

        await cmd.editReply(previous && previous.username.toLowerCase() !== username.toLowerCase()
            ? `Updated your username from \`${previous.username}\` to \`${username}\`.`
            : `Registered \`${username}\`. You'll be on the whitelist when the server opens.`);
    }
}

export default Register;
