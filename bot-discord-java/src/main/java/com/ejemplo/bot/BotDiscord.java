package com.ejemplo.bot;

import net.dv8tion.jda.api.JDABuilder;
import net.dv8tion.jda.api.events.message.MessageReceivedEvent;
import net.dv8tion.jda.api.hooks.ListenerAdapter;
import net.dv8tion.jda.api.requests.GatewayIntent;

public class BotDiscord extends ListenerAdapter {

    public static void main(String[] args) {
        // Lee el token desde la variable de entorno DISCORD_TOKEN
        String token = System.getenv("DISCORD_TOKEN");

        if (token == null || token.isEmpty()) {
            System.err.println("ERROR: Debes configurar la variable de entorno DISCORD_TOKEN con tu nuevo token.");
            return;
        }

        JDABuilder.createDefault(token)
                .enableIntents(GatewayIntent.MESSAGE_CONTENT)
                .addEventListeners(new BotDiscord())
                .build();
    }

    @Override
    public void onMessageReceived(MessageReceivedEvent event) {
        if (event.getAuthor().isBot()) return;

        String mensaje = event.getMessage().getContentRaw();

        if (mensaje.equalsIgnoreCase("!play")) {
            event.getChannel().sendMessage("hola mundo").queue();
        }
    }
}
