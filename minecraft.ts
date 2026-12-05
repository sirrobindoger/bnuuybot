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

/**
 * Whether GeyserMC's global API knows this gamertag. Floodgate's fwhitelist looks players up there,
 * and it only has gamertags that have joined a Geyser server before.
 * Returns undefined if the API couldn't be reached.
 */
export const bedrockGamertagKnown = async (gamertag: string): Promise<boolean | undefined> => {
    try {
        const res = await fetch(`https://api.geysermc.org/v2/xbox/xuid/${encodeURIComponent(gamertag)}`, {
            signal: AbortSignal.timeout(5000)
        });
        if (res.ok) return true;
        const body = await res.json().catch(() => ({})) as {message?: string};
        return res.status === 404 || /cache/i.test(body.message ?? "") ? false : undefined;
    } catch {
        return undefined;
    }
};

export type WhitelistEntry = { edition: Edition, name: string, previous?: string };
export type WhitelistResult = WhitelistEntry & { ok: boolean, output: string };

// Floodgate lists Bedrock players as "." + gamertag, spaces turned into "_", cut to 16 characters
const listedName = (edition: Edition, name: string) => (
    edition === "java" ? name : ("." + name.replace(/ /g, "_")).slice(0, 16)
).toLowerCase();

const whitelistCommand = (edition: Edition, action: "add" | "remove", name: string) => (
    edition === "java"
        ? `whitelist ${action} ${name}`
        : `fwhitelist ${action} ${name.includes(" ") ? `"${name}"` : name}` // Floodgate's command for Bedrock players
);

export const registeredEntries = (): WhitelistEntry[] => Object.values(loadRegistrations()).flatMap((reg) => [
    ...(reg.java ? [{ edition: "java" as const, name: reg.java.username }] : []),
    ...(reg.bedrock ? [{ edition: "bedrock" as const, name: reg.bedrock.gamertag }] : [])
]);

/**
 * Adds players to the Minecraft server whitelist (dropping a previous name that changed),
 * then reads the whitelist back to check each one is on it. Rejects if RCON can't be reached.
 */
export const syncWhitelist = async (entries: WhitelistEntry[]): Promise<WhitelistResult[]> => {
    const commands: string[] = [];
    const addIndex = entries.map(({ edition, name, previous }) => {
        if (previous && previous.toLowerCase() !== name.toLowerCase()) commands.push(whitelistCommand(edition, "remove", previous));
        commands.push(whitelistCommand(edition, "add", name));
        return commands.length - 1;
    });
    const outputs = await rcon(commands, 10_000 + commands.length * 1_000);

    // Floodgate looks gamertags up online and replies after the command returns, so give it a moment
    if (entries.some((e) => e.edition === "bedrock")) await new Promise((r) => setTimeout(r, 4_000));
    const [list = ""] = await rcon(["whitelist list"]);
    const colon = list.indexOf(":");
    const listed = new Set(colon === -1 ? [] : list.slice(colon + 1).split(",").map((n) => n.trim().toLowerCase()).filter(Boolean));

    return entries.map((entry, i) => ({
        ...entry,
        ok: listed.has(listedName(entry.edition, entry.name)),
        output: outputs[addIndex[i]!] ?? ""
    }));
};
