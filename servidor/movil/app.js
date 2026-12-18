// Punto de entrada de la web del celular: decide qué pantalla mostrar y mantiene
// viva la sincronización.
//
// Sin vinculación va la pantalla del QR; con vinculación, «Lo mío». Cada pantalla
// devuelve algo para limpiar al irse (apagar la cámara).

import { crearAlmacen } from "./datos/almacen.js";
import { adaptadorIdb } from "./datos/almacen-idb.js";
import { crearActualizador } from "./datos/actualizador.js";
import { crearCliente } from "./datos/cliente.js";
import { crearSincronizador } from "./datos/sincronizador.js";
import { avisoDeInstalacion } from "./ui/aviso-instalar.js";
import { mostrarContar } from "./ui/pantalla-contar.js";
import { mostrarIdentificar } from "./ui/pantalla-identificar.js";
import { mostrarLoMio } from "./ui/pantalla-lo-mio.js";
import { mostrarVinculacion } from "./ui/pantalla-vinculacion.js";

const raiz = document.querySelector("#app");
const almacen = crearAlmacen(adaptadorIdb());
const sincronizadorBase = crearSincronizador({ almacen, crearCliente });
const actualizador = crearActualizador({ almacen, crearCliente });

const SEGUNDOS_ENTRE_SINCRONIZACIONES = 30;

let limpiar = null;
let pantallaActual = null;

// Cada vez que termina de subir, la pantalla se redibuja: sin esto, «Faltan enviar
// 1» seguiría a la vista aunque el conteo ya haya llegado al servidor.
const sincronizador = {
  async sincronizar() {
    const resultado = await sincronizadorBase.sincronizar();
    pantallaActual?.redibujar?.();
    return resultado;
  },
};

async function ir(mostrar) {
  const salida = limpiar;
  limpiar = null;
  salida?.();
  const resultado = await mostrar(contexto);
  if (typeof resultado === "function") limpiar = resultado;
  pantallaActual = resultado;
}

const contexto = {
  raiz, almacen, sincronizador, actualizador,
  alVincular: () => inicio(),
  volver: () => inicio(),
  irAContar: () => ir(mostrarContar),
  irAIdentificar: () => ir(mostrarIdentificar),
};

async function inicio() {
  const vinculacion = await almacen.vinculacion();
  if (!vinculacion) {
    await ir(mostrarVinculacion);
    // En iPhone hay que instalar ANTES de vincular: Safari y la pantalla de inicio
    // no comparten datos.
    const aviso = avisoDeInstalacion();
    if (aviso) raiz.prepend(aviso);
    return;
  }
  await ir(mostrarLoMio);
  // Al abrir (y al volver del fondo) se baja la asignación vigente; sin señal se
  // sigue con la última que bajó.
  await refrescar();
}

async function refrescar() {
  await sincronizador.sincronizar();
  const r = await actualizador.actualizar();
  if (r.ok) pantallaActual?.redibujar?.();
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && pantallaActual?.redibujar) refrescar();
});
// Al volver la red, lo pendiente sube solo.
window.addEventListener("online", () => sincronizador.sincronizar());
setInterval(() => sincronizador.sincronizar(), SEGUNDOS_ENTRE_SINCRONIZACIONES * 1000);

// El service worker guarda la aplicación para abrir sin señal. Solo existe en
// contextos seguros (HTTPS): en HTTP plano `serviceWorker` no está y se sigue igual.
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/m/sw.js", { scope: "/m/" }).catch(() => {});
}

inicio();
