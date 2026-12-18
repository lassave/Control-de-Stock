import test from "node:test";
import assert from "node:assert/strict";
import { aMilesimas, aTexto } from "../nucleo/cantidades.js";

// Los mismos casos que CantidadesTest.kt y servidor/tests/test_cantidades.py:
// si los tres lados no convierten igual, aparecen diferencias inexplicables.

test("convierte texto a milésimas", () => {
  const casos = {
    "24": 24000, "0": 0, "3,5": 3500, "3.5": 3500, "0,001": 1,
    "1.234,56": 1234560, "1,234.56": 1234560, "  12  ": 12000, "-4": -4000,
  };
  for (const [texto, esperado] of Object.entries(casos)) {
    assert.equal(aMilesimas(texto), esperado, `convirtiendo «${texto}»`);
  }
});

test("acepta miles agrupados sin decimales", () => {
  assert.equal(aMilesimas("1.234.567"), 1234567000);
  assert.equal(aMilesimas("1,234,567"), 1234567000);
});

test("redondea los decimales sobrantes en vez de truncar", () => {
  assert.equal(aMilesimas("1,2345"), 1235);
  assert.equal(aMilesimas("1,2344"), 1234);
  assert.equal(aMilesimas("0,0005"), 1);
  assert.equal(aMilesimas("0,0004"), 0);
});

test("rechaza lo que no es una cantidad", () => {
  const invalidos = [
    "", "   ", "abc", "1,2,3", ".", ",", "-", "-,", "1 2", "1.23.456",
    "inf", "-inf", "nan", "1e3", "1_000",
  ];
  for (const texto of invalidos) {
    assert.throws(() => aMilesimas(texto), Error, `«${texto}» tendría que ser rechazado`);
  }
});

test("rechaza cantidades que no entran en un entero de 32 bits, con causa desborde", () => {
  for (const texto of ["2147483,648", "3000000", "-3000000", "9999999999"]) {
    assert.throws(
      () => aMilesimas(texto),
      (error) => error.causa === "desborde",
      `«${texto}» tendría que desbordar`,
    );
  }
});

test("un texto que no es cantidad no lleva la causa desborde", () => {
  assert.throws(() => aMilesimas("abc"), (error) => error.causa !== "desborde");
});

test("convierte los extremos del rango sin darse vuelta", () => {
  assert.equal(aMilesimas("2147483,647"), 2147483647);
  assert.equal(aMilesimas("-2147483,648"), -2147483648);
  assert.equal(aTexto(2147483647), "2147483,647");
  assert.equal(aTexto(-2147483648), "-2147483,648");
});

test("convierte milésimas a texto", () => {
  const casos = new Map([
    [24000, "24"], [0, "0"], [3500, "3,5"], [1, "0,001"], [1234560, "1234,56"], [-4000, "-4"],
  ]);
  for (const [milesimas, esperado] of casos) assert.equal(aTexto(milesimas), esperado);
});

test("la ida y vuelta no pierde precisión", () => {
  for (const texto of ["24", "3,5", "0,001", "999999,999"]) {
    assert.equal(aTexto(aMilesimas(texto)), texto);
  }
});

test("sumar decimales es exacto", () => {
  let total = 0;
  for (let i = 0; i < 10; i++) total += aMilesimas("0,1");
  assert.equal(total, aMilesimas("1"));
});
