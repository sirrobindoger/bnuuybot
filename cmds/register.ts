import { ApplicationCommandOptionType, ApplicationCommandType } from "discord.js";
import { DiscordCommand } from "../bot";
import { BEDROCK_PATTERN, Edition, JAVA_PATTERN, JOIN_ADDRESS, loadRegistrations, lookupMojang, registeredName, saveRegistration, syncWhitelist, WhitelistResult } from "../minecraft";
import { rconConfigured } from "../rcon";

const EDITION_NAME = { java: "Java", bedrock: "Bedrock" };

const Register : DiscordCommand = {
    //GUILD_ID: process.env.GUILD_ID,
    COMMAND_INFO: {
        name:"register",
        description: "Add your Minecraft name to the server whitelist list",
        type: ApplicationCommandType.ChatInput,
        options: [
            {
                name: "edition",
                description: "Which Minecraft you play on",
                type: ApplicationCommandOptionType.String,
                required: true,
                choices: [
                    { name: "Java (PC)", value: "java" },
                    { name: "Bedrock (console, phone, Windows)", value: "bedrock" }
                ]
            },
            {
                name: "username",
                description: "Your Java username or Bedrock/Xbox gamertag",
                type: ApplicationCommandOptionType.String,
                required: true,
                minLength: 1,
                maxLength: 32
            }
        ]
    },
    ON_INTERACTION: async (cmd) => {
        const edition = cmd.options.getString("edition", true) as Edition;
        let input = cmd.options.getString("username", true).trim().replace(/\s+/g, " ");

        if (edition === "java" && !JAVA_PATTERN.test(input)) {
            await cmd.reply({ephemeral: true, content: "Java usernames are 3-16 characters: letters, numbers and underscores only."});
            return;
        }
        if (edition === "bedrock") {
            input = input.replace(/^\./, ""); // people sometimes copy the "." Floodgate puts in front
            if (!BEDROCK_PATTERN.test(input) || input.length > 16) {
                await cmd.reply({ephemeral: true, content: "Bedrock gamertags are up to 16 characters: letters, numbers and spaces. Use the name shown on your Xbox/Microsoft profile, without the #1234 part."});
                return;
            }
        }

        await cmd.deferReply({ephemeral: true});

        let name = input;
        let uuid: string | undefined;
        if (edition === "java") {
            const account = await lookupMojang(input);
            if (account === null) {
                await cmd.editReply(`No Minecraft Java account is named \`${input}\`. Check the spelling, or pick Bedrock if you play on console/phone.`);
                return;
            }
            name = account?.name ?? input;
            uuid = account?.uuid;
        }

        const registrations = loadRegistrations();
        const takenBy = Object.entries(registrations).find(([id, reg]) => (
            id !== cmd.user.id && registeredName(reg, edition)?.toLowerCase() === name.toLowerCase()
        ));
        if (takenBy) {
            await cmd.editReply(`\`${name}\` is already registered by someone else. Ask a mod if that's wrong.`);
            return;
        }

        const reg = registrations[cmd.user.id] ?? {};
        const previous = registeredName(reg, edition);
        const unchanged = previous === name && (edition === "bedrock" || reg.java?.uuid || !uuid);
        let saved: string;
        if (unchanged) {
            // registering the same name again retries the whitelist, e.g. after joining once from Bedrock
            saved = `You're registered on ${EDITION_NAME[edition]} as \`${name}\`.`;
        } else {
            if (edition === "java") reg.java = { username: name, uuid };
            else reg.bedrock = { gamertag: name };
            reg.discordTag = cmd.user.tag;
            reg.updatedAt = Date.now();
            saveRegistration(cmd.user.id, reg);
            saved = previous && previous.toLowerCase() !== name.toLowerCase()
                ? `Updated your ${EDITION_NAME[edition]} name from \`${previous}\` to \`${name}\`.`
                : `Registered \`${name}\` (${EDITION_NAME[edition]}).`;
        }

        if (!rconConfigured()) {
            await cmd.editReply(`${saved} You'll be on the whitelist when the server opens.`);
            return;
        }
        let result: WhitelistResult | undefined;
        try {
            [result] = await syncWhitelist([{ edition, name, previous: unchanged ? undefined : previous }]);
        } catch (error) {
            console.error("register: whitelist sync failed", error);
        }
        if (result?.ok) {
            await cmd.editReply(`${saved} You're whitelisted on ${EDITION_NAME[edition]}. Join at ${JOIN_ADDRESS[edition]}.`);
        } else if (result?.unseen) {
            // the server only learns a Bedrock player's ID when they try to join
            await cmd.editReply(`${saved} The server hasn't seen \`${name}\` connect yet. In order to whitelist on Bedrock you must try connecting `
                + `to the server (${JOIN_ADDRESS.bedrock}) at least once, using that gamertag. After connecting, re-run \`/register\`.`);
        } else {
            if (result) console.error("register: whitelist add failed", result);
            await cmd.editReply(`${saved} Couldn't add you to the whitelist right now, a mod will sort it out.`);
        }
    }
}

export default Register;
