// Service worker de la web del celular: guarda la aplicación para que abra sin
// señal. El maestro y los conteos NO se guardan acá sino en IndexedDB (almacen).
//
// Estrategia: responde desde lo guardado y, si hay red, lo renueva por detrás
// (stale-while-revalidate). Sin señal abre al instante; con señal, la versión
// nueva queda lista para la próxima apertura. Cambiar CACHE al cambiar la lista
// de archivos descarta lo viejo.
//
// Nada de /api/ pasa por acá: solo se atiende lo que cuelga de /m/.

const CACHE = "control-de-stock-movil-v6";

const ARCHIVOS = [
  "/m/",
  "/m/app.js",
  "/m/estilos.css",
  "/m/manifest.webmanifest",
  "/m/camara/escaner.js",
  "/m/datos/actualizador.js",
  "/m/datos/almacen-idb.js",
  "/m/datos/almacen.js",
  "/m/datos/cliente.js",
  "/m/datos/sincronizador.js",
  "/m/iconos/icono-180.png",
  "/m/iconos/icono-192.png",
  "/m/iconos/icono-512.png",
  "/m/nucleo/buscar.js",
  "/m/nucleo/cantidades.js",
  "/m/nucleo/con-tiempo.js",
  "/m/nucleo/datos-del-qr.js",
  "/m/nucleo/evento-conteo.js",
  "/m/nucleo/instalacion.js",
  "/m/nucleo/linterna.js",
  "/m/nucleo/lista-asignada.js",
  "/m/nucleo/maestro.js",
  "/m/nucleo/prefijo-de-codigos.js",
  "/m/nucleo/plan-de-sincronizacion.js",
  "/m/nucleo/reglas-de-carga.js",
  "/m/nucleo/reglas-de-sector.js",
  "/m/ui/aviso-instalar.js",
  "/m/ui/dom.js",
  "/m/ui/escapar.js",
  "/m/ui/pantalla-cartel.js",
  "/m/ui/pantalla-contar.js",
  "/m/ui/pantalla-elegir-linea.js",
  "/m/ui/pantalla-ficha.js",
  "/m/ui/pantalla-identificar.js",
  "/m/ui/pantalla-lo-mio.js",
  "/m/ui/pantalla-vinculacion.js",
  "/m/vendor/reader/index.js",
  "/m/vendor/share.js",
  "/m/vendor/zxing_reader.wasm",
];

self.addEventListener("install", (evento) => {
  // `reload` salta el caché HTTP: lo que se guarda es lo que el servidor tiene hoy.
  evento.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(ARCHIVOS.map((ruta) => new Request(ruta, { cache: "reload" }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (evento) => {
  evento.waitUntil(
    caches.keys()
      .then((nombres) => Promise.all(nombres.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (evento) => {
  const pedido = evento.request;
  const url = new URL(pedido.url);
  if (pedido.method !== "GET" || url.origin !== self.location.origin || !url.pathname.startsWith("/m/")) return;

  evento.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // La raíz puede pedirse como /m/ o /m/index.html; se guarda como /m/.
    const clave = url.pathname === "/m/index.html" ? "/m/" : url.pathname;
    const guardado = await cache.match(clave);

    const deLaRed = fetch(pedido).then((respuesta) => {
      if (respuesta.ok) cache.put(clave, respuesta.clone());
      return respuesta;
    });

    if (guardado) {
      // Sin red el fetch falla; ya hay respuesta, así que se ignora.
      deLaRed.catch(() => {});
      return guardado;
    }
    return deLaRed;
  })());
});
