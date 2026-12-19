// Un código de barras que está en varias líneas (la misma pieza en otra ubicación o
// condición): el operario elige cuál está contando. Nunca se muestra el stock del
// sistema: el conteo es a ciegas.

import { aTexto } from "../nucleo/cantidades.js";
import { contadoPorArticulo } from "../nucleo/lista-asignada.js";
import { el } from "./dom.js";

// `hallazgo` es el de tipo «varios». Devuelve una promesa con el hallazgo elegido
// (tipo «encontrado») o null si el operario cancela.
export async function elegirLinea({ almacen }, hallazgo) {
  const vinculacion = await almacen.vinculacion();
  const pasadaId = vinculacion.pasada?.id ?? 0;
  const contado = contadoPorArticulo(
    (await almacen.conteos())
      .filter((c) => (c.pasadaId ?? 0) === pasadaId)
      .map((c) => ({
        articuloId: c.articuloId, uuid: c.evento.uuid, cantidad: c.evento.cantidad,
        anulaUuid: c.evento.anulaUuid ?? null, estadoSync: c.estadoSync,
      })),
  );

  return new Promise((resolver) => {
    const cerrar = (elegido) => { capa.remove(); resolver(elegido); };

    const botones = hallazgo.opciones.map((opcion) => {
      const { articulo } = opcion;
      const ya = contado.get(articulo.id);
      return el("button", { clase: `renglon${ya !== undefined ? " hecho" : ""}`, alClick: () => cerrar(opcion) },
        el("span", {}, `${ya !== undefined ? "✓ " : ""}${articulo.ubicacion ?? "Sin ubicación"}`),
        el("small", {}, `${articulo.sku}${ya !== undefined ? ` · contado ${aTexto(ya)}` : ""}`),
      );
    });

    const capa = el("div", { clase: "capa", role: "dialog", "aria-modal": "true" },
      el("div", { clase: "ficha" },
        el("h2", {}, hallazgo.opciones[0].articulo.descripcion),
        el("p", { clase: "detalle" }, `Este código está en ${hallazgo.opciones.length} lugares. ¿Cuál estás contando?`),
        ...botones,
        el("button", { clase: "secundario", alClick: () => cerrar(null) }, "Cancelar"),
      ),
    );
    document.body.append(capa);
  });
}
