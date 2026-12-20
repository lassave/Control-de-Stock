// Un cartel que frena al operario antes de que cargue algo equivocado: «no es tu
// sector», «ya fue contado». Devuelve una promesa con true si apretó el botón de
// seguir, false si canceló. Sin botón de seguir, es solo un aviso.

import { el } from "./dom.js";

export function mostrarCartel({ titulo, lineas, seguir = null, cancelar = "Entendido" }) {
  return new Promise((resolver) => {
    const cerrar = (valor) => { capa.remove(); resolver(valor); };
    const capa = el("div", { clase: "capa", role: "alertdialog", "aria-modal": "true" },
      el("div", { clase: "ficha cartel" },
        el("h2", {}, titulo),
        ...lineas.map((l) => el("p", { clase: "detalle" }, l)),
        seguir ? el("button", { alClick: () => cerrar(true) }, seguir) : null,
        el("button", { clase: "secundario", alClick: () => cerrar(false) }, cancelar),
      ),
    );
    document.body.append(capa);
  });
}

function nombres(lista) {
  return lista.length <= 1 ? lista.join("") : `${lista.slice(0, -1).join(", ")} y ${lista.at(-1)}`;
}

export function cartelSector(sector) {
  return sector.tipo === "sin_sectores"
    ? mostrarCartel({
      titulo: "Todavía no tenés sectores",
      lineas: ["No tenés ubicaciones asignadas, así que no podés contar. Pedile a quien reparte que te asigne las tuyas."],
    })
    : mostrarCartel({
      titulo: "No es tu sector",
      lineas: [`Este artículo está en ${sector.ubicacion}, que no tenés asignada.`],
    });
}

// ¿Quiere corregir lo ya contado? true = anular lo anterior y cargar de nuevo.
export function cartelYaContado(previo) {
  const lineas = [];
  if (previo.otros.length) lineas.push(`Ya fue contado por ${nombres(previo.otros)}.`);
  if (previo.yo) lineas.push(previo.otros.length ? "Y también lo contaste vos." : "Ya lo contaste vos.");
  lineas.push("Corregir anula lo anterior y deja lo que cargues ahora. Usalo solo si hubo un error.");
  return mostrarCartel({
    titulo: "Este artículo ya fue contado", lineas, seguir: "Corregir", cancelar: "Cancelar",
  });
}
