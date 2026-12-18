import test from "node:test";
import assert from "node:assert/strict";
import { conTiempo } from "../nucleo/con-tiempo.js";

test("devuelve lo que la promesa resuelve si llega a tiempo", async () => {
  assert.equal(await conTiempo(Promise.resolve(7), 50, "tarda"), 7);
});

test("si no llega a tiempo, falla con el mensaje dado", async () => {
  const nunca = new Promise(() => {});

  await assert.rejects(conTiempo(nunca, 20, "No se pudo guardar en el teléfono."), {
    message: "No se pudo guardar en el teléfono.",
  });
});

test("si la promesa falla antes, conserva su error", async () => {
  await assert.rejects(conTiempo(Promise.reject(new Error("roto")), 50, "tarda"), { message: "roto" });
});
