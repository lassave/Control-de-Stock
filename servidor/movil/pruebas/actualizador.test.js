import test from "node:test";
import assert from "node:assert/strict";
import { crearActualizador } from "../datos/actualizador.js";
import { crearAlmacen } from "../datos/almacen.js";
import { crearCliente } from "../datos/cliente.js";
import { adaptadorEnMemoria, fetchFalso } from "./ayudas.js";

const MAESTRO = { proyecto_id: 1, articulos: [{ id: 1 }], codigos: [], unidades: [] };
const UBICACIONES = {
  pasada_id: 5, pasada_numero: 2, pasada_etiqueta: "Conteo 2", es_parcial: true,
  articulos_permitidos: [1], ubicaciones: ["P-1"],
};

async function armar(respuestas) {
  const almacen = crearAlmacen(adaptadorEnMemoria());
  await almacen.guardarVinculacion({
    url: "https://x", token: "t", operario: { id: 1, nombre: "Ana" },
    proyecto: { id: 1, nombre: "P" }, pasada: { id: 1, numero: 1, etiqueta: "Conteo 1" },
  });
  const f = fetchFalso(respuestas);
  const actualizador = crearActualizador({ almacen, crearCliente: (u, t) => crearCliente(u, t, f) });
  return { almacen, actualizador, f };
}

test("baja el maestro y la asignación y los guarda", async () => {
  const { almacen, actualizador } = await armar([
    { estado: 200, cuerpo: MAESTRO }, { estado: 200, cuerpo: UBICACIONES },
  ]);

  const r = await actualizador.actualizar();

  assert.deepEqual(r, { ok: true });
  assert.deepEqual(await almacen.maestro(), MAESTRO);
  assert.deepEqual(await almacen.asignacion(), UBICACIONES);
});

test("la pasada de la vinculación se actualiza con la de la asignación", async () => {
  const { almacen, actualizador } = await armar([
    { estado: 200, cuerpo: MAESTRO }, { estado: 200, cuerpo: UBICACIONES },
  ]);

  await actualizador.actualizar();

  const v = await almacen.vinculacion();
  assert.deepEqual(v.pasada, { id: 5, numero: 2, etiqueta: "Conteo 2" });
  assert.equal(v.token, "t");
});

test("sin señal no toca lo que ya tenía guardado y devuelve el motivo", async () => {
  const { almacen, actualizador } = await armar([new TypeError("Failed to fetch")]);
  await almacen.guardarMaestro({ viejo: true });
  await almacen.guardarAsignacion({ vieja: true });

  const r = await actualizador.actualizar();

  assert.equal(r.ok, false);
  assert.equal(r.detalle, "Sin conexión con el servidor. Se va a reintentar solo.");
  assert.deepEqual(await almacen.maestro(), { viejo: true });
  assert.deepEqual(await almacen.asignacion(), { vieja: true });
});

test("un 409 en las ubicaciones no pisa el reparto que ya había bajado", async () => {
  const { almacen, actualizador } = await armar([
    { estado: 200, cuerpo: MAESTRO }, { estado: 409, cuerpo: { detail: "El conteo no está abierto" } },
  ]);
  await almacen.guardarAsignacion({ vieja: true });

  const r = await actualizador.actualizar();

  assert.equal(r.ok, false);
  assert.deepEqual(await almacen.asignacion(), { vieja: true });
});

test("sin vinculación no hace nada", async () => {
  const almacen = crearAlmacen(adaptadorEnMemoria());
  const f = fetchFalso([{ estado: 200, cuerpo: {} }]);
  const a = crearActualizador({ almacen, crearCliente: (u, t) => crearCliente(u, t, f) });

  assert.deepEqual(await a.actualizar(), { ok: false, detalle: "Este celular no está vinculado." });
  assert.equal(f.pedidos.length, 0);
});
