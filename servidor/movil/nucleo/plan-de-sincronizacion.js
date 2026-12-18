// Qué mandar al servidor y qué hacer con la respuesta. Contraparte de
// PlanDeSincronizacion.kt, sin lo de las altas rápidas (no entran en esta versión).
//
// Es lógica pura a propósito: así los casos que solo aparecen con mala señal se
// prueban en milisegundos, sin red ni base de datos.
//
// Un conteo local es {evento, estadoSync, motivoRechazo}, con estadoSync
// «pendiente», «enviado» o «rechazado». «rechazado» existe porque un conteo que
// el servidor nunca va a aceptar no puede reintentarse para siempre ni
// desaparecer sin dejar rastro.

function uuidsRechazados(locales) {
  return new Set(
    locales.filter((l) => l.estadoSync === "rechazado").map((l) => l.evento.uuid),
  );
}

// Los pendientes, en el orden en que se cargaron. Se descarta la anulación de un
// conteo que el servidor nunca aceptó: si no, volvería a la cola para siempre.
export function aEnviar(locales, uuidsRetenidos = new Set()) {
  const nuncaLlegaron = uuidsRechazados(locales);
  return locales
    .filter((l) => l.estadoSync === "pendiente")
    .filter((l) => !nuncaLlegaron.has(l.evento.anulaUuid))
    .filter((l) => !uuidsRetenidos.has(l.evento.uuid))
    .map((l) => l.evento);
}

// Las anulaciones que no tiene sentido mandar, ya marcadas como rechazadas: si
// no, quedan pendientes para siempre y el contador miente.
export function anulacionesSinDestino(locales) {
  const nuncaLlegaron = uuidsRechazados(locales);
  return locales
    .filter((l) => l.estadoSync === "pendiente")
    .filter((l) => nuncaLlegaron.has(l.evento.anulaUuid))
    .map((l) => ({
      ...l,
      estadoSync: "rechazado",
      motivoRechazo: "El conteo que anula nunca entró al servidor",
    }));
}

export function pendientes(locales) {
  return locales.filter((l) => l.estadoSync === "pendiente").length;
}

// El servidor contesta con totales, no con la lista de uuid aceptados: lo único
// seguro es dar por enviado todo lo que no venga rechazado. Reenviar es
// inofensivo gracias al uuid; perder un conteo no lo es.
export function aplicar(enviados, respuesta) {
  const porUuid = new Map((respuesta.rechazados ?? []).map((r) => [r.uuid, r]));
  return enviados.map((evento) => {
    const rechazo = porUuid.get(evento.uuid);
    if (!rechazo) return { evento, estadoSync: "enviado", motivoRechazo: null };
    return {
      evento,
      estadoSync: rechazo.reintentable ? "pendiente" : "rechazado",
      motivoRechazo: rechazo.motivo,
    };
  });
}
