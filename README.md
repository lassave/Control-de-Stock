# Control de Stock

Toma de inventario con escaneo de códigos de barras. El servidor corre en
una PC y los celulares se conectan por la red WiFi del lugar.

## Cómo se usa

1. Doble clic en **Iniciar servidor.bat**. La primera vez tarda un poco
   más porque prepara el entorno.
2. Windows va a pedir permiso de firewall: hay que **aceptarlo para redes
   privadas**. Sin eso los celulares no llegan al servidor.
3. Se abre una ventana negra con dos direcciones. La de `127.0.0.1` es
   para esta PC; la otra es la que usan los celulares.
4. Abrir el panel en el navegador, crear un proyecto e importar el maestro.

Dejá la ventana negra abierta mientras dure el conteo.

## El circuito

- **Proyecto**: se crea un proyecto por inventario. Solo puede haber uno
  abierto a la vez, porque los celulares se vinculan a «el» proyecto abierto.
- **Importar maestro**: se elige el archivo que exporta el sistema de gestión
  (Excel o CSV) y se indica en pantalla qué columna es cada campo. El separador
  y la codificación se detectan solos. Si la misma pieza figura en varias
  ubicaciones o condiciones, se tildan las columnas que las distinguen en
  «Una línea distinta por…»: cada combinación es una línea propia (SKU
  `Part No|Ubicación|Condición`), con el mismo código de barras. Solo se suman
  las filas idénticas, costo incluido: si la misma clave trae otro costo queda
  como otra línea (`…#2`), porque el costo de cada fila no se promedia. Al
  escanear, Android y iPhone preguntan cuál de las líneas se está contando.
- **Operarios**: cada uno recibe un token, que es con lo que se vincula su
  dispositivo. Con un proyecto abierto, el botón «Sectores» de cada persona
  abre un cuadro para elegir qué ubicaciones le tocan en el conteo en
  curso. No es obligatorio ni bloquea nada: es para repartir el trabajo y
  saber después si alguien contó algo que no le tocaba.
- **Tablero**: se refresca solo cada cuatro segundos, conservando los
  filtros y la posición de la pantalla. Un artículo con algún conteo hecho
  fuera del sector asignado a quien lo contó queda marcado con «⚑ fuera de
  sector».
- **Avance por ubicación**: una pestaña aparte con una fila por artículo —
  ubicación, a quién le toca, quién lo contó, cuánto y estado—, con sus
  propios filtros y su propia exportación. Las ubicaciones que nadie tiene
  asignadas quedan marcadas «⚑ sin asignar»: es la forma de darse cuenta,
  antes de cerrar el inventario, de que hay un sector que nadie va a contar.
- **Recuento**: al cerrar (o sin cerrar) el conteo, la pestaña lista los SKU
  «A recontar» — los que quedaron fuera de la tolerancia configurada acá
  mismo. Se marcan a mano los que van a recuento (arranca vacío, a
  propósito) y «Abrir recuento» crea un Conteo 2 con esos SKU. Se le asigna
  por ubicación a un operario, igual que en Operarios, y mientras ese
  recuento esté abierto su celular **solo acepta contar esos SKU** — el
  resto avisa sin bloquear la app. Pueden convivir varios recuentos abiertos
  a la vez, pero un mismo operario nunca puede estar asignado a dos a la
  vez. No hace falta volver a vincular el celular: en cuanto se refresca la
  lista, «Lo mío» muestra la etiqueta de la pasada nueva.
- **Exportar**: resumen por SKU, detalle escaneo por escaneo, y el reparto de
  la pestaña de avance — los tres con los filtros que estén puestos en su
  pantalla. El detalle trae una columna `fuera_asignacion` (`SI` o vacío) que
  dice, escaneo por escaneo, cuáles se hicieron fuera del sector asignado.

El conteo es a ciegas: ninguna respuesta al celular incluye el stock del
sistema ni el costo.

## Instalar la app en los celulares

Copiá el APK compilado a `servidor/app.apk`. Con el archivo ahí, la solapa
**Operarios** muestra un código QR para descargarlo: se escanea con la cámara
del celular y se instala. La primera vez, Android pide permiso para instalar
desde esta fuente.

Si el archivo no está, el panel no muestra nada — no hay nada que descargar.
No hace falta reiniciar el servidor al copiarlo: alcanza con recargar la
página.

Cada operario tiene además **su propio QR** en esa misma solapa, con el que se
vincula su celular. Lleva adentro la dirección del servidor y su token, así no
hay que tipear ninguno de los dos.

Al vincularse, el celular abre siempre en **«Lo mío»**: la lista de las
ubicaciones que le fueron asignadas, con sus artículos y un tilde en los que
ya contó. Sin asignación, la lista sale vacía con un aviso, pero el botón
«Contar» funciona igual — no se bloquea nada, y sigue pudiendo contar
cualquier cosa como antes de que esta pantalla existiera. Un botón
«Actualizar», y automáticamente al abrir la app o volver del fondo, piden al
servidor la asignación vigente; sin señal se sigue mostrando la última que
bajó.

Debajo del título, «Lo mío» muestra en qué pasada está contando el operario
—«Conteo 1», o «Conteo 2» si le tocó un recuento—. Durante un recuento el
celular solo acepta los SKU que le marcaron: escanear cualquier otro avisa
con un cartel («No corresponde a este conteo») sin bloquear la app y sin
ofrecer darlo de alta, porque el artículo ya existe.

## Usar un iPhone

El iPhone no tiene la app de Android: usa una **web instalable** que sirve el
mismo servidor, en `https://<IP de la PC>:8443/m`. Hace lo mismo que la app —
vincularse con el QR del operario, ver «Lo mío», contar escaneando, a mano o
buscando, y sincronizar— y sigue funcionando sin señal: lo que se cuenta queda
guardado en el teléfono y sube solo cuando vuelve la red.

Safari solo deja usar la cámara y trabajar sin señal en páginas con HTTPS, y en
una red local no hay un certificado «oficial» que lo dé. Por eso el servidor
crea su propia autoridad la primera vez que arranca (carpeta
`servidor/certificados/`, no está en git) y cada iPhone tiene que **confiar en
ella una sola vez**. El panel (solapa **Operarios**, bloque «Usar un iPhone»)
trae la guía paso a paso:

1. Con el iPhone en la misma WiFi, abrir en Safari el enlace al certificado del
   panel y tocar **Permitir**. En Ajustes, tocar «Perfil descargado» e
   **Instalar**.
2. En Ajustes → General → Información → **Ajustes de confianza de
   certificados**, activar «Control de Stock (autoridad propia)».
3. En Safari abrir la dirección `https://<IP>:8443/m` (la muestra la ventana
   negra y el panel), tocar **Compartir → Agregar a pantalla de inicio** y
   abrirla **desde ese ícono**.
4. Dentro de esa app, escanear el QR del operario.

El orden importa: en iPhone, Safari y la app de la pantalla de inicio **no
comparten datos**, así que hay que vincular desde el ícono, no desde Safari.

**Reservá la IP de la PC en el router.** La web instalada queda atada a esa
dirección: si la PC cambia de IP hay que volver a agregarla a la pantalla de
inicio y vincular de nuevo. El servidor, en cambio, regenera solo su
certificado en cada arranque con las IP que tenga en ese momento, así que no
hay que tocar nada del lado de la PC.

Lo que todavía **no** tiene la web del iPhone: el alta rápida de un código que
no está en el maestro (el celular avisa que no corresponde y hay que cargarlo
desde el panel) y la anulación de un conteo (las correcciones se hacen desde
el panel).

## Servidor en internet (con dominio)

Para que los celulares cuenten con datos móviles, sin wifi, el servidor puede
estar en internet detrás de un proxy (Caddy, nginx) que pone el HTTPS con el
certificado del dominio. Se indica con la variable de entorno
`CONTROL_DE_STOCK_URL_PUBLICA`, por ejemplo `https://krypto.blackit.com.ar`
(siempre `https://`: por internet un token en claro no es aceptable).

Con la variable puesta:

- Los QR de vinculación y de instalación y la dirección del iPhone usan el
  dominio, en vez de la IP de la red local.
- `iniciar.py` escucha solo en `127.0.0.1:8000` y no abre el HTTPS propio del
  puerto 8443: lo atiende el proxy.
- Los iPhone no necesitan instalar certificado: el del dominio ya es de confianza.
- La app Android no cambia: habla HTTPS con la dirección del QR.

Sin la variable, todo sigue como en el depósito (IP local, HTTP 8000 y HTTPS 8443).

### Proxy en otra máquina (por ejemplo un NAS)

Si el proxy que pone el HTTPS no corre en esta PC sino en otra máquina de la red
(un NAS Synology, otro servidor), llega por la IP de la red y no por `localhost`.
En ese caso hay que poner además `CONTROL_DE_STOCK_PROXY_REMOTO=1`: el servidor
sigue escuchando en toda la red (`0.0.0.0:8000`) en vez de solo en `127.0.0.1`.
Con ese modo conviene que el firewall deje pasar el puerto 8000 únicamente desde
la IP del proxy, porque el servidor ya no está protegido por escuchar solo en local.

## La base de datos

Todo vive en `servidor/inventario.db`. Copiar ese archivo respalda el
inventario completo. No está en git a propósito: git no es el backup de
los datos.

## Para desarrollar

```bash
cd servidor
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
pytest tests/ -v
```

Las cantidades se guardan como enteros en milésimas y los importes en
centavos. Sumar decimales en punto flotante acumula error, y un inventario
suma miles de veces.

## Actualizar el servidor de producción

El desarrollo se hace en una PC y se trabaja en otra: el **servidor**. Entre
las dos va GitHub.

1. En la PC de desarrollo, con todo guardado en `master`: doble clic en
   **Subir a produccion.bat**. Corre las pruebas y, si pasan, sube.
2. En el servidor: cerrar la ventana negra de «Iniciar servidor», doble clic
   en **Actualizar servidor.bat** (guarda antes una copia de la base en
   `servidor\copias\` y baja lo nuevo) y después en **Iniciar servidor.bat**.

El servidor necesita Git instalado y haber clonado el repositorio una vez
(`git clone https://github.com/lassave/Control-de-Stock.git`). La base, los
certificados y el APK no viajan por GitHub: cada servidor tiene los suyos.
Si una actualización trae un cambio de esquema de la base, se dice en
`CLAUDE.md` y hay que migrar antes de iniciar.
