// Contar con la cámara: cada código leído abre la ficha del artículo.

import { crearEscaner } from "../camara/escaner.js";
import { indexarMaestro } from "../nucleo/maestro.js";
import { el, montar } from "./dom.js";
import { elegirLinea } from "./pantalla-elegir-linea.js";
import { mostrarFicha } from "./pantalla-ficha.js";

const SEGUNDOS_ENTRE_LECTURAS_IGUALES = 2;

export async function mostrarContar(contexto) {
  const { raiz, almacen, volver } = contexto;
  const maestro = await almacen.maestro();
  const asignacion = await almacen.asignacion();
  const indice = indexarMaestro(maestro ?? {});
  const pasada = {
    esParcial: asignacion?.es_parcial ?? false,
    articulosPermitidos: asignacion?.articulos_permitidos ?? [],
  };

  const video = el("video", { clase: "camara" });
  const aviso = el("p", { clase: "aviso", role: "status" }, "Apuntá al código de barras.");
  let ocupado = false;
  let ultimo = { codigo: null, cuando: 0 };

  const escaner = crearEscaner(video, async (codigo) => {
    const ahora = Date.now();
    // La cámara ve el mismo código en varios cuadros seguidos.
    if (ocupado || (codigo === ultimo.codigo && ahora - ultimo.cuando < SEGUNDOS_ENTRE_LECTURAS_IGUALES * 1000)) return;
    ultimo = { codigo, cuando: ahora };

    let h = indice.hallar(codigo, pasada);
    if (h.tipo === "varios") {
      ocupado = true;
      h = (await elegirLinea(contexto, h)) ?? { tipo: "cancelado" };
      ocupado = false;
    }
    if (h.tipo === "cancelado") {
      aviso.textContent = "Apuntá al código de barras.";
      ultimo = { codigo, cuando: Date.now() };
    } else if (h.tipo === "desconocido") {
      aviso.textContent = `Este código no está en el conteo: ${h.codigo}`;
    } else if (h.tipo === "fuera_de_pasada") {
      aviso.textContent = `No corresponde a este conteo: ${h.descripcion}`;
    } else {
      ocupado = true;
      const guardado = await mostrarFicha(contexto, h);
      ocupado = false;
      aviso.textContent = guardado ? "Cargado. Apuntá al siguiente." : "Apuntá al código de barras.";
      ultimo = { codigo, cuando: Date.now() };
    }
  });

  // El botón aparece recién cuando la cámara arrancó y declaró tener linterna.
  const linterna = el("button", { clase: "secundario", hidden: "" }, "Linterna");
  linterna.addEventListener("click", async () => {
    const prendida = await escaner.alternarLinterna();
    linterna.textContent = prendida ? "Apagar linterna" : "Linterna";
  });

  montar(raiz,
    el("h1", {}, "Contar"),
    video,
    aviso,
    linterna,
    el("button", { clase: "secundario", alClick: volver }, "Terminar"),
  );

  escaner.iniciar().then(() => {
    if (escaner.linternaDisponible()) linterna.hidden = false;
  }).catch(() => {
    aviso.textContent = "No se pudo abrir la cámara. Revisá que Safari tenga permiso para usarla en Ajustes.";
  });

  return () => escaner.detener();
}
