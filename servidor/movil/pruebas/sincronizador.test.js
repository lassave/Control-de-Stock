import test from "node:test";
import assert from "node:assert/strict";
import { crearSincronizador } from "../datos/sincronizador.js";
import { crearAlmacen } from "../datos/almacen.js";
import { crearCliente } from "../datos/cliente.js";
import { adaptadorEnMemoria, fetchFalso } from "./ayudas.js";

const evento = (uuid, extra = {}) => ({
  uuid, codigo: "779", cantidad: 1000, timestampDispositivo: "2026-12-18T10:00:00Z", ...extra,
});

async function armar(respuestas, { vinculado = true, uuids = ["a", "b"] } = {}) {
  const almacen = crearAlmacen(adaptadorEnMemoria());
  if (vinculado) await almacen.guardarVinculacion({ url: "https://x", token: "t" });
  for (const u of uuids) await almacen.agregarConteo(evento(u));
  const f = fetchFalso(respuestas);
  const sincronizador = crearSincronizador({
    almacen,
    crearCliente: (url, token) => crearCliente(url, token, f),
  });
  return { almacen, f, sincronizador };
}

const estados = async (almacen) => (await almacen.conteos()).map((c) => c.estadoSync);

test("sube los pendientes y los marca enviados", async () => {
  const { almacen, sincronizador, f } = await armar([{ estado: 200, cuerpo: { registrados: 2, duplicados: 0, rechazados: [] } }]);

  const r = await sincronizador.sincronizar();

  assert.deepEqual(r, { enviados: 2, rechazados: 0, huboError: false });
  assert.deepEqual(await estados(almacen), ["enviado", "enviado"]);
  assert.equal(JSON.parse(f.pedidos[0].cuerpo).conteos.length, 2);
});

test("un rechazo definitivo queda rechazado, con su motivo", async () => {
  const cuerpo = { registrados: 1, duplicados: 0, rechazados: [{ uuid: "b", motivo: "Código desconocido: 779", reintentable: false }] };
  const { almacen, sincronizador } = await armar([{ estado: 200, cuerpo }]);

  const r = await sincronizador.sincronizar();

  assert.deepEqual([r.enviados, r.rechazados], [1, 1]);
  const [a, b] = await almacen.conteos();
  assert.equal(a.estadoSync, "enviado");
  assert.equal(b.estadoSync, "rechazado");
  assert.equal(b.motivoRechazo, "Código desconocido: 779");
});

test("un 422 deja todo pendiente y avisa que hubo un error", async () => {
  const { almacen, sincronizador } = await armar([{ estado: 422, cuerpo: { detail: "El pedido llegó incompleto." } }]);

  const r = await sincronizador.sincronizar();

  assert.equal(r.huboError, true);
  assert.deepEqual(await estados(almacen), ["pendiente", "pendiente"]);
});

test("un corte de red deja todo pendiente y el siguiente intento lo sube", async () => {
  const { almacen, sincronizador } = await armar([
    new TypeError("Failed to fetch"),
    { estado: 200, cuerpo: { registrados: 2, duplicados: 0, rechazados: [] } },
  ]);

  const primero = await sincronizador.sincronizar();
  assert.equal(primero.huboError, true);
  assert.deepEqual(await estados(almacen), ["pendiente", "pendiente"]);

  const segundo = await sincronizador.sincronizar();
  assert.equal(segundo.enviados, 2);
  assert.deepEqual(await estados(almacen), ["enviado", "enviado"]);
});

test("un 401 deja todo pendiente y dice que el celular ya no está vinculado", async () => {
  const { almacen, sincronizador } = await armar([{ estado: 401, cuerpo: { detail: "Token de operario inválido" } }]);

  const r = await sincronizador.sincronizar();

  assert.equal(r.huboError, true);
  assert.equal(r.detalle, "Este celular ya no está vinculado. Escaneá de nuevo el QR del panel.");
  assert.deepEqual(await estados(almacen), ["pendiente", "pendiente"]);
});

test("un 409 deja todo pendiente y no pierde la cola", async () => {
  const { almacen, sincronizador } = await armar([{ estado: 409, cuerpo: { detail: "No hay ningún proyecto abierto" } }]);

  const r = await sincronizador.sincronizar();

  assert.equal(r.huboError, true);
  assert.equal(r.detalle, "El inventario está cerrado. No se pueden cargar más conteos.");
  assert.deepEqual(await estados(almacen), ["pendiente", "pendiente"]);
});

test("sin vinculación no hace nada ni da error", async () => {
  const { sincronizador, f } = await armar([{ estado: 200, cuerpo: {} }], { vinculado: false });

  const r = await sincronizador.sincronizar();

  assert.deepEqual(r, { enviados: 0, rechazados: 0, huboError: false });
  assert.equal(f.pedidos.length, 0);
});

test("sin pendientes no llama al servidor", async () => {
  const { sincronizador, f } = await armar([{ estado: 200, cuerpo: {} }], { uuids: [] });

  const r = await sincronizador.sincronizar();

  assert.deepEqual(r, { enviados: 0, rechazados: 0, huboError: false });
  assert.equal(f.pedidos.length, 0);
});

test("mandar dos veces el mismo lote no duplica: el uuid viaja igual", async () => {
  const { sincronizador, f } = await armar([
    new TypeError("Failed to fetch"),
    { estado: 200, cuerpo: { registrados: 0, duplicados: 2, rechazados: [] } },
  ]);

  await sincronizador.sincronizar();
  await sincronizador.sincronizar();

  const uuids = (i) => JSON.parse(f.pedidos[i].cuerpo).conteos.map((c) => c.uuid);
  assert.deepEqual(uuids(0), ["a", "b"]);
  assert.deepEqual(uuids(1), ["a", "b"]);
});

test("nunca borra ni edita un conteo: solo cambia su estado", async () => {
  const { almacen, sincronizador } = await armar([{ estado: 200, cuerpo: { registrados: 2, duplicados: 0, rechazados: [] } }]);

  await sincronizador.sincronizar();

  const [a] = await almacen.conteos();
  assert.deepEqual(a.evento, evento("a"));
});
