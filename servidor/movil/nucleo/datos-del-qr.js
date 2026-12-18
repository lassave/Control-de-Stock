// Lo que el panel mete adentro del QR de vinculación: {"u": dirección, "t": token}.
//
// La cámara está siempre activa, así que va a leer etiquetas de productos, QR de
// wifi y lo que haya en la pared. Nada de eso puede vincular ni romper la web:
// solo se acepta lo que trae las dos cosas que hacen falta.
export function leerQr(texto) {
  let datos;
  try {
    datos = JSON.parse(texto);
  } catch {
    return null;
  }
  if (datos === null || typeof datos !== "object" || Array.isArray(datos)) return null;

  const url = typeof datos.u === "string" ? datos.u.trim() : "";
  const token = typeof datos.t === "string" ? datos.t.trim() : "";
  if (!url || !token) return null;
  return { url, token };
}
