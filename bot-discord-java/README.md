# Bot de Discord en Java (Maven + JDA)

## Requisitos
- Java 17 o superior
- Maven instalado (o usar un IDE como IntelliJ IDEA / Eclipse)
- Tener activado **Message Content Intent** en el Discord Developer Portal

## Cómo ejecutarlo

1. Configura la variable de entorno `DISCORD_TOKEN` con tu token (recuerda regenerar el anterior).
   - **Windows (CMD):** `set DISCORD_TOKEN=tu_nuevo_token`
   - **Windows (PowerShell):** `$env:DISCORD_TOKEN="tu_nuevo_token"`
   - **Linux/macOS:** `export DISCORD_TOKEN="tu_nuevo_token"`

2. Compila y ejecuta con Maven desde la raíz del proyecto:
   ```bash
   mvn compile exec:java -Dexec.mainClass="com.ejemplo.bot.BotDiscord"
   ```
   O simplemente abre el proyecto en IntelliJ IDEA / Eclipse, espera a que descargue las dependencias de Maven y ejecuta `BotDiscord.java`.
