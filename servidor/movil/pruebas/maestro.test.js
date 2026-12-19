import test from "node:test";
import assert from "node:assert/strict";
import { indexarMaestro } from "../nucleo/maestro.js";

const maestro = {
  articulos: [
    { id: 1, id_orden: 1, sku: "TOR-14", descripcion: "Tornillo", ubicacion: "P-1", unidad: "UN", origen: "importado" },
    { id: 2, id_orden: 2, sku: "CAB-1", descripcion: "Cable", ubicacion: "P-2", unidad: "MT", origen: "importado" },
    { id: 3, id_orden: 3, sku: "RAR-1", descripcion: "Rara", ubicacion: null, unidad: "XX", origen: "importado" },
  ],
  codigos: [{ codigo: "7791", articulo_id: 1 }, { codigo: "7792", articulo_id: 2 }, { codigo: "7794", articulo_id: 2 }],
  unidades: [{ codigo: "UN", nombre: "Unidad", admite_decimales: 0 }, { codigo: "MT", nombre: "Metro", admite_decimales: 1 }],
};
const pasada = { esParcial: false, articulosPermitidos: [] };

test("un código conocido devuelve el artículo, su unidad y si admite decimales", () => {
  const h = indexarMaestro(maestro).hallar("7792", pasada);

  assert.equal(h.tipo, "encontrado");
  assert.equal(h.articulo.id, 2);
  assert.equal(h.admiteDecimales, true);
  assert.equal(h.codigo, "7792");
});

test("un código que no está en el maestro es desconocido", () => {
  assert.deepEqual(indexarMaestro(maestro).hallar("0000", pasada), { tipo: "desconocido", codigo: "0000" });
});

test("en un recuento parcial, un artículo no marcado queda fuera de la pasada", () => {
  const h = indexarMaestro(maestro).hallar("7791", { esParcial: true, articulosPermitidos: [2] });

  assert.deepEqual(h, { tipo: "fuera_de_pasada", codigo: "7791", descripcion: "Tornillo" });
});

test("una unidad que no bajó en el maestro se asume entera", () => {
  const h = indexarMaestro(maestro).porId(3, pasada);

  assert.equal(h.admiteDecimales, false);
});

test("porId devuelve null si el artículo no existe o quedó fuera de un recuento parcial", () => {
  const indice = indexarMaestro(maestro);

  assert.equal(indice.porId(99, pasada), null);
  assert.equal(indice.porId(1, { esParcial: true, articulosPermitidos: [2] }), null);
});

test("porId elige un código de barras del artículo, o el SKU si no tiene", () => {
  const indice = indexarMaestro(maestro);

  assert.equal(indice.porId(2, pasada).codigo, "7792");
  assert.equal(indice.porId(3, pasada).codigo, "RAR-1");
});

test("articulos trae los códigos de cada uno para poder buscar", () => {
  const [a1, , a3] = indexarMaestro(maestro).articulos();

  assert.deepEqual(a1.codigos, ["7791"]);
  assert.deepEqual(a3.codigos, []);
  assert.equal(a1.idOrden, 1);
});

// --- Un mismo código en varias líneas (misma pieza, distinta ubicación o condición) ---

const compartido = {
  articulos: [
    { id: 10, id_orden: 2, sku: "G-1|B-02|NORMAL", descripcion: "Pieza", ubicacion: "B-02", unidad: "UN", origen: "importado" },
    { id: 11, id_orden: 1, sku: "G-1|A-01|NORMAL", descripcion: "Pieza", ubicacion: "A-01", unidad: "UN", origen: "importado" },
    { id: 12, id_orden: 3, sku: "G-2|A-01|NORMAL", descripcion: "Otra", ubicacion: "A-01", unidad: "UN", origen: "importado" },
  ],
  codigos: [
    { codigo: "G-1", articulo_id: 10 }, { codigo: "G-1", articulo_id: 11 }, { codigo: "G-2", articulo_id: 12 },
  ],
  unidades: [{ codigo: "UN", nombre: "Unidad", admite_decimales: 0 }],
};

test("un código que está en varias líneas ofrece todas, en el orden del recorrido", () => {
  const h = indexarMaestro(compartido).hallar("G-1", pasada);

  assert.equal(h.tipo, "varios");
  assert.equal(h.codigo, "G-1");
  assert.deepEqual(h.opciones.map((o) => o.articulo.id), [11, 10]);
  assert.equal(h.opciones[0].admiteDecimales, false);
  assert.equal(h.opciones[0].codigo, "G-1");
  // Lo que se elige tiene que servir tal cual para abrir la ficha.
  assert.equal(h.opciones[0].tipo, "encontrado");
});

test("un código de una sola línea se resuelve directo", () => {
  assert.equal(indexarMaestro(compartido).hallar("G-2", pasada).tipo, "encontrado");
});

test("en un recuento parcial solo se ofrecen las líneas marcadas", () => {
  const h = indexarMaestro(compartido).hallar("G-1", { esParcial: true, articulosPermitidos: [10] });

  assert.equal(h.tipo, "encontrado");
  assert.equal(h.articulo.id, 10);
});

test("si ninguna línea del código está marcada, queda fuera de la pasada", () => {
  const h = indexarMaestro(compartido).hallar("G-1", { esParcial: true, articulosPermitidos: [12] });

  assert.equal(h.tipo, "fuera_de_pasada");
});
