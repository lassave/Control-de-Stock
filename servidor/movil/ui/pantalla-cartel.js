// Un cartel que frena al operario antes de que cargue algo equivocado: «no es tu
// sector», «ya fue contado». Devuelve una promesa con true si apretó el botón de
// seguir, false si canceló. Sin botón de seguir, es solo un aviso.

import { aTexto } from "../nucleo/cantidades.js";
import { el } from "./dom.js";

// `extra` es un tercer botón, para cuando «seguir» y «cancelar» no alcanzan
// —hoy solo lo usa cartelYaContado, para ofrecer «Sumar» además de
// «Corregir»—. Resuelve con `extra.valor`, no con `true`: seguir y extra
// tienen que poder distinguirse.
export function mostrarCartel({ titulo, lineas, seguir = null, extra = null, cancelar = "Entendido" }) {
  return new Promise((resolver) => {
    const cerrar = (valor) => { capa.remove(); resolver(valor); };
    const capa = el("div", { clase: "capa", role: "alertdialog", "aria-modal": "true" },
      el("div", { clase: "ficha cartel" },
        el("h2", {}, titulo),
        ...lineas.map((l) => el("p", { clase: "detalle" }, l)),
        extra ? el("button", { alClick: () => cerrar(extra.valor) }, extra.texto) : null,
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

// Qué hacer con lo ya contado: true = corregir (anular y cargar de nuevo),
// "sumar" = agregar un conteo nuevo sin tocar el anterior, false = cancelar.
//
// «Sumar» solo se ofrece cuando el servidor mandó cuánto contó el compañero
// —comparten sector—: sin la cantidad a la vista, el caso para el que existe
// esta opción (encontrar el mismo SKU en dos rincones del sector) no se
// distingue de un error de carga cualquiera.
export function cartelYaContado(previo) {
  const comparteSector = previo.otros.length > 0 && previo.cantidadDeOtros !== undefined;

  const lineas = [];
  if (previo.otros.length) {
    const cantidad = comparteSector ? `: ${aTexto(previo.cantidadDeOtros)}` : "";
    lineas.push(`Ya fue contado por ${nombres(previo.otros)}${cantidad}.`);
  }
  if (previo.yo) lineas.push(previo.otros.length ? "Y también lo contaste vos." : "Ya lo contaste vos.");

  if (comparteSector) {
    lineas.push(
      "Si encontraste más en otro lugar del sector, sumalo. Corregir anula lo " +
      "anterior y lo reemplaza: usalo solo si hubo un error de carga.",
    );
    return mostrarCartel({
      titulo: "Este artículo ya fue contado", lineas,
      extra: { texto: "Sumar lo que encontré", valor: "sumar" },
      seguir: "Corregir", cancelar: "Cancelar",
    });
  }

  lineas.push("Corregir anula lo anterior y deja lo que cargues ahora. Usalo solo si hubo un error.");
  return mostrarCartel({
    titulo: "Este artículo ya fue contado", lineas, seguir: "Corregir", cancelar: "Cancelar",
  });
}
