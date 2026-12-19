import test from "node:test";
import assert from "node:assert/strict";
import { crearCliente, ErrorDeServidor } from "../datos/cliente.js";
import { fetchFalso } from "./ayudas.js";

const ok = (cuerpo) => ({ estado: 200, cuerpo });

test("manda el token en X-Token y saca la barra final de la dirección", async () => {
  const f = fetchFalso([ok({ operario: { id: 1, nombre: "Ana" } })]);
  const cliente = crearCliente("https://10.0.0.5:8443/", "tok123", f);

  await cliente.vincular();

  assert.equal(f.pedidos[0].url, "https://10.0.0.5:8443/api/dispositivo/vincular");
  assert.equal(f.pedidos[0].metodo, "POST");
  assert.equal(f.pedidos[0].encabezados["X-Token"], "tok123");
});

test("pide el maestro y las ubicaciones por GET", async () => {
  const f = fetchFalso([ok({ articulos: [] })]);
  const cliente = crearCliente("https://x", "t", f);

  await cliente.maestro();
  await cliente.misUbicaciones();
  await cliente.operarios();

  assert.deepEqual(f.pedidos.map((p) => [p.metodo, p.url.replace("https://x", "")]), [
    ["GET", "/api/dispositivo/maestro"],
    ["GET", "/api/dispositivo/mis-ubicaciones"],
    ["GET", "/api/dispositivo/operarios"],
  ]);
});

test("identificar manda nombre y pin", async () => {
  const f = fetchFalso([ok({ token: "nuevo" })]);

  await crearCliente("https://x", "t", f).identificar("Ana", "1234");

  assert.deepEqual(JSON.parse(f.pedidos[0].cuerpo), { nombre: "Ana", pin: "1234" });
});

test("enviarConteos manda el lote con los nombres del contrato", async () => {
  const f = fetchFalso([ok({ registrados: 1, duplicados: 0, rechazados: [] })]);
  const evento = {
    uuid: "u1", codigo: "779", cantidad: 3500,
    timestampDispositivo: "2026-12-18T10:00:00Z", ubicacionReal: "P-9", observaciones: "otro estante",
  };

  const respuesta = await crearCliente("https://x", "t", f).enviarConteos([evento]);

  assert.equal(respuesta.registrados, 1);
  assert.deepEqual(JSON.parse(f.pedidos[0].cuerpo), {
    conteos: [{
      uuid: "u1", codigo: "779", cantidad: 3500,
      timestamp_dispositivo: "2026-12-18T10:00:00Z", ubicacion_real: "P-9", observaciones: "otro estante",
    }],
  });
});

test("enviarConteos no manda campos vacíos", async () => {
  const f = fetchFalso([ok({ registrados: 1, duplicados: 0, rechazados: [] })]);
  const evento = { uuid: "u1", codigo: "779", cantidad: 1000, timestampDispositivo: "2026-12-18T10:00:00Z" };

  await crearCliente("https://x", "t", f).enviarConteos([evento]);

  assert.deepEqual(Object.keys(JSON.parse(f.pedidos[0].cuerpo).conteos[0]).sort(),
    ["cantidad", "codigo", "timestamp_dispositivo", "uuid"]);
});

async function falla(estado, cuerpo) {
  const f = fetchFalso([{ estado, cuerpo }]);
  try {
    await crearCliente("https://x", "t", f).maestro();
  } catch (error) {
    return error;
  }
  assert.fail("tendría que haber fallado");
}

test("un 422 y un 500 son reintentables", async () => {
  for (const estado of [422, 500, 503]) {
    const error = await falla(estado, { detail: "x" });
    assert.ok(error instanceof ErrorDeServidor);
    assert.equal(error.reintentable, true, `estado ${estado}`);
    assert.equal(error.contenidoRechazado, false);
  }
});

test("un 401 no es reintentable y pide volver a vincular", async () => {
  const error = await falla(401, { detail: "Token de operario inválido" });

  assert.equal(error.reintentable, false);
  assert.equal(error.estado, 401);
  assert.equal(error.message, "Este celular ya no está vinculado. Escaneá de nuevo el QR del panel.");
});

test("un 409 dice que el inventario está cerrado y no es reintentable", async () => {
  const error = await falla(409, { detail: "No hay ningún proyecto abierto" });

  assert.equal(error.reintentable, false);
  assert.equal(error.message, "El inventario está cerrado. No se pueden cargar más conteos.");
});

test("un 400 con detalle muestra la explicación del servidor y cuenta como contenido rechazado", async () => {
  const error = await falla(400, { detail: "Ese operario necesita un PIN" });

  assert.equal(error.reintentable, false);
  assert.equal(error.contenidoRechazado, true);
  assert.equal(error.message, "Ese operario necesita un PIN");
});

test("un 400 sin detalle legible no cuenta como contenido rechazado", async () => {
  const error = await falla(400, "<html>portal</html>");

  assert.equal(error.contenidoRechazado, false);
  assert.equal(error.message, "El servidor rechazó el pedido.");
});

test("una red cortada es reintentable", async () => {
  const f = fetchFalso([new TypeError("Failed to fetch")]);

  await assert.rejects(
    () => crearCliente("https://x", "t", f).maestro(),
    (error) => error instanceof ErrorDeServidor && error.reintentable === true && error.estado === 0,
  );
});

test("una respuesta que no es JSON no es reintentable", async () => {
  const f = fetchFalso([{ estado: 200, cuerpo: "<html>portal cautivo</html>" }]);

  await assert.rejects(
    () => crearCliente("https://x", "t", f).maestro(),
    (error) => error instanceof ErrorDeServidor && error.reintentable === false,
  );
});

test("un pedido que nunca contesta se corta y se trata como falta de conexión", async () => {
  const colgado = (url, opciones) => new Promise((_, rechazar) => {
    opciones.signal.addEventListener("abort", () => rechazar(new Error("abortado")));
  });
  const cliente = crearCliente("https://x", "t", colgado, { tiempoMaximoMs: 30 });

  await assert.rejects(cliente.vincular(), (error) => {
    assert.equal(error.message, "Sin conexión con el servidor. Se va a reintentar solo.");
    assert.equal(error.reintentable, true);
    return true;
  });
});

test("enviarConteos manda articulo_id cuando el operario eligió la línea", async () => {
  const f = fetchFalso([ok({ registrados: 1, duplicados: 0, rechazados: [] })]);
  const evento = {
    uuid: "u1", codigo: "G-1", cantidad: 1000, timestampDispositivo: "2026-12-18T10:00:00Z", articuloId: 11,
  };

  await crearCliente("https://x", "t", f).enviarConteos([evento]);

  assert.equal(JSON.parse(f.pedidos[0].cuerpo).conteos[0].articulo_id, 11);
});
