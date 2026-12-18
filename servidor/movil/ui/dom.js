// Ayudas mínimas para armar pantallas. Los textos van por `textContent`, nunca
// como HTML: un dato del servidor no puede meter una etiqueta.

export function el(etiqueta, propiedades = {}, ...hijos) {
  const nodo = document.createElement(etiqueta);
  for (const [clave, valor] of Object.entries(propiedades)) {
    if (clave === "clase") nodo.className = valor;
    else if (clave.startsWith("al")) nodo.addEventListener(clave.slice(2).toLowerCase(), valor);
    else nodo.setAttribute(clave, valor);
  }
  for (const hijo of hijos.flat()) {
    if (hijo === null || hijo === undefined || hijo === false) continue;
    nodo.append(hijo instanceof Node ? hijo : document.createTextNode(String(hijo)));
  }
  return nodo;
}

export function montar(raiz, ...hijos) {
  raiz.replaceChildren(...hijos.flat().filter(Boolean));
}
