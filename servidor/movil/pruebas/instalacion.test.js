import test from "node:test";
import assert from "node:assert/strict";
import { debeAvisarInstalacion } from "../nucleo/instalacion.js";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Version/17.4 Mobile/15E148 Safari/604.1";
const IPAD = "Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Version/17.4 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/124 Mobile Safari/537.36";
const ESCRITORIO = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36";

test("en Safari de iPhone, sin instalar, avisa", () => {
  assert.equal(debeAvisarInstalacion({ standalone: false, userAgent: IPHONE }), true);
  assert.equal(debeAvisarInstalacion({ standalone: false, userAgent: IPAD }), true);
});

test("ya instalada en la pantalla de inicio, no avisa", () => {
  assert.equal(debeAvisarInstalacion({ standalone: true, userAgent: IPHONE }), false);
});

test("fuera de iOS no avisa: ahí el aviso no corresponde", () => {
  assert.equal(debeAvisarInstalacion({ standalone: false, userAgent: ANDROID }), false);
  assert.equal(debeAvisarInstalacion({ standalone: false, userAgent: ESCRITORIO }), false);
});

test("un standalone indefinido (Safari de escritorio) cuenta como no instalada solo en iOS", () => {
  assert.equal(debeAvisarInstalacion({ standalone: undefined, userAgent: IPHONE }), true);
  assert.equal(debeAvisarInstalacion({ standalone: undefined, userAgent: ESCRITORIO }), false);
});
