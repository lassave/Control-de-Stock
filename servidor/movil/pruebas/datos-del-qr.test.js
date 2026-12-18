import test from "node:test";
import assert from "node:assert/strict";
import { leerQr } from "../nucleo/datos-del-qr.js";

test("lee el QR del panel con la dirección y el token", () => {
  const datos = leerQr('{"u":"http://172.16.11.12:8000","t":"abc123"}');

  assert.deepEqual(datos, { url: "http://172.16.11.12:8000", token: "abc123" });
});

test("un QR de otra cosa devuelve null", () => {
  // La cámara está siempre activa: lee etiquetas, QR de wifi y lo que haya en la pared.
  assert.equal(leerQr("WIFI:T:WPA;S:casa;P:clave;;"), null);
  assert.equal(leerQr("7790001001234"), null);
  assert.equal(leerQr(""), null);
  assert.equal(leerQr("[1,2,3]"), null);
  assert.equal(leerQr("null"), null);
});

test("un QR al que le falta la dirección o el token devuelve null", () => {
  assert.equal(leerQr('{"u":"http://x"}'), null);
  assert.equal(leerQr('{"t":"abc"}'), null);
  assert.equal(leerQr('{"u":"","t":"abc"}'), null);
  assert.equal(leerQr('{"u":"http://x","t":"  "}'), null);
});
