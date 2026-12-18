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
