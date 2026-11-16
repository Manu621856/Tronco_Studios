import { ChannelType, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { LEER_MENSAJES, esTrue } from './config.js';

// --- Configuración (archivo .env o variables de entorno) ---
const GEMINI_API_KEY = process.env.GEMINI_API_KEY?.trim();
/** Sin GEMINI_API_KEY el bot sigue funcionando (música y panel), pero sin IA. */
export const IA_ACTIVA = Boolean(GEMINI_API_KEY);

const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/openai'; // API compatible con OpenAI
export const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash';
const SYSTEM_PROMPT =
  process.env.SYSTEM_PROMPT || 'Eres un asistente útil. Responde en español, de forma breve y clara.';

// Tokens máximos de la respuesta (en Gemini incluye los tokens de razonamiento).
const MAX_TOKENS = Number(process.env.MAX_TOKENS) || 4096;
// false = razonamiento mínimo (más rápido); true = deja pensar al modelo a fondo
const PENSAR = esTrue(process.env.PENSAR, 'false');

const MAX_HISTORY = 10; // mensajes de la conversación con el bot, por canal
const HISTORIAL_CANAL = 15; // últimos mensajes del canal que se pasan a la IA

const FECHA = new Intl.DateTimeFormat('es-ES', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

export const comandosIA = IA_ACTIVA
  ? [
    new SlashCommandBuilder()
      .setName('ia')
      .setDescription('Pregunta a la IA (Google Gemini)')
      .addStringOption((o) =>
        o.setName('pregunta').setDescription('Lo que quieres preguntar').setRequired(true)),
    new SlashCommandBuilder()
      .setName('reset')
      .setDescription('Borra la memoria de la conversación en este canal'),
  ].map((c) => c.toJSON())
  : [];

// Las peticiones a Gemini van de una en una, para que el historial no se mezcle.
let cola = Promise.resolve();
function enCola(tarea) {
  const resultado = cola.then(tarea);
  cola = resultado.catch(() => {});
  return resultado;
}

const historial = new Map(); // id del canal -> [{ role, content }]

// --- Comandos slash: /ia y /reset. Devuelve true si el comando era de la IA. ---
export async function manejarComandoIA(interaction) {
  if (!IA_ACTIVA) return false;

  if (interaction.commandName === 'ia') {
    const pregunta = interaction.options.getString('pregunta', true);
    await interaction.deferReply(); // la IA puede tardar más de los 3 s que Discord da para contestar
    const quien = interaction.member?.displayName ?? interaction.user.username;
    try {
      const partes = await enCola(async () => {
        const ctx = await contexto(interaction.guild, interaction.channel, quien, null);
        return chunks(await preguntar(interaction.channelId, pregunta, ctx));
      });
      await interaction.editReply(partes[0]);
      for (const parte of partes.slice(1)) await interaction.followUp(parte);
    } catch (e) {
      await interaction.editReply(errorTexto(e));
    }
    return true;
  }

  if (interaction.commandName === 'reset') {
    historial.delete(interaction.channelId);
    await interaction.reply({ content: 'Memoria borrada.', flags: MessageFlags.Ephemeral });
    return true;
  }

  return false;
}

// --- Mensajes: la IA responde cuando mencionan al bot ---
export async function responderMencion(msg, botId) {
  if (!IA_ACTIVA || !msg.mentions.users.has(botId)) return;
  const contenido = msg.content.replace(new RegExp(`<@!?${botId}>`, 'g'), '').trim();
  if (!contenido) return;

  await msg.channel.sendTyping().catch(() => {});
  const quien = msg.member?.displayName ?? msg.author.username;
  try {
    const partes = await enCola(async () => {
      const ctx = await contexto(msg.guild, msg.channel, quien, msg.id);
      return chunks(await preguntar(msg.channelId, contenido, ctx));
    });
    await msg.reply(partes[0]);
    for (const parte of partes.slice(1)) await msg.channel.send(parte);
  } catch (e) {
    await msg.reply(errorTexto(e)).catch(() => {});
  }
}

// --- Información de Discord que se le pasa a la IA ---
async function contexto(guild, canal, quien, excluirId) {
  let sb = 'Contexto actual (úsalo solo si es relevante para la pregunta):\n';
  sb += `- Fecha y hora: ${FECHA.format(new Date())}\n`;

  if (guild) {
    sb += `- Servidor de Discord: ${guild.name} (${guild.memberCount} miembros)\n`;
    const canales = guild.channels.cache
      .filter((c) => c.type === ChannelType.GuildText)
      .first(20)
      .map((c) => c.name);
    if (canales.length) sb += `- Canales de texto: ${canales.join(', ')}\n`;
  }

  if (canal) {
    sb += `- Canal actual: #${canal.name}`;
    if (canal.topic?.trim()) sb += ` (tema: ${canal.topic})`;
    sb += '\n';
  }
  sb += `- Usuario que te habla: ${quien}\n`;

  if (LEER_MENSAJES && canal?.messages) {
    try {
      const recientes = [...(await canal.messages.fetch({ limit: HISTORIAL_CANAL })).values()]
        .sort((a, b) => a.createdTimestamp - b.createdTimestamp); // del más antiguo al más nuevo
      let msgs = '';
      for (const m of recientes) {
        if (m.id === excluirId) continue; // ese ya llega como pregunta
        let t = m.cleanContent.trim();
        if (!t) continue;
        if (t.length > 300) t = `${t.slice(0, 300)}...`;
        msgs += `  ${m.author.username}: ${t}\n`;
      }
      if (msgs) sb += `- Últimos mensajes del canal (del más antiguo al más nuevo):\n${msgs}`;
    } catch {
      // si no se pueden leer, seguimos sin ellos
    }
  }
  return sb;
}

// --- Conversación con memoria por canal (usa Gemini) ---
async function preguntar(canalId, texto, ctx) {
  const h = historial.get(canalId) ?? [];
  historial.set(canalId, h);
  h.push({ role: 'user', content: texto });
  recortar(h);
  try {
    const respuesta = await llamarGemini(`${SYSTEM_PROMPT}\n\n${ctx}`, h, 0.7);
    h.push({ role: 'assistant', content: respuesta });
    recortar(h);
    return respuesta;
  } catch (e) {
    h.pop(); // no dejar el mensaje huérfano en el historial
    throw e;
  }
}

// --- Única función que habla con Gemini (API compatible con OpenAI) ---
async function llamarGemini(system, mensajes, temperatura) {
  const body = {
    model: GEMINI_MODEL,
    max_tokens: MAX_TOKENS,
    temperature: temperatura,
    messages: [{ role: 'system', content: system }, ...mensajes],
  };
  if (!PENSAR) body.reasoning_effort = 'low';

  const res = await fetch(`${GEMINI_URL}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${GEMINI_API_KEY}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);

  const choice = (await res.json()).choices?.[0];
  const texto = (choice?.message?.content ?? '').trim();
  if (!texto) {
    throw new Error(
      choice?.finish_reason === 'length'
        ? 'Gemini agotó los tokens antes de contestar. Sube MAX_TOKENS.'
        : 'Gemini devolvió una respuesta vacía.',
    );
  }
  return texto;
}

function recortar(h) {
  while (h.length > MAX_HISTORY) h.shift();
}

// Discord limita los mensajes a 2000 caracteres. Se parte por líneas (nunca a mitad de una)
// y, si el corte cae dentro de un bloque de código, se cierra y se vuelve a abrir en la parte siguiente.
export function chunks(texto, max = 1900) {
  const limite = max - 4; // sitio para cerrar un bloque de código con ```
  const partes = [];
  let lineas = [];
  let base = 0; // líneas de cabecera al inicio de la parte (el ``` que reabre un bloque)
  let largo = 0;
  let abierto = null; // cabecera del bloque de código abierto (por ejemplo ```java), o null

  const cerrarParte = () => {
    let cierre = abierto ? '\n```' : '';
    if (abierto && lineas.length > base + 1 && lineas[lineas.length - 1].trim() === abierto) {
      lineas.pop(); // el bloque acaba de abrirse: que empiece en la parte siguiente
      cierre = '';
    }
    partes.push(lineas.join('\n') + cierre);
    lineas = abierto ? [abierto] : [];
    base = lineas.length;
    largo = abierto ? abierto.length : 0;
  };

  for (const linea of texto.split('\n')) {
    const tamano = limite - 20; // las líneas larguísimas se trocean
    for (let i = 0; i < Math.max(linea.length, 1); i += tamano) {
      const trozo = linea.slice(i, i + tamano);
      if (lineas.length > base && largo + trozo.length + 1 > limite) cerrarParte();
      lineas.push(trozo);
      largo += trozo.length + 1;
    }
    if (linea.trim().startsWith('```')) abierto = abierto ? null : linea.trim();
  }
  if (lineas.length > base || partes.length === 0) partes.push(lineas.join('\n'));
  return partes;
}

function errorTexto(e) {
  const m = String(e?.message ?? e);
  return `Error al hablar con Gemini: \`${m.length > 500 ? `${m.slice(0, 500)}...` : m}\``;
}
