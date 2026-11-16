import { createHash, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';

const MAX_CUERPO = 8 * 1024;
const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; "
  + "connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

/**
 * Servidor web del panel de control. Sirve la página (panel.html) y una API JSON:
 *   GET  /api/estado -> estado del bot
 *   POST /api/accion -> {"accion":"saltar","guild":"123",...}
 * Toda la API exige el token en la cabecera X-Panel-Token.
 */
export function crearPanel({ host, puerto, token, api, rutaPagina }) {
  const pagina = readFileSync(rutaPagina);
  const huella = (texto) => createHash('sha256').update(texto).digest();
  const huellaToken = huella(token);

  // Comparación en tiempo constante para no filtrar el token por diferencias de tiempo.
  const autorizado = (req) => {
    const recibido = req.headers['x-panel-token'];
    return typeof recibido === 'string' && timingSafeEqual(huella(recibido), huellaToken);
  };

  // Si el navegador manda Origin, debe coincidir con el Host al que se ha pedido (evita peticiones desde otras webs).
  const origenPermitido = (req) => {
    const origen = req.headers.origin;
    if (origen === undefined) return true;
    const sep = origen.indexOf('://');
    const hostPedido = req.headers.host;
    return Boolean(hostPedido) && sep >= 0 && origen.slice(sep + 3).toLowerCase() === hostPedido.toLowerCase();
  };

  const enviar = (res, codigo, tipo, datos) => {
    res.writeHead(codigo, {
      'Content-Type': tipo,
      'Content-Length': datos.length,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': CSP,
    });
    res.end(datos);
  };
  const enviarJson = (res, codigo, objeto) =>
    enviar(res, codigo, 'application/json; charset=utf-8', Buffer.from(JSON.stringify(objeto), 'utf8'));
  const noPermitido = (res, permitido) => {
    res.setHeader('Allow', permitido);
    enviarJson(res, 405, { ok: false, mensaje: 'Método no permitido' });
  };

  const leerCuerpo = (req) => new Promise((resolve, reject) => {
    const partes = [];
    let total = 0;
    let excedido = false;
    req.on('data', (trozo) => {
      total += trozo.length;
      if (total > MAX_CUERPO) excedido = true;
      else partes.push(trozo);
    });
    req.on('end', () => resolve(excedido ? null : Buffer.concat(partes)));
    req.on('error', reject);
  });

  // El cuerpo debe ser un objeto plano; todos los valores se pasan a texto (igual que hacía la versión Java).
  const aplanar = (valor) => {
    if (valor === null || typeof valor !== 'object' || Array.isArray(valor)) throw new Error('no es un objeto');
    const datos = Object.create(null);
    for (const [clave, v] of Object.entries(valor)) {
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') datos[clave] = String(v);
      else throw new Error('valor no válido');
    }
    return datos;
  };

  async function atender(req, res) {
    try {
      const ruta = new URL(req.url, 'http://localhost').pathname;
      const metodo = req.method;

      if (ruta === '/' || ruta === '/index.html') {
        if (metodo !== 'GET') return noPermitido(res, 'GET');
        return enviar(res, 200, 'text/html; charset=utf-8', pagina);
      }
      if (ruta !== '/api/estado' && ruta !== '/api/accion') {
        return enviarJson(res, 404, { ok: false, mensaje: 'No encontrado' });
      }
      if (!autorizado(req)) {
        await new Promise((r) => setTimeout(r, 400));
        return enviarJson(res, 401, { ok: false, mensaje: 'Token incorrecto' });
      }

      if (ruta === '/api/estado') {
        if (metodo !== 'GET') return noPermitido(res, 'GET');
        return enviarJson(res, 200, api.estado());
      }

      // /api/accion
      if (metodo !== 'POST') return noPermitido(res, 'POST');
      if (!origenPermitido(req)) return enviarJson(res, 403, { ok: false, mensaje: 'Origen no permitido' });

      const cuerpo = await leerCuerpo(req);
      if (cuerpo === null) return enviarJson(res, 413, { ok: false, mensaje: 'Petición demasiado grande' });

      let datos;
      try {
        datos = aplanar(JSON.parse(cuerpo.toString('utf8')));
      } catch {
        return enviarJson(res, 400, { ok: false, mensaje: 'JSON no válido' });
      }
      const accion = datos.accion;
      delete datos.accion;
      if (!accion || !accion.trim()) return enviarJson(res, 400, { ok: false, mensaje: 'Falta la acción' });

      const r = await api.ejecutar(accion, datos);
      return enviarJson(res, 200, { ok: r.ok, mensaje: r.mensaje });
    } catch (e) {
      console.error('Error en el panel web:', e);
      if (!res.headersSent) enviarJson(res, 500, { ok: false, mensaje: 'Error interno' });
      else res.end();
    }
  }

  const servidor = createServer(atender);
  servidor.requestTimeout = 15_000;
  servidor.headersTimeout = 10_000;

  return {
    iniciar() {
      return new Promise((resolve, reject) => {
        servidor.once('error', reject);
        servidor.listen(puerto, host, () => {
          servidor.off('error', reject);
          servidor.on('error', (e) => console.error('Error en el panel web:', e.message));
          resolve();
        });
      });
    },
    parar() {
      servidor.close();
      servidor.closeAllConnections?.();
    },
  };
}
