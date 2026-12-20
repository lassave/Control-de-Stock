import test from "node:test";
import assert from "node:assert/strict";
import { contadoPorArticulo, armarLista, permitido } from "../nucleo/lista-asignada.js";

const articulo = (id, ubicacion, extra = {}) => ({
  id, idOrden: id, sku: `SKU${id}`, descripcion: `Artículo ${id}`,
  ubicacion, unidad: "UN", codigos: [`77900${id}`], origen: "importado", ...extra,
});
const conteo = (articuloId, uuid, cantidad, extra = {}) => ({
  articuloId, uuid, cantidad, anulaUuid: null, estadoSync: "pendiente", pasadaId: 1, ...extra,
});

test("suma lo vigente de cada artículo", () => {
  const total = contadoPorArticulo([conteo(1, "a", 2000), conteo(1, "b", 3000), conteo(2, "c", 500)]);

  assert.equal(total.get(1), 5000);
  assert.equal(total.get(2), 500);
});

test("no cuenta lo rechazado, la anulación ni el conteo anulado", () => {
  const total = contadoPorArticulo([
    conteo(1, "ok", 1000),
    conteo(1, "malo", 9000, { estadoSync: "rechazado" }),
    conteo(1, "anulado", 7000),
    conteo(1, "anula", 0, { anulaUuid: "anulado" }),
  ]);

  assert.equal(total.get(1), 1000);
});

test("lo pendiente cuenta: el tilde dice «ya lo conté», no «ya subió»", () => {
  assert.equal(contadoPorArticulo([conteo(1, "a", 1000, { estadoSync: "pendiente" })]).get(1), 1000);
});

test("arma una entrada por ubicación asignada, ordenadas, con el avance", () => {
  const lista = armarLista({
    asignadas: ["P-2", "P-1"],
    articulos: [articulo(1, "P-1"), articulo(2, "P-1"), articulo(3, "P-2"), articulo(4, "P-9")],
    conteos: [conteo(1, "a", 1000)],
    pasadaActivaId: 1,
  });

  assert.deepEqual(lista.map((u) => u.ubicacion), ["P-1", "P-2"]);
  assert.equal(lista[0].avance, "P-1 — 1 de 2");
  assert.equal(lista[1].avance, "P-2 — 0 de 1");
  assert.equal(lista[0].renglones[0].contado, 1000);
  assert.equal(lista[0].renglones[1].contado, null);
});

test("una ubicación asignada sin artículos aparece con «0 de 0»", () => {
  const lista = armarLista({ asignadas: ["P-7"], articulos: [], conteos: [], pasadaActivaId: 1 });

  assert.equal(lista[0].avance, "P-7 — 0 de 0");
});

test("el tilde de otra pasada no cuenta como avance de esta", () => {
  const lista = armarLista({
    asignadas: ["P-1"], articulos: [articulo(1, "P-1")],
    conteos: [conteo(1, "viejo", 1000, { pasadaId: 1 })],
    pasadaActivaId: 2,
  });

  assert.equal(lista[0].avance, "P-1 — 0 de 1");
});

test("en un recuento parcial solo aparecen los artículos marcados", () => {
  const lista = armarLista({
    asignadas: ["P-1"], articulos: [articulo(1, "P-1"), articulo(2, "P-1")],
    conteos: [], pasadaActivaId: 2, esParcial: true, articulosPermitidos: [2],
  });

  assert.deepEqual(lista[0].renglones.map((r) => r.articuloId), [2]);
});

test("un artículo de alta rápida se marca como agregado", () => {
  const lista = armarLista({
    asignadas: ["P-1"], articulos: [articulo(1, "P-1", { origen: "alta_rapida" })],
    conteos: [], pasadaActivaId: 1,
  });

  assert.equal(lista[0].renglones[0].agregado, true);
});

test("permitido: fuera de un recuento parcial todo vale", () => {
  assert.equal(permitido({ id: 5 }, false, []), true);
});

test("permitido: en un recuento parcial solo vale lo marcado, y vacío no permite nada", () => {
  assert.equal(permitido({ id: 5 }, true, [5, 6]), true);
  assert.equal(permitido({ id: 7 }, true, [5, 6]), false);
  assert.equal(permitido({ id: 5 }, true, []), false);
});

// --- lo que contaron otros también cuenta como hecho ----------------------------

import { resumenDeAvance } from "../nucleo/lista-asignada.js";

test("un artículo contado por otro figura hecho, sin cantidad", () => {
  const lista = armarLista({
    asignadas: ["A"], articulos: [articulo(1, "A"), articulo(2, "A")], conteos: [],
    pasadaActivaId: 1, articulosContadosPorOtros: [2],
  });

  const [r1, r2] = lista[0].renglones;
  assert.equal(r1.hecho, false);
  assert.equal(r2.hecho, true);
  assert.equal(r2.contado, null);
  assert.equal(r2.porOtro, true);
  assert.equal(lista[0].contados, 1);
});

test("el resumen cuenta SKU por contar, contados y total entre todos los sectores", () => {
  const lista = armarLista({
    asignadas: ["A", "B"],
    articulos: [articulo(1, "A"), articulo(2, "A"), articulo(3, "B"), articulo(4, "Z")],
    conteos: [conteo(1, "u1", 1000)], pasadaActivaId: 1, articulosContadosPorOtros: [3],
  });

  assert.deepEqual(resumenDeAvance(lista), { total: 3, contados: 2, porContar: 1 });
});

test("el resumen sin sectores es todo cero", () => {
  assert.deepEqual(resumenDeAvance([]), { total: 0, contados: 0, porContar: 0 });
});
