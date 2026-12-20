// Un escaneo, tal como viaja al servidor. Contraparte de EventoConteo.kt.
//
// Nace en el celular con su propio uuid, y eso es lo que vuelve inofensivo
// reenviarlo: el servidor descarta los uuid que ya recibió. Sin esa garantía la
// web no podría reintentar cuando se corta la señal.

// ISO 8601 UTC sin milésimas (2026-12-18T10:20:30Z): el formato que usa todo el
// sistema como texto.
function iso(fecha) {
  return fecha.toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function nuevoEvento({
  codigo,
  milesimas,
  ubicacionReal = null,
  observaciones = null,
  articuloId = null,
  anulaUuid = null,
  uuid = crypto.randomUUID(),
  ahora = new Date(),
}) {
  const evento = { uuid, codigo, cantidad: milesimas, timestampDispositivo: iso(ahora) };
  const ubicacion = (ubicacionReal ?? "").trim();
  const nota = (observaciones ?? "").trim();
  if (ubicacion) evento.ubicacionReal = ubicacion;
  if (nota) evento.observaciones = nota;
  // Cuando un código está en varias líneas, el servidor no puede adivinar cuál contó.
  if (articuloId !== null) evento.articuloId = articuloId;
  // Una corrección no resta: anula el conteo anterior y deja el nuevo como el vigente.
  if (anulaUuid !== null) evento.anulaUuid = anulaUuid;
  return evento;
}
