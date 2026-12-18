// Buscar un artículo por SKU, descripción o código de barras, para cuando la
// etiqueta está rota y ni la cámara ni «a mano» sirven.
//
// Se compara todo plegado (sin tildes ni mayúsculas): «cano» tiene que encontrar
// «CAÑO galvanizado».

const MAXIMO = 50;

export function plegar(texto) {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function buscar(articulos, texto) {
  const consulta = plegar(texto).trim();
  if (!consulta) return [];

  return articulos
    .filter((a) =>
      plegar(a.sku).includes(consulta) ||
      plegar(a.descripcion).includes(consulta) ||
      (a.codigos ?? []).some((c) => plegar(c).includes(consulta)))
    .sort((x, y) => x.idOrden - y.idOrden)
    .slice(0, MAXIMO);
}
