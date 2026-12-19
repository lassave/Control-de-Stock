import test from "node:test";
import assert from "node:assert/strict";
import { nuevoEvento } from "../nucleo/evento-conteo.js";

const fijo = { uuid: "u-1", ahora: new Date("2026-12-18T10:20:30.456Z") };

test("un conteo nuevo lleva uuid, código, cantidad y hora ISO 8601 UTC sin milésimas", () => {
  const e = nuevoEvento({ codigo: "7791", milesimas: 3500, ...fijo });

  assert.deepEqual(e, {
    uuid: "u-1", codigo: "7791", cantidad: 3500, timestampDispositivo: "2026-12-18T10:20:30Z",
  });
});

test("la ubicación real y las observaciones solo van si el operario las escribió", () => {
  const e = nuevoEvento({
    codigo: "7791", milesimas: 1000, ubicacionReal: "  P-9 ", observaciones: " Estaba en otro estante ", ...fijo,
  });

  assert.equal(e.ubicacionReal, "P-9");
  assert.equal(e.observaciones, "Estaba en otro estante");
});

test("una ubicación o una observación vacías no viajan", () => {
  const e = nuevoEvento({ codigo: "7791", milesimas: 1000, ubicacionReal: "  ", observaciones: "", ...fijo });

  assert.ok(!("ubicacionReal" in e));
  assert.ok(!("observaciones" in e));
});

test("sin uuid ni hora dados, los genera", () => {
  const e = nuevoEvento({ codigo: "7791", milesimas: 1000 });

  assert.match(e.uuid, /^[0-9a-f-]{36}$/);
  assert.match(e.timestampDispositivo, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
});

test("el artículo elegido viaja con el conteo, para que un código compartido no se confunda", () => {
  const e = nuevoEvento({ codigo: "G-1", milesimas: 1000, articuloId: 11, ...fijo });

  assert.equal(e.articuloId, 11);
});

test("sin artículo elegido no hay campo", () => {
  assert.ok(!("articuloId" in nuevoEvento({ codigo: "G-1", milesimas: 1000, ...fijo })));
});
