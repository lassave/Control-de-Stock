# Versión web para iPhone (PWA) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que un operario con iPhone cuente con la cámara, con y sin señal, contra el mismo servidor y con las mismas reglas que la app de Android.

**Architecture:** El servidor genera una autoridad de certificados propia y emite un certificado con sus IPs; escucha además en HTTPS y sirve la web del celular en `/m`. La web es HTML/JS sin dependencias (salvo el decodificador de códigos incluido), con la lógica pura en módulos probados con `node --test` y el resto (cámara, IndexedDB, service worker) verificado en un iPhone real. Habla solo con `/api/dispositivo/*`; no hay endpoints nuevos para contar.

**Tech Stack:** Python + FastAPI + `cryptography` (nuevo) en el servidor; JS de módulos ES, IndexedDB y service worker en la web; `node --test` para la lógica (Node ya está instalado).

**Spec:** `docs/superpowers/specs/2026-12-18-pwa-iphone-design.md` (y la sección 7 de `2026-08-10-control-de-stock-design.md`). Referencia de comportamiento: la app Android en `celular/` y sus tests en `celular/nucleo/src/test` (el implementador porta casos de ahí).

## Global Constraints

- Cantidades en milésimas e importes en centavos, siempre enteros (`24 UN` = `24000`).
- `stock_sistema` y `costo_unitario` nunca llegan al celular; la web usa solo `/api/dispositivo/*`.
- Nada externo en el navegador: ni CDN, ni fuentes, ni librerías remotas.
- Todo dato del servidor se escapa antes de ir al HTML.
- Fechas ISO 8601 UTC como texto (`2026-08-11T14:32:05Z`).
- Nada se edita ni se borra: una corrección es una anulación (fuera de alcance acá).
- Textos en castellano rioplatense, sin jerga técnica, también en los errores.
- TDD; commits en castellano, en presente, describiendo el efecto, y el cuerpo explica por qué.
- Python por ruta del venv: `.\servidor\.venv\Scripts\python.exe` (el `python` del PATH abre la Store).
- Safari exige HTTPS para cámara y service worker; el certificado debe tener la IP como `subjectAltName`, `serverAuth` y validez ≤ 800 días.
- Alta rápida de artículos: **no entra** en esta versión.

## Review Focus

- Red que se corta a mitad de un envío (422 o 5xx): los conteos siguen pendientes y se reenvían; un 4xx los marca rechazados con su motivo.
- Token inválido (401) o proyecto cerrado (409) con conteos pendientes: no se pierde la cola, se avisa con un texto claro.
- Descripciones con `<`, `&` o comillas (`CAÑO 3/4 <PVC>`): se ven literales y no rompen la pantalla.
- Cantidades `3,5`, `3.5`, `0`, `-1`, vacío y números enormes: mismos resultados que `ReglasDeCarga.kt`.
- La IP de la PC cambia entre días: el origen de la web instalada cambia con ella; la guía debe decir que conviene reservar la IP en el router, y el servidor regenera el certificado sin que el iPhone reinstale nada.

---

### Task 1: Autoridad de certificados y certificado del servidor

**Files:**
- Create: `servidor/app/certificados.py`
- Test: `servidor/tests/test_certificados.py`
- Modify: `servidor/requirements.txt` (agregar `cryptography`, versión fijada), `.gitignore` (agregar `servidor/certificados/`)

**Interfaces:**
- Produces: `asegurar_autoridad(carpeta: Path) -> Path` (crea `autoridad.key` y `autoridad.crt` si faltan, devuelve la ruta de `autoridad.crt`; si existen no las toca); `emitir_certificado_servidor(carpeta: Path, ips: list[str]) -> tuple[Path, Path]` (devuelve `(servidor.crt, servidor.key)`; regenera solo si cambió el conjunto de IPs o faltan archivos).

- [ ] **Step 1: Tests** en `test_certificados.py` con `tmp_path`:
  `test_la_autoridad_se_crea_una_sola_vez` (dos llamadas devuelven el mismo contenido), `test_el_certificado_trae_las_ips_como_nombres_alternativos` (cargar con `cryptography.x509`, `IPAddress` de cada IP en `SubjectAlternativeName`), `test_el_certificado_esta_firmado_por_la_autoridad` (verificar con la clave pública de la raíz), `test_la_validez_no_pasa_de_800_dias`, `test_el_certificado_sirve_para_servidor` (`ExtendedKeyUsage` con `SERVER_AUTH`), `test_no_se_regenera_si_las_ips_no_cambiaron` (mismo `serial_number`) y `test_se_regenera_si_cambia_una_ip` (distinto).
- [ ] **Step 2:** Correr `.\servidor\.venv\Scripts\python.exe -m pytest .\servidor\tests\test_certificados.py -q --rootdir .\servidor`. Esperado: FAIL (no existe el módulo).
- [ ] **Step 3:** Implementar las dos funciones. Raíz RSA 2048 válida 10 años con `BasicConstraints(ca=True)`; servidor RSA 2048 con SAN de IPs más `127.0.0.1`. Guardar las IPs usadas en `servidor.ips` para decidir si regenera. Instalar la dependencia con `pip install -r servidor\requirements.txt` en el venv.
- [ ] **Step 4:** Correr el mismo comando. Esperado: PASS.
- [ ] **Step 5:** Commit `Agrega la autoridad propia y el certificado HTTPS del servidor`.

### Task 2: El servidor escucha también en HTTPS

**Files:**
- Modify: `servidor/iniciar.py`, `servidor/app/red.py`
- Test: `servidor/tests/test_red.py`

**Interfaces:**
- Consumes: Task 1.
- Produces: `iniciar.PUERTO_HTTPS = 8443`; `red.ips_locales() -> list[str]` (todas las IPv4 no loopback de la PC, con `ip_local()` primero); el encabezado impreso agrega la línea `  iPhone:     https://{ip}:{PUERTO_HTTPS}/m`.

- [ ] **Step 1: Tests**: `test_el_encabezado_muestra_la_direccion_del_iphone` (igual que los de la línea 30 de `test_red.py`, para `https://{ip}:8443/m`) y `test_ips_locales_incluye_la_ip_principal_y_no_el_loopback`.
- [ ] **Step 2:** Correr `pytest .\servidor\tests\test_red.py -q --rootdir .\servidor`. Esperado: FAIL.
- [ ] **Step 3:** Implementar `ips_locales` y el encabezado. En `main()`, correr dos `uvicorn.Server` en un mismo `asyncio` (`asyncio.gather`): HTTP en 8000 como hoy y HTTPS en `PUERTO_HTTPS` con `ssl_certfile`/`ssl_keyfile` de la Task 1 y **`lifespan="off"`** (el app es el mismo objeto: la conexión a la base la abre el ciclo de vida del servidor HTTP y se comparte vía `app.state`). Las claves viven en `servidor/certificados/`.
- [ ] **Step 4:** Correr los tests (PASS). Verificación real: `Iniciar servidor.bat`, abrir `https://127.0.0.1:8443/api/dispositivo/vincular` y ver un 401 con el certificado (el navegador de esta PC avisa que no confía: normal hasta instalar la raíz).
- [ ] **Step 5:** Commit `Escucha también en HTTPS para la web del celular`.

### Task 3: Descargar la raíz y guía de instalación en el panel

**Files:**
- Modify: `servidor/app/main.py` (ruta `/ca.crt`), `servidor/panel/index.html`, `servidor/panel/app.js`, `servidor/panel/estilos.css`
- Test: `servidor/tests/test_api.py` (o archivo nuevo `test_certificado_descargable.py`), `servidor/tests/test_panel_estatico.py`

**Interfaces:**
- Produces: `GET /ca.crt` → el contenido de `autoridad.crt`, `application/x-x509-ca-cert`, sin autenticación (el iPhone todavía no confía en nada); 404 con texto en castellano si no existe.

- [ ] **Step 1: Tests**: `test_ca_crt_devuelve_la_raiz_sin_login` (cliente sin loguear, 200, tipo correcto, empieza con `-----BEGIN CERTIFICATE-----`), `test_ca_crt_sin_raiz_da_404_claro`, `test_el_panel_explica_como_instalar_en_iphone` (el HTML del panel contiene `ca.crt` y la palabra «Perfil»).
- [ ] **Step 2:** Correr los tests nuevos. Esperado: FAIL.
- [ ] **Step 3:** Implementar la ruta y, en Operarios, un bloque «Usar un iPhone» con: enlace a `/ca.crt`, la dirección `https://{ip}:8443/m` y los pasos (instalar perfil en Ajustes → activar confianza en Ajustes → General → Información → Ajustes de confianza de certificados → abrir la dirección en Safari → Compartir → Agregar a pantalla de inicio → abrir el ícono → escanear el QR del operario), más la nota de reservar la IP en el router.
- [ ] **Step 4:** Tests PASS.
- [ ] **Step 5:** Commit `Explica en el panel cómo instalar la web en un iPhone`.

### Task 4: Servir la web del celular en `/m`

**Files:**
- Create: `servidor/movil/index.html`, `servidor/movil/manifest.webmanifest`, `servidor/movil/package.json` (`{"type": "module"}`), `servidor/movil/estilos.css`
- Modify: `servidor/app/main.py` (montar `RUTA_MOVIL` en `/m` antes del panel, con la clase `PanelQueSeRevalida`), `servidor/tests/test_panel_estatico.py`
- Test: `servidor/tests/test_movil_estatico.py`

**Interfaces:**
- Produces: `/m/` sirve `index.html`; `/m/manifest.webmanifest` con `display: standalone` y `start_url: /m/`; `RUTA_MOVIL` en `app.main`.

- [ ] **Step 1: Tests**: `test_la_web_del_celular_se_sirve_en_m`, `test_el_manifiesto_es_instalable` (`display == "standalone"`, `start_url == "/m/"`, nombre «Control de Stock»), `test_la_web_del_celular_se_revalida` (`no-cache`), `test_la_web_del_celular_no_carga_nada_externo` (mismo patrón que el del panel, recorriendo `RUTA_MOVIL` incluidos `.mjs`/`.js`/`.html`/`.css`/`.webmanifest`, y también `import ... from "http`).
- [ ] **Step 2:** Correr. Esperado: FAIL.
- [ ] **Step 3:** Crear el esqueleto (título, viewport con `viewport-fit=cover`, `apple-mobile-web-app-capable`, enlaces al manifiesto, un `<main id="app">`) y montar la carpeta.
- [ ] **Step 4:** Todos los tests de `servidor/tests` PASS.
- [ ] **Step 5:** Commit `Sirve la web del celular en /m`.

### Task 5: Cantidades y reglas de carga en JS

**Files:**
- Create: `servidor/movil/nucleo/cantidades.js`, `servidor/movil/nucleo/reglas-de-carga.js`
- Test: `servidor/movil/pruebas/cantidades.test.js`, `servidor/movil/pruebas/reglas-de-carga.test.js` (corren con `node --test servidor/movil/pruebas`)

**Interfaces:**
- Produces: `aMilesimas(texto: string): number` (lanza `Error` con `causa === "desborde"` si no entra en un entero de 32 bits, otro `Error` si no es una cantidad); `aTexto(milesimas: number): string` (coma decimal, sin ceros de más); `validar(texto: string, admiteDecimales: boolean): {tipo: "valida"|"pide_confirmacion"|"invalida", milesimas?: number, motivo?: string}`.

- [ ] **Step 1: Tests**: portar `CantidadesTest.kt` y `ReglasDeCargaTest.kt` caso por caso, con las mismas entradas y los mismos textos de error («Escribí una cantidad, por ejemplo 24 o 3,5», «La cantidad no puede ser negativa», «Esa cantidad es demasiado grande», «Esta unidad se cuenta entera. ¿Cargamos 3,5?»). Incluir `"3,5"`, `"3.5"`, `"0"`, `"-1"`, `""`, `"99999999999"`.
- [ ] **Step 2:** `node --test servidor/movil/pruebas`. Esperado: FAIL (módulos inexistentes).
- [ ] **Step 3:** Implementar con aritmética entera (sin `parseFloat` sobre el resultado final; parsear el texto por partes).
- [ ] **Step 4:** Mismo comando. Esperado: PASS.
- [ ] **Step 5:** Commit `Porta las cantidades y las reglas de carga a la web del celular`.

### Task 6: QR, plan de sincronización y lista asignada en JS

**Files:**
- Create: `servidor/movil/nucleo/datos-del-qr.js`, `servidor/movil/nucleo/plan-de-sincronizacion.js`, `servidor/movil/nucleo/lista-asignada.js`
- Test: `servidor/movil/pruebas/datos-del-qr.test.js`, `plan-de-sincronizacion.test.js`, `lista-asignada.test.js`

**Interfaces:**
- Produces: `leerQr(texto): {url: string, token: string} | null` (JSON con `u` y `t` no vacíos; cualquier otra cosa → `null`); `aEnviar(locales, uuidsRetenidos = new Set()): EventoConteo[]` y `aplicar(enviados, respuesta): ConteoLocal[]` con la misma semántica que `PlanDeSincronizacion.kt` (estados `pendiente`/`enviado`/`rechazado`; `rechazados[].reintentable` mantiene pendiente); `armarLista({articulos, conteos, ubicaciones, pasadaId}): UbicacionAsignada[]` con `avance` «P-1 — 2 de 5», y `permitido(articulo, articulosPermitidos: number[]): boolean` (lista vacía = todo permitido, igual que Android).

- [ ] **Step 1: Tests**: portar `DatosDelQrTest.kt`, `PlanDeSincronizacionTest.kt` (sin las partes de alta rápida) y `ListaAsignadaTest.kt` (el tilde de otra pasada no cuenta). Agregar `test_un_qr_de_otra_cosa_devuelve_null` con una URL de wifi y con texto suelto.
- [ ] **Step 2:** `node --test servidor/movil/pruebas`. Esperado: FAIL.
- [ ] **Step 3:** Implementar como funciones puras.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit `Porta el QR, el plan de sincronización y la lista asignada`.

### Task 7: Cliente del servidor y almacén local

**Files:**
- Create: `servidor/movil/datos/cliente.js`, `servidor/movil/datos/almacen.js`, `servidor/movil/datos/almacen-idb.js`
- Test: `servidor/movil/pruebas/cliente.test.js`, `servidor/movil/pruebas/almacen.test.js`

**Interfaces:**
- Consumes: Task 6.
- Produces: `crearCliente(baseUrl: string, token: string, fetchFn = fetch)` con `vincular()`, `operarios()`, `identificar(nombre, pin)`, `maestro()`, `misUbicaciones()`, `enviarConteos(eventos)`; todos mandan `X-Token`. Errores como `ErrorDeServidor {estado: number, detalle: string, reintentable: boolean}` (`reintentable` verdadero para 422, 5xx y fallo de red; falso para 4xx). `crearAlmacen(adaptador)` con `guardarVinculacion/vinculacion`, `guardarMaestro/maestro`, `guardarAsignacion/asignacion`, `agregarConteo(evento)`, `conteos()`, `marcarConteo(uuid, estado, motivo)`; `almacen-idb.js` exporta `adaptadorIdb()` (no se prueba con node: se verifica en el iPhone).

- [ ] **Step 1: Tests** con `fetch` falso: URL y `X-Token` correctos; 422 y 500 → `reintentable: true`; 400 y 401 → `false` con el `detail` del servidor; `TypeError` de fetch → `reintentable: true`. Con adaptador en memoria: guardar y leer maestro, agregar conteo y marcarlo `enviado`, que `conteos()` conserve el orden de carga.
- [ ] **Step 2:** `node --test`. Esperado: FAIL.
- [ ] **Step 3:** Implementar. El adaptador IDB guarda en cuatro almacenes (`vinculacion`, `maestro`, `asignacion`, `conteos` con clave `uuid`).
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit `Agrega el cliente del servidor y el almacén local de la web del celular`.

### Task 8: Sincronizador

**Files:**
- Create: `servidor/movil/datos/sincronizador.js`
- Test: `servidor/movil/pruebas/sincronizador.test.js`

**Interfaces:**
- Consumes: Tasks 6 y 7.
- Produces: `crearSincronizador({almacen, crearCliente}): {sincronizar(): Promise<{enviados: number, rechazados: number, huboError: boolean, detalle?: string}>}`; sin vinculación devuelve ceros sin error.

- [ ] **Step 1: Tests** con almacén y cliente falsos: sube los pendientes y los marca `enviado`; un rechazo no reintentable queda `rechazado` con motivo; un 422 o un corte de red deja todo `pendiente` y `huboError: true`; un 401 deja todo pendiente y devuelve `detalle` «Este celular ya no está vinculado»; un 409 devuelve «No hay un conteo abierto en este momento» sin tocar la cola; mandar dos veces el mismo lote no duplica (mismo `uuid`).
- [ ] **Step 2:** `node --test`. Esperado: FAIL.
- [ ] **Step 3:** Implementar con `aEnviar` y `aplicar` de la Task 6; nunca borrar ni editar un conteo, solo cambiar su estado.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit `Sincroniza los conteos pendientes de la web del celular`.

### Task 9: Escáner, vinculación e identificarse

**Files:**
- Create: `servidor/movil/vendor/` (decodificador + su `LICENSE`), `servidor/movil/camara/escaner.js`, `servidor/movil/ui/pantalla-vinculacion.js`, `servidor/movil/ui/escapar.js`, `servidor/movil/app.js`
- Test: `servidor/movil/pruebas/escapar.test.js`

**Interfaces:**
- Consumes: Tasks 6 y 7.
- Produces: `escapar(texto: string): string` (`& < > " '`); `crearEscaner(video: HTMLVideoElement, alLeer: (texto: string) => void): {iniciar(): Promise<void>, detener(): void}`; la pantalla de vinculación lee el QR del operario con `leerQr`, guarda `{url: location.origin, token}` (se ignora la URL del QR: la web usa su propio origen HTTPS) y llama a `vincular()`; la alternativa «Entrar con mi nombre» usa `operarios()` e `identificar()` pidiendo PIN si hace falta.

- [ ] **Step 1: Spike de la librería** (sin tests): elegir un decodificador de códigos de barras con licencia permisiva, copiarlo a `vendor/` con su licencia (no se carga desde internet), y comprobar en un iPhone real que lee EAN-13 y Code 128 de etiquetas de este cliente, con poca luz y con una etiqueta gastada. Anotar el resultado en el diseño. Si no alcanza, parar y avisar a Pablo antes de seguir.
- [ ] **Step 2: Test** `escapar.test.js`: `escapar('CAÑO 3/4 <PVC> & "x"')` devuelve `CAÑO 3/4 &lt;PVC&gt; &amp; &quot;x&quot;`.
- [ ] **Step 3:** Implementar `escapar`, el escáner (cámara trasera, `playsinline`, `Wake Lock` mientras escanea) y las pantallas de vinculación e identificación, en castellano rioplatense.
- [ ] **Step 4:** `node --test` PASS; verificación real: en un iPhone, escanear el QR de un operario y ver «Vinculado como <nombre>».
- [ ] **Step 5:** Commit `Agrega el escáner y la vinculación a la web del celular`.

### Task 10: «Lo mío» y contar

**Files:**
- Create: `servidor/movil/ui/pantalla-lo-mio.js`, `servidor/movil/ui/pantalla-contar.js`, `servidor/movil/ui/buscar.js`
- Modify: `servidor/movil/app.js`, `servidor/movil/estilos.css`
- Test: `servidor/movil/pruebas/buscar.test.js`

**Interfaces:**
- Consumes: Tasks 5, 6, 7, 8, 9.
- Produces: `buscar(articulos, texto): Articulo[]` (por SKU, descripción o código, sin distinguir mayúsculas ni tildes); pantallas con: etiqueta de la pasada bajo el título, lista de ubicaciones con avance y tilde, contar por escaneo / código a mano / búsqueda / tocando un renglón, indicador «Faltan enviar N», botón Actualizar (y al volver al primer plano) que baja `misUbicaciones()` y el maestro, y el aviso «No corresponde a este conteo: <descripción>» (con `escapar`) cuando `permitido` da falso.

- [ ] **Step 1: Tests** de `buscar` (`"cano"` encuentra `CAÑO 3/4 <PVC>`; sin resultados devuelve `[]`).
- [ ] **Step 2:** `node --test`. Esperado: FAIL.
- [ ] **Step 3:** Implementar `buscar` y las pantallas. Cada conteo nace con `crypto.randomUUID()`, `timestamp_dispositivo` en ISO UTC y se agrega al almacén antes de intentar enviar; la sincronización corre al cargar, al volver la red (`online`) y cada 30 segundos con la pantalla abierta. Confirmación ante decimales en unidades enteras, como en Android.
- [ ] **Step 4:** PASS; verificación real en el iPhone: contar un artículo con señal, otro en modo avión, volver la señal y ver que el indicador baja a cero; en el panel, ver los dos conteos.
- [ ] **Step 5:** Commit `Agrega «Lo mío» y el conteo a la web del celular`.

### Task 11: Instalable y sin señal

**Files:**
- Create: `servidor/movil/sw.js`, `servidor/movil/iconos/` (íconos 180, 192 y 512 px)
- Modify: `servidor/movil/index.html`, `servidor/movil/manifest.webmanifest`, `servidor/movil/app.js`
- Test: `servidor/tests/test_movil_estatico.py`

**Interfaces:**
- Produces: service worker registrado con alcance `/m/` que guarda la aplicación (lista fija de archivos en `ARCHIVOS`, con un número de versión del caché) y responde desde el caché sin señal; el almacén guarda el maestro (no el service worker); aviso al abrir en Safari fuera de la pantalla de inicio: «Agregá esta página a la pantalla de inicio antes de empezar a contar».

- [ ] **Step 1: Tests**: `test_el_service_worker_se_sirve_en_m` (200, `javascript`), `test_todos_los_archivos_del_service_worker_existen` (cada ruta de `ARCHIVOS` existe en `RUTA_MOVIL`).
- [ ] **Step 2:** Correr. Esperado: FAIL.
- [ ] **Step 3:** Implementar el service worker y los íconos; detectar `navigator.standalone`.
- [ ] **Step 4:** PASS; verificación real: instalar en el iPhone, cerrar la app, activar modo avión, abrir el ícono y ver «Lo mío» con lo último que bajó.
- [ ] **Step 5:** Commit `Hace instalable la web del celular y la deja andar sin señal`.

### Task 12: Documentación y prueba de punta a punta

**Files:**
- Modify: `README.md` (sección «Usar un iPhone»), `CLAUDE.md` (carpeta `servidor/movil/`, `node --test`, certificados), `servidor/novedades.md`
- Test: ninguno nuevo; corre toda la suite

- [ ] **Step 1:** Suite completa: `.\servidor\.venv\Scripts\python.exe -m pytest .\servidor\tests -q --rootdir .\servidor` y `node --test servidor/movil/pruebas`. Esperado: todo PASS.
- [ ] **Step 2:** Prueba real con los dos iPhones del cliente: instalar la raíz, agregar a pantalla de inicio, vincular, contar con y sin señal, un recuento (solo acepta los SKU marcados) y cambiar la IP de la PC para confirmar que el servidor regenera el certificado y que la guía de reservar la IP está a la vista.
- [ ] **Step 3:** Escribir README, CLAUDE.md y novedades: pasos de instalación en castellano, la nota de la IP reservada y que el alta rápida todavía no está en la web.
- [ ] **Step 4:** Commit `Documenta el uso de la web del celular en iPhone`.
