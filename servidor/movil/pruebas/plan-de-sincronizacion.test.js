import test from "node:test";
import assert from "node:assert/strict";
import {
  aEnviar, aplicar, anulacionesSinDestino, pendientes,
} from "../nucleo/plan-de-sincronizacion.js";

const evento = (uuid, extra = {}) => ({
  uuid, codigo: "7790001001234", cantidad: 1000,
  timestampDispositivo: "2026-08-11T10:00:00Z", ...extra,
});
const local = (uuid, estadoSync = "pendiente", extra = {}) => ({
  evento: evento(uuid, extra.evento), estadoSync, motivoRechazo: extra.motivoRechazo ?? null,
});

test("manda solo los pendientes, en el orden en que se cargaron", () => {
  const locales = [local("a"), local("b", "enviado"), local("c"), local("d", "rechazado")];

  assert.deepEqual(aEnviar(locales).map((e) => e.uuid), ["a", "c"]);
});

test("retiene los uuids que dependen de algo que todavía no llegó", () => {
  const locales = [local("a"), local("b")];

  assert.deepEqual(aEnviar(locales, new Set(["a"])).map((e) => e.uuid), ["b"]);
});

test("descarta la anulación de un conteo que el servidor nunca aceptó", () => {
  // Si no, la cola gira para siempre y el indicador de pendientes no baja a cero.
  const locales = [
    local("malo", "rechazado"),
    local("anula", "pendiente", { evento: { anulaUuid: "malo" } }),
  ];

  assert.deepEqual(aEnviar(locales), []);
});

test("la anulación de un conteo válido sí se manda", () => {
  const locales = [
    local("bueno", "enviado"),
    local("anula", "pendiente", { evento: { anulaUuid: "bueno" } }),
  ];

  assert.deepEqual(aEnviar(locales).map((e) => e.uuid), ["anula"]);
});

test("anulacionesSinDestino las cierra como rechazadas con su motivo", () => {
  const locales = [
    local("malo", "rechazado"),
    local("anula", "pendiente", { evento: { anulaUuid: "malo" } }),
  ];

  const cerradas = anulacionesSinDestino(locales);

  assert.equal(cerradas.length, 1);
  assert.equal(cerradas[0].evento.uuid, "anula");
  assert.equal(cerradas[0].estadoSync, "rechazado");
  assert.equal(cerradas[0].motivoRechazo, "El conteo que anula nunca entró al servidor");
});

test("pendientes cuenta solo lo que falta enviar", () => {
  const locales = [local("a"), local("b", "enviado"), local("c", "rechazado"), local("d")];

  assert.equal(pendientes(locales), 2);
});

test("aplicar da por enviado todo lo que no vino rechazado", () => {
  const enviados = [evento("a"), evento("b")];

  const resueltos = aplicar(enviados, { registrados: 2, duplicados: 0, rechazados: [] });

  assert.deepEqual(resueltos.map((r) => r.estadoSync), ["enviado", "enviado"]);
});

test("aplicar deja rechazado, con motivo, lo que el servidor rechazó para siempre", () => {
  const enviados = [evento("a"), evento("b")];
  const respuesta = {
    registrados: 1, duplicados: 0,
    rechazados: [{ uuid: "b", motivo: "Código desconocido: x", reintentable: false }],
  };

  const [a, b] = aplicar(enviados, respuesta);

  assert.equal(a.estadoSync, "enviado");
  assert.equal(b.estadoSync, "rechazado");
  assert.equal(b.motivoRechazo, "Código desconocido: x");
});

test("aplicar deja pendiente, con motivo, lo reintentable", () => {
  const respuesta = {
    registrados: 0, duplicados: 0,
    rechazados: [{ uuid: "a", motivo: "Intentá de nuevo", reintentable: true }],
  };

  const [a] = aplicar([evento("a")], respuesta);

  assert.equal(a.estadoSync, "pendiente");
  assert.equal(a.motivoRechazo, "Intentá de nuevo");
});
