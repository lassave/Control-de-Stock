import test from "node:test";
import assert from "node:assert/strict";
import { linternaSoportada } from "../nucleo/linterna.js";

test("la linterna se ofrece solo si la cámara declara que la tiene", () => {
  assert.equal(linternaSoportada({ torch: true }), true);
});

test("sin esa capacidad no se ofrece: un botón que no hace nada confunde", () => {
  assert.equal(linternaSoportada({}), false);
  assert.equal(linternaSoportada({ torch: false }), false);
  assert.equal(linternaSoportada(undefined), false);
  assert.equal(linternaSoportada(null), false);
});
