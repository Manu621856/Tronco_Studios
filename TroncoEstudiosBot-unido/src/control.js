import { getVoiceConnection } from '@discordjs/voice';
import { ChannelType, PermissionFlagsBits as P } from 'discord.js';
import { VOLUMEN_MAX } from './config.js';
import { cargar, cargarSoundCloud, gestores, obtenerGestor } from './musica.js';
import { esEnlaceSoundCloud } from './soundcloud.js';
import { conectar, desconectar } from './voz.js';

const LARGO_MAX_MENSAJE = 2000;
const ESPERA_CARGA_MS = 25_000;
const idValido = (s) => typeof s === 'string' && /^\d{1,20}$/.test(s);
const fallo = (mensaje) => ({ ok: false, mensaje });
const exito = (mensaje) => ({ ok: true, mensaje });

/** Traduce las peticiones del panel web a acciones reales del bot en Discord. */
export function crearControl(client) {
  // ---------------------------------------------------------------- estado

  function canales(guild, tipo, permisos) {
    const yo = guild.members.me;
    return [...guild.channels.cache.values()]
      .filter((c) => c.type === tipo && (!yo || yo.permissionsIn(c).has(permisos)))
      .sort((a, b) => a.rawPosition - b.rawPosition)
      .map((c) => ({ id: c.id, nombre: c.name }));
  }

  function musica(guild) {
    const m = gestores.get(guild.id);
    if (!m) return { sonando: false, pausado: false, volumen: 100, actual: null, cola: [] };
    const a = m.actual;
    return {
      sonando: a !== null,
      pausado: m.estaPausado(),
      volumen: m.volumen,
      actual: a && {
        titulo: a.titulo, autor: a.autor, directo: a.directo, posicion: m.posicion(), duracion: a.duracion,
      },
      cola: m.cola.map((t) => ({ titulo: t.titulo, autor: t.autor, directo: t.directo, duracion: t.duracion })),
    };
  }

  function estado() {
    return {
      bot: {
        nombre: client.user?.username ?? '',
        estado: client.isReady() ? 'CONNECTED' : 'DISCONNECTED',
        ping: client.ws.ping,
      },
      servidores: [...client.guilds.cache.values()].map((g) => {
        const conexion = getVoiceConnection(g.id);
        const canalVoz = conexion ? g.channels.cache.get(conexion.joinConfig.channelId) : null;
        return {
          id: g.id,
          nombre: g.name,
          vozConectado: canalVoz?.name ?? null,
          canalesTexto: canales(g, ChannelType.GuildText, [P.ViewChannel, P.SendMessages]),
          canalesVoz: canales(g, ChannelType.GuildVoice, [P.ViewChannel, P.Connect]),
          musica: musica(g),
        };
      }),
    };
  }

  // -------------------------------------------------------------- acciones

  function servidor(p) {
    if (!idValido(p.guild)) throw new Error('Servidor no válido.');
    const g = client.guilds.cache.get(p.guild);
    if (!g) throw new Error('El bot no está en ese servidor.');
    return g;
  }

  async function reproducir(g, p) {
    const enlace = p.enlace;
    if (!enlace || !enlace.startsWith('http') || enlace.length > 500) {
      return fallo('Pon un enlace de YouTube válido (empieza por https://).');
    }
    if (!idValido(p.canalVoz)) return fallo('Elige un canal de voz.');
    const canal = g.channels.cache.get(p.canalVoz);
    if (!canal || canal.type !== ChannelType.GuildVoice) return fallo('Ese canal de voz no existe.');
    if (!g.members.me?.permissionsIn(canal).has([P.ViewChannel, P.Connect, P.Speak])) {
      return fallo('No tengo permiso para entrar a ese canal de voz (Conectar y Hablar).');
    }

    const gestor = obtenerGestor(g.id);
    try {
      await conectar(g, canal.id, gestor);
    } catch (e) {
      return fallo(e.message);
    }

    let temporizador;
    const limite = new Promise((resolve) => {
      temporizador = setTimeout(
        () => resolve(fallo('YouTube tarda demasiado en responder. Inténtalo de nuevo.')),
        ESPERA_CARGA_MS,
      );
    });
    try {
      const carga = esEnlaceSoundCloud(enlace) ? cargarSoundCloud(enlace, gestor) : cargar(enlace, gestor);
      return await Promise.race([carga, limite]);
    } finally {
      clearTimeout(temporizador);
    }
  }

  function saltar(g) {
    const m = gestores.get(g.id);
    if (!m || !m.actual) return fallo('No hay nada sonando.');
    m.saltar();
    return exito('Canción saltada.');
  }

  function pausa(g, p) {
    const m = gestores.get(g.id);
    if (!m || !m.actual) return fallo('No hay nada sonando.');
    const pausar = p.valor === 'true';
    m.pausar(pausar);
    return exito(pausar ? 'Pausado.' : 'Reanudado.');
  }

  function volumen(g, p) {
    const v = Number.parseInt(p.valor ?? '', 10);
    if (!/^\d+$/.test(p.valor ?? '')) return fallo('Volumen no válido.');
    if (v < 0 || v > VOLUMEN_MAX) return fallo(`El volumen va de 0 a ${VOLUMEN_MAX}.`);
    const aplicado = obtenerGestor(g.id).setVolumen(v);
    return exito(aplicado
      ? `Volumen: ${v} %`
      : `Volumen: ${v} % (se aplicará desde la próxima canción).`);
  }

  function quitar(g, p) {
    const m = gestores.get(g.id);
    if (!/^\d+$/.test(p.indice ?? '')) return fallo('Posición no válida.');
    const titulo = m ? m.quitar(Number.parseInt(p.indice, 10)) : null;
    return titulo === null ? fallo('Esa canción ya no está en la cola.') : exito(`Quitada: ${titulo}`);
  }

  function limpiar(g) {
    const n = gestores.get(g.id)?.limpiarCola() ?? 0;
    return exito(n === 1 ? 'Cola vaciada (1 canción).' : `Cola vaciada (${n} canciones).`);
  }

  function parar(g) {
    gestores.get(g.id)?.parar();
    desconectar(g.id);
    return exito('Música parada. Salgo del canal de voz.');
  }

  async function mensaje(g, p) {
    const texto = p.texto;
    if (!texto || !texto.trim()) return fallo('Escribe un mensaje.');
    if (texto.length > LARGO_MAX_MENSAJE) {
      return fallo(`Discord admite como máximo ${LARGO_MAX_MENSAJE} caracteres.`);
    }
    if (!idValido(p.canalTexto)) return fallo('Elige un canal de texto.');
    const canal = g.channels.cache.get(p.canalTexto);
    if (!canal || canal.type !== ChannelType.GuildText) return fallo('Ese canal de texto no existe.');
    if (!g.members.me?.permissionsIn(canal).has([P.ViewChannel, P.SendMessages])) {
      return fallo(`No tengo permiso para escribir en #${canal.name}.`);
    }
    await canal.send(texto);
    return exito(`Mensaje enviado a #${canal.name}.`);
  }

  async function ejecutar(accion, p) {
    try {
      const g = servidor(p);
      switch (accion) {
        case 'reproducir': return await reproducir(g, p);
        case 'saltar': return saltar(g);
        case 'pausa': return pausa(g, p);
        case 'volumen': return volumen(g, p);
        case 'quitar': return quitar(g, p);
        case 'limpiar': return limpiar(g);
        case 'parar': return parar(g);
        case 'mensaje': return await mensaje(g, p);
        default: return fallo(`Acción desconocida: ${accion}`);
      }
    } catch (e) {
      console.error(`Error ejecutando '${accion}' desde el panel:`, e);
      return fallo(`Error inesperado: ${e.message}`);
    }
  }

  return { estado, ejecutar };
}
