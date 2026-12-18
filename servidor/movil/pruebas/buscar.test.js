import test from "node:test";
import assert from "node:assert/strict";
import { buscar, plegar } from "../nucleo/buscar.js";

const articulos = [
  { id: 1, idOrden: 1, sku: "TOR-14", descripcion: "Tornillo 1/4", codigos: ["7791"] },
  { id: 2, idOrden: 2, sku: "CAN-34", descripcion: "CAÑO 3/4 <PVC>", codigos: ["7792", "7793"] },
  { id: 3, idOrden: 3, sku: "ACE-9", descripcion: "Aceite girasol 900ml", codigos: [] },
];

test("pliega mayúsculas y tildes: «cano» encuentra «CAÑO»", () => {
  assert.equal(plegar("CAÑO Áéíóú"), "cano aeiou");
  assert.deepEqual(buscar(articulos, "cano").map((a) => a.id), [2]);
});

test("busca por SKU, por descripción y por código de barras", () => {
  assert.deepEqual(buscar(articulos, "tor-14").map((a) => a.id), [1]);
  assert.deepEqual(buscar(articulos, "girasol").map((a) => a.id), [3]);
  assert.deepEqual(buscar(articulos, "7793").map((a) => a.id), [2]);
});

test("sin resultados devuelve una lista vacía", () => {
  assert.deepEqual(buscar(articulos, "zzz"), []);
});

test("un texto vacío o de espacios no devuelve todo el maestro", () => {
  assert.deepEqual(buscar(articulos, ""), []);
  assert.deepEqual(buscar(articulos, "   "), []);
});

test("devuelve como mucho 50 resultados, en el orden del maestro", () => {
  const muchos = Array.from({ length: 80 }, (_, i) => ({
    id: i + 1, idOrden: 80 - i, sku: `X${i}`, descripcion: "pieza", codigos: [],
  }));

  const r = buscar(muchos, "pieza");

  assert.equal(r.length, 50);
  assert.ok(r.every((a, i) => i === 0 || r[i - 1].idOrden <= a.idOrden));
});
