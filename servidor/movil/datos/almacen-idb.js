// El adaptador de almacenamiento sobre IndexedDB. No se prueba con node (no hay
// IndexedDB): se verifica en el iPhone. Mantenerlo mínimo es lo que lo hace seguro.
//
// Dos almacenes de clave simple: «datos» (vinculación, maestro, asignación) y
// «conteos» (una fila por uuid).

const NOMBRE = "control-de-stock";
const VERSION = 1;
const ALMACENES = ["datos", "conteos"];

function abrir() {
  return new Promise((resolver, rechazar) => {
    const pedido = indexedDB.open(NOMBRE, VERSION);
    pedido.onupgradeneeded = () => {
      for (const nombre of ALMACENES) {
        if (!pedido.result.objectStoreNames.contains(nombre)) pedido.result.createObjectStore(nombre);
      }
    };
    pedido.onsuccess = () => resolver(pedido.result);
    pedido.onerror = () => rechazar(pedido.error);
  });
}

function pedir(db, almacen, modo, accion) {
  return new Promise((resolver, rechazar) => {
    const tx = db.transaction(almacen, modo);
    const resultado = accion(tx.objectStore(almacen));
    tx.oncomplete = () => resolver(resultado.result);
    tx.onerror = () => rechazar(tx.error);
    tx.onabort = () => rechazar(tx.error);
  });
}

export function adaptadorIdb() {
  const db = abrir();
  return {
    async leer(almacen, clave) {
      const v = await pedir(await db, almacen, "readonly", (s) => s.get(clave));
      return v === undefined ? null : v;
    },
    async escribir(almacen, clave, valor) {
      await pedir(await db, almacen, "readwrite", (s) => s.put(valor, clave));
    },
    async todos(almacen) {
      return pedir(await db, almacen, "readonly", (s) => s.getAll());
    },
    async borrar(almacen, clave) {
      await pedir(await db, almacen, "readwrite", (s) => s.delete(clave));
    },
  };
}
