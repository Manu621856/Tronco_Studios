import { DEBUG, LEER_MENSAJES } from './config.js';

const PALABRAS_PROHIBIDAS = [
  'idiota', 'imbecil', 'estupido', 'ioii', 'mocion de censura', 'podemos', 'sumar', // pon aquí tus palabras en minúsculas
];

// --- Moderación por palabras prohibidas (sin IA) ---
const escapar = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Minúsculas y sin tildes: "Estúpido" y "estupido" cuentan como la misma palabra.
const normalizar = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const PATRONES = PALABRAS_PROHIBIDAS
  .map((p) => normalizar(p).trim())
  .filter(Boolean)
  .map((p) => ({
    palabra: p,
    re: new RegExp(`(?<![a-z0-9])${escapar(p)}(?![a-z0-9])`),
  }));

// Devuelve la primera palabra prohibida que aparece como palabra completa, o null si no hay ninguna.
export function buscarPalabraProhibida(texto) {
  if (!texto?.trim()) return null;
  const limpio = normalizar(texto);
  return PATRONES.find(({ re }) => re.test(limpio))?.palabra ?? null;
}

async function avisarPalabraProhibida(msg, palabra) {
  const citado = msg.cleanContent.slice(0, 500);
  const aviso =
    '⚠️ **Aviso de moderación**\n' +
    `Tu mensaje en **#${msg.channel.name}** contiene una palabra no permitida en este servidor: **${palabra}**\n` +
    `> ${citado}\n\n` +
    'Por favor, mantén el respeto en el servidor.';
  try {
    await msg.author.send(aviso);
    console.log(`Aviso enviado por MD a ${msg.author.username}`);
  } catch {
    await msg
      .reply({
        content: `⚠️ ${msg.author}, intenta mantener el respeto en el chat (no pude enviarte este aviso por privado porque tienes los mensajes directos bloqueados).`,
        allowedMentions: { users: [msg.author.id] },
      })
      .catch(() => {});
  }
}

/** Revisa un mensaje del servidor y avisa al autor si contiene una palabra prohibida. */
export async function moderar(msg) {
  if (DEBUG) console.log(`[DEBUG] Mensaje de ${msg.author.username}: '${msg.content}'`);

  const prohibida = LEER_MENSAJES ? buscarPalabraProhibida(msg.content) : null;
  if (prohibida) {
    if (DEBUG) console.log(`[DEBUG] ¡Palabra prohibida detectada!: ${prohibida}`);
    await avisarPalabraProhibida(msg, prohibida);
  }
}
