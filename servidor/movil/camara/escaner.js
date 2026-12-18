// El escáner de códigos de barras y QR con la cámara trasera.
//
// Safari no trae lector propio (no existe BarcodeDetector), así que se usa un
// decodificador incluido en el servidor: zxing-wasm, en vendor/. Nada se baja de
// internet: durante el conteo puede no haber señal.

import { linternaSoportada } from "../nucleo/linterna.js";
import { prepareZXingModule, readBarcodes } from "../vendor/reader/index.js";

// Por defecto el decodificador busca su .wasm en un CDN. Acá se lo dirigimos al
// servidor local; sin esto, el escaneo fallaría justo cuando no hay internet.
prepareZXingModule({
  overrides: {
    locateFile: (ruta, prefijo) =>
      ruta.endsWith(".wasm") ? new URL(`../vendor/${ruta}`, import.meta.url).href : prefijo + ruta,
  },
  fireImmediately: false,
});

export const FORMATOS_DE_PRODUCTO = [
  "EAN13", "EAN8", "UPCA", "UPCE", "Code128", "Code39", "Code93", "ITF", "Codabar", "DataMatrix", "QRCode",
];
export const FORMATOS_DE_QR = ["QRCode"];

const MS_ENTRE_CUADROS = 120;
const ANCHO_MAXIMO = 960;

export function crearEscaner(video, alLeer, { formatos = FORMATOS_DE_PRODUCTO } = {}) {
  let corriendo = false;
  let flujo = null;
  let candado = null;
  let temporizador = null;
  const lienzo = document.createElement("canvas");
  const contexto = lienzo.getContext("2d", { willReadFrequently: true });

  async function pedirPantallaEncendida() {
    // Si la pantalla se bloquea, la cámara se corta y hay que volver a apuntar.
    try {
      candado = await navigator.wakeLock?.request("screen");
    } catch {
      candado = null;
    }
  }

  async function leerCuadro() {
    if (!corriendo) return;
    if (video.readyState >= 2 && video.videoWidth > 0) {
      const escala = Math.min(1, ANCHO_MAXIMO / video.videoWidth);
      lienzo.width = Math.round(video.videoWidth * escala);
      lienzo.height = Math.round(video.videoHeight * escala);
      contexto.drawImage(video, 0, 0, lienzo.width, lienzo.height);
      try {
        const imagen = contexto.getImageData(0, 0, lienzo.width, lienzo.height);
        const resultados = await readBarcodes(imagen, {
          formats: formatos, tryHarder: true, maxNumberOfSymbols: 1,
        });
        if (corriendo && resultados.length > 0 && resultados[0].text) alLeer(resultados[0].text);
      } catch {
        // Un cuadro que no se pudo leer no es un error: el siguiente puede salir.
      }
    }
    if (corriendo) temporizador = setTimeout(leerCuadro, MS_ENTRE_CUADROS);
  }

  let linternaPrendida = false;

  function pista() {
    return flujo?.getVideoTracks?.()[0] ?? null;
  }

  return {
    linternaDisponible() {
      try {
        return linternaSoportada(pista()?.getCapabilities?.());
      } catch {
        return false;
      }
    },
    // Devuelve si quedó prendida. Si el teléfono la rechaza, queda apagada.
    async alternarLinterna() {
      try {
        await pista().applyConstraints({ advanced: [{ torch: !linternaPrendida }] });
        linternaPrendida = !linternaPrendida;
      } catch {
        linternaPrendida = false;
      }
      return linternaPrendida;
    },
    async iniciar() {
      flujo = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      video.setAttribute("playsinline", "");
      video.muted = true;
      video.srcObject = flujo;
      await video.play();
      corriendo = true;
      await pedirPantallaEncendida();
      temporizador = setTimeout(leerCuadro, MS_ENTRE_CUADROS);
    },
    detener() {
      corriendo = false;
      clearTimeout(temporizador);
      flujo?.getTracks().forEach((pista) => pista.stop());
      video.srcObject = null;
      candado?.release?.().catch(() => {});
      candado = null;
    },
  };
}
