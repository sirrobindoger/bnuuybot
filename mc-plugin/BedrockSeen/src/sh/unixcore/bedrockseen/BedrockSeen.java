package sh.unixcore.bedrockseen;

import org.bukkit.OfflinePlayer;
import org.bukkit.command.Command;
import org.bukkit.command.CommandExecutor;
import org.bukkit.command.CommandSender;
import org.bukkit.event.EventHandler;
import org.bukkit.event.Listener;
import org.bukkit.event.player.AsyncPlayerPreLoginEvent;
import org.bukkit.plugin.java.JavaPlugin;

import java.io.File;
import java.io.IOException;
import java.lang.reflect.Constructor;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

/**
 * Remembers every Bedrock (Floodgate) player that tries to join, even when the whitelist turns them away,
 * so bnuuybot's /register can whitelist them by their Floodgate UUID.
 *
 * Floodgate's own fwhitelist can't do this: it looks gamertags up in GeyserMC's global cache, which a
 * player who was kicked by the whitelist never reaches.
 *
 * Console/RCON commands (replies start with a keyword the bot parses):
 *   bedrockseen <gamertag>         SEEN <uuid> <name> | UNSEEN <gamertag>
 *   bedrockwhitelist <gamertag>    WHITELISTED|ALREADY|FAILED <uuid> <name> | UNSEEN <gamertag>
 *   bedrockunwhitelist <gamertag>  REMOVED <uuid> <name> | UNSEEN <gamertag>
 */
public final class BedrockSeen extends JavaPlugin implements Listener, CommandExecutor {
    // key (gamertag as Floodgate names it, lowercased, no prefix) -> { uuid, name as Floodgate shows it }
    private final Map<String, String[]> seen = new LinkedHashMap<>();
    private File file;

    @Override
    public void onEnable() {
        file = new File(getDataFolder(), "seen.txt");
        load();
        getServer().getPluginManager().registerEvents(this, this);
        for (String name : new String[] {"bedrockseen", "bedrockwhitelist", "bedrockunwhitelist"}) {
            getCommand(name).setExecutor(this);
        }
    }

    // Floodgate names players prefix + gamertag (prefix "." here), spaces as "_", cut to 16 characters.
    private static String keyForName(String floodgateName) {
        String name = floodgateName.startsWith(".") ? floodgateName.substring(1) : floodgateName;
        return name.replace(' ', '_').toLowerCase(Locale.ROOT);
    }

    private static String keyForGamertag(String gamertag) {
        String key = keyForName(gamertag.trim());
        return key.length() > 15 ? key.substring(0, 15) : key;
    }

    // Fires before the whitelist check, so it sees players the whitelist is about to kick.
    @EventHandler
    public void onPreLogin(AsyncPlayerPreLoginEvent event) {
        UUID id = event.getUniqueId();
        if (id == null || id.getMostSignificantBits() != 0) return; // Floodgate UUIDs are 0 in the top half
        String name = event.getName();
        boolean isNew;
        synchronized (seen) {
            String[] old = seen.put(keyForName(name), new String[] {id.toString(), name});
            isNew = old == null || !old[0].equals(id.toString());
            if (isNew) save();
        }
        if (isNew) getLogger().info("Recorded Bedrock player " + name + " (" + id + ")");
    }

    @Override
    public boolean onCommand(CommandSender sender, Command command, String label, String[] args) {
        if (args.length == 0) {
            sender.sendMessage("Usage: /" + label + " <gamertag>");
            return true;
        }
        String gamertag = String.join(" ", args);
        String[] entry;
        synchronized (seen) {
            entry = seen.get(keyForGamertag(gamertag));
        }
        if (entry == null) {
            sender.sendMessage("UNSEEN " + gamertag);
            return true;
        }
        UUID id = UUID.fromString(entry[0]);
        String name = entry[1];
        switch (command.getName().toLowerCase(Locale.ROOT)) {
            case "bedrockwhitelist": {
                OfflinePlayer player = offlinePlayer(id, name);
                boolean already = player.isWhitelisted();
                if (!already) player.setWhitelisted(true);
                String result = player.isWhitelisted() ? (already ? "ALREADY" : "WHITELISTED") : "FAILED";
                sender.sendMessage(result + " " + id + " " + name);
                if (!already) getLogger().info("Whitelisted Bedrock player " + name + " (" + id + "): " + result);
                break;
            }
            case "bedrockunwhitelist": {
                offlinePlayer(id, name).setWhitelisted(false);
                sender.sendMessage("REMOVED " + id + " " + name);
                break;
            }
            default:
                sender.sendMessage("SEEN " + id + " " + name);
        }
        return true;
    }

    /**
     * The player with their name attached, so the whitelist entry reads ".Gamertag" rather than a blank name.
     * The API only builds offline players from a UUID, so this reaches for the server's profile-based
     * getOfflinePlayer and falls back to the UUID one (the whitelist still works by UUID, only the listed name is blank).
     */
    private OfflinePlayer offlinePlayer(UUID id, String name) {
        Object server = getServer();
        for (Method method : server.getClass().getMethods()) {
            if (!method.getName().equals("getOfflinePlayer") || method.getParameterCount() != 1) continue;
            Class<?> type = method.getParameterTypes()[0];
            if (type == String.class || type == UUID.class) continue;
            try {
                Constructor<?> profile = type.getConstructor(UUID.class, String.class);
                return (OfflinePlayer) method.invoke(server, profile.newInstance(id, name));
            } catch (ReflectiveOperationException | RuntimeException ignored) {
                // try the next overload
            }
        }
        return getServer().getOfflinePlayer(id);
    }

    private void load() {
        if (!file.isFile()) return;
        try {
            for (String line : Files.readAllLines(file.toPath(), StandardCharsets.UTF_8)) {
                String[] parts = line.split("\t", 2);
                if (parts.length == 2 && !parts[0].isEmpty()) seen.put(keyForName(parts[1]), parts);
            }
        } catch (IOException e) {
            getLogger().warning("Could not read " + file + ": " + e.getMessage());
        }
    }

    // Caller holds the lock on seen.
    private void save() {
        List<String> lines = new ArrayList<>();
        for (String[] entry : seen.values()) lines.add(entry[0] + "\t" + entry[1]);
        try {
            Files.createDirectories(file.getParentFile().toPath());
            Files.write(file.toPath(), lines, StandardCharsets.UTF_8);
        } catch (IOException e) {
            getLogger().warning("Could not write " + file + ": " + e.getMessage());
        }
    }
}
