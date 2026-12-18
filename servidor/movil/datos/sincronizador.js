// Empuja al servidor los conteos que todavía no subieron. Contraparte de
// Sincronizador.kt, sin las altas rápidas.
//
// Nunca borra ni edita un conteo local: solo cambia su estado. Si algo sale mal,
// lo pendiente sigue pendiente y se reintenta más tarde: perder un conteo es peor
// que mandarlo dos veces, y el uuid hace que mandarlo dos veces sea inofensivo.

import { aEnviar, aplicar, anulacionesSinDestino } from "../nucleo/plan-de-sincronizacion.js";

export function crearSincronizador({ almacen, crearCliente }) {
  // Dos sincronizaciones a la vez mandarían el mismo lote dos veces. Es inofensivo
  // por el uuid, pero gasta red; con una sola en vuelo alcanza.
  let enCurso = null;

  async function sincronizarUnaVez() {
    const vinculacion = await almacen.vinculacion();
    if (!vinculacion) return { enviados: 0, rechazados: 0, huboError: false };

    const locales = await almacen.conteos();

    // Las anulaciones de conteos que el servidor nunca aceptó se cierran acá:
    // mandarlas deja la cola girando para siempre.
    for (const cerrada of anulacionesSinDestino(locales)) {
      await almacen.marcarConteo(cerrada.evento.uuid, "rechazado", cerrada.motivoRechazo);
    }

    const pendientes = aEnviar(await almacen.conteos());
    if (pendientes.length === 0) return { enviados: 0, rechazados: 0, huboError: false };

    const cliente = crearCliente(vinculacion.url, vinculacion.token);
    try {
      const respuesta = await cliente.enviarConteos(pendientes);
      const resueltos = aplicar(pendientes, respuesta);
      for (const r of resueltos) {
        await almacen.marcarConteo(r.evento.uuid, r.estadoSync, r.motivoRechazo);
      }
      return {
        enviados: resueltos.filter((r) => r.estadoSync === "enviado").length,
        rechazados: resueltos.filter((r) => r.estadoSync === "rechazado").length,
        huboError: false,
      };
    } catch (error) {
      // Lo pendiente sigue pendiente: no se toca nada. El mensaje es de pantalla.
      return { enviados: 0, rechazados: 0, huboError: true, detalle: error.message };
    }
  }

  return {
    sincronizar() {
      if (!enCurso) enCurso = sincronizarUnaVez().finally(() => { enCurso = null; });
      return enCurso;
    },
  };
}
