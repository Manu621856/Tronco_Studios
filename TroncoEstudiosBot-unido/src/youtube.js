import { execFile } from 'node:child_process';
import { createWriteStream, existsSync } from 'node:fs';
import { chmod, mkdir, rename, stat, utimes } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { RAIZ } from './config.js';

const DIR_BIN = join(RAIZ, 'bin');
const COOKIES = process.env.YOUTUBE_COOKIES_FILE || join(RAIZ, 'cookies.txt');
const UN_DIA = 24 * 60 * 60 * 1000;
const HOST_YOUTUBE = /^(www\.|m\.|music\.)?(youtube\.com|youtube-nocookie\.com)$|^youtu\.be$/i;

/** Solo se aceptan enlaces de YouTube (el bot no descarga nada de otras webs). */
export function esEnlaceYoutube(texto) {
  try {
    const u = new URL(texto);
    return (u.protocol === 'https:' || u.protocol === 'http:') && HOST_YOUTUBE.test(u.hostname);
  } catch {
    return false;
  }
}

// ------------------------------------------------------------------ yt-dlp

function nombreBinario() {
  const { platform, arch } = process;
  if (platform === 'win32') return 'yt-dlp.exe';
  if (platform === 'darwin') return 'yt-dlp_macos';
  const arm = arch === 'arm64';
  if (existsSync('/etc/alpine-release')) return arm ? 'yt-dlp_musllinux_aarch64' : 'yt-dlp_musllinux';
  return arm ? 'yt-dlp_linux_aarch64' : 'yt-dlp_linux';
}

function ejecutar(bin, args, timeout) {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { timeout, maxBuffer: 16 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
      if (err) {
        err.stderr = stderr;
        reject(err);
      } else {
        resolve(stdout);
      }
    });
  });
}

async function descargar(nombre, ruta) {
  console.log('Descargando yt-dlp (solo la primera vez)...');
  const url = `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${nombre}`;
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok || !res.body) throw new Error(`No he podido descargar yt-dlp (HTTP ${res.status}).`);
  const temporal = `${ruta}.descarga`;
  await pipeline(Readable.fromWeb(res.body), createWriteStream(temporal));
  await chmod(temporal, 0o755);
  await rename(temporal, ruta);
  console.log('yt-dlp listo.');
}

/** YouTube cambia a menudo: si el binario tiene más de un día, se intenta actualizar (sin esperar). */
async function actualizarSiHaceFalta(ruta) {
  try {
    const { mtimeMs } = await stat(ruta);
    if (Date.now() - mtimeMs < UN_DIA) return;
    await ejecutar(ruta, ['-U'], 60_000);
    const ahora = new Date();
    await utimes(ruta, ahora, ahora);
  } catch {
    // Sin permisos o sin red: se sigue con la versión que hay.
  }
}

let preparado = null;

/** Devuelve la ruta de yt-dlp, descargándolo la primera vez. */
export function prepararYtDlp() {
  preparado ??= (async () => {
    if (process.env.YTDLP_PATH) return process.env.YTDLP_PATH;
    const nombre = nombreBinario();
    const ruta = join(DIR_BIN, nombre);
    await mkdir(DIR_BIN, { recursive: true });
    if (existsSync(ruta)) {
      actualizarSiHaceFalta(ruta);
    } else {
      await descargar(nombre, ruta);
    }
    return ruta;
  })().catch((e) => {
    preparado = null;
    throw e;
  });
  return preparado;
}

function resumirError(e) {
  if (e.code === 'ENOENT') return 'No encuentro yt-dlp.';
  if (e.killed) return 'YouTube tarda demasiado en responder.';
  const lineas = String(e.stderr ?? '').split('\n').filter((l) => l.includes('ERROR'));
  const ultima = (lineas.at(-1) ?? e.message ?? 'error desconocido').replace(/^.*ERROR:\s*/, '').trim();
  if (/sign in to confirm|not a bot|cookies/i.test(ultima)) {
    return 'YouTube pide iniciar sesión (bloqueo anti-bots). Hace falta un archivo cookies.txt.';
  }
  return ultima.slice(0, 200);
}

// Solo una consulta a la vez: cada yt-dlp gasta memoria mientras se ejecuta.
let turno = Promise.resolve();

/** Pone una tarea de yt-dlp en la cola (compartida con SoundCloud). */
export function enTurno(tarea) {
  const resultado = turno.then(tarea);
  turno = resultado.catch(() => {});
  return resultado;
}

/** Ejecuta yt-dlp (descargándolo si falta). Devuelve lo que imprime, o lanza un error legible. */
export async function ejecutarYtDlp(args, timeout = 45_000) {
  const bin = await prepararYtDlp();
  try {
    return await ejecutar(bin, args, timeout);
  } catch (e) {
    throw new Error(resumirError(e));
  }
}

/** Pide a YouTube los datos y la dirección del audio. Devuelve la "pista". */
export function resolver(enlace) {
  return enTurno(() => resolverAhora(enlace));
}

async function resolverAhora(enlace) {
  const bin = await prepararYtDlp();
  const args = [
    '-j', '--no-playlist', '--playlist-items', '1', '--no-warnings', '--no-progress',
    '-f', 'bestaudio[acodec=opus]/bestaudio',
    '--js-runtimes', `node:${process.execPath}`,
  ];
  if (existsSync(COOKIES)) args.push('--cookies', COOKIES);
  args.push('--', enlace);

  let salida;
  try {
    salida = await ejecutar(bin, args, 45_000);
  } catch (e) {
    throw new Error(resumirError(e));
  }

  const linea = salida.split('\n').find((l) => l.trim().startsWith('{'));
  if (!linea) throw new Error('YouTube no ha devuelto datos.');
  const j = JSON.parse(linea);

  if (j.is_live) throw new Error('Los directos no están soportados.');
  if (!j.url) throw new Error('No he encontrado un audio reproducible.');
  if (j.ext !== 'webm' || !/opus/i.test(j.acodec ?? '')) {
    throw new Error('Este vídeo no ofrece audio Opus/WebM (haría falta ffmpeg).');
  }

  return {
    titulo: j.title ?? 'Sin título',
    autor: j.uploader ?? j.channel ?? '',
    duracion: j.duration ? Math.round(j.duration * 1000) : 0,
    directo: false,
    url: j.url,
    cabeceras: j.http_headers ?? {},
    resueltoEn: Date.now(),
  };
}

/** Abre la descarga del audio. Devuelve el flujo y una función para cortarla. */
export async function abrirAudio(pista) {
  const cabeceras = { ...pista.cabeceras, Range: 'bytes=0-' };
  delete cabeceras['Accept-Encoding'];

  const control = new AbortController();
  const limite = setTimeout(() => control.abort(), 20_000);
  let res;
  try {
    res = await fetch(pista.url, { headers: cabeceras, signal: control.signal });
  } finally {
    clearTimeout(limite);
  }
  if (!res.ok || !res.body) throw new Error(`YouTube ha respondido con el código ${res.status}.`);

  const stream = Readable.fromWeb(res.body);
  stream.on('error', () => {}); // al cortar la descarga salta un error esperado
  return { stream, abortar: () => control.abort() };
}
