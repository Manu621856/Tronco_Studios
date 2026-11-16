# Tronco Estudios Bot

Bot de Discord en **Node.js**, pensado para consumir poco (hosting de 256 MB de RAM y 25 % de CPU).
Es **un solo programa y un solo bot** con cuatro funciones:

| Función | Qué hace |
|---|---|
| **Música de YouTube** | `/musica play` con un enlace de YouTube |
| **Música de SoundCloud** | `/soundcloud play` escribiendo el nombre de la canción o pegando un enlace |
| **IA con Gemini** | `/ia`, `/reset` y respuestas cuando mencionas al bot |
| **Moderación** | Avisa por mensaje privado si alguien escribe una palabra de la lista |
| **Panel web** | Controla la música y envía mensajes desde el navegador |

---

## Índice

1. [Requisitos](#1-requisitos)
2. [Preparar el bot en Discord (una sola vez)](#2-preparar-el-bot-en-discord-una-sola-vez)
3. [Instalación y arranque](#3-instalación-y-arranque)
4. [Configuración: el archivo `.env`](#4-configuración-el-archivo-env)
5. [Comandos y funciones](#5-comandos-y-funciones)
6. [Panel web](#6-panel-web)
7. [Subirlo a un hosting (bot-hosting.net u otro panel de Node)](#7-subirlo-a-un-hosting)
8. [Actualizar a una versión nueva](#8-actualizar-a-una-versión-nueva)
9. [Solución de problemas](#9-solución-de-problemas)
10. [Seguridad](#10-seguridad)
11. [Estructura del proyecto](#11-estructura-del-proyecto)

---

## 1. Requisitos

- **Node.js 22.12 o superior** (`node -v` para comprobarlo). Descarga: <https://nodejs.org>
- **Conexión a internet** (Discord, YouTube, SoundCloud, Gemini y la descarga de `yt-dlp`).
- Un bot creado en el [Discord Developer Portal](https://discord.com/developers/applications).
- Una clave de **Google Gemini** (solo si quieres la IA; sin ella el bot funciona igual, pero sin IA).
- **ffmpeg** (solo para SoundCloud). `npm install` instala el paquete opcional `ffmpeg-static`
  (descarga un ffmpeg de unos 70 MB). No hace falta instalar nada a mano salvo que el hosting lo impida
  (ver [`FFMPEG_PATH`](#4-configuración-el-archivo-env)).
- **No** hace falta Python, ni ffmpeg para YouTube. `yt-dlp` se descarga solo en la carpeta `bin/`.

---

## 2. Preparar el bot en Discord (una sola vez)

En <https://discord.com/developers/applications> → tu aplicación:

1. **Bot → Reset Token** y copia el token. Solo se muestra una vez; va en `DISCORD_TOKEN` del `.env`.
2. **Bot → Privileged Gateway Intents → activa _Message Content Intent_.**
   Es necesario para la moderación y para que la IA lea el canal (`LEER_MENSAJES=true`).
   Si no quieres activarlo, pon `LEER_MENSAJES=false` en el `.env`.
3. **Invitar al bot al servidor:** *OAuth2 → URL Generator*:
   - **Scopes:** `bot` y `applications.commands` (sin este último no aparecen los comandos `/`).
   - **Permisos del bot:** *View Channels*, *Send Messages*, *Read Message History*, *Connect* y *Speak*.
   - Abre la URL generada y elige tu servidor.
4. Comprueba que el bot tiene permisos **Conectar** y **Hablar** en el canal de voz donde lo uses.

Los identificadores del servidor y del canal de avisos están en el `.env`
(`SERVIDOR_ID` y `CANAL_ID`). Para copiarlos: *Ajustes de usuario → Avanzado → Modo desarrollador*,
y luego clic derecho en el servidor o canal → *Copiar ID*.

---

## 3. Instalación y arranque

```bash
# 1) Entra en la carpeta del proyecto (donde está package.json)
cd TroncoEstudiosBot-unido

# 2) Crea tu archivo de configuración
#    (si ya tienes tu .env, simplemente déjalo en esta carpeta y salta este paso)
cp .env.example .env        # en Windows: copy .env.example .env
#    Abre .env y rellena DISCORD_TOKEN (y GEMINI_API_KEY, PANEL_TOKEN...)

# 3) Instala las dependencias
npm install --omit=dev

# 4) Arranca el bot
npm start
```

Si todo va bien, en la consola verás algo así:

```
Conectado como TuBot | música: sí | IA: sí (gemini-3.5-flash) | leer mensajes del canal: true
Panel web: http://127.0.0.1:8080/
Descargando yt-dlp (solo la primera vez)...
```

- `npm start` equivale a `node --max-old-space-size=128 src/index.js` (limita la memoria de JavaScript a 128 MB).
- Para parar el bot: **Ctrl + C**.
- **No ejecutes dos copias a la vez con el mismo token** (da el error `10062 Unknown interaction`).
- Los comandos `/` se registran solos en tu servidor y aparecen al instante.

---

## 4. Configuración: el archivo `.env`

Es un archivo de texto con líneas `NOMBRE=valor` (las que empiezan por `#` son comentarios).
Debe estar **junto a `package.json`**. Cambiar un valor no requiere tocar el código; solo reiniciar el bot.
Las variables definidas en el sistema (por ejemplo, en el panel del hosting) tienen prioridad sobre el `.env`.

### Obligatorias

| Variable | Descripción |
|---|---|
| `DISCORD_TOKEN` | Token del bot (Developer Portal → Bot). Sin él el programa no arranca. |

### IA (Gemini)

| Variable | Por defecto | Descripción |
|---|---|---|
| `GEMINI_API_KEY` | — | Clave de Google Gemini. **Si falta, el bot arranca sin IA** (`/ia`, `/reset` y menciones desactivados). |
| `GEMINI_MODEL` | `gemini-3.5-flash` | Nombre del modelo de Gemini. |
| `LEER_MENSAJES` | `true` | La IA lee los últimos mensajes del canal y funciona la moderación. Requiere *Message Content Intent*. |
| `SYSTEM_PROMPT` | asistente útil en español | Instrucciones de personalidad de la IA. |
| `MAX_TOKENS` | `4096` | Longitud máxima de la respuesta (en Gemini incluye los tokens de razonamiento). |
| `PENSAR` | `false` | `true` deja razonar al modelo a fondo (más lento). |
| `DEBUG` | `false` | `true` escribe en la consola cada mensaje recibido. Déjalo en `false` para no registrar mensajes de nadie. |

### Panel web

| Variable | Por defecto | Descripción |
|---|---|---|
| `PANEL_TOKEN` | *(temporal)* | Clave para entrar al panel (**mínimo 12 caracteres**). Si falta, se genera una al azar en cada arranque y se imprime en la consola. |
| `PANEL_HOST` | `127.0.0.1` | Dirección donde escucha. **No lo cambies a `0.0.0.0`** (HTTP sin cifrar). |
| `PANEL_PORT` | `8080` | Puerto del panel. Cámbialo si está ocupado. |

### Música

| Variable | Por defecto | Descripción |
|---|---|---|
| `VOLUMEN_EN_VIVO` | `false` | `true`: el volumen cambia al instante, pero el audio se recodifica y **gasta más CPU**. Con `false`, el cambio se aplica desde la siguiente canción. |
| `YOUTUBE_COOKIES_FILE` | `cookies.txt` | Ruta de un archivo de cookies para cuando YouTube bloquee al bot (ver [problemas](#9-solución-de-problemas)). |
| `YTDLP_PATH` | *(se descarga solo)* | Ruta de un `yt-dlp` propio. |
| `FFMPEG_PATH` | *(auto)* | Ruta de un `ffmpeg` con soporte `libopus`. Si no se define, se usa `ffmpeg-static` o el `ffmpeg` del sistema. |

### Otras

| Variable | Por defecto | Descripción |
|---|---|---|
| `SERVIDOR_ID` | el de Tronco Estudios | Servidor donde se registran los comandos `/`. |
| `CANAL_ID` | el del canal de avisos | Canal donde se envía el mensaje de arranque. |
| `MENSAJE_INICIO` | `true` | `false` = no enviar "Hola, este mensaje lo envia mi bot" cada vez que arranca. |

Ejemplo mínimo de `.env`:

```env
DISCORD_TOKEN=tu_token_del_bot
GEMINI_API_KEY=tu_clave_de_gemini
GEMINI_MODEL=gemini-3.5-flash
LEER_MENSAJES=true
PANEL_TOKEN=una_clave_larga_para_el_panel
```

---

## 5. Comandos y funciones

### Música: `/musica` (YouTube) y `/soundcloud` (SoundCloud)

Los dos comandos tienen los mismos subcomandos y **comparten la misma cola** en cada servidor,
así que puedes mezclar canciones de ambos.

| Subcomando | Qué hace |
|---|---|
| `/musica play enlace:<url>` | Reproduce un enlace de YouTube (`youtube.com`, `youtu.be`, `music.youtube.com`). Si ya suena algo, la añade a la cola. |
| `/soundcloud play cancion:<texto>` | Escribe el **nombre de la canción** (se reproduce el primer resultado de SoundCloud) o pega un enlace de SoundCloud. |
| `skip` | Salta a la siguiente canción. |
| `pause` / `resume` | Pausa / reanuda. |
| `queue` | Muestra lo que suena y las siguientes canciones. |
| `stop` | Para la música, vacía la cola y el bot sale del canal de voz. |

Para usar `play` tienes que estar **dentro de un canal de voz**.

Notas:
- Si pegas un enlace de **lista de reproducción**, solo se añade la primera canción (o la del enlace).
- **No se admiten directos** de YouTube.
- Si la búsqueda de SoundCloud no acierta, usa `skip` y busca con más detalle (*artista + título*) o pega el enlace exacto.
- Los temas de pago (Go+) de SoundCloud pueden ofrecer solo un fragmento de 30 segundos.
- Solo se aceptan enlaces de YouTube y de SoundCloud; el bot no descarga nada de otras webs.

### IA (Google Gemini)

| Comando | Qué hace |
|---|---|
| `/ia pregunta:<texto>` | Pregunta a la IA. Recuerda los últimos 10 mensajes de la conversación **en ese canal**. |
| `/reset` | Borra esa memoria en el canal actual. |
| `@TuBot <texto>` | Mencionar al bot en un canal también hace que responda. |

La IA recibe como contexto el nombre del servidor, los canales, el canal actual y (con `LEER_MENSAJES=true`)
los últimos 15 mensajes del canal. Las respuestas largas se parten en varios mensajes.
Ningún mensaje del bot menciona a nadie ni hace `@everyone`.

### Otros

- `/play`: el bot responde con su mensaje de prueba.
- **Moderación:** si alguien escribe una palabra de la lista (palabra completa, sin importar mayúsculas ni tildes),
  el bot le envía un aviso por **mensaje privado** (o, si los tiene cerrados, responde en el canal).
  La lista está al principio de `src/moderacion.js` (`PALABRAS_PROHIBIDAS`); edítala y reinicia el bot.
  Necesita `LEER_MENSAJES=true`.

---

## 6. Panel web

Al arrancar, el bot abre un panel en **http://127.0.0.1:8080/** (solo accesible desde la misma máquina).

1. Abre esa dirección en el navegador del equipo donde corre el bot.
2. Introduce el `PANEL_TOKEN` (si no lo definiste, copia el temporal que imprime la consola al arrancar).
3. Desde ahí puedes: reproducir un enlace en un canal de voz, saltar, pausar/reanudar, cambiar el volumen,
   quitar canciones de la cola, vaciarla, parar, y enviar mensajes a un canal de texto.

Notas:
- El campo de enlace acepta YouTube y SoundCloud (con SoundCloud, solo enlaces; no busca por nombre).
- En un hosting, el panel no es accesible desde fuera (y es lo recomendable). El bot funciona igual sin usarlo.
  Si algún día lo necesitas en remoto, hazlo con un túnel SSH (`ssh -L 8080:127.0.0.1:8080 usuario@servidor`)
  en vez de abrir el puerto, porque el panel usa HTTP sin cifrar.
- Si el puerto 8080 está ocupado, el bot sigue funcionando y avisa en la consola; cambia `PANEL_PORT`.

---

## 7. Subirlo a un hosting

Válido para bot-hosting.net y paneles similares de Node.js. Los nombres exactos de los menús pueden variar.

1. **Versión de Node:** en *Startup* / *Settings* elige **Node.js 22.12 o superior**. Es obligatorio:
   con una versión anterior el bot no arranca.
2. **Sube el proyecto:** en *Files*, sube el `.zip` y usa **Unarchive** (descomprimir). `package.json`, `src/` y `.env`
   deben quedar en la misma carpeta (si se crea una subcarpeta, apunta el arranque a ella).
3. **Configuración:** sube también tu `.env` (o crea uno a partir de `.env.example`), o define las mismas variables
   en el apartado de variables de entorno del panel.
4. **Dependencias:** ejecuta `npm install --omit=dev` desde la consola del panel (algunos paneles lo hacen solos al arrancar).
   La primera instalación tarda unos minutos (se descarga ffmpeg).
5. **Archivo de arranque:** `src/index.js` (o el comando `npm start`).
   Si el panel permite argumentos de Node, usa `--max-old-space-size=128`.
6. Pulsa **Start**. En la consola debe aparecer `Conectado como ...`. La primera vez descarga `yt-dlp` en `bin/`.

Con **256 MB de RAM y 25 % de CPU** el margen es justo, y hace falta vigilar las gráficas del panel:
- La memoria sube unos 50–100 MB durante unos segundos cada vez que se pide una canción (se ejecuta `yt-dlp`).
- Mientras suena SoundCloud hay un proceso `ffmpeg` en marcha, que gasta algo más que YouTube.
- Para ahorrar: deja `VOLUMEN_EN_VIVO=false`, `DEBUG=false` y no ejecutes copias duplicadas del bot.
- Si ves `JavaScript heap out of memory`, sube el límite a `--max-old-space-size=160` (con cuidado de no pasar de la RAM del plan).

---

## 8. Actualizar a una versión nueva

1. Descomprime el zip nuevo **sobre la carpeta actual**. Se sustituyen el código y los archivos del proyecto.
   El `.env` (tus claves) no viene en el zip, así que se queda como está.
2. Ejecuta `npm install --omit=dev` (por si cambian las dependencias).
3. Reinicia el bot. Los comandos `/` nuevos se registran solos.

`yt-dlp` se actualiza automáticamente (como mucho una vez al día) cuando el bot arranca.
Si YouTube deja de funcionar de golpe, reiniciar el bot suele bastar para que se actualice.

---

## 9. Solución de problemas

| Síntoma | Causa y solución |
|---|---|
| `Falta el token` al arrancar | No hay `DISCORD_TOKEN`. Revisa que el `.env` esté junto a `package.json` y sin espacios alrededor del `=`. |
| `No he podido iniciar sesión... Used disallowed intents` | Activa *Message Content Intent* en el Developer Portal, o pon `LEER_MENSAJES=false`. |
| `Invalid token` | El token es incorrecto o lo reseteaste. Genera uno nuevo y actualiza el `.env`. |
| No aparecen los comandos `/` | Invita al bot con el scope `applications.commands`; comprueba `SERVIDOR_ID` y reinicia. |
| Salen comandos `/ia` o `/reset` duplicados | Se borran solos al arrancar (eran globales del bot de IA antiguo). Reinicia y espera unos segundos. |
| `10062 Unknown interaction` | Hay **dos copias del bot** con el mismo token. Cierra todas menos una (en un hosting, revisa que no quede otra en tu PC). |
| `Error: ... requires Node 22` / errores raros de sintaxis | Versión de Node demasiado antigua. Usa 22.12 o superior. |
| `/musica play`: *"YouTube pide iniciar sesión (bloqueo anti-bots)"* | YouTube bloquea al bot. Pon un **`cookies.txt`** junto a `package.json` (formato Netscape, exportado con una extensión del navegador desde una **cuenta de Google que no sea la tuya principal**) o indica su ruta en `YOUTUBE_COOKIES_FILE`. Es más probable en IPs de hosting que en casa. Usar cuentas así va contra las condiciones de YouTube y puede acabar bloqueada. |
| *"Este vídeo no ofrece audio Opus/WebM"* | Ese vídeo concreto no trae el formato que usa el bot. Prueba con otro. |
| *"Los directos no están soportados"* | Los directos de YouTube no se pueden reproducir. |
| *"No he podido descargar yt-dlp"* / *"No encuentro yt-dlp"* | El hosting no tiene salida a GitHub o no deja ejecutar archivos. Descarga `yt-dlp` a mano e indica su ruta en `YTDLP_PATH`. |
| SoundCloud: *"Falta ffmpeg"* | El paquete `ffmpeg-static` no se pudo instalar. Vuelve a ejecutar `npm install --omit=dev`, o define `FFMPEG_PATH` con un ffmpeg que incluya `libopus`. |
| SoundCloud: *"No he encontrado ninguna canción con ese nombre"* | Prueba con *artista + título* o pega el enlace. |
| *"No tengo permiso para entrar a ese canal de voz"* | Dale al bot los permisos **Conectar** y **Hablar** (y *Ver canal*) en ese canal. |
| El bot entra al canal de voz pero no suena | Mira la consola: casi siempre es un error de YouTube/SoundCloud. Comprueba que `@snazzah/davey` se instaló (`npm ls @snazzah/davey`); Discord exige cifrado de voz y sin él no hay audio. |
| `/ia`: *"Error ... HTTP 429"* | Se acabó la cuota de Gemini. Espera o cambia de modelo/clave. |
| `/ia`: *"HTTP 400/403/404"* | `GEMINI_API_KEY` incorrecta o `GEMINI_MODEL` mal escrito. |
| `/ia`: *"Sube MAX_TOKENS"* | El modelo gastó los tokens pensando. Sube `MAX_TOKENS` (o deja `PENSAR=false`). |
| La IA no ve lo que se habla en el canal | Falta *Message Content Intent*, `LEER_MENSAJES=false`, o el bot no tiene *Read Message History* en ese canal. |
| El panel no abre | Puerto ocupado (`PANEL_PORT`), o estás abriéndolo desde otro equipo (solo funciona en la misma máquina). |
| Se queda sin memoria | Ver el apartado de hosting: `--max-old-space-size`, `VOLUMEN_EN_VIVO=false`, sin copias duplicadas. |

---

## 10. Seguridad

- El **`.env` contiene tus claves**: no lo subas a ningún repositorio, no lo compartas y no lo metas en capturas o zips públicos
  (el `.gitignore` ya lo excluye de Git). Lo mismo con `cookies.txt`.
- Si un token se filtra, resetéalo de inmediato (Developer Portal → Bot → *Reset Token*) y actualiza el `.env`.
- No pegues tokens en chats, issues ni foros.
- No pongas `PANEL_HOST=0.0.0.0`: el panel usa HTTP sin cifrar y tu clave viajaría en claro.
  Usa una `PANEL_TOKEN` larga y propia.
- La IA y las palabras prohibidas leen mensajes del servidor: avisa a tus miembros y deja `DEBUG=false`
  para que el bot no escriba mensajes de nadie en la consola.
- `yt-dlp` y `ffmpeg-static` se descargan de internet (GitHub). Si prefieres controlarlos, usa `YTDLP_PATH` y `FFMPEG_PATH`.

---

## 11. Estructura del proyecto

```
TroncoEstudiosBot-unido/
├── package.json         dependencias y comando de arranque (npm start)
├── .env                 tus claves y ajustes (NO se comparte)
├── .env.example         plantilla del .env
├── README.md            este archivo
├── public/
│   └── panel.html       página del panel web
└── src/
    ├── index.js         arranque, comandos / y eventos de Discord
    ├── config.js        carga del .env y constantes
    ├── musica.js        cola y reproductor por servidor
    ├── voz.js           conexión a los canales de voz
    ├── youtube.js       yt-dlp: busca y abre el audio de YouTube
    ├── soundcloud.js    SoundCloud (búsqueda por nombre) y conversión con ffmpeg
    ├── ia.js            IA con Gemini (/ia, /reset, menciones)
    ├── moderacion.js    lista de palabras prohibidas y avisos
    ├── panel.js         servidor web del panel (API y seguridad)
    └── control.js       acciones y estado que usa el panel
```

Se crean solas al funcionar: `node_modules/` (dependencias) y `bin/` (el `yt-dlp` descargado).
