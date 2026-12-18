# Versión web para iPhone (PWA) — diseño

Fecha: 2026-12-18. Estado: **borrador a la espera de aprobación**.

Esto aterriza la sección 7 del diseño original
(`2026-08-10-control-de-stock-design.md`, «Variante web (PWA)»), que ya
preveía esta variante y nunca se construyó. Acá solo está lo que se decidió
ahora y lo que ese texto deja abierto; lo que ya dice la sección 7 vale tal
cual.

## Intención y por qué

Dos operarios del cliente usan iPhone y la app de Android no les sirve. Hace
falta que puedan contar igual que los demás, contra el mismo servidor y con
las mismas reglas. No se busca igualar la velocidad de escaneo de la app
nativa: se busca que nadie quede sin poder trabajar.

## Alcance

**Entra (primera versión):**
- Vincular el celular con el QR personal del operario que ya muestra el panel.
- «Lo mío»: ubicaciones asignadas, artículos y tilde en los ya contados,
  con la etiqueta de la pasada («Conteo 1», «Conteo 2»).
- Contar: escaneando con la cámara, con código a mano, buscando por texto y
  tocando la lista. Mismas reglas de carga que `ReglasDeCarga.kt`
  (cantidades en milésimas, confirmación ante decimales en unidades enteras).
- Durante un recuento solo acepta los SKU marcados, con el aviso «No
  corresponde a este conteo», sin bloquear.
- Trabajo sin señal: los conteos se guardan en el iPhone y se envían solos
  al volver la red, con el mismo `uuid` e idempotencia que la app nativa.
  Indicador de «faltan enviar N».
- Identificarse sin QR (nombre y PIN), como en Android.

**No entra (queda para una segunda etapa):** alta rápida de artículos nuevos
desde el celular.

**Fuera de alcance, siempre:** app nativa de iOS; lector Bluetooth.

## Anti-objetivos

- Que el stock del sistema o el costo lleguen al iPhone: el conteo sigue
  siendo a ciegas. La PWA usa solo `/api/dispositivo/*`.
- Dependencias externas en tiempo de ejecución (CDN, fuentes, librerías
  remotas): todo se sirve desde el servidor.
- Que el servidor distinga de dónde viene un conteo o tenga una lógica de
  negocio aparte para la PWA.

## Restricciones

- Reglas de `CLAUDE.md` del proyecto: enteros en milésimas y centavos,
  escape de todo dato del servidor, fechas ISO 8601 UTC, textos en
  castellano rioplatense sin jerga, nada se edita ni se borra, TDD.
- Safari exige HTTPS para la cámara y para el service worker.
- Los conteos duran un día y cada sector se cuenta y cierra el mismo día
  (dato de Pablo): el borrado de datos de Safari por falta de uso no es un
  riesgo en la práctica. Igual hay que avisar cuando haya conteos sin enviar.
- Son dos iPhones: la instalación manual en cada uno es aceptable.
- En iOS la web instalada en la pantalla de inicio guarda sus datos aparte de
  Safari: la vinculación se hace **dentro** de la web ya instalada, no antes.

## Enfoques considerados

1. **PWA servida por el mismo servidor, HTTPS con autoridad propia (elegido).**
   Cámara y offline funcionan; el iPhone instala la autoridad una sola vez y
   no vuelve a tocar nada aunque cambie la IP del WiFi.
2. **PWA con certificado fijo a una IP.** Más simple, pero obliga a
   reinstalar en cada iPhone cada vez que cambie la IP. Descartado.
3. **App nativa de iOS.** Requiere Mac, Xcode y cuenta de Apple Developer.
   Descartado por costo y por no poder compilarse desde esta PC.
4. **Web sin cámara (código a mano o lector Bluetooth).** Sin HTTPS, pero
   sin escaneo. Descartado: Pablo eligió la versión con cámara.

## Diseño

**Servidor.**
- Al arrancar crea, si no existen, una autoridad raíz propia (clave y
  certificado en una carpeta fuera de git, junto a la base) y emite un
  certificado del servidor con las IPs actuales de la PC como nombres
  alternativos. Se regenera si cambia la IP.
- Escucha en HTTP (panel y app Android, sin cambios) y en HTTPS, en otro
  puerto, la API de dispositivo y la web del celular.
- Sirve la raíz propia para descargar desde el panel (por HTTP, que es donde
  el iPhone todavía no confía en nada), con las instrucciones de instalar el
  perfil y activar la confianza en Ajustes.
- Nueva carpeta `servidor/movil/` con la web: HTML, CSS y JS sin dependencias,
  más el decodificador de códigos de barras incluido y un `manifest` para
  «Agregar a pantalla de inicio».

**Web del celular.**
- Service worker que guarda la aplicación y el maestro completo.
- Base del navegador (IndexedDB) con el maestro, la asignación y la cola de
  conteos. Envío por lotes a `POST /api/dispositivo/conteos`, reintentando los
  errores 5xx y 422 y descartando los 4xx, igual que `Sincronizador.kt`.
- Mantiene la pantalla encendida mientras escanea.

**Vinculación.** Se reutiliza el QR de `{u, t}` del panel: la web instalada lo
lee con su propio escáner y se queda solo con el token, usando su propio
origen HTTPS como dirección del servidor.

**Panel.** Solapa Operarios: enlace a la raíz propia y a la dirección de la
web del celular, con los pasos para el iPhone.

**Contrato.** Sin endpoints nuevos para contar. La web usa los mismos
archivos de `celular/contrato/` como referencia y se prueba contra ellos.

## Cómo se prueba

- Tests del servidor (`pytest`): emisión del certificado con las IPs, que la
  web no traiga recursos externos (extiende el test que ya existe para el
  panel), y que ninguna respuesta de dispositivo incluya stock ni costo.
- La lógica de cantidades y cola, en funciones puras con pruebas de JS que
  corren sin navegador.
- Verificación real en un iPhone con la raíz instalada: vincular, escanear,
  contar con y sin señal, recuento. Sin esto no se da por terminado.

## Quedan para quien construya

- Elegir y verificar la licencia de la librería de escaneo, y medir si
  alcanza con códigos gastados o con poca luz.
- Puertos, nombre de las carpetas de claves y forma de regenerar el
  certificado, siguiendo la estructura actual de `servidor/app/`.
- Requisitos de iOS para confiar en el certificado (SAN con IP, validez
  acotada, uso de servidor).
- Detalle de pantallas, copiando el comportamiento de la app Android.
