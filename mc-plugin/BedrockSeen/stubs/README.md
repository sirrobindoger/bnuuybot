Compile-only copies of the few Bukkit API members BedrockSeen uses, with the same signatures as
paper-api 26.3 (checked with javap against paper-api-26.3.build.273). They let the plugin build with
JDK 17, which can't read Paper 26.3's Java 25 class files. They are not packaged into the jar; the
server's real classes are used at runtime. Add any new API member here with its exact signature.
