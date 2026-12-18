// Punto de entrada de la web del celular: decide qué pantalla mostrar.
//
// Sin vinculación va la pantalla del QR. Con vinculación, «Lo mío» (tarea
// siguiente). Las pantallas devuelven una función para limpiar (apagar la cámara).

import { crearAlmacen } from "./datos/almacen.js";
import { adaptadorIdb } from "./datos/almacen-idb.js";
import { mostrarVinculacion } from "./ui/pantalla-vinculacion.js";
import { el, montar } from "./ui/dom.js";

const raiz = document.querySelector("#app");
const almacen = crearAlmacen(adaptadorIdb());
let limpiar = null;

async function mostrarInicio() {
  limpiar?.();
  limpiar = null;
  const vinculacion = await almacen.vinculacion();
  const contexto = { raiz, almacen, alVincular: mostrarInicio, volver: mostrarInicio };

  if (!vinculacion) {
    limpiar = mostrarVinculacion(contexto);
    return;
  }
  montar(raiz,
    el("h1", {}, "Control de Stock"),
    el("p", {}, `Vinculado como ${vinculacion.operario.nombre}.`),
  );
}

mostrarInicio();
