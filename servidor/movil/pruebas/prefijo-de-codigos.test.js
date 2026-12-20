import test from "node:test";
import assert from "node:assert/strict";
import { prefijoDeCodigos } from "../nucleo/prefijo-de-codigos.js";

test("códigos con una letra y un guion en común dan ese prefijo", () => {
  assert.equal(prefijoDeCodigos(["G-042481", "G-042482", "G-418612"]), "G-");
});

test("el prefijo no incluye los dígitos", () => {
  assert.equal(prefijoDeCodigos(["G-042481"]), "G-");
  assert.equal(prefijoDeCodigos(["ABC-12-3", "ABC-12-4"]), "ABC-");
});

test("códigos solo numéricos no tienen prefijo", () => {
  assert.equal(prefijoDeCodigos(["7790001", "7790002"]), "");
});

test("sin códigos no hay prefijo", () => {
  assert.equal(prefijoDeCodigos([]), "");
});

test("un código suelto de otro estilo, como un alta rápida, no cambia el prefijo", () => {
  const codigos = Array.from({ length: 20 }, (_, i) => `G-0000${i}`).concat(["7799999"]);

  assert.equal(prefijoDeCodigos(codigos), "G-");
});

test("si ningún prefijo domina, no se pone ninguno", () => {
  assert.equal(prefijoDeCodigos(["G-1", "H-2", "K-3", "7790"]), "");
});

test("el mismo código repetido en varias líneas pesa una sola vez", () => {
  const codigos = ["G-1", "G-1", "G-1", "G-1", "7790001", "7790002", "7790003"];

  assert.equal(prefijoDeCodigos(codigos), "");
});
