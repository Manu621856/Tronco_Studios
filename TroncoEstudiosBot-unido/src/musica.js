import {
  AudioPlayerStatus, NoSubscriberBehavior, StreamType, createAudioPlayer, createAudioResource,
} from '@discordjs/voice';
import { PREFIJO_OK } from './config.js';
import { abrirAudioFfmpeg, comprobarFfmpeg, resolverSoundCloud } from './soundcloud.js';
import { abrirAudio, esEnlaceYoutube, resolver } from './youtube.js';

const REFRESCAR_TRAS_MS = 30 * 60 * 1000;
// Con volumen distinto de 100 hay que decodificar y recodificar el audio (gasta CPU).
const VOLUMEN_EN_VIVO = process.env.VOLUMEN_EN_VIVO === 'true';

/** Cola y reproductor de un servidor. */
export class GestorMusica {
  constructor(guildId) {
    this.guildId = guildId;
    this.cola = [];
    this.actual = null;
    this.recurso = null;
    this.volumen = 100;
    this.generacion = 0;
    this.abortar = null;
    this.player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Pause } });
    this.player.on(AudioPlayerStatus.Idle, () => this.#alTerminar());
    this.player.on('error', (e) => console.error(`Error de audio (${guildId}): ${e.message}`));
  }

  /** Si no suena nada la reproduce ya; si no, la mete en la cola. Devuelve true si empieza ya. */
  encolar(pista) {
    if (this.actual) {
      this.cola.push(pista);
      return false;
    }
    this.#iniciar(pista);
    return true;
  }

  async #iniciar(pista) {
    const gen = ++this.generacion;
    this.actual = pista;
    this.recurso = null;
    try {
      const soundcloud = pista.fuente === 'soundcloud';
      if (Date.now() - pista.resueltoEn > REFRESCAR_TRAS_MS) {
        Object.assign(pista, soundcloud ? await resolverSoundCloud(pista.enlace) : await resolver(pista.enlace));
      }
      // YouTube llega ya en Opus/WebM; SoundCloud llega en MP3 y ffmpeg lo pasa a Opus.
      const audio = soundcloud ? await abrirAudioFfmpeg(pista) : await abrirAudio(pista);
      if (gen !== this.generacion) {
        audio.abortar();
        return;
      }
      const inline = VOLUMEN_EN_VIVO || this.volumen !== 100;
      const recurso = createAudioResource(audio.stream, { inputType: audio.tipo ?? StreamType.WebmOpus, inlineVolume: inline });
      if (inline) recurso.volume.setVolume(this.volumen / 100);
      this.recurso = recurso;
      this.abortar = audio.abortar;
      this.player.play(recurso);
    } catch (e) {
      console.error(`No he podido reproducir "${pista.titulo}": ${e.message}`);
      if (gen === this.generacion) this.#avanzar();
    }
  }

  #alTerminar() {
    this.abortar?.();
    this.abortar = null;
    this.#avanzar();
  }

  #avanzar() {
    this.recurso = null;
    const siguiente = this.cola.shift();
    if (siguiente) {
      this.#iniciar(siguiente);
    } else {
      this.actual = null;
      this.generacion++;
    }
  }

  /** Pasa a la siguiente canción (o para si la cola está vacía). */
  saltar() {
    if (!this.actual) return false;
    if (this.player.state.status === AudioPlayerStatus.Idle) {
      // La canción aún se estaba cargando
      this.generacion++;
      this.abortar?.();
      this.abortar = null;
      this.#avanzar();
    } else {
      this.player.stop(true);
    }
    return true;
  }

  /** Para la canción actual y vacía la cola. */
  parar() {
    this.cola.length = 0;
    this.generacion++;
    if (this.player.state.status === AudioPlayerStatus.Idle) {
      this.abortar?.();
      this.abortar = null;
      this.actual = null;
      this.recurso = null;
    } else {
      this.player.stop(true);
    }
  }

  pausar(pausado) {
    if (pausado) this.player.pause(true);
    else this.player.unpause();
  }

  estaPausado() {
    const e = this.player.state.status;
    return e === AudioPlayerStatus.Paused || e === AudioPlayerStatus.AutoPaused;
  }

  posicion() {
    return this.recurso?.playbackDuration ?? 0;
  }

  /** Devuelve true si el volumen se ha aplicado ya a la canción que suena. */
  setVolumen(volumen) {
    this.volumen = volumen;
    if (this.recurso?.volume) {
      this.recurso.volume.setVolume(volumen / 100);
      return true;
    }
    return !this.recurso;
  }

  /** Quita de la cola la canción en esa posición (0 = la próxima). Devuelve su título o null. */
  quitar(indice) {
    if (!Number.isInteger(indice) || indice < 0 || indice >= this.cola.length) return null;
    const [pista] = this.cola.splice(indice, 1);
    return pista.titulo;
  }

  limpiarCola() {
    const n = this.cola.length;
    this.cola.length = 0;
    return n;
  }
}

export const gestores = new Map();

/** Crea (una sola vez por servidor) el gestor de música. */
export function obtenerGestor(guildId) {
  let g = gestores.get(guildId);
  if (!g) {
    g = new GestorMusica(guildId);
    gestores.set(guildId, g);
  }
  return g;
}

/** Carga un enlace de YouTube y lo encola. Lo usan /musica play y el panel web. */
export async function cargar(enlace, gestor) {
  if (!esEnlaceYoutube(enlace)) {
    return { ok: false, mensaje: 'Pon un enlace de YouTube válido (https://youtube.com/... o https://youtu.be/...).' };
  }
  try {
    const info = await resolver(enlace);
    gestor.encolar({ ...info, enlace });
    return { ok: true, mensaje: PREFIJO_OK + info.titulo };
  } catch (e) {
    return { ok: false, mensaje: `No he podido cargar la canción: ${e.message}` };
  }
}

/** Busca en SoundCloud (por nombre o por enlace) y encola la canción. Lo usan /soundcloud play y el panel web. */
export async function cargarSoundCloud(entrada, gestor) {
  try {
    await comprobarFfmpeg(); // si falta ffmpeg se avisa antes de decir "Añadida"
    const info = await resolverSoundCloud(entrada);
    gestor.encolar(info);
    return { ok: true, mensaje: `${PREFIJO_OK}${info.titulo}${info.autor ? ` (${info.autor})` : ''}` };
  } catch (e) {
    return { ok: false, mensaje: `No he podido cargar la canción: ${e.message}` };
  }
}

/** Texto con lo que suena y lo que viene después (para /musica queue y /soundcloud queue). */
export function describirCola(gestor) {
  if (!gestor?.actual) return 'No hay nada en la cola.';
  const recorta = (t) => (t.length > 80 ? `${t.slice(0, 77)}...` : t);
  let texto = `Sonando: ${recorta(gestor.actual.titulo)}${gestor.estaPausado() ? ' (en pausa)' : ''}`;
  if (gestor.cola.length === 0) return `${texto}\nNo hay más canciones en la cola.`;
  texto += '\nSiguientes:';
  gestor.cola.slice(0, 10).forEach((t, i) => { texto += `\n${i + 1}. ${recorta(t.titulo)}`; });
  if (gestor.cola.length > 10) texto += `\n... y ${gestor.cola.length - 10} más`;
  return texto;
}
