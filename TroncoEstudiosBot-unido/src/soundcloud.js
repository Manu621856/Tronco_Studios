import { execFile, spawn } from 'node:child_process';
import { StreamType } from '@discordjs/voice';
import { enTurno, ejecutarYtDlp } from './youtube.js';

const HOST_SOUNDCLOUD = /^(www\.|m\.)?soundcloud\.com$|^on\.soundcloud\.com$|^soundcloud\.app\.goo\.gl$/i;
const LARGO_MAX_CONSULTA = 200;

/** ¿Es un enlace de SoundCloud? */
export function esEnlaceSoundCloud(texto) {
  try {
    const u = new URL(texto);
    return (u.protocol === 'https:' || u.protocol === 'http:') && HOST_SOUNDCLOUD.test(u.hostname);
  } catch {
    return false;
  }
}

/**
 * Convierte lo que escribe el usuario en lo que entiende yt-dlp:
 *  - un enlace de SoundCloud se usa tal cual;
 *  - cualquier otro texto se busca por nombre en SoundCloud (primer resultado).
 */
export function prepararConsulta(entrada) {
  // eslint-disable-next-line no-control-regex
  const texto = String(entrada ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!texto) throw new Error('Escribe el nombre de una canción o pega un enlace de SoundCloud.');
  if (texto.length > LARGO_MAX_CONSULTA) throw new Error(`El texto es demasiado largo (máximo ${LARGO_MAX_CONSULTA} caracteres).`);
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(texto)) {
    if (!esEnlaceSoundCloud(texto)) throw new Error('Solo se aceptan enlaces de SoundCloud (o escribe el nombre de la canción).');
    return texto;
  }
  if (texto.includes('://')) throw new Error('Escribe el nombre de la canción o un enlace de SoundCloud.');
  return `scsearch1:${texto}`;
}

/** Pide a SoundCloud (con yt-dlp) los datos y la dirección del audio. Devuelve la "pista". */
export function resolverSoundCloud(entrada) {
  const consulta = prepararConsulta(entrada);
  return enTurno(async () => {
    const salida = await ejecutarYtDlp([
      '-j', '--no-playlist', '--playlist-items', '1', '--no-warnings', '--no-progress',
      '-f', 'http_mp3_128/bestaudio[protocol^=http]/bestaudio',
      '--', consulta,
    ]);
    const linea = salida.split('\n').find((l) => l.trim().startsWith('{'));
    if (!linea) throw new Error('No he encontrado ninguna canción con ese nombre.');
    const j = JSON.parse(linea);
    if (!j.url) throw new Error('No he encontrado un audio reproducible.');
    return {
      fuente: 'soundcloud',
      enlace: j.webpage_url ?? consulta,
      titulo: j.title ?? 'Sin título',
      autor: j.uploader ?? j.channel ?? '',
      duracion: j.duration ? Math.round(j.duration * 1000) : 0,
      directo: false,
      url: j.url,
      cabeceras: j.http_headers ?? {},
      resueltoEn: Date.now(),
    };
  });
}

// ------------------------------------------------------------------- ffmpeg

function funciona(bin) {
  return new Promise((resolve) => {
    execFile(bin, ['-hide_banner', '-encoders'], { timeout: 15_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout) => resolve(!err && stdout.includes('libopus')));
  });
}

let ffmpegListo = null;

/** Busca un ffmpeg que sepa generar Opus: FFMPEG_PATH, el paquete ffmpeg-static o el del sistema. */
export function comprobarFfmpeg() {
  ffmpegListo ??= (async () => {
    const candidatos = [];
    if (process.env.FFMPEG_PATH) candidatos.push(process.env.FFMPEG_PATH);
    try {
      const estatico = await import('ffmpeg-static');
      if (estatico.default) candidatos.push(estatico.default);
    } catch {
      // el paquete es opcional
    }
    candidatos.push('ffmpeg');
    for (const bin of candidatos) {
      if (await funciona(bin)) return bin;
    }
    throw new Error('Falta ffmpeg (hace falta para SoundCloud). Instala el paquete "ffmpeg-static" con npm install o define FFMPEG_PATH.');
  })().catch((e) => {
    ffmpegListo = null;
    throw e;
  });
  return ffmpegListo;
}

/** Descarga el audio de SoundCloud y lo pasa a Opus con ffmpeg. Devuelve el flujo y una función para cortarlo. */
export async function abrirAudioFfmpeg(pista) {
  const ffmpeg = await comprobarFfmpeg();
  const cabeceras = Object.entries(pista.cabeceras ?? {})
    .filter(([clave]) => clave.toLowerCase() !== 'accept-encoding')
    .map(([clave, valor]) => `${clave}: ${valor}`);

  const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-threads', '1'];
  if (cabeceras.length > 0) args.push('-headers', `${cabeceras.join('\r\n')}\r\n`);
  args.push(
    '-i', pista.url,
    '-vn', '-map', '0:a:0',
    '-c:a', 'libopus', '-b:a', '96k', '-ar', '48000', '-ac', '2',
    '-application', 'audio', '-frame_duration', '20', '-page_duration', '20000',
    '-f', 'ogg', 'pipe:1',
  );

  const proceso = spawn(ffmpeg, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let errores = '';
  proceso.stderr.on('data', (d) => { errores = (errores + d).slice(-500); });
  proceso.stdout.on('error', () => {});
  proceso.on('error', (e) => console.error('ffmpeg:', e.message));
  proceso.on('close', (codigo, senal) => {
    if (codigo && !senal) console.error(`ffmpeg terminó con el código ${codigo}: ${errores.trim()}`);
  });

  return {
    stream: proceso.stdout,
    abortar: () => proceso.kill('SIGKILL'),
    tipo: StreamType.OggOpus,
  };
}
