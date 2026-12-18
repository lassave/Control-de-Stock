import test from "node:test";
import assert from "node:assert/strict";
import { crearAlmacen } from "../datos/almacen.js";
import { adaptadorEnMemoria } from "./ayudas.js";

const nuevo = () => crearAlmacen(adaptadorEnMemoria());
const evento = (uuid) => ({ uuid, codigo: "779", cantidad: 1000, timestampDispositivo: "2026-12-18T10:00:00Z" });

test("sin vinculación devuelve null", async () => {
  assert.equal(await nuevo().vinculacion(), null);
});

test("guarda y lee la vinculación", async () => {
  const almacen = nuevo();
  const v = { url: "https://x", token: "t", operario: { id: 1, nombre: "Ana" }, proyecto: { id: 2, nombre: "P" } };

  await almacen.guardarVinculacion(v);

  assert.deepEqual(await almacen.vinculacion(), v);
});

test("guarda y lee el maestro y la asignación", async () => {
  const almacen = nuevo();

  await almacen.guardarMaestro({ articulos: [{ id: 1 }], codigos: [] });
  await almacen.guardarAsignacion({ ubicaciones: ["P-1"], es_parcial: false });

  assert.deepEqual(await almacen.maestro(), { articulos: [{ id: 1 }], codigos: [] });
  assert.deepEqual(await almacen.asignacion(), { ubicaciones: ["P-1"], es_parcial: false });
});

test("un conteo nuevo nace pendiente y se conserva el orden de carga", async () => {
  const almacen = nuevo();

  await almacen.agregarConteo(evento("a"));
  await almacen.agregarConteo(evento("b"));
  await almacen.agregarConteo(evento("c"));

  const todos = await almacen.conteos();
  assert.deepEqual(todos.map((c) => c.evento.uuid), ["a", "b", "c"]);
  assert.ok(todos.every((c) => c.estadoSync === "pendiente"));
});

test("marcar un conteo cambia su estado y deja el motivo", async () => {
  const almacen = nuevo();
  await almacen.agregarConteo(evento("a"));

  await almacen.marcarConteo("a", "rechazado", "Código desconocido: x");

  const [c] = await almacen.conteos();
  assert.equal(c.estadoSync, "rechazado");
  assert.equal(c.motivoRechazo, "Código desconocido: x");
  assert.equal(c.evento.cantidad, 1000, "marcar no toca el conteo, solo su estado");
});

test("agregar dos veces el mismo uuid no duplica", async () => {
  const almacen = nuevo();

  await almacen.agregarConteo(evento("a"));
  await almacen.agregarConteo(evento("a"));

  assert.equal((await almacen.conteos()).length, 1);
});

test("marcar un uuid que no existe no inventa un conteo", async () => {
  const almacen = nuevo();

  await almacen.marcarConteo("fantasma", "enviado", null);

  assert.deepEqual(await almacen.conteos(), []);
});

test("desvincular borra la vinculación pero conserva los conteos pendientes", async () => {
  const almacen = nuevo();
  await almacen.guardarVinculacion({ url: "https://x", token: "t" });
  await almacen.agregarConteo(evento("a"));

  await almacen.borrarVinculacion();

  assert.equal(await almacen.vinculacion(), null);
  assert.equal((await almacen.conteos()).length, 1);
});

test("un conteo guarda a qué artículo y a qué pasada pertenece", async () => {
  const almacen = nuevo();

  await almacen.agregarConteo(evento("a"), { articuloId: 7, pasadaId: 3 });

  const [c] = await almacen.conteos();
  assert.equal(c.articuloId, 7);
  assert.equal(c.pasadaId, 3);
});
