import test from "node:test";
import assert from "node:assert/strict";
import { puedeContar, yaContado, eventosDeCorreccion } from "../nucleo/reglas-de-sector.js";

const articulo = (id, ubicacion) => ({ id, ubicacion, sku: `S${id}` });

// --- solo se cuenta el sector asignado ---------------------------------------

test("un artículo de una ubicación asignada se puede contar", () => {
  assert.deepEqual(puedeContar(articulo(1, "W1-A0"), ["W1-A0", "W1-B6"]), { tipo: "ok" });
});

test("un artículo de otra ubicación no es del sector del operario", () => {
  assert.deepEqual(
    puedeContar(articulo(1, "W2-C1"), ["W1-A0"]),
    { tipo: "otro_sector", ubicacion: "W2-C1" },
  );
});

test("sin sectores asignados no se cuenta nada", () => {
  assert.deepEqual(puedeContar(articulo(1, "W1-A0"), []), { tipo: "sin_sectores" });
});

test("un artículo sin ubicación en el maestro no se bloquea", () => {
  assert.deepEqual(puedeContar(articulo(1, null), ["W1-A0"]), { tipo: "ok" });
});

// --- ya contado ---------------------------------------------------------------

const contadoServidor = (articuloId, uuid, operarioId, operario) =>
  ({ articulo_id: articuloId, uuid, operario_id: operarioId, operario });
const local = (articuloId, uuid, extra = {}) =>
  ({ articuloId, uuid, anulaUuid: null, estadoSync: "pendiente", pasadaId: 1, ...extra });
const yo = { id: 7, nombre: "Pablo" };

test("nada contado devuelve null", () => {
  assert.equal(yaContado(1, { contadosServidor: [], conteosLocales: [], operario: yo, pasadaId: 1 }), null);
});

test("contado por otro operario dice quién", () => {
  const r = yaContado(1, {
    contadosServidor: [contadoServidor(1, "u1", 3, "Juan")],
    conteosLocales: [], operario: yo, pasadaId: 1,
  });

  assert.deepEqual(r, { otros: ["Juan"], yo: false, uuids: ["u1"] });
});

test("contado por el mismo operario lo dice aparte, aunque todavía no haya subido", () => {
  const r = yaContado(1, {
    contadosServidor: [], conteosLocales: [local(1, "mio")], operario: yo, pasadaId: 1,
  });

  assert.deepEqual(r, { otros: [], yo: true, uuids: ["mio"] });
});

test("lo mío que ya subió figura una sola vez", () => {
  const r = yaContado(1, {
    contadosServidor: [contadoServidor(1, "mio", 7, "Pablo")],
    conteosLocales: [local(1, "mio", { estadoSync: "enviado" })], operario: yo, pasadaId: 1,
  });

  assert.deepEqual(r, { otros: [], yo: true, uuids: ["mio"] });
});

test("otro y yo: se informan los dos", () => {
  const r = yaContado(1, {
    contadosServidor: [contadoServidor(1, "u1", 3, "Juan"), contadoServidor(1, "u1b", 3, "Juan")],
    conteosLocales: [local(1, "mio")], operario: yo, pasadaId: 1,
  });

  assert.deepEqual(r, { otros: ["Juan"], yo: true, uuids: ["u1", "u1b", "mio"] });
});

test("un conteo que ya anulé acá no cuenta como contado", () => {
  const r = yaContado(1, {
    contadosServidor: [contadoServidor(1, "u1", 3, "Juan")],
    conteosLocales: [local(1, "anula-1", { anulaUuid: "u1" })], operario: yo, pasadaId: 1,
  });

  assert.equal(r, null);
});

test("lo rechazado y lo de otra pasada o de otro artículo no cuenta", () => {
  const r = yaContado(1, {
    contadosServidor: [contadoServidor(2, "otro-articulo", 3, "Juan")],
    conteosLocales: [
      local(1, "rechazado", { estadoSync: "rechazado" }),
      local(1, "vieja", { pasadaId: 0 }),
    ],
    operario: yo, pasadaId: 1,
  });

  assert.equal(r, null);
});

// --- corregir = anular lo anterior ---------------------------------------------

test("corregir genera una anulación por cada conteo vigente, en cantidad cero", () => {
  const eventos = eventosDeCorreccion({
    uuids: ["u1", "mio"], codigo: "G-1", articuloId: 5, ahora: new Date("2026-12-20T10:00:00Z"),
  });

  assert.equal(eventos.length, 2);
  assert.deepEqual(eventos.map((e) => e.anulaUuid), ["u1", "mio"]);
  assert.ok(eventos.every((e) => e.cantidad === 0 && e.articuloId === 5 && e.codigo === "G-1"));
  assert.equal(new Set(eventos.map((e) => e.uuid)).size, 2);
});
