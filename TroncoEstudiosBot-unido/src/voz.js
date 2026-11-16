import { VoiceConnectionStatus, entersState, getVoiceConnection, joinVoiceChannel } from '@discordjs/voice';

const vigiladas = new WeakSet();

function vigilar(conexion, gestor) {
  if (vigiladas.has(conexion)) return;
  vigiladas.add(conexion);

  // Si Discord nos desconecta, se da unos segundos para reconectar; si no, se cierra.
  conexion.on(VoiceConnectionStatus.Disconnected, async () => {
    try {
      await Promise.race([
        entersState(conexion, VoiceConnectionStatus.Signalling, 5_000),
        entersState(conexion, VoiceConnectionStatus.Connecting, 5_000),
      ]);
    } catch {
      if (conexion.state.status !== VoiceConnectionStatus.Destroyed) conexion.destroy();
    }
  });
  conexion.on(VoiceConnectionStatus.Destroyed, () => gestor.parar());
}

/** Entra al canal de voz (o se mueve a él) y conecta el reproductor. */
export async function conectar(guild, canalId, gestor) {
  let conexion = getVoiceConnection(guild.id);
  if (!conexion || conexion.state.status === VoiceConnectionStatus.Destroyed
      || conexion.joinConfig.channelId !== canalId) {
    conexion = joinVoiceChannel({
      channelId: canalId,
      guildId: guild.id,
      adapterCreator: guild.voiceAdapterCreator,
      selfDeaf: true,
    });
  }
  vigilar(conexion, gestor);
  try {
    await entersState(conexion, VoiceConnectionStatus.Ready, 20_000);
  } catch {
    if (conexion.state.status !== VoiceConnectionStatus.Destroyed) conexion.destroy();
    throw new Error('No he podido conectar al canal de voz.');
  }
  conexion.subscribe(gestor.player);
  return conexion;
}

/** Sale del canal de voz, si está en alguno. */
export function desconectar(guildId) {
  getVoiceConnection(guildId)?.destroy();
}
