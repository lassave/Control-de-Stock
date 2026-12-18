import test from "node:test";
import assert from "node:assert/strict";
import { validar } from "../nucleo/reglas-de-carga.js";

test("una cantidad entera en unidad entera es válida", () => {
  assert.deepEqual(validar("24", false), { tipo: "valida", milesimas: 24000 });
});

test("una cantidad con decimales en unidad decimal es válida", () => {
  assert.deepEqual(validar("3,5", true), { tipo: "valida", milesimas: 3500 });
});

test("un decimal en unidad entera pide confirmación pero no bloquea", () => {
  // Medio tornillo suele ser un error de tipeo, pero a veces no.
  const r = validar("3,5", false);
  assert.equal(r.tipo, "pide_confirmacion");
  assert.equal(r.milesimas, 3500);
  assert.equal(r.motivo, "Esta unidad se cuenta entera. ¿Cargamos 3,5?");
});

test("una cantidad vacía es inválida, con el texto de ayuda", () => {
  const r = validar("", true);
  assert.equal(r.tipo, "invalida");
  assert.equal(r.motivo, "Escribí una cantidad, por ejemplo 24 o 3,5");
});

test("una cantidad que no es número es inválida", () => {
  assert.equal(validar("abc", true).tipo, "invalida");
});

test("una cantidad negativa es inválida: restar existe como anulación", () => {
  const r = validar("-1", true);
  assert.equal(r.tipo, "invalida");
  assert.equal(r.motivo, "La cantidad no puede ser negativa");
});

test("cero es una cantidad válida: el estante estaba vacío", () => {
  assert.deepEqual(validar("0", true), { tipo: "valida", milesimas: 0 });
});

test("una cantidad enorme explica el desborde y no pide «escribí una cantidad»", () => {
  const r = validar("99999999999", false);
  assert.equal(r.tipo, "invalida");
  assert.equal(r.motivo, "Esa cantidad es demasiado grande");
});

test("acepta el punto y la coma como decimal", () => {
  assert.equal(validar("3.5", true).milesimas, 3500);
  assert.equal(validar("3,5", true).milesimas, 3500);
});
