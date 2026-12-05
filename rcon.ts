import net from "node:net";

// Minimal client for Minecraft's RCON (the Source RCON protocol, enabled with enable-rcon in server.properties).
// Reads MC_RCON_HOST, MC_RCON_PORT and MC_RCON_PASSWORD from .env.

const LOGIN = 3;
const COMMAND = 2;
// Minecraft answers packet types it doesn't know with "Unknown request". Sending one after a command's first
// reply marks where that command's output ends, since long output is split over several packets.
// Minecraft drops the connection if one read holds more than one packet, so never write two packets back to back.
const MARKER = 200;

const encode = (id: number, type: number, body: string) => {
    const payload = Buffer.from(body, "utf8");
    const packet = Buffer.alloc(14 + payload.length); // the two trailing NUL bytes stay zero
    packet.writeInt32LE(10 + payload.length, 0);
    packet.writeInt32LE(id, 4);
    packet.writeInt32LE(type, 8);
    payload.copy(packet, 12);
    return packet;
};

export const rconConfigured = () => Boolean(
    process.env.MC_RCON_HOST && process.env.MC_RCON_PORT && process.env.MC_RCON_PASSWORD
);

/**
 * Runs console commands over RCON, in order, and returns each command's output (color codes removed).
 * Rejects if the server can't be reached, the password is wrong, or it takes longer than timeoutMs.
 */
export const rcon = (commands: string[], timeoutMs = 10_000): Promise<string[]> => new Promise((resolve, reject) => {
    const socket = net.connect({ host: process.env.MC_RCON_HOST!, port: Number(process.env.MC_RCON_PORT) });
    const outputs: Buffer[][] = commands.map(() => []);
    let pending = Buffer.alloc(0);
    let step = -1; // -1 while logging in, then the index of the command that is running
    let done = false;

    const finish = (error?: Error) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        socket.destroy();
        if (error) reject(error);
        else resolve(outputs.map((parts) => Buffer.concat(parts).toString("utf8").replace(/§./g, "").trim()));
    };
    const timer = setTimeout(() => finish(new Error("RCON timed out")), timeoutMs);

    const runNext = () => {
        step++;
        if (step >= commands.length) return finish();
        socket.write(encode(10 + step, COMMAND, commands[step]!));
    };

    socket.on("connect", () => socket.write(encode(1, LOGIN, process.env.MC_RCON_PASSWORD!)));
    socket.on("error", (error) => finish(error));
    socket.on("close", () => finish(new Error("RCON connection closed")));
    socket.on("data", (chunk) => {
        pending = Buffer.concat([pending, chunk]);
        while (!done && pending.length >= 4) {
            const length = pending.readInt32LE(0);
            if (pending.length < 4 + length) break;
            const id = pending.readInt32LE(4);
            const body = pending.subarray(12, 4 + length - 2);
            pending = pending.subarray(4 + length);

            if (step === -1) {
                if (id === -1) return finish(new Error("RCON password was rejected"));
                if (id === 1) runNext();
            } else if (id === 10 + step) {
                if (outputs[step]!.length === 0) socket.write(encode(1000 + step, MARKER, ""));
                outputs[step]!.push(Buffer.from(body));
            } else if (id === 1000 + step) {
                runNext();
            }
        }
    });
});
