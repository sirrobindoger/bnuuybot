import { rcon } from "./rcon";
import { Resource } from "./util";

// data/mcusers.json maps Discord user id -> registration.
// Older entries are a plain Java username string, or { username, uuid, ... }; both are still read.
const FILE = "mcusers.json";

export type Edition = "java" | "bedrock";

export type MinecraftRegistration = {
    java?: { username: string, uuid?: string }; // dashed Mojang UUID, missing if Mojang couldn't be reached
    bedrock?: { gamertag: string };
    discordTag?: string;
    updatedAt?: number;
};

export const JAVA_PATTERN = /^[A-Za-z0-9_]{3,16}$/;
// Xbox gamertags: letters, numbers and single spaces; Floodgate rejects anything over 16
export const BEDROCK_PATTERN = /^[A-Za-z0-9]+( [A-Za-z0-9]+)*$/;

const normalize = (entry: any): MinecraftRegistration => {
    if (typeof entry === "string") return { java: { username: entry } };
    if (typeof entry.username === "string") {
        return { java: { username: entry.username, uuid: entry.uuid }, discordTag: entry.discordTag, updatedAt: entry.registeredAt };
    }
    return entry;
};

export const loadRegistrations = (): {[discordId: string]: MinecraftRegistration} => {
    const db = new Resource(FILE);
    const out: {[discordId: string]: MinecraftRegistration} = {};
    for (const [id, entry] of Object.entries(db.resource)) {
        out[id] = normalize(entry);
    }
    return out;
};

export const saveRegistration = (discordId: string, reg: MinecraftRegistration) => {
    new Resource(FILE).set(discordId, reg);
};

export const registeredName = (reg: MinecraftRegistration, edition: Edition) => (
    edition === "java" ? reg.java?.username : reg.bedrock?.gamertag
);

const dashUuid = (id: string) => (
    `${id.slice(0, 8)}-${id.slice(8, 12)}-${id.slice(12, 16)}-${id.slice(16, 20)}-${id.slice(20)}`
);

/**
 * Looks up a Java Edition account on Mojang.
 * Returns the account, null if it doesn't exist, or undefined if Mojang couldn't be reached.
 */
export const lookupMojang = async (username: string): Promise<{name: string, uuid: string} | null | undefined> => {
    try {
        const res = await fetch(`https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(username)}`, {
            signal: AbortSignal.timeout(5000)
        });
        if (res.status === 204 || res.status === 404) return null;
        if (!res.ok) return undefined;
        const body = await res.json() as {id: string, name: string};
        return { name: body.name, uuid: dashUuid(body.id) };
    } catch {
        return undefined;
    }
};

// --- Server whitelist, over RCON ---

export const JOIN_ADDRESS: {[edition in Edition]: string} = {
    java: "`mc.unixcore.sh`",
    bedrock: "`mcb.unixcore.sh`, port `37039`"
};

export type WhitelistEntry = { edition: Edition, name: string, previous?: string };
// unseen: a Bedrock gamertag that hasn't tried to join the server yet, so there's nothing to whitelist
export type WhitelistResult = WhitelistEntry & { ok: boolean, unseen?: boolean, output: string };

// Java players go through the vanilla whitelist. Bedrock players go through the server's BedrockSeen plugin
// (mc-plugin/BedrockSeen), which remembers the Floodgate UUID of every Bedrock player who tries to join.
// Floodgate's own fwhitelist can't be used: it looks gamertags up in GeyserMC's global cache, and players
// the whitelist kicks never get into it.
const whitelistCommand = (edition: Edition, action: "add" | "remove", name: string) => (
    edition === "java"
        ? `whitelist ${action} ${name}`
        : `${action === "add" ? "bedrockwhitelist" : "bedrockunwhitelist"} ${name}`
);

export const registeredEntries = (): WhitelistEntry[] => Object.values(loadRegistrations()).flatMap((reg) => [
    ...(reg.java ? [{ edition: "java" as const, name: reg.java.username }] : []),
    ...(reg.bedrock ? [{ edition: "bedrock" as const, name: reg.bedrock.gamertag }] : [])
]);

/**
 * Adds players to the Minecraft server whitelist (dropping a previous name that changed) and checks each one
 * made it: Java names by reading the whitelist back, Bedrock gamertags by BedrockSeen's reply.
 * Rejects if RCON can't be reached.
 */
export const syncWhitelist = async (entries: WhitelistEntry[]): Promise<WhitelistResult[]> => {
    const commands: string[] = [];
    const addIndex = entries.map(({ edition, name, previous }) => {
        if (previous && previous.toLowerCase() !== name.toLowerCase()) commands.push(whitelistCommand(edition, "remove", previous));
        commands.push(whitelistCommand(edition, "add", name));
        return commands.length - 1;
    });
    commands.push("whitelist list");
    const outputs = await rcon(commands, 10_000 + commands.length * 1_000);

    const list = outputs[outputs.length - 1] ?? "";
    const colon = list.indexOf(":");
    const listed = new Set(colon === -1 ? [] : list.slice(colon + 1).split(",").map((n) => n.trim().toLowerCase()).filter(Boolean));

    return entries.map((entry, i) => {
        const output = outputs[addIndex[i]!] ?? "";
        if (entry.edition === "java") return { ...entry, ok: listed.has(entry.name.toLowerCase()), output };
        // BedrockSeen replies WHITELISTED/ALREADY/FAILED <uuid> <name>, or UNSEEN <gamertag>
        return { ...entry, ok: /^(WHITELISTED|ALREADY) /.test(output), unseen: output.startsWith("UNSEEN"), output };
    });
};
