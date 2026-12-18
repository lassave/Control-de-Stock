// Conversión entre texto y enteros escalados (milésimas).
//
// Las cantidades viajan y se guardan en milésimas: sumar punto flotante acumula
// error y un inventario suma miles de veces. Es la contraparte de
// Cantidades.kt y de servidor/app/cantidades.py, con los mismos casos de prueba.
// Todo el cálculo es con enteros (BigInt); nunca se pasa por Number decimal.

const MILESIMAS = 1000n;
const MAXIMO = 2147483647n;
const MINIMO = -2147483648n;
const SOLO_DIGITOS = /^-?\d+$/;

function error(mensaje, causa) {
  const e = new Error(mensaje);
  if (causa) e.causa = causa;
  return e;
}

// Los ERP exportan indistintamente 1.234,56 y 1,234.56. Si conviven los dos
// caracteres, el último es el decimal y el otro agrupa miles; si hay uno solo
// repetido (1.234.567) solo puede agrupar miles.
function agrupacionValida(entero, separadorMiles) {
  if (!entero.includes(separadorMiles)) return SOLO_DIGITOS.test(entero);
  const escapado = separadorMiles === "." ? "\\." : ",";
  return new RegExp(`^-?\\d{1,3}(${escapado}\\d{3})+$`).test(entero);
}

function partir(limpio) {
  const coma = limpio.lastIndexOf(",");
  const punto = limpio.lastIndexOf(".");

  if (coma === -1 && punto === -1) {
    if (!SOLO_DIGITOS.test(limpio)) throw error(`Cantidad inválida: «${limpio}»`);
    return [limpio, ""];
  }

  let separadorDecimal;
  if (coma >= 0 && punto >= 0) {
    separadorDecimal = coma > punto ? "," : ".";
  } else {
    const unico = coma >= 0 ? "," : ".";
    if (limpio.split(unico).length - 1 > 1) {
      if (!agrupacionValida(limpio, unico)) throw error(`Cantidad inválida: «${limpio}»`);
      return [limpio.split(unico).join(""), ""];
    }
    separadorDecimal = unico;
  }

  const separadorMiles = separadorDecimal === "," ? "." : ",";
  const corte = limpio.lastIndexOf(separadorDecimal);
  let entero = limpio.slice(0, corte);
  const decimal = limpio.slice(corte + 1);

  // Un separador suelto no es cero: es una celda rota. Devolver cero sería lo
  // peor, porque un cero pasa por un conteo real.
  if (decimal === "" || !/^\d+$/.test(decimal)) throw error(`Cantidad inválida: «${limpio}»`);

  if (entero === "" || entero === "-") entero += "0";
  if (!agrupacionValida(entero, separadorMiles)) throw error(`Cantidad inválida: «${limpio}»`);

  return [entero.split(separadorMiles).join(""), decimal];
}

export function aMilesimas(texto) {
  const limpio = String(texto).trim();
  if (limpio === "") throw error("La cantidad está vacía");

  const [entero, decimal] = partir(limpio);
  const negativo = entero.startsWith("-");
  const digitosEnteros = BigInt(negativo ? entero.slice(1) : entero);

  // Redondeo y no truncamiento: truncar sesgaría todas las cantidades a la baja.
  const tres = (decimal + "000").slice(0, 3);
  let milesimas = digitosEnteros * MILESIMAS + BigInt(tres);
  if (decimal.length > 3 && decimal[3] >= "5") milesimas += 1n;
  if (negativo) milesimas = -milesimas;

  // Un valor que no entra en el entero se daría vuelta en silencio: un número
  // inventado es peor que un error, pasa por una cantidad real.
  if (milesimas > MAXIMO || milesimas < MINIMO) {
    throw error(`La cantidad es demasiado grande: «${texto}»`, "desborde");
  }
  return Number(milesimas);
}

export function aTexto(milesimas) {
  const valor = BigInt(milesimas);
  const signo = valor < 0n ? "-" : "";
  const absoluto = valor < 0n ? -valor : valor;
  const entero = absoluto / MILESIMAS;
  const resto = absoluto % MILESIMAS;
  if (resto === 0n) return `${signo}${entero}`;
  const decimales = resto.toString().padStart(3, "0").replace(/0+$/, "");
  return `${signo}${entero},${decimales}`;
}
