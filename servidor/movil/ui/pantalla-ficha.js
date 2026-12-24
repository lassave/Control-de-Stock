// La ficha de un artículo: cuánto lleva contado el operario y dónde carga la
// cantidad. Se muestra encima de lo que haya (lista o cámara), que sigue abajo.

import { aTexto } from "../nucleo/cantidades.js";
import { nuevoEvento } from "../nucleo/evento-conteo.js";
import { contadoPorArticulo } from "../nucleo/lista-asignada.js";
import { eventosDeCorreccion, puedeContar, yaContado as quienYaContó } from "../nucleo/reglas-de-sector.js";
import { validar } from "../nucleo/reglas-de-carga.js";
import { el } from "./dom.js";
import { cartelSector, cartelYaContado } from "./pantalla-cartel.js";

// `hallazgo` es el resultado de `indice.hallar` / `indice.porId` (tipo «encontrado»).
// Devuelve una promesa que se resuelve con true si se guardó un conteo.
export async function mostrarFicha(contexto, hallazgo) {
  const { almacen, sincronizador } = contexto;
  const { articulo, admiteDecimales, codigo } = hallazgo;
  const vinculacion = await almacen.vinculacion();
  const pasadaId = vinculacion.pasada?.id ?? 0;

  // Solo se cuenta lo del propio sector, y lo ya contado no se pisa sin querer.
  const asignacion = await almacen.asignacion();
  const sector = puedeContar(articulo, asignacion?.ubicaciones ?? []);
  if (sector.tipo !== "ok") { await cartelSector(sector); return false; }

  const conteosLocales = (await almacen.conteos()).map((c) => ({
    articuloId: c.articuloId, uuid: c.evento.uuid, anulaUuid: c.evento.anulaUuid ?? null,
    estadoSync: c.estadoSync, pasadaId: c.pasadaId ?? 0,
  }));
  const previo = quienYaContó(articulo.id, {
    contadosServidor: asignacion?.contados ?? [], conteosLocales,
    operario: vinculacion.operario, pasadaId,
  });
  // true = corregir (anular y reemplazar), "sumar" = cargar aparte sin
  // anular nada, false/null = no había nada que preguntar o se canceló.
  const accionSobreLoPrevio = previo ? await cartelYaContado(previo) : null;
  if (previo && !accionSobreLoPrevio) return false;

  const previos = (await almacen.conteos())
    .filter((c) => c.articuloId === articulo.id && (c.pasadaId ?? 0) === pasadaId)
    .map((c) => ({
      articuloId: c.articuloId, uuid: c.evento.uuid, cantidad: c.evento.cantidad,
      anulaUuid: c.evento.anulaUuid ?? null, estadoSync: c.estadoSync, pasadaId: c.pasadaId ?? 0,
    }));
  const yaContado = contadoPorArticulo(previos).get(articulo.id);

  return new Promise((resolver) => {
    const cantidad = el("input", {
      type: "text", inputmode: admiteDecimales ? "decimal" : "numeric",
      placeholder: "Cantidad", clase: "cantidad", autocomplete: "off",
    });
    const ubicacion = el("input", { type: "text", placeholder: "Ubicación real (si estaba en otra)", clase: "campo" });
    const observaciones = el("input", { type: "text", placeholder: "Observaciones (opcional)", clase: "campo" });
    const aviso = el("p", { clase: "aviso error", role: "alert" });
    const guardar = el("button", {}, "Guardar");
    let pendienteDeConfirmar = null;
    // Un doble toque en «Guardar» no puede contar dos veces: cada conteo nace con su
    // propio uuid, así que el servidor no los reconocería como el mismo y el stock
    // contado se duplicaría sin que se note.
    let guardando = false;

    const cerrar = (guardado) => { capa.remove(); resolver(guardado); };

    async function registrar(milesimas) {
      if (guardando) return;
      guardando = true;
      guardar.disabled = true;
      const evento = nuevoEvento({
        codigo, milesimas, ubicacionReal: ubicacion.value, observaciones: observaciones.value,
        articuloId: articulo.id,
      });
      // Corregir: primero se anula lo anterior (queda registrado), después va lo
      // nuevo. Sumar es al revés a propósito: no se anula nada, el conteo nuevo
      // se agrega aparte y el servidor ya suma solo los vigentes de un SKU.
      if (previo && accionSobreLoPrevio !== "sumar") {
        for (const anulacion of eventosDeCorreccion({ uuids: previo.uuids, codigo, articuloId: articulo.id })) {
          await almacen.agregarConteo(anulacion, { articuloId: articulo.id, pasadaId });
        }
      }
      await almacen.agregarConteo(evento, { articuloId: articulo.id, pasadaId });
      // Sin esperarla: el conteo ya está guardado en el celular; subirlo es aparte
      // y no puede demorar al operario.
      sincronizador.sincronizar();
      cerrar(true);
    }

    guardar.addEventListener("click", async () => {
      aviso.textContent = "";
      // Segundo toque tras el aviso de decimales: el operario confirmó.
      if (pendienteDeConfirmar !== null) return registrar(pendienteDeConfirmar);

      const r = validar(cantidad.value, admiteDecimales);
      if (r.tipo === "invalida") { aviso.textContent = r.motivo; return; }
      if (r.tipo === "pide_confirmacion") {
        pendienteDeConfirmar = r.milesimas;
        aviso.textContent = r.motivo;
        guardar.textContent = `Sí, cargar ${aTexto(r.milesimas)}`;
        return;
      }
      await registrar(r.milesimas);
    });
    // Si cambia lo tecleado después del aviso, hay que validar de nuevo.
    cantidad.addEventListener("input", () => {
      pendienteDeConfirmar = null;
      guardar.textContent = "Guardar";
    });

    const capa = el("div", { clase: "capa", role: "dialog", "aria-modal": "true" },
      el("div", { clase: "ficha" },
        el("h2", {}, articulo.descripcion),
        el("p", { clase: "detalle" }, `SKU ${articulo.sku} · ${articulo.unidad}${articulo.ubicacion ? ` · ${articulo.ubicacion}` : ""}`),
        yaContado !== undefined ? el("p", { clase: "detalle" }, `Ya contaste: ${aTexto(yaContado)}`) : null,
        cantidad, aviso, ubicacion, observaciones, guardar,
        el("button", { clase: "secundario", alClick: () => cerrar(false) }, "Cancelar"),
      ),
    );
    document.body.append(capa);
    cantidad.focus();
  });
}
