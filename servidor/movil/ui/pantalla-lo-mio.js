// «Lo mío»: las ubicaciones asignadas al operario, con sus artículos y un tilde en
// los que ya contó. Todo sale de lo guardado en el celular y anda sin señal.

import { indexarMaestro } from "../nucleo/maestro.js";
import { buscar } from "../nucleo/buscar.js";
import { prefijoDeCodigos } from "../nucleo/prefijo-de-codigos.js";
import { armarLista, resumenDeAvance } from "../nucleo/lista-asignada.js";
import { aTexto } from "../nucleo/cantidades.js";
import { pendientes } from "../nucleo/plan-de-sincronizacion.js";
import { el, montar } from "./dom.js";
import { crudo, html } from "./escapar.js";
import { elegirLinea } from "./pantalla-elegir-linea.js";
import { mostrarFicha } from "./pantalla-ficha.js";

function paraLaLista(conteos) {
  return conteos.map((c) => ({
    articuloId: c.articuloId, uuid: c.evento.uuid, cantidad: c.evento.cantidad,
    anulaUuid: c.evento.anulaUuid ?? null, estadoSync: c.estadoSync, pasadaId: c.pasadaId ?? 0,
  }));
}

export async function mostrarLoMio(contexto) {
  const { raiz, almacen, sincronizador, actualizador, irAContar, irAIdentificar } = contexto;
  const estado = el("p", { clase: "aviso", role: "status" });
  const encabezado = el("div", { clase: "encabezado" });
  const resultados = el("div", { clase: "lista" });
  const listado = el("div", { clase: "listado" });
  const buscador = el("input", { type: "search", placeholder: "Buscar por nombre, SKU o código", clase: "campo" });
  const codigoAMano = el("input", { type: "text", placeholder: "Código a mano", clase: "campo", inputmode: "numeric" });

  let indice = null;
  // Lo que ya viene escrito en el código a mano (ej. «G-»): el operario tipea los números.
  let prefijo = "";
  let pasada = { esParcial: false, articulosPermitidos: [] };

  async function abrirFicha(hallazgo) {
    if (!hallazgo || hallazgo.tipo !== "encontrado") return;
    await mostrarFicha(contexto, hallazgo);
    await dibujar();
  }

  async function dibujar() {
    const vinculacion = await almacen.vinculacion();
    const maestro = await almacen.maestro();
    const asignacion = await almacen.asignacion();
    const conteos = await almacen.conteos();
    indice = indexarMaestro(maestro ?? {});
    const nuevoPrefijo = prefijoDeCodigos((maestro?.codigos ?? []).map((c) => c.codigo));
    // Solo se reemplaza si el operario no empezó a tipear otra cosa.
    if (codigoAMano.value === prefijo) codigoAMano.value = nuevoPrefijo;
    prefijo = nuevoPrefijo;
    pasada = {
      esParcial: asignacion?.es_parcial ?? false,
      articulosPermitidos: asignacion?.articulos_permitidos ?? [],
    };

    const faltan = pendientes(conteos);
    montar(encabezado,
      el("h1", {}, `Hola, ${vinculacion.operario.nombre}`),
      el("p", { clase: "detalle" }, `${vinculacion.proyecto.nombre} · ${vinculacion.pasada?.etiqueta ?? "Conteo 1"}`),
      el("button", { clase: faltan ? "pendientes" : "al-dia", alClick: () => enviarYActualizar() },
        faltan ? `Faltan enviar ${faltan}` : "Todo enviado"),
    );

    const lista = asignacion && maestro
      ? armarLista({
        asignadas: asignacion.ubicaciones, articulos: indice.articulos(), conteos: paraLaLista(conteos),
        pasadaActivaId: vinculacion.pasada?.id ?? 0, esParcial: pasada.esParcial,
        articulosPermitidos: pasada.articulosPermitidos,
        articulosContadosPorOtros: (asignacion.contados ?? []).map((c) => c.articulo_id),
      })
      : [];
    const avance = resumenDeAvance(lista);

    if (!lista.length) {
      listado.replaceChildren(el("p", { clase: "aviso" },
        "Todavía no tenés sectores asignados, así que no podés contar. Pedile a quien reparte que te asigne los tuyos."));
      return;
    }
    // Los datos del maestro los escribe el cliente: todo pasa por `html`, que escapa.
    listado.innerHTML = html`
      <p class="avance">
        <span><strong>${avance.porContar}</strong> por contar</span>
        <span><strong>${avance.contados}</strong> contados</span>
        <span><strong>${avance.total}</strong> SKU en total</span>
      </p>` + lista.map((u) => html`
      <details class="ubicacion"${u.contados < u.total || u.total === 0 ? crudo(" open") : ""}>
        <summary>${u.avance}</summary>
        ${crudo(u.renglones.map((r) => html`
          <button class="renglon${r.hecho ? " hecho" : ""}" data-articulo="${r.articuloId}">
            <span>${r.hecho ? "✓ " : ""}${r.descripcion}</span>
            <small>${r.sku}${r.contado !== null ? ` · contado ${aTexto(r.contado)}` : r.porOtro ? " · contado por otro" : ""}</small>
          </button>`).join(""))}
      </details>`).join("");
  }

  listado.addEventListener("click", (evento) => {
    const boton = evento.target.closest("[data-articulo]");
    if (boton) abrirFicha(indice.porId(Number(boton.dataset.articulo), pasada));
  });

  buscador.addEventListener("input", () => {
    if (!indice) return;
    const encontrados = buscar(indice.articulos(), buscador.value)
      .map((a) => indice.porId(a.id, pasada)).filter(Boolean);
    resultados.innerHTML = encontrados.map(({ articulo }) => html`
      <button class="renglon" data-articulo="${articulo.id}">
        <span>${articulo.descripcion}</span><small>${articulo.sku}</small>
      </button>`).join("");
  });
  resultados.addEventListener("click", (evento) => {
    const boton = evento.target.closest("[data-articulo]");
    if (boton) abrirFicha(indice.porId(Number(boton.dataset.articulo), pasada));
  });

  async function contarAMano() {
    const escrito = codigoAMano.value.trim();
    // Solo el prefijo: todavía no escribió nada.
    if (escrito === "" || escrito === prefijo) return;
    let h = indice.hallar(escrito, pasada);
    if (h.tipo === "varios") h = (await elegirLinea(contexto, h)) ?? { tipo: "cancelado" };
    if (h.tipo === "cancelado") return;
    if (h.tipo === "desconocido") estado.textContent = `Este código no está en el conteo: ${h.codigo}`;
    else if (h.tipo === "fuera_de_pasada") estado.textContent = `No corresponde a este conteo: ${h.descripcion}`;
    else { estado.textContent = ""; codigoAMano.value = prefijo; await abrirFicha(h); }
  }

  async function enviarYActualizar() {
    estado.textContent = "Actualizando…";
    const subida = await sincronizador.sincronizar();
    const bajada = await actualizador.actualizar();
    estado.textContent = subida.huboError ? subida.detalle : bajada.ok ? "Al día." : bajada.detalle;
    await dibujar();
  }

  montar(raiz,
    encabezado,
    el("button", { alClick: irAContar }, "Escanear"),
    estado,
    buscador, resultados,
    el("div", { clase: "fila" }, codigoAMano, el("button", { clase: "chico", alClick: contarAMano }, "Contar")),
    listado,
    el("button", { clase: "secundario", alClick: enviarYActualizar }, "Actualizar"),
    el("button", { clase: "secundario", alClick: irAIdentificar }, "Cambiar de operario"),
  );
  await dibujar();
  return { redibujar: dibujar, actualizar: enviarYActualizar };
}
