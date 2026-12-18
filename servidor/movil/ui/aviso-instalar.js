// El aviso de «instalá esto antes de empezar», para Safari de iPhone.

import { debeAvisarInstalacion } from "../nucleo/instalacion.js";
import { el } from "./dom.js";

export function avisoDeInstalacion() {
  if (!debeAvisarInstalacion({ standalone: navigator.standalone, userAgent: navigator.userAgent })) return null;
  return el("p", { clase: "aviso instalar", role: "note" },
    "Agregá esta página a la pantalla de inicio antes de empezar a contar: tocá Compartir y después «Agregar a inicio». Abrila desde ese ícono y vinculá el celular ahí.");
}
