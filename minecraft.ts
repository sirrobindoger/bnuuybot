import { Resource } from "./util";

// data/mcusers.json maps Discord user id -> registration.
// Entries from before Nov 2026 are plain username strings; they are still read.
const FILE = "mcusers.json";

export type MinecraftRegistration = {
    username: string;
    uuid?: string; // dashed Mojang UUID, missing if the Mojang lookup was unavailable
    discordTag?: string;
    registeredAt?: number;
};

export const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,16}$/;

const normalize = (entry: string | MinecraftRegistration): MinecraftRegistration => (
    typeof entry === "string" ? { username: entry } : entry
);

export const loadRegistrations = (): {[discordId: string]: MinecraftRegistration} => {
    const db = new Resource(FILE);
    const out: {[discordId: string]: MinecraftRegistration} = {};
    for (const [id, entry] of Object.entries(db.resource)) {
        out[id] = normalize(entry as string | MinecraftRegistration);
    }
    return out;
};

export const saveRegistration = (discordId: string, reg: MinecraftRegistration) => {
    new Resource(FILE).set(discordId, reg);
};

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
