// El cliente HTTP del servidor de inventario. Contraparte de ClienteServidor.kt.
//
// Los mensajes de error son de pantalla, no de registro: el operario los lee en
// el depósito, así que van en castellano llano y dicen qué hacer.

// `reintentable` distingue lo que puede andar más tarde —el celular salió del
// alcance del wifi— de lo que nunca va a andar —el token se revocó—. Sin esa
// distinción, la web reintenta para siempre o descarta trabajo.
//
// `contenidoRechazado` responde otra pregunta: si el servidor llegó a leer lo
// que se le mandó y lo rechazó por lo que es. El token revocado, el inventario
// cerrado y el portal cautivo de una WiFi ajena no son reintentables, pero el
// pedido nunca llegó a evaluarse: el operario revincula y andaba.
export class ErrorDeServidor extends Error {
  constructor(mensaje, { estado = 0, reintentable, contenidoRechazado = false }) {
    super(mensaje);
    this.name = "ErrorDeServidor";
    this.estado = estado;
    this.reintentable = reintentable;
    this.contenidoRechazado = contenidoRechazado;
  }
}

function detalleDe(texto) {
  try {
    const d = JSON.parse(texto);
    return typeof d?.detail === "string" && d.detail ? d.detail : null;
  } catch {
    return null;
  }
}

function traducir(estado, texto) {
  if (estado === 401) {
    return new ErrorDeServidor(
      "Este celular ya no está vinculado. Escaneá de nuevo el QR del panel.",
      { estado, reintentable: false },
    );
  }
  if (estado === 409) {
    return new ErrorDeServidor(
      "El inventario está cerrado. No se pueden cargar más conteos.",
      { estado, reintentable: false },
    );
  }
  if (estado === 400) {
    // Traer la explicación del servidor es lo que prueba que contestó él y no un
    // intermediario. Un 400 sin detalle legible no cierra nada.
    const detalle = detalleDe(texto);
    return detalle
      ? new ErrorDeServidor(detalle, { estado, reintentable: false, contenidoRechazado: true })
      : new ErrorDeServidor("El servidor rechazó el pedido.", { estado, reintentable: false });
  }
  // El cuerpo llegó cortado: la conexión se interrumpió a mitad de envío. Nadie
  // llegó a leerlo, así que mandarlo de nuevo funciona.
  if (estado === 422) {
    return new ErrorDeServidor("El pedido no llegó entero. Se va a reintentar solo.", {
      estado, reintentable: true,
    });
  }
  if (estado >= 500 && estado <= 599) {
    return new ErrorDeServidor("El servidor tuvo un problema. Se va a reintentar solo.", {
      estado, reintentable: true,
    });
  }
  return new ErrorDeServidor(detalleDe(texto) ?? "No se pudo completar la operación.", {
    estado, reintentable: false,
  });
}

// Lo que viaja de un conteo: sin los campos vacíos, como los manda Android.
function paraEnviar(evento) {
  const salida = {
    uuid: evento.uuid,
    codigo: evento.codigo,
    cantidad: evento.cantidad,
    timestamp_dispositivo: evento.timestampDispositivo,
  };
  if (evento.ubicacionReal) salida.ubicacion_real = evento.ubicacionReal;
  if (evento.observaciones) salida.observaciones = evento.observaciones;
  if (evento.anulaUuid) salida.anula_uuid = evento.anulaUuid;
  if (evento.articuloId) salida.articulo_id = evento.articuloId;
  return salida;
}

// Un pedido que no contesta en este tiempo se corta: sin esto, un servidor que no
// responde deja la pantalla esperando para siempre.
const TIEMPO_MAXIMO_MS = 20000;

export function crearCliente(baseUrl, token, fetchFn = (...args) => fetch(...args), { tiempoMaximoMs = TIEMPO_MAXIMO_MS } = {}) {
  const base = String(baseUrl).replace(/\/+$/, "");

  async function traer(ruta, cuerpo) {
    const opciones = { headers: { "X-Token": token } };
    if (cuerpo !== undefined) {
      opciones.method = "POST";
      opciones.headers["Content-Type"] = "application/json; charset=utf-8";
      opciones.body = JSON.stringify(cuerpo);
    }

    let respuesta;
    let texto;
    const corte = new AbortController();
    opciones.signal = corte.signal;
    const temporizador = setTimeout(() => corte.abort(), tiempoMaximoMs);
    try {
      respuesta = await fetchFn(`${base}${ruta}`, opciones);
      // La lectura del cuerpo también puede cortarse: es el caso normal cuando el
      // operario se aleja del alcance del wifi.
      texto = await respuesta.text();
    } catch {
      throw new ErrorDeServidor("Sin conexión con el servidor. Se va a reintentar solo.", {
        estado: 0, reintentable: true,
      });
    } finally {
      clearTimeout(temporizador);
    }

    if (!respuesta.ok) throw traducir(respuesta.status, texto);

    try {
      return JSON.parse(texto);
    } catch {
      // Reintentar contra algo que no es el servidor esperado no arregla nada:
      // puede ser el portal de una WiFi pública.
      throw new ErrorDeServidor("El servidor contestó algo que no se entiende.", {
        estado: respuesta.status, reintentable: false,
      });
    }
  }

  return {
    vincular: () => traer("/api/dispositivo/vincular", {}),
    operarios: () => traer("/api/dispositivo/operarios"),
    identificar: (nombre, pin = null) => traer("/api/dispositivo/identificar", { nombre, pin }),
    maestro: () => traer("/api/dispositivo/maestro"),
    misUbicaciones: () => traer("/api/dispositivo/mis-ubicaciones"),
    enviarConteos: (eventos) =>
      traer("/api/dispositivo/conteos", { conteos: eventos.map(paraEnviar) }),
  };
}
