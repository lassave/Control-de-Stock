// El comienzo que comparten los códigos del maestro (por ejemplo «G-»), para que el
// ingreso a mano ya venga con él y el operario solo tipee los números. Contraparte de
// PrefijoDeCodigos.kt.
//
// Se calcula del maestro y no se configura: cada cliente codifica distinto, y con
// códigos solo numéricos (EAN) no hay prefijo y no cambia nada.

const PROPORCION_MINIMA = 0.8;

export function prefijoDeCodigos(codigos) {
  // Un código repetido en varias líneas no cuenta de más.
  const unicos = [...new Set(codigos)];
  if (unicos.length === 0) return "";

  const cuentas = new Map();
  for (const codigo of unicos) {
    const prefijo = codigo.match(/^\D*/)[0];
    cuentas.set(prefijo, (cuentas.get(prefijo) ?? 0) + 1);
  }

  const [prefijo, cantidad] = [...cuentas.entries()].sort((a, b) => b[1] - a[1])[0];
  // Uno suelto de otro estilo (un alta rápida) no puede cambiarlo, pero si no hay
  // un estilo que domine es mejor no poner nada que poner uno equivocado.
  return prefijo !== "" && cantidad / unicos.length >= PROPORCION_MINIMA ? prefijo : "";
}
