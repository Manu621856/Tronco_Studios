import './config.js';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  Client, Events, GatewayIntentBits, InteractionContextType, MessageFlags, Options,
  PermissionFlagsBits as P, SlashCommandBuilder,
} from 'discord.js';
import {
  CANAL_ID, LEER_MENSAJES, MENSAJE, MENSAJE_INICIO, SERVIDOR_ID,
} from './config.js';
import { crearControl } from './control.js';
import {
  GEMINI_MODEL, IA_ACTIVA, comandosIA, manejarComandoIA, responderMencion,
} from './ia.js';
import { moderar } from './moderacion.js';
import {
  cargar, cargarSoundCloud, describirCola, gestores, obtenerGestor,
} from './musica.js';
import { crearPanel } from './panel.js';
import { conectar, desconectar } from './voz.js';
import { esEnlaceYoutube, prepararYtDlp } from './youtube.js';

// El token se toma del argumento del programa o de la variable de entorno DISCORD_TOKEN
const token = (process.argv[2] || process.env.DISCORD_TOKEN || '').trim();
if (!token) {
  console.error('Falta el token: usa un argumento o la variable DISCORD_TOKEN (o el archivo .env).');
  process.exit(1);
}
if (!IA_ACTIVA) {
  console.warn('Aviso: falta GEMINI_API_KEY. El bot funcionará sin IA (/ia, /reset y menciones desactivados).');
}

const intents = [
  GatewayIntentBits.Guilds,
  GatewayIntentBits.GuildVoiceStates,
  GatewayIntentBits.GuildMessages,
];
if (LEER_MENSAJES) intents.push(GatewayIntentBits.MessageContent);

const client = new Client({
  intents,
  // Sin caché de mensajes: el bot los lee del canal cuando hace falta y así gasta menos memoria.
  makeCache: Options.cacheWithLimits({ MessageManager: 0 }),
  // Ningún mensaje del bot (IA, panel...) puede hacer @everyone ni mencionar a nadie.
  allowedMentions: { parse: [] },
});

/** /musica (YouTube) y /soundcloud (SoundCloud) tienen los mismos subcomandos; solo cambia lo que se pide en "play". */
function comandoMusica(nombre, descripcion, descripcionPlay, opcion, descripcionOpcion, maxLargo) {
  return new SlashCommandBuilder()
    .setName(nombre)
    .setDescription(descripcion)
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) => s
      .setName('play')
      .setDescription(descripcionPlay)
      .addStringOption((o) => o.setName(opcion).setDescription(descripcionOpcion).setRequired(true).setMaxLength(maxLargo)))
    .addSubcommand((s) => s.setName('skip').setDescription('Salta la canción actual'))
    .addSubcommand((s) => s.setName('pause').setDescription('Pausa la canción'))
    .addSubcommand((s) => s.setName('resume').setDescription('Reanuda la canción'))
    .addSubcommand((s) => s.setName('queue').setDescription('Muestra lo que suena y la cola'))
    .addSubcommand((s) => s.setName('stop').setDescription('Para la música y sale del canal de voz'));
}

const comandos = [
  new SlashCommandBuilder().setName('play').setDescription('El bot envía su mensaje'),
  comandoMusica('musica', 'Reproduce música de YouTube en tu canal de voz',
    'Reproduce un enlace de YouTube', 'enlace', 'Enlace del vídeo de YouTube', 500),
  comandoMusica('soundcloud', 'Reproduce música de SoundCloud en tu canal de voz',
    'Reproduce una canción de SoundCloud (escribe el nombre o pega un enlace)', 'cancion',
    'Nombre de la canción (o enlace de SoundCloud)', 200),
].map((c) => c.toJSON());

const efimero = (contenido) => ({ content: contenido, flags: MessageFlags.Ephemeral });

// ------------------------------------------------------------------ comandos

// Un solo reproductor por servidor: /musica y /soundcloud comparten la misma cola.
async function musicaPlay(i, fuente) {
  const soundcloud = fuente === 'soundcloud';
  const entrada = i.options.getString(soundcloud ? 'cancion' : 'enlace', true);
  if (soundcloud) {
    if (!entrada.trim()) return i.reply(efimero('Escribe el nombre de una canción o pega un enlace de SoundCloud.'));
  } else if (!esEnlaceYoutube(entrada)) {
    return i.reply(efimero('Pon un enlace de YouTube válido (empieza por https://).'));
  }
  const canalVoz = i.member?.voice?.channel;
  if (!canalVoz) return i.reply(efimero('Primero entra a un canal de voz.'));

  // Cargar la canción puede tardar, así que se avisa a Discord de que la respuesta llegará en un momento
  await i.deferReply();

  if (!i.guild.members.me?.permissionsIn(canalVoz).has([P.ViewChannel, P.Connect, P.Speak])) {
    return i.editReply('No tengo permiso para entrar a ese canal de voz (Conectar y Hablar).');
  }
  const gestor = obtenerGestor(i.guild.id);
  try {
    await conectar(i.guild, canalVoz.id, gestor);
  } catch (e) {
    return i.editReply(e.message);
  }
  const resultado = soundcloud ? await cargarSoundCloud(entrada, gestor) : await cargar(entrada, gestor);
  return i.editReply(resultado.mensaje);
}

async function manejarMusica(i, fuente) {
  if (!i.guild) return i.reply(efimero('Este comando solo funciona en un servidor.'));
  const gestor = gestores.get(i.guild.id);
  switch (i.options.getSubcommand()) {
    case 'play':
      return musicaPlay(i, fuente);
    case 'skip':
      if (!gestor?.saltar()) return i.reply(efimero('No hay nada sonando.'));
      return i.reply('Canción saltada.');
    case 'pause':
      if (!gestor?.actual) return i.reply(efimero('No hay nada sonando.'));
      gestor.pausar(true);
      return i.reply('Pausado.');
    case 'resume':
      if (!gestor?.actual) return i.reply(efimero('No hay nada sonando.'));
      gestor.pausar(false);
      return i.reply('Reanudado.');
    case 'queue':
      return i.reply(describirCola(gestor));
    case 'stop':
      gestor?.parar();
      desconectar(i.guild.id);
      return i.reply('Música parada. Salgo del canal de voz.');
    default:
      return undefined;
  }
}

const CANAL_PERMITIDO = "1572005336724799589";

client.on(Events.InteractionCreate, async (i) => {

    // Ignorar cualquier interacción fuera del canal autorizado
    if (i.channelId !== CANAL_PERMITIDO) return;

    if (!i.isChatInputCommand()) return;

    try {
        if (i.commandName === 'play') {
            console.log(`Comando /play recibido de ${i.user.username}`);
            await i.reply(MENSAJE);

        } else if (i.commandName === 'musica') {
            await manejarMusica(i, 'youtube');

        } else if (i.commandName === 'soundcloud') {
            await manejarMusica(i, 'soundcloud');

        } else {
            await manejarComandoIA(i); // /ia y /reset
        }

    } catch (e) {
        console.error('Error en un comando:', e);
        const aviso = 'Ha ocurrido un error.';

        if (i.deferred || i.replied) i.editReply(aviso).catch(() => {});
        else i.reply(efimero(aviso)).catch(() => {});
    }
});


// --------------------------------------------------- mensajes (moderación e IA)

client.on(Events.MessageCreate, async (msg) => {
  if (msg.author.bot || !msg.guild) return;
  try {
    await moderar(msg);
    await responderMencion(msg, client.user.id);
  } catch (e) {
    console.error('Error procesando un mensaje:', e);
  }
});

// --------------------------------------------------------------------- panel

/** Arranca el panel web de control. Variables: PANEL_TOKEN, PANEL_HOST (127.0.0.1) y PANEL_PORT (8080). */
async function iniciarPanel() {
  let tokenPanel = process.env.PANEL_TOKEN ?? '';
  let temporal = false;
  if (tokenPanel.length < 12) {
    if (tokenPanel.trim()) console.error('PANEL_TOKEN es demasiado corto (mínimo 12 caracteres). Uso uno temporal.');
    tokenPanel = randomBytes(24).toString('base64url');
    temporal = true;
  }
  const host = process.env.PANEL_HOST?.trim() || '127.0.0.1';
  let puerto = 8080;
  if (process.env.PANEL_PORT?.trim()) {
    puerto = Number.parseInt(process.env.PANEL_PORT, 10);
    if (!Number.isInteger(puerto) || puerto < 1 || puerto > 65535) {
      console.error('PANEL_PORT no es un puerto válido. Uso el 8080.');
      puerto = 8080;
    }
  }

  try {
    const panel = crearPanel({
      host,
      puerto,
      token: tokenPanel,
      api: crearControl(client),
      rutaPagina: fileURLToPath(new URL('../public/panel.html', import.meta.url)),
    });
    await panel.iniciar();
    process.once('exit', () => panel.parar());
    console.log(`Panel web: http://${host}:${puerto}/`);
    if (temporal) console.log(`Token temporal del panel (define PANEL_TOKEN para fijarlo): ${tokenPanel}`);
  } catch (e) {
    console.error('No se pudo iniciar el panel web:', e.message);
  }
}

// -------------------------------------------------------------------- arranque

async function registrarComandos() {
  const todos = [...comandos, ...comandosIA];
  const servidor = client.guilds.cache.get(SERVIDOR_ID);
  if (!servidor) {
    console.error('El bot no está en el servidor indicado. Registro los comandos de forma global.');
    await client.application.commands.set(todos);
    return;
  }
  // En el servidor los comandos aparecen al instante
  await servidor.commands.set(todos);
  // El bot de IA antiguo los registraba como globales: se borran para que no salgan duplicados (/ia, /reset...)
  const globales = await client.application.commands.fetch();
  if (globales.size > 0) {
    await client.application.commands.set([]);
    console.log(`Borrados ${globales.size} comando(s) globales antiguos para evitar duplicados.`);
  }
}

client.once(Events.ClientReady, async (c) => {
  try {
    await registrarComandos();
  } catch (e) {
    console.error('No he podido registrar los comandos:', e.message);
  }

  // Mensaje inicial en el canal
  if (MENSAJE_INICIO) {
    try {
      const canal = await client.channels.fetch(CANAL_ID);
      if (canal?.isSendable()) await canal.send(MENSAJE);
      else console.error('No encuentro el canal. Revisa el ID y los permisos del bot.');
    } catch {
      console.error('No encuentro el canal. Revisa el ID y los permisos del bot.');
    }
  }

  console.log(`Conectado como ${c.user.username} | música: sí | IA: ${IA_ACTIVA ? `sí (${GEMINI_MODEL})` : 'no'} | leer mensajes del canal: ${LEER_MENSAJES}`);

  // Descarga yt-dlp ahora (si falta) para que la primera canción no tarde
  prepararYtDlp().catch((e) => console.error('yt-dlp:', e.message));
  await iniciarPanel();
});

client.on(Events.Error, (e) => console.error('Error de Discord:', e));
process.on('unhandledRejection', (e) => console.error('Promesa sin capturar:', e));

const apagar = () => {
  client.destroy().finally(() => process.exit(0));
};
process.on('SIGINT', apagar);
process.on('SIGTERM', apagar);

client.login(token).catch((e) => {
  console.error('No he podido iniciar sesión en Discord:', e.message);
  process.exit(1);
});
