// La lista de trabajo del operario: sus ubicaciones asignadas, con los artículos
// de cada una y lo que ya contó. Contraparte de ListaAsignada.kt.
//
// Todo sale de lo guardado en el celular —nada de esto consulta al servidor—
// porque tiene que andar sin señal, que es el caso normal del depósito.

// Cuánto contó el operario de cada artículo, sumando lo vigente (Map id → milésimas).
// «Vigente»: se descarta la anulación (tiene anulaUuid), el conteo anulado (su uuid
// es el anulaUuid de otro) y lo rechazado. Lo pendiente cuenta: el tilde dice «yo ya
// lo conté», no «ya subió».
export function contadoPorArticulo(conteos) {
  const anulados = new Set(conteos.map((c) => c.anulaUuid).filter(Boolean));
  const total = new Map();
  for (const c of conteos) {
    if (c.estadoSync === "rechazado" || c.anulaUuid || anulados.has(c.uuid)) continue;
    total.set(c.articuloId, (total.get(c.articuloId) ?? 0) + c.cantidad);
  }
  return total;
}

// Una entrada por ubicación asignada. Una ubicación sin artículos aparece igual,
// con «0 de 0»: esconderla le haría creer al operario que no se la asignaron.
export function armarLista({
  asignadas,
  articulos,
  conteos,
  pasadaActivaId = 0,
  esParcial = false,
  articulosPermitidos = [],
  articulosContadosPorOtros = [],
}) {
  // Un tilde de otra pasada no cuenta como avance de esta: un Conteo 1 ya cargado
  // no puede maquillar el progreso de un recuento abierto después.
  const contado = contadoPorArticulo(conteos.filter((c) => c.pasadaId === pasadaActivaId));
  const permitidos = new Set(articulosPermitidos);
  const deOtros = new Set(articulosContadosPorOtros);

  const porUbicacion = new Map();
  for (const a of articulos) {
    if (a.ubicacion == null || !asignadas.includes(a.ubicacion)) continue;
    if (esParcial && !permitidos.has(a.id)) continue;
    if (!porUbicacion.has(a.ubicacion)) porUbicacion.set(a.ubicacion, []);
    porUbicacion.get(a.ubicacion).push(a);
  }

  return [...asignadas].sort().map((ubicacion) => {
    const renglones = (porUbicacion.get(ubicacion) ?? [])
      .sort((x, y) => x.idOrden - y.idOrden)
      .map((a) => ({
        idOrden: a.idOrden,
        sku: a.sku,
        descripcion: a.descripcion,
        codigos: a.codigos.join(", "),
        unidad: a.unidad,
        contado: contado.get(a.id) ?? null,
        // Hecho es «ya está contado», lo haya contado yo u otro: lo que le falta
        // al operario es lo que nadie contó todavía.
        hecho: contado.has(a.id) || deOtros.has(a.id),
        porOtro: !contado.has(a.id) && deOtros.has(a.id),
        articuloId: a.id,
        agregado: a.origen === "alta_rapida",
      }));
    const contados = renglones.filter((r) => r.hecho).length;
    return { ubicacion, renglones, contados, total: renglones.length,
      avance: `${ubicacion} — ${contados} de ${renglones.length}` };
  });
}

// ¿Este artículo toca en la pasada activa? Fuera de un recuento parcial todo vale;
// dentro de uno, solo lo marcado (y una lista vacía no permite nada, como en Android).
export function permitido(articulo, esParcial, articulosPermitidos) {
  return !esParcial || articulosPermitidos.includes(articulo.id);
}

// Los números de arriba de «Lo mío»: cuántos SKU tiene el operario en sus sectores,
// cuántos ya están contados y cuántos le faltan.
export function resumenDeAvance(lista) {
  const total = lista.reduce((n, u) => n + u.total, 0);
  const contados = lista.reduce((n, u) => n + u.contados, 0);
  return { total, contados, porContar: total - contados };
}
