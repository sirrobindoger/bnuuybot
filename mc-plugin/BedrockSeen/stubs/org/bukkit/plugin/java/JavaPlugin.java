package org.bukkit.plugin.java;
public abstract class JavaPlugin implements org.bukkit.plugin.Plugin {
    public void onEnable() {}
    public final java.io.File getDataFolder() { throw new UnsupportedOperationException(); }
    public final org.bukkit.Server getServer() { throw new UnsupportedOperationException(); }
    public org.bukkit.command.PluginCommand getCommand(String name) { throw new UnsupportedOperationException(); }
    public java.util.logging.Logger getLogger() { throw new UnsupportedOperationException(); }
}
