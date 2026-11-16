import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Carga el archivo .env (si existe). Las variables que ya estén definidas en el sistema tienen prioridad.
const rutaEnv = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(rutaEnv)) {
  try {
    process.loadEnvFile(rutaEnv);
  } catch (e) {
    console.error('No he podido leer el archivo .env:', e.message);
  }
}

export const esTrue = (valor, porDefecto) => String(valor || porDefecto).toLowerCase() === 'true';

export const RAIZ = fileURLToPath(new URL('..', import.meta.url));
export const SERVIDOR_ID = process.env.SERVIDOR_ID || '851581406508613703';
export const CANAL_ID = process.env.CANAL_ID || '851581407612239872';
export const MENSAJE = 'Hola, este mensaje lo envia mi bot';
export const PREFIJO_OK = 'Añadida: ';
export const VOLUMEN_MAX = 150;

// Leer los mensajes del canal requiere "Message Content Intent" activado en el portal.
export const LEER_MENSAJES = esTrue(process.env.LEER_MENSAJES, 'true');
// Muestra en consola cada mensaje recibido (déjalo en false para no registrar mensajes de nadie).
export const DEBUG = esTrue(process.env.DEBUG, 'false');
// Envía MENSAJE al canal CANAL_ID cada vez que arranca el bot.
export const MENSAJE_INICIO = esTrue(process.env.MENSAJE_INICIO, 'true');
