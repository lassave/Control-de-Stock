// ¿Se puede prender la linterna desde la web?
//
// Depende del teléfono y de la versión de Safari: la cámara tiene que declarar la
// capacidad `torch`. Si no la declara, el botón no se muestra.

export function linternaSoportada(capacidades) {
  return capacidades?.torch === true;
}
