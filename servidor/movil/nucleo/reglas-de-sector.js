// Qué puede contar el operario y qué ya está contado. Contraparte de
// ReglasDeSector.kt.
//
// Todo sale de lo guardado en el celular: tiene que andar sin señal. Lo que
// contaron los demás es lo último que bajó el servidor, así que el aviso de «ya
// fue contado» es tan fresco como la última sincronización.

import { nuevoEvento } from "./evento-conteo.js";

// Solo se cuenta lo asignado. Un operario sin sectores no cuenta nada: sin eso, el
// que no tiene reparto cuenta lo de cualquiera y nadie se entera. Un artículo sin
// ubicación en el maestro no tiene contra qué compararse y no se bloquea.
export function puedeContar(articulo, ubicacionesAsignadas) {
  if (!ubicacionesAsignadas.length) return { tipo: "sin_sectores" };
  if (articulo.ubicacion == null || ubicacionesAsignadas.includes(articulo.ubicacion)) {
    return { tipo: "ok" };
  }
  return { tipo: "otro_sector", ubicacion: articulo.ubicacion };
}

// Quién contó ya este artículo en esta pasada, o null si nadie. `uuids` son los
// conteos vigentes: corregir es anular cada uno. `cantidadDeOtros` solo viaja
// cuando el servidor mandó la cantidad de algún «otro» —comparten sector—: es
// lo que permite sumar lo que uno encuentra en vez de corregir (anular y
// reemplazar) a ciegas. Si nadie comparte sector con quien contó, el servidor
// no manda cantidad y acá no hay nada para sumar.
export function yaContado(articuloId, { contadosServidor, conteosLocales, operario, pasadaId }) {
  const anulados = new Set(conteosLocales.map((c) => c.anulaUuid).filter(Boolean));
  const vigentes = new Map(); // uuid -> { nombre, esMio, cantidad }

  for (const c of contadosServidor) {
    if (c.articulo_id !== articuloId || anulados.has(c.uuid)) continue;
    vigentes.set(c.uuid, {
      nombre: c.operario, esMio: c.operario_id === operario.id, cantidad: c.cantidad,
    });
  }
  for (const c of conteosLocales) {
    if (c.articuloId !== articuloId || (c.pasadaId ?? 0) !== pasadaId) continue;
    if (c.estadoSync === "rechazado" || c.anulaUuid || anulados.has(c.uuid)) continue;
    vigentes.set(c.uuid, { nombre: operario.nombre, esMio: true });
  }
  if (vigentes.size === 0) return null;

  const otros = [];
  let esMio = false;
  let cantidadDeOtros;
  for (const { nombre, esMio: mio, cantidad } of vigentes.values()) {
    if (mio) { esMio = true; continue; }
    if (!otros.includes(nombre)) otros.push(nombre);
    if (cantidad !== undefined) cantidadDeOtros = (cantidadDeOtros ?? 0) + cantidad;
  }
  return {
    otros, yo: esMio, uuids: [...vigentes.keys()],
    ...(cantidadDeOtros !== undefined ? { cantidadDeOtros } : {}),
  };
}

// Las anulaciones que corrigen un conteo: la cantidad queda en cero y apunta al
// conteo que ya no vale. El conteo anulado no se borra, queda registrado.
export function eventosDeCorreccion({ uuids, codigo, articuloId, ahora = new Date() }) {
  return uuids.map((anulaUuid) =>
    nuevoEvento({ codigo, milesimas: 0, articuloId, anulaUuid, ahora }));
}
