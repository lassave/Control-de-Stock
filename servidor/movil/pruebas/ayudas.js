// Ayudas solo para las pruebas: un adaptador de almacenamiento en memoria y un
// fetch falso que graba los pedidos. No se cargan desde la web.

export function adaptadorEnMemoria() {
  const almacenes = new Map();
  const de = (nombre) => {
    if (!almacenes.has(nombre)) almacenes.set(nombre, new Map());
    return almacenes.get(nombre);
  };
  return {
    async leer(almacen, clave) {
      const v = de(almacen).get(clave);
      return v === undefined ? null : structuredClone(v);
    },
    async escribir(almacen, clave, valor) {
      de(almacen).set(clave, structuredClone(valor));
    },
    async todos(almacen) {
      return [...de(almacen).values()].map((v) => structuredClone(v));
    },
    async borrar(almacen, clave) {
      de(almacen).delete(clave);
    },
  };
}

// Respuesta mínima con la forma de fetch. `respuestas` es una lista de
// {estado, cuerpo} (o un Error para simular que se cortó la red).
export function fetchFalso(respuestas) {
  const pedidos = [];
  const siguiente = [...respuestas];
  const fn = async (url, opciones = {}) => {
    pedidos.push({ url, metodo: opciones.method ?? "GET", encabezados: opciones.headers ?? {}, cuerpo: opciones.body });
    const r = siguiente.length > 1 ? siguiente.shift() : siguiente[0];
    if (r instanceof Error) throw r;
    const texto = typeof r.cuerpo === "string" ? r.cuerpo : JSON.stringify(r.cuerpo ?? {});
    return { ok: r.estado >= 200 && r.estado < 300, status: r.estado, text: async () => texto };
  };
  fn.pedidos = pedidos;
  return fn;
}
