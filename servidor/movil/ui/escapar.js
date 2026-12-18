// Todo dato que viene del servidor se escapa antes de ir al HTML: el maestro lo
// escribe el cliente, y un «CAÑO 3/4 <PVC>» alcanza para romper la pantalla.
//
// `html` es una plantilla que escapa todo lo que se le interpola; lo único que
// pasa sin escapar es lo que se envuelve a propósito con `crudo()`, y solo debe
// envolverse HTML armado con esta misma plantilla.

const REEMPLAZOS = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function escapar(valor) {
  if (valor === null || valor === undefined) return "";
  return String(valor).replace(/[&<>"']/g, (c) => REEMPLAZOS[c]);
}

class Crudo {
  constructor(texto) {
    this.texto = texto;
  }
}

export function crudo(texto) {
  return new Crudo(texto);
}

export function html(partes, ...valores) {
  let salida = partes[0];
  valores.forEach((valor, i) => {
    salida += (valor instanceof Crudo ? valor.texto : escapar(valor)) + partes[i + 1];
  });
  return salida;
}
