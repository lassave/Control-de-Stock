// Qué hacer con lo que el operario tecleó. Contraparte de ReglasDeCarga.kt.
//
// «pide_confirmacion» existe porque hay cargas raras que igual pueden ser
// ciertas: medio tornillo suele ser un error, pero a veces no. Bloquear al
// operario ahí lo deja sin forma de registrar lo que ve.

import { aMilesimas, aTexto } from "./cantidades.js";

const MILESIMAS = 1000;

export function validar(texto, admiteDecimales) {
  let milesimas;
  try {
    milesimas = aMilesimas(texto);
  } catch (error) {
    // Al operario hay que decirle cuál de las dos cosas pasó: si le pedimos que
    // escriba una cantidad cuando era demasiado grande, se pone a corregir un
    // tipeo que no hizo.
    return {
      tipo: "invalida",
      motivo: error.causa === "desborde"
        ? "Esa cantidad es demasiado grande"
        : "Escribí una cantidad, por ejemplo 24 o 3,5",
    };
  }

  if (milesimas < 0) {
    // Restar existe como anulación, no como cantidad negativa.
    return { tipo: "invalida", motivo: "La cantidad no puede ser negativa" };
  }

  if (milesimas % MILESIMAS !== 0 && !admiteDecimales) {
    return {
      tipo: "pide_confirmacion",
      milesimas,
      motivo: `Esta unidad se cuenta entera. ¿Cargamos ${aTexto(milesimas)}?`,
    };
  }

  return { tipo: "valida", milesimas };
}
