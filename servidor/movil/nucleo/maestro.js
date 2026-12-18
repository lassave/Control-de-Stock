// El maestro bajado del servidor, indexado para resolver un código sin red.
// Contraparte de Contador.kt (buscar, buscarPorId).
//
// Todo sale de lo guardado en el celular: tiene que andar sin señal.

import { permitido } from "./lista-asignada.js";

export function indexarMaestro(maestro) {
  const articulos = maestro.articulos ?? [];
  const porIdMapa = new Map(articulos.map((a) => [a.id, a]));
  const codigosDe = new Map();
  const articuloDeCodigo = new Map();
  for (const { codigo, articulo_id: id } of maestro.codigos ?? []) {
    articuloDeCodigo.set(codigo, id);
    if (!codigosDe.has(id)) codigosDe.set(id, []);
    codigosDe.get(id).push(codigo);
  }
  const unidades = new Map((maestro.unidades ?? []).map((u) => [u.codigo, u]));

  // Una unidad que no bajó en el maestro no puede dejar al operario sin contar:
  // se asume entera, que es el caso conservador.
  const admiteDecimales = (a) => unidades.get(a.unidad)?.admite_decimales === 1;

  return {
    // Los artículos con la forma que usan la lista y la búsqueda.
    articulos: () => articulos.map((a) => ({
      id: a.id, idOrden: a.id_orden, sku: a.sku, descripcion: a.descripcion,
      ubicacion: a.ubicacion, unidad: a.unidad, origen: a.origen ?? "importado",
      codigos: codigosDe.get(a.id) ?? [],
    })),

    // Qué es lo que leyó la cámara (o tecleó el operario).
    hallar(codigo, { esParcial, articulosPermitidos }) {
      const id = articuloDeCodigo.get(codigo);
      const articulo = id === undefined ? undefined : porIdMapa.get(id);
      if (!articulo) return { tipo: "desconocido", codigo };
      // En un recuento, un artículo que existe pero no tiene marca no ofrece alta:
      // solo no toca en esta pasada.
      if (!permitido(articulo, esParcial, articulosPermitidos)) {
        return { tipo: "fuera_de_pasada", codigo, descripcion: articulo.descripcion };
      }
      return { tipo: "encontrado", articulo, admiteDecimales: admiteDecimales(articulo), codigo };
    },

    // Un artículo ya elegido de la lista o de una búsqueda, sin pasar por la
    // cámara. null si ya no existe o quedó fuera de un recuento parcial.
    porId(id, { esParcial, articulosPermitidos }) {
      const articulo = porIdMapa.get(id);
      if (!articulo || !permitido(articulo, esParcial, articulosPermitidos)) return null;
      // El conteo viaja con el código de barras y no con el SKU: el servidor
      // resuelve solo por código. El SKU es el último recurso.
      const codigo = codigosDe.get(id)?.[0] ?? articulo.sku;
      return { tipo: "encontrado", articulo, admiteDecimales: admiteDecimales(articulo), codigo };
    },
  };
}
