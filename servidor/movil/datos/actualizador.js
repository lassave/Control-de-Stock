// Baja del servidor lo que el celular necesita para trabajar sin señal: el maestro
// y las ubicaciones asignadas. Corre al abrir, al volver del fondo y cuando el
// operario aprieta «Actualizar».
//
// Si algo sale mal no toca lo que ya había guardado: la lista vieja sirve más que
// ninguna. En particular, un 409 en las ubicaciones («el conteo no está abierto»)
// no puede pisar el reparto que ya bajó con una lista vacía, que sería mentira.

export function crearActualizador({ almacen, crearCliente }) {
  return {
    async actualizar() {
      const vinculacion = await almacen.vinculacion();
      if (!vinculacion) return { ok: false, detalle: "Este celular no está vinculado." };

      const cliente = crearCliente(vinculacion.url, vinculacion.token);
      try {
        const maestro = await cliente.maestro();
        const asignacion = await cliente.misUbicaciones();
        await almacen.guardarMaestro(maestro);
        await almacen.guardarAsignacion(asignacion);
        // La pasada vigente (Conteo 1, Conteo 2…) viene con la asignación: así «Lo
        // mío» siempre dice en qué pasada está contando el operario.
        await almacen.guardarVinculacion({
          ...vinculacion,
          pasada: {
            id: asignacion.pasada_id,
            numero: asignacion.pasada_numero,
            etiqueta: asignacion.pasada_etiqueta,
          },
        });
        return { ok: true };
      } catch (error) {
        return { ok: false, detalle: error.message };
      }
    },
  };
}
