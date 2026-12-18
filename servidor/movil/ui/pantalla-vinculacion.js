// La primera pantalla: apuntar la cámara al QR personal del operario.

import { crearEscaner, FORMATOS_DE_QR } from "../camara/escaner.js";
import { crearCliente } from "../datos/cliente.js";
import { conTiempo } from "../nucleo/con-tiempo.js";
import { leerQr } from "../nucleo/datos-del-qr.js";
import { el, montar } from "./dom.js";

export function mostrarVinculacion(contexto) {
  const { raiz, almacen, alVincular } = contexto;
  const video = el("video", { clase: "camara" });
  const aviso = el("p", { clase: "aviso", role: "status" }, "Apuntá la cámara al código QR de tu usuario.");
  let vinculando = false;

  const escaner = crearEscaner(video, async (texto) => {
    if (vinculando) return;
    // La cámara lee todo lo que ve: solo el QR del panel sirve para vincular.
    const datos = leerQr(texto);
    if (!datos) return;

    vinculando = true;
    aviso.textContent = "Conectando con el servidor…";
    try {
      // La web usa su propio origen HTTPS: la dirección del QR es la de HTTP, que
      // desde acá no sirve (la cámara y el service worker exigen HTTPS).
      const url = location.origin;
      const respuesta = await crearCliente(url, datos.token).vincular();
      aviso.textContent = "Guardando en el teléfono…";
      await conTiempo(almacen.guardarVinculacion({
        url,
        token: datos.token,
        operario: respuesta.operario,
        proyecto: respuesta.proyecto,
        pasada: respuesta.pasada,
      }), 10000, "No se pudo guardar en el teléfono. Cerrá la app y volvé a abrirla desde el ícono.");
      aviso.textContent = "Listo, abriendo…";
      escaner.detener();
      // Con await: si abrir «Lo mío» falla, el error se ve en pantalla y no se pierde.
      await alVincular();
    } catch (error) {
      aviso.textContent = error.message;
      vinculando = false;
    }
  }, { formatos: FORMATOS_DE_QR });

  montar(raiz,
    el("h1", {}, "Control de Stock"),
    video,
    aviso,
  );

  escaner.iniciar().catch(() => {
    aviso.textContent =
      "No se pudo abrir la cámara. Revisá que Safari tenga permiso para usarla en Ajustes.";
  });

  return () => escaner.detener();
}
