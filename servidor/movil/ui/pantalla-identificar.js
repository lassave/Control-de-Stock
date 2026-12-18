// Cambiar de operario en un celular que ya está vinculado, con nombre y PIN.
//
// Solo se ofrece con el celular ya vinculado: el servidor pide el token de quien
// ya tenía el celular para listar a los operarios. La primera vez es por QR.

import { crearCliente } from "../datos/cliente.js";
import { el, montar } from "./dom.js";

export async function mostrarIdentificar(contexto) {
  const { raiz, almacen, alVincular, volver } = contexto;
  const vinculacion = await almacen.vinculacion();
  const cliente = crearCliente(vinculacion.url, vinculacion.token);
  const aviso = el("p", { clase: "aviso", role: "status" }, "Buscando operarios…");
  const lista = el("div", { clase: "lista" });

  montar(raiz,
    el("h1", {}, "¿Quién sos?"),
    aviso,
    lista,
    el("button", { clase: "secundario", alClick: volver }, "Volver"),
  );

  async function entrar(operario, pin) {
    try {
      const r = await cliente.identificar(operario.nombre, pin);
      await almacen.guardarVinculacion({
        url: vinculacion.url, token: r.token,
        operario: r.operario, proyecto: r.proyecto, pasada: r.pasada,
      });
      alVincular();
    } catch (error) {
      aviso.textContent = error.message;
    }
  }

  try {
    const { operarios } = await cliente.operarios();
    aviso.textContent = operarios.length ? "Elegí tu nombre." : "No hay operarios cargados.";
    for (const operario of operarios) {
      const pin = el("input", { type: "password", inputmode: "numeric", placeholder: "PIN", clase: "pin" });
      lista.append(el("div", { clase: "fila" },
        el("button", { alClick: () => entrar(operario, operario.tiene_pin ? pin.value : null) }, operario.nombre),
        operario.tiene_pin ? pin : null,
      ));
    }
  } catch (error) {
    aviso.textContent = error.message;
  }
}
