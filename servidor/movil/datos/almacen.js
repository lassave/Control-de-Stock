// Lo que la web guarda en el celular: la vinculación, el maestro, la asignación y
// la cola de conteos. Todo pasa por un adaptador —IndexedDB en el celular, memoria
// en las pruebas— para que las reglas se prueben sin navegador.
//
// Nunca borra ni edita un conteo: solo cambia su estado de sincronización.

const DATOS = "datos";
const CONTEOS = "conteos";

export function crearAlmacen(adaptador) {
  const leer = (clave) => adaptador.leer(DATOS, clave);
  const escribir = (clave, valor) => adaptador.escribir(DATOS, clave, valor);

  return {
    vinculacion: () => leer("vinculacion"),
    guardarVinculacion: (v) => escribir("vinculacion", v),
    // Al desvincular, los conteos pendientes se quedan: son trabajo del operario.
    borrarVinculacion: () => adaptador.borrar(DATOS, "vinculacion"),

    maestro: () => leer("maestro"),
    guardarMaestro: (m) => escribir("maestro", m),

    asignacion: () => leer("asignacion"),
    guardarAsignacion: (a) => escribir("asignacion", a),

    // `meta` guarda lo que la lista necesita y el evento no lleva: a qué artículo y a
    // qué pasada pertenece el conteo.
    async agregarConteo(evento, meta = {}) {
      // El uuid es la clave: agregar dos veces lo mismo no duplica.
      if (await adaptador.leer(CONTEOS, evento.uuid)) return;
      const existentes = await adaptador.todos(CONTEOS);
      const orden = existentes.reduce((mayor, c) => Math.max(mayor, c.orden), 0) + 1;
      await adaptador.escribir(CONTEOS, evento.uuid, {
        evento, estadoSync: "pendiente", motivoRechazo: null, orden,
        articuloId: meta.articuloId ?? null, pasadaId: meta.pasadaId ?? null,
      });
    },

    async conteos() {
      const todos = await adaptador.todos(CONTEOS);
      return todos
        .sort((a, b) => a.orden - b.orden)
        .map(({ evento, estadoSync, motivoRechazo, articuloId, pasadaId }) => ({
          evento, estadoSync, motivoRechazo, articuloId, pasadaId,
        }));
    },

    async marcarConteo(uuid, estadoSync, motivoRechazo = null) {
      const actual = await adaptador.leer(CONTEOS, uuid);
      if (!actual) return;
      await adaptador.escribir(CONTEOS, uuid, { ...actual, estadoSync, motivoRechazo });
    },
  };
}
