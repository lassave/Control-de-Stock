"use strict";

// Estado del panel. `filtros` vive acá para que el refresco automático no
// los pierda ni mueva el scroll: un tablero que salta mientras se lee es
// inservible.
const estado = {
  proyecto: null,
  filtros: {
    texto: "", estado: "", grupo: "", ubicacion: "",
    solo_errores_carga: false, solo_agregados: false, solo_fuera_sector: false,
  },
  // Detalle del conteo en el tablero: plegado se ve solo el final.
  recuentosAbiertos: false,
  recuentosMax: 0,
  // Separado de `filtros`: cada pestaña tiene sus propios controles, y
  // compartir un solo objeto haría que filtrar el tablero cambie en
  // silencio lo que exporta el reparto.
  reparto: {
    filtros: { texto: "", estado: "", ubicacion: "" },
    // "operario" o "grupo": qué tarjetas se ven en Avance por ubicación.
    criterio: "operario",
  },
  recuento: {
    filtroTexto: "",
    // Arranca vacío a propósito: hay que marcar a mano lo que entra al
    // recuento, no al revés. Son ubicaciones, no SKU: cada una entra
    // entera, con todos sus SKU A RECONTAR.
    seleccionadas: new Set(),
    // Lo mismo, cuando se elige por grupo.
    vista: "ubicacion",
    gruposSeleccionados: new Set(),
    operarioPorGrupo: {},
    sinContarPorGrupo: {},
    itemsPorPasada: {},
    // El recuento abierto más nuevo: a ese se le pueden sumar ubicaciones.
    abierto: null,
    ultimoDibujo: "",
    // Ubicación -> id de operario elegido en el selector de esa fila.
    operarioPorUbicacion: {},
    filas: [],
    avancePorPasada: {},
  },
};

const ESTADOS = {
  "SIN CONTAR": "estado-sin-contar",
  "CONSOLIDADO": "estado-consolidado",
  "A RECONTAR": "estado-a-recontar",
  "AJUSTE": "estado-ajuste",
};

const ESCAPES = {
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
};

const $ = (selector) => document.querySelector(selector);

// Separa los valores de un filtro con varios elegidos (igual que el servidor).
const SEPARADOR = "\x1f";

const elegidosDe = (valor) => (valor ? valor.split(SEPARADOR) : []);

// El maestro lo escribe el cliente, no nosotros. Una descripción como
// «CAÑO 3/4 <PVC>» alcanza para que el navegador se coma la fila entera sin
// avisar, así que todo dato del servidor pasa por acá antes de ir al HTML.
function esc(valor) {
  if (valor === null || valor === undefined) return "";
  return String(valor).replace(/[&<>"']/g, (caracter) => ESCAPES[caracter]);
}

async function pedir(url, opciones = {}) {
  const respuesta = await fetch(url, opciones);
  if (!respuesta.ok) {
    if (respuesta.status === 401 && !url.startsWith("/api/auth/recuperar/")) {
      await cargarEstadoDeAuth();
    }
    const cuerpo = await respuesta.json().catch(() => ({}));
    throw new Error(cuerpo.detail || "No se pudo completar la operación");
  }
  return respuesta.json();
}

function milesimasATexto(valor) {
  if (valor === null || valor === undefined) return "";
  const signo = valor < 0 ? "-" : "";
  const absoluto = Math.abs(valor);
  const entero = Math.floor(absoluto / 1000);
  const resto = absoluto % 1000;
  if (resto === 0) return `${signo}${entero}`;
  return `${signo}${entero},${String(resto).padStart(3, "0").replace(/0+$/, "")}`;
}

// --- Tablero ---------------------------------------------------------------

function dibujarMetricas(resumen) {
  const tarjetas = [
    ["Avance", `${resumen.avance_pct}%`, "acento"],
    ["Contados", `${resumen.contados} / ${resumen.articulos}`, ""],
    ["Consolidados", resumen.consolidados, "verde"],
    ["A recontar", resumen.a_recontar, "alerta"],
    ["Para ajuste", resumen.para_ajuste, "alerta"],
    ["Posible error de carga", resumen.posibles_errores_carga, ""],
    ["Agregados", resumen.altas_rapidas, ""],
  ];
  $("#metricas").innerHTML = tarjetas
    .map(([rotulo, valor, clase]) =>
      `<div class="metrica${clase ? " " + clase : ""}"><div class="valor">${esc(valor)}</div>` +
      `<div class="rotulo">${rotulo}</div></div>`)
    .join("");
}

// La descripción se corta en renglones de hasta 64 caracteres, sin partir
// palabras, para que se lea entera. Solo cambia cómo se ve: el dato es el mismo.
function enRenglones(texto, ancho = 64) {
  const renglones = [""];
  for (const palabra of String(texto ?? "").split(/\s+/).filter(Boolean)) {
    const actual = renglones[renglones.length - 1];
    if (!actual) renglones[renglones.length - 1] = palabra;
    else if (actual.length + 1 + palabra.length <= ancho) {
      renglones[renglones.length - 1] = `${actual} ${palabra}`;
    } else renglones.push(palabra);
  }
  return renglones.map((r) => esc(r)).join("<br>");
}

function dibujarFila(fila) {
  const clase = ESTADOS[fila.estado] || "";
  // El borde lateral se ve escaneando la tabla con la mirada; el chip de
  // estado solo no alcanza en una tabla larga.
  const claseFila = ["A RECONTAR", "AJUSTE"].includes(fila.estado) ? "fila-alerta"
    : fila.estado === "CONSOLIDADO" ? "fila-ok" : "";
  const marca = fila.posible_error_carga
    ? `<span class="marca" title="Revisar antes de recontar: ` +
      `${esc(fila.posible_error_carga)}">⌨ ${esc(fila.posible_error_carga)}</span>`
    : "";
  // Quién tiene el conteo vigente: es lo que importa al exportar.
  const contadoPor = fila.contado_por.map((n) => esc(n)).join(", ");
  const fueraDeSector = fila.fuera_asignacion
    ? `<span class="marca" title="Alguno de los conteos de este artículo se ` +
      `hizo fuera de la ubicación asignada al operario. El detalle exportado ` +
      `dice quién y dónde.">⚑ Sí</span>`
    : "";
  const variasVeces = fila.conteos_vigentes > 1
    ? `<span class="marca" title="Hay ${esc(fila.conteos_vigentes)} conteos vigentes de este ` +
      `artículo: dos personas lo contaron sin enterarse y el total es la suma. ` +
      `Si es un error, corregilo desde el celular.">⚑ contado ${esc(fila.conteos_vigentes)} veces</span>`
    : "";
  // Día/mes/año en la hora de esta PC: el servidor manda la hora universal y,
  // sin convertirla, un conteo de la noche aparecería con el día siguiente.
  const fecha = fila.fecha
    ? new Date(fila.fecha).toLocaleDateString("es-AR",
      { day: "2-digit", month: "2-digit", year: "numeric" })
    : "";

  const descripcion = enRenglones(fila.descripcion);
  const agregado = fila.origen === "alta_rapida"
    ? `<span class="marca">AGREGADO</span>`
    : "";

  return `
    <tr${claseFila ? ` class="${claseFila}"` : ""}>
      <td class="num">${esc(fila.id_orden)}</td>
      <td class="sku">${esc(fila.sku)} ${agregado}</td>
      <td data-col="codigos_de_barra">${esc(fila.codigos_de_barra)}</td>
      <td class="descripcion">${descripcion}</td>
      <td data-col="grupo">${esc(fila.grupo)}</td>
      <td data-col="ubicacion" class="centrada">${esc(fila.ubicacion)}</td>
      <td class="centrada contado-por">${contadoPor}</td>
      <td>${esc(fila.unidad)}</td>
      <td class="num centrada">${esc(milesimasATexto(fila.stock_sistema))}</td>
      <td class="num centrada col-detalle">${esc(milesimasATexto(fila.conteo_inicial))}</td>
      <td class="num centrada col-detalle">${esc(milesimasATexto(fila.dif_inicial))}</td>
      <td class="centrada col-detalle">${esc(fila.observaciones_iniciales)}</td>
      ${celdasDeRecuento(fila)}
      <td class="num centrada">${esc(milesimasATexto(fila.ultimo_conteo))}</td>
      <td class="num centrada">${esc(milesimasATexto(fila.dif))}</td>
      <td class="centrada">${esc(fila.observaciones_finales)}</td>
      <td class="centrada">
        <span class="estado ${clase}">${esc(fila.estado)}</span>
      </td>
      <td>${esc(fecha)}</td>
      <td>${esc(fila.ubicacion_real)}</td>
      <td>${fueraDeSector}</td>
      <td class="centrada">${marca} ${variasVeces}</td>
      <td data-col="tipo">${esc(fila.tipo)}</td>
      <td data-col="material">${esc(fila.material)}</td>
    </tr>`;
}

function dibujarEncabezadoDeRecuentos() {
  document.querySelectorAll("#tabla th.col-recuento").forEach((th) => th.remove());
  const titulos = Array.from({ length: estado.recuentosMax }, (_, i) =>
    `<th class="col-recuento col-detalle centrada">${i + 1}°<br>recuento</th>` +
    `<th class="col-recuento col-detalle centrada">Dif<br>recuento</th>` +
    `<th class="col-recuento col-detalle centrada">Observaciones<br>recuento</th>`);
  $("#th-obs").insertAdjacentHTML("afterend", titulos.join(""));
}

function celdasDeRecuento(fila) {
  return Array.from({ length: estado.recuentosMax }, (_, i) => {
    const r = fila.recuentos[i];
    return `<td class="num centrada col-detalle">${r ? esc(milesimasATexto(r.cantidad)) : ""}</td>` +
      `<td class="num centrada col-detalle">${r ? esc(milesimasATexto(r.dif)) : ""}</td>` +
      `<td class="centrada col-detalle">${r ? esc(r.observaciones) : ""}</td>`;
  }).join("");
}

/** Conteo, recuentos y sus diferencias van agrupados detrás del final. */
function alternarDetalleDelConteo() {
  estado.recuentosAbiertos = !estado.recuentosAbiertos;
  const desplegado = estado.recuentosAbiertos;
  $("#tabla").classList.toggle("detalle-abierto", desplegado);
  document.querySelectorAll(".plegar-recuentos").forEach((boton) => {
    boton.title = `${desplegado ? "Plegar" : "Desplegar"} el detalle del conteo`;
    boton.setAttribute("aria-expanded", String(desplegado));
  });
}

function dibujarFilas(filas) {
  $("#tabla tbody").innerHTML = filas.map(dibujarFila).join("");
}

// Las columnas que el Excel no trajo (no se emparejaron al importar) no se
// dibujan: una columna vacía solo ocupa lugar. El servidor dice cuáles tienen
// datos en todo el proyecto, así filtrar no las hace aparecer y desaparecer.
function mostrarColumnasConDatos(conDatos) {
  document.querySelectorAll("#tabla [data-col]").forEach((celda) => {
    celda.hidden = !conDatos.includes(celda.dataset.col);
  });
  // Un filtro por una columna que no existe no filtra nada.
  $("#filtro-grupo").hidden = !conDatos.includes("grupo");
  $("#filtro-ubicacion").hidden = !conDatos.includes("ubicacion");
}

function completarOpciones(select, valores, rotuloTodos) {
  const elegido = select.value;
  select.innerHTML = `<option value="">${rotuloTodos}</option>` +
    valores.map((valor) => `<option>${esc(valor)}</option>`).join("");
  select.value = elegido;
}

/**
 * Las casillas de grupos. Solo se rearman si cambió la lista, para no perder
 * lo que se está tildando cuando entra el refresco automático.
 */
function completarGrupos(grupos) {
  const lista = $("#filtro-grupo .multiple-lista");
  const firma = grupos.join(SEPARADOR);
  if (lista.dataset.firma === firma) return;
  const tildados = new Set(
    [...lista.querySelectorAll("input:checked")].map((casilla) => casilla.value));
  lista.dataset.firma = firma;
  lista.innerHTML = grupos.map((grupo) => {
    const marcado = tildados.has(grupo) ? " checked" : "";
    return `<label><input type="checkbox" value="${esc(grupo)}"${marcado}> ${esc(grupo)}</label>`;
  }).join("");
}

/** El rótulo del botón de grupos dice qué se está filtrando. */
function rotularGrupos() {
  const elegidos = elegidosDe(estado.filtros.grupo);
  $("#filtro-grupo summary").textContent = !elegidos.length ? "Todos los grupos"
    : elegidos.length === 1 ? elegidos[0] : `Grupos (${elegidos.length})`;
}

/**
 * Un desplegable de casillas con Aceptar y Cancelar. Lo tildado vale recién
 * al aceptar; cerrarlo de cualquier otra forma vuelve a lo que había.
 */
function armarDesplegable(detalle, estaAplicada, alAceptar) {
  const restaurar = () => {
    detalle.querySelectorAll("input").forEach((casilla) => {
      casilla.checked = estaAplicada(casilla);
    });
  };
  const opciones = detalle.querySelector(".multiple-opciones");

  detalle.addEventListener("toggle", () => {
    if (!detalle.open) {
      restaurar();
      return;
    }
    // Posición fija: la barra de filtros se desliza al costado y la recortaría.
    const caja = detalle.getBoundingClientRect();
    opciones.style.top = `${caja.bottom + 4}px`;
    opciones.style.left =
      `${Math.max(8, Math.min(caja.left, window.innerWidth - opciones.offsetWidth - 8))}px`;
  });
  detalle.querySelector("[data-aceptar]").addEventListener("click", () => {
    alAceptar([...detalle.querySelectorAll("input:checked")]);
    detalle.open = false;
  });
  detalle.querySelector("[data-cancelar]").addEventListener("click", () => {
    restaurar();
    detalle.open = false;
  });
  document.addEventListener("click", (evento) => {
    if (!detalle.contains(evento.target)) detalle.open = false;
  });
  window.addEventListener("resize", () => { detalle.open = false; });
  window.addEventListener("scroll", () => { detalle.open = false; });
}

function parametrosDeFiltros() {
  return new URLSearchParams(estado.filtros).toString();
}

function actualizarEnlacesDeExportacion() {
  if (!estado.proyecto) return;
  // Los enlaces arrastran los filtros vigentes: se exporta lo que está en
  // pantalla. Recibir el depósito entero después de acotar el tablero se
  // lee como si fuera el recorte, que es peor que no exportar nada.
  const proyectoId = estado.proyecto.id;
  const parametros = parametrosDeFiltros();
  $("#exportar-resumen").href =
    `/api/proyectos/${proyectoId}/exportar/resumen?${parametros}`;
  $("#exportar-detalle").href =
    `/api/proyectos/${proyectoId}/exportar/detalle?${parametros}`;
}

/** Cuántas líneas dejó el filtro, sobre el total. Sin filtros no se muestra. */
function mostrarResumenDelFiltro(mostradas, total) {
  const caja = $("#resumen-filtro");
  caja.hidden = !Object.values(estado.filtros).some(Boolean);
  if (caja.hidden) return;
  const porcentaje = total ? (mostradas * 100) / total : 0;
  const numero = (n) => n.toLocaleString("es-AR", { maximumFractionDigits: 1 });
  caja.textContent =
    `Mostrando ${numero(mostradas)} de ${numero(total)} líneas (${numero(porcentaje)} %)`;
}

async function refrescarTablero() {
  if (!estado.proyecto) return;

  const envoltorio = $("#envoltorio-tabla");
  const scroll = envoltorio.scrollTop;
  const proyectoId = estado.proyecto.id;

  const datos = await pedir(
    `/api/proyectos/${proyectoId}/tablero?${parametrosDeFiltros()}`);

  dibujarMetricas(datos.resumen);
  // Las columnas de recuento existen recién cuando se abre alguno.
  estado.recuentosMax = datos.resumen.hay_recuento
    ? Math.max(1, datos.resumen.recuentos_max) : 0;
  dibujarEncabezadoDeRecuentos();
  dibujarFilas(datos.filas);
  mostrarResumenDelFiltro(datos.filas.length, datos.resumen.articulos);
  mostrarColumnasConDatos(datos.columnas_con_datos || []);
  actualizarEnlacesDeExportacion();

  completarGrupos(datos.grupos || []);
  completarOpciones($("#filtro-ubicacion"),
    [...new Set(datos.filas.map((f) => f.ubicacion).filter(Boolean))].sort(),
    "Todas las ubicaciones");

  envoltorio.scrollTop = scroll;
}

// El refresco automático no puede tirar abajo el panel. Si el servidor no
// contesta —el equipo se durmió, se cayó el wifi del depósito— se avisa y se
// sigue intentando, en vez de dejar una pantalla congelada que miente.
// Una conexión lenta puede hacer que el ciclo siguiente arranque antes de que
// termine el anterior: sin esta bandera las dos respuestas pelean por pintar.
let refrescando = false;
// Lo que pide la persona (filtrar, buscar) no se puede perder: si llega con
// una carga en curso, se anota y se pide apenas esa termina.
let pedidoPendiente = false;

function pedirRefresco() {
  if (refrescando) pedidoPendiente = true;
  else refrescarSinRomper();
}

async function refrescarSinRomper() {
  if (refrescando) return;
  refrescando = true;
  try {
    await refrescarTablero();
    await refrescarReparto();
    await refrescarRecuentosAbiertos();
    if ($("#proyecto-actual").classList.contains("error")) {
      $("#proyecto-actual").textContent = "";
    }
    $("#proyecto-actual").classList.remove("error");
  } catch (error) {
    $("#proyecto-actual").classList.add("error");
    $("#proyecto-actual").textContent = `Sin conexión con el servidor (${error.message})`;
  } finally {
    refrescando = false;
    if (pedidoPendiente) {
      pedidoPendiente = false;
      refrescarSinRomper();
    }
  }
}

// --- Avance por ubicación ----------------------------------------------------

/** Una fila del detalle de un operario, dentro de su tarjeta desplegada. */
function dibujarDetalleOperario(item) {
  const clase = ESTADOS[item.estado] || "";
  return `
    <tr>
      <td>${esc(item.ubicacion)}</td>
      <td>${esc(item.sku)}</td>
      <td>${esc(item.descripcion)}</td>
      <td><span class="estado ${clase}">${esc(item.estado)}</span></td>
      <td>${item.contado ? "✓" : ""}</td>
    </tr>`;
}

/**
 * La tarjeta de un operario: resumen numérico siempre visible, detalle de
 * sus artículos solo al desplegar. `<details>` nativo, sin JavaScript propio
 * para abrir y cerrar.
 *
 * `abiertos` es el conjunto de operarios que ya estaban desplegados antes de
 * este redibujado: sin esto, el refresco automático de cada cuatro segundos
 * reconstruye las tarjetas desde cero y las cierra solas, aunque nadie haya
 * tocado la flecha.
 */
function dibujarTarjetaOperario(operario, abiertos) {
  const ubicaciones = operario.ubicaciones
    .map((u) => `<span class="chip-ubicacion">${esc(u)}</span>`).join("");
  const detalle = operario.detalle.map(dibujarDetalleOperario).join("");
  const abierto = abiertos.has(operario.operario) ? " open" : "";
  // El borde lateral dice de un vistazo si terminó, está en curso, o no
  // empezó, sin tener que leer el número de avance.
  const claseAvance = operario.avance_pct === 100 ? " completo"
    : operario.avance_pct > 0 ? " en-curso" : "";

  return `
    <details class="tarjeta-operario${claseAvance}" data-operario="${esc(operario.operario)}"${abierto}>
      <summary>
        <div class="resumen-operario">
          <strong>${esc(operario.operario)}</strong>
          <span class="ubicaciones-resumen">${ubicaciones}</span>
        </div>
        <div class="resumen-numerico">
          <div class="dato">
            <span class="valor">${esc(operario.total)}</span>
            <span class="rotulo">Cantidad asignada</span>
          </div>
          <div class="dato">
            <span class="valor dato-verde">${esc(operario.contados)}</span>
            <span class="rotulo">Cantidad contada</span>
          </div>
          <div class="dato">
            <span class="valor dato-ambar">${esc(operario.sin_contar)}</span>
            <span class="rotulo">Cantidad sin contar</span>
          </div>
          <div class="dato">
            <span class="valor">${esc(operario.avance_pct)}%</span>
            <span class="rotulo">% de avance</span>
          </div>
        </div>
        <span class="flecha-desplegar" aria-hidden="true">▾</span>
      </summary>
      <table class="detalle-operario">
        <thead>
          <tr>
            <th>Ubicación</th><th>SKU</th><th>Descripción</th>
            <th>Estado</th><th>Contado</th>
          </tr>
        </thead>
        <tbody>${detalle}</tbody>
      </table>
    </details>`;
}

/**
 * Misma tarjeta que la de operario —mismas clases, mismo CSS— pero por
 * grupo del maestro: acá no hay detalle fila por fila porque no hay un
 * "dueño" del grupo al que mostrárselo, solo si está completo o no.
 */
function dibujarTarjetaGrupo(grupo, abiertos) {
  const abierto = abiertos.has(grupo.grupo) ? " open" : "";
  const claseAvance = grupo.avance_pct === 100 ? " completo"
    : grupo.avance_pct > 0 ? " en-curso" : "";
  const texto = grupo.sin_contar === 0
    ? "Grupo terminado — lo contó quien sea, de cualquiera de los operarios asignados ahí."
    : `Faltan ${esc(grupo.sin_contar)} artículos de este grupo, en cualquiera de sus ubicaciones.`;

  return `
    <details class="tarjeta-operario${claseAvance}" data-operario="${esc(grupo.grupo)}"${abierto}>
      <summary>
        <div class="resumen-operario">
          <strong>${esc(grupo.grupo)}</strong>
        </div>
        <div class="resumen-numerico">
          <div class="dato">
            <span class="valor">${esc(grupo.total)}</span>
            <span class="rotulo">Cantidad asignada</span>
          </div>
          <div class="dato">
            <span class="valor dato-verde">${esc(grupo.contados)}</span>
            <span class="rotulo">Cantidad contada</span>
          </div>
          <div class="dato">
            <span class="valor dato-ambar">${esc(grupo.sin_contar)}</span>
            <span class="rotulo">Cantidad sin contar</span>
          </div>
          <div class="dato">
            <span class="valor">${esc(grupo.avance_pct)}%</span>
            <span class="rotulo">% de avance</span>
          </div>
        </div>
        <span class="flecha-desplegar" aria-hidden="true">▾</span>
      </summary>
      <p class="ayuda" style="padding: 0.6rem 1rem 1rem;">${texto}</p>
    </details>`;
}

/** Cambia qué tarjetas se ven en Avance por ubicación: por operario o por
 * grupo. Las dos se piden siempre junto con el refresco automático; esto
 * solo cambia cuál de las dos está a la vista. */
function mostrarCriterioReparto(nombre) {
  estado.reparto.criterio = nombre;
  $("#reparto-operarios").classList.toggle("oculta", nombre !== "operario");
  $("#reparto-grupos").classList.toggle("oculta", nombre !== "grupo");
  document.querySelectorAll("#reparto-criterio [data-criterio]")
    .forEach((b) => b.classList.toggle("activa", b.dataset.criterio === nombre));
}

function parametrosDeFiltrosReparto() {
  return new URLSearchParams(estado.reparto.filtros).toString();
}

function actualizarEnlaceExportacionReparto() {
  if (!estado.proyecto) return;
  const parametros = parametrosDeFiltrosReparto();
  $("#exportar-reparto").href =
    `/api/proyectos/${estado.proyecto.id}/exportar/reparto?${parametros}`;
}

async function refrescarReparto() {
  if (!estado.proyecto) return;
  // Sin proyecto no hay reparto que mostrar, y consultarlo con la pestaña
  // escondida sería un pedido de más cada cuatro segundos para nadie.
  if ($("#vista-reparto").classList.contains("oculta")) return;

  const envoltorio = $("#reparto-envoltorio-tabla");
  const scroll = envoltorio.scrollTop;

  const parametros = parametrosDeFiltrosReparto();
  const [datos, porGrupo] = await Promise.all([
    pedir(`/api/proyectos/${estado.proyecto.id}/reparto/operarios?${parametros}`),
    pedir(`/api/proyectos/${estado.proyecto.id}/reparto/grupos?${parametros}`),
  ]);

  // Por nombre, no por posición: el operario es único (la base lo exige) y
  // el orden puede cambiar de un pedido a otro. Mismo criterio para el
  // grupo, que tampoco se repite.
  const abiertos = new Set(
    [...document.querySelectorAll("#reparto-operarios details[open]")]
      .map((detalle) => detalle.dataset.operario),
  );
  const abiertosGrupo = new Set(
    [...document.querySelectorAll("#reparto-grupos details[open]")]
      .map((detalle) => detalle.dataset.operario),
  );

  $("#reparto-operarios").innerHTML = datos.operarios
    .map((o) => dibujarTarjetaOperario(o, abiertos))
    .join("") || "<p>Ningún operario tiene una ubicación asignada todavía.</p>";
  $("#reparto-grupos").innerHTML = porGrupo.grupos
    .map((g) => dibujarTarjetaGrupo(g, abiertosGrupo))
    .join("") || "<p>El maestro todavía no tiene grupos cargados.</p>";
  actualizarEnlaceExportacionReparto();

  const ubicaciones = datos.operarios.flatMap((o) => o.detalle.map((d) => d.ubicacion));
  completarOpciones($("#reparto-filtro-ubicacion"),
    [...new Set(ubicaciones.filter(Boolean))].sort(),
    "Todas las ubicaciones");

  envoltorio.scrollTop = scroll;
}

// --- Recuento ----------------------------------------------------------------

/** Las filas A RECONTAR agrupadas por ubicación, cada una con su cuenta. */
function agruparRecuentoPorUbicacion(filas) {
  const porUbicacion = {};
  filas.forEach((fila) => {
    if (!fila.ubicacion) return; // sin ubicación no hay a quién asignársela
    (porUbicacion[fila.ubicacion] = porUbicacion[fila.ubicacion] || []).push(fila);
  });
  return porUbicacion;
}

/** Una fila del detalle de productos de una ubicación, dentro de su desplegable. */
function dibujarCasillaAjuste(fila) {
  const tildada = fila.marcado_ajuste ? " checked" : "";
  return `<input type="checkbox" aria-label="Para ajuste"
    data-ajuste="${esc(fila.id)}"${tildada}>`;
}

function dibujarProductoDeUbicacionRecuento(fila) {
  return `
    <tr>
      <td>${esc(fila.sku)}</td>
      <td>${esc(fila.descripcion)}</td>
      <td class="num">${esc(milesimasATexto(fila.stock_sistema))}</td>
      <td class="num">${esc(milesimasATexto(fila.ultimo_conteo))}</td>
      <td class="num">${esc(milesimasATexto(fila.dif))}</td>
      <td class="centrada">${dibujarCasillaAjuste(fila)}</td>
    </tr>`;
}

/**
 * Una ubicación a recontar: casilla y operario siempre visibles en el
 * resumen, el detalle de sus productos recién al desplegar. `abiertas` es
 * el conjunto de ubicaciones que ya estaban desplegadas antes de este
 * redibujado, para que abrir un recuento no las cierre solas.
 */
function dibujarFilaUbicacionRecuento(ubicacion, filas, abiertas) {
  const marcada = estado.recuento.seleccionadas.has(ubicacion) ? " checked" : "";
  const operarioElegido = estado.recuento.operarioPorUbicacion[ubicacion] || "";
  const opciones = (estado.operarios || [])
    .map((o) => {
      const seleccionado = String(o.id) === String(operarioElegido) ? " selected" : "";
      return `<option value="${esc(o.id)}"${seleccionado}>${esc(o.nombre)}</option>`;
    })
    .join("");
  const abierta = abiertas.has(ubicacion) ? " open" : "";
  const productos = filas.map(dibujarProductoDeUbicacionRecuento).join("");

  return `
    <details class="fila-ubicacion-recuento" data-ubicacion="${esc(ubicacion)}"${abierta}>
      <summary>
        <label class="casilla">
          <input type="checkbox" data-recuento-ubicacion="${esc(ubicacion)}"${marcada}>
          ${esc(ubicacion)} — ${esc(filas.length)} SKU
        </label>
        <select data-recuento-operario="${esc(ubicacion)}">
          <option value="">Sin asignar todavía</option>
          ${opciones}
        </select>
        <span class="flecha-desplegar" aria-hidden="true">▾</span>
      </summary>
      <table class="detalle-operario">
        <thead>
          <tr>
            <th>SKU</th><th>Descripción</th>
            <th class="num">Sistema</th><th class="num">Último conteo</th>
            <th class="num">Dif.</th>
            <th>Para ajuste</th>
          </tr>
        </thead>
        <tbody>${productos}</tbody>
      </table>
    </details>`;
}

/**
 * La tolerancia y el listado de ubicaciones A RECONTAR. No entra al
 * refresco automático de cada 4 segundos: perdería lo que se está tipeando
 * en el formulario o recién marcando en la lista. Se refresca a propósito:
 * al entrar a la pestaña, al guardar la tolerancia y al abrir un recuento.
 */
async function refrescarRecuentoChecklist() {
  if (!estado.proyecto) return;
  if ($("#vista-recuento").classList.contains("oculta")) return;

  $("#tolerancia-pct").value = estado.proyecto.tolerancia_pct;
  $("#tolerancia-min-abs").value = estado.proyecto.tolerancia_min_abs / 1000;

  const parametros = new URLSearchParams({
    estado: "A RECONTAR" + SEPARADOR + "AJUSTE",
    texto: estado.recuento.filtroTexto,
  }).toString();
  const datos = await pedir(`/api/proyectos/${estado.proyecto.id}/tablero?${parametros}`);
  await refrescarRecuentosAbiertos();
  const pendientes = new Set(
    Object.values(estado.recuento.itemsPorPasada).flat()
      .filter((item) => !item.contado).map((item) => item.id),
  );
  estado.recuento.filas = datos.filas.filter((fila) => !pendientes.has(fila.id));

  const avance = await pedir(`/api/proyectos/${estado.proyecto.id}/reparto/grupos`);
  estado.recuento.sinContarPorGrupo =
    Object.fromEntries(avance.grupos.map((g) => [g.grupo, g.sin_contar]));

  const porUbicacion = agruparRecuentoPorUbicacion(estado.recuento.filas);
  const ubicaciones = Object.keys(porUbicacion).sort();

  // Por data-ubicacion, no por posición: reordenar alfabéticamente en cada
  // refresco no puede cerrar una fila que el responsable dejó abierta.
  const abiertas = new Set(
    [...document.querySelectorAll("#recuento-ubicaciones details[open]")]
      .map((detalle) => detalle.dataset.ubicacion),
  );

  $("#recuento-ubicaciones").innerHTML = ubicaciones
    .map((ubicacion) => dibujarFilaUbicacionRecuento(ubicacion, porUbicacion[ubicacion], abiertas))
    .join("") || "<p>No hay ninguna ubicación con SKU fuera de tolerancia.</p>";
  dibujarGruposDeRecuento(estado.recuento.filas);
}

/** Lo mismo que hay para recontar, juntado por grupo del maestro. */
function dibujarGruposDeRecuento(filas) {
  const porGrupo = {};
  filas.forEach((fila) => {
    const grupo = fila.grupo || "Sin grupo";
    (porGrupo[grupo] = porGrupo[grupo] || []).push(fila);
  });
  const abiertos = new Set(
    [...document.querySelectorAll("#recuento-grupos details[open]")]
      .map((detalle) => detalle.dataset.grupo),
  );

  $("#recuento-grupos").innerHTML = Object.keys(porGrupo).sort().map((grupo) => {
    const productos = [...porGrupo[grupo]]
      .sort((a, b) => String(a.ubicacion).localeCompare(String(b.ubicacion)))
      .map((fila) => `
        <tr>
          <td>${esc(fila.ubicacion)}</td>
          <td>${esc(fila.sku)}</td>
          <td>${esc(fila.descripcion)}</td>
          <td class="num">${esc(milesimasATexto(fila.stock_sistema))}</td>
          <td class="num">${esc(milesimasATexto(fila.ultimo_conteo))}</td>
          <td class="num">${esc(milesimasATexto(fila.dif))}</td>
          <td class="centrada">${dibujarCasillaAjuste(fila)}</td>
        </tr>`).join("");
    const abierto = abiertos.has(grupo) ? " open" : "";
    // Un grupo a medio contar se ve, pero no se puede mandar a recuento.
    const faltan = estado.recuento.sinContarPorGrupo[grupo] || 0;
    if (faltan) estado.recuento.gruposSeleccionados.delete(grupo);
    const marcada = estado.recuento.gruposSeleccionados.has(grupo) ? " checked" : "";
    const elegido = estado.recuento.operarioPorGrupo[grupo] || "";
    const opciones = (estado.operarios || []).map((o) => `
      <option value="${esc(o.id)}"${String(o.id) === String(elegido) ? " selected" : ""}>${esc(o.nombre)}</option>`)
      .join("");
    const aviso = faltan ? ` — faltan contar ${esc(faltan)}` : "";
    const ubicaciones = new Set(porGrupo[grupo].map((f) => f.ubicacion).filter(Boolean));
    return `
      <details class="fila-ubicacion-recuento" data-grupo="${esc(grupo)}"${abierto}>
        <summary>
          <label class="casilla">
            <input type="checkbox" data-recuento-grupo="${esc(grupo)}"${marcada}${faltan ? " disabled" : ""}>
            <strong>${esc(grupo)}</strong>
          </label>
          <span>${esc(porGrupo[grupo].length)} SKU en ${esc(ubicaciones.size)} ubicaciones${aviso}</span>
          <select data-recuento-operario-grupo="${esc(grupo)}"${faltan ? " disabled" : ""}>
            <option value="">Sin asignar todavía</option>
            ${opciones}
          </select>
          <span class="flecha-desplegar" aria-hidden="true">▾</span>
        </summary>
        <table class="detalle-operario">
          <thead>
            <tr>
              <th>Ubicación</th><th>SKU</th><th>Descripción</th>
              <th class="num">Sistema</th><th class="num">Último conteo</th>
              <th class="num">Dif.</th>
              <th>Para ajuste</th>
            </tr>
          </thead>
          <tbody>${productos}</tbody>
        </table>
      </details>`;
  }).join("") || "<p>No hay ningún SKU fuera de tolerancia.</p>";
}

/** Cambia entre elegir qué recontar por ubicación o por grupo. */
function mostrarVistaRecuento(nombre) {
  estado.recuento.vista = nombre;
  localStorage.setItem("vista-recuento", nombre);
  const porGrupo = nombre === "grupo";
  $("#recuento-ubicaciones").classList.toggle("oculta", porGrupo);
  $("#recuento-grupos").classList.toggle("oculta", !porGrupo);
  $("#abrir-recuento").textContent =
    `Abrir recuento con ${porGrupo ? "los grupos marcados" : "las ubicaciones marcadas"}`;
  document.querySelectorAll("#recuento-criterio [data-vista-recuento]")
    .forEach((b) => b.classList.toggle("activa", b.dataset.vistaRecuento === nombre));
  refrescarRecuentosAbiertos();
}

/**
 * Abre el recuento con las ubicaciones marcadas: entran todos sus SKU A
 * RECONTAR, y de una vez se asigna a quien haya elegido cada fila.
 *
 * Agrupada por operario antes de asignar: `PUT .../asignacion` reemplaza el
 * reparto entero de esa persona en la pasada, así que si el mismo operario
 * quedó elegido en dos ubicaciones, hace falta un solo pedido con las dos
 * juntas — dos pedidos separados harían que el segundo borre al primero.
 */
async function abrirRecuento(sumarA) {
  if (!estado.proyecto) return;
  // Se abre con lo marcado en la vista que se está mirando.
  const porGrupo = estado.recuento.vista === "grupo";
  const marcadas = [...(porGrupo
    ? estado.recuento.gruposSeleccionados : estado.recuento.seleccionadas)];
  const operarioElegido = porGrupo
    ? estado.recuento.operarioPorGrupo : estado.recuento.operarioPorUbicacion;
  const claveDe = (fila) => (porGrupo ? fila.grupo || "Sin grupo" : fila.ubicacion);
  if (!marcadas.length) {
    alert(`Marcá al menos ${porGrupo ? "un grupo" : "una ubicación"} para recontar.`);
    return;
  }

  const elegidas = estado.recuento.filas.filter(
    (fila) => marcadas.includes(claveDe(fila)) && !fila.marcado_ajuste);
  const articulo_ids = elegidas.map((fila) => fila.id);
  if (!articulo_ids.length) {
    alert("Lo marcado ya está designado para ajuste: no queda nada para recontar.");
    return;
  }

  try {
    // Con `sumarA` se agrega a un recuento abierto; sin él, se abre otro.
    let recuento = { id: sumarA };
    if (sumarA) {
      await pedir(`/api/proyectos/${estado.proyecto.id}/pasadas/${sumarA}/articulos`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ articulo_ids }),
      });
    } else {
      recuento = await pedir(`/api/proyectos/${estado.proyecto.id}/pasadas`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ articulo_ids }),
      });
    }

    // El reparto se guarda siempre por ubicación: las de un grupo son las de
    // sus artículos a recontar.
    const porOperario = {};
    elegidas.forEach((fila) => {
      const operarioId = operarioElegido[claveDe(fila)];
      if (!operarioId || !fila.ubicacion) return;
      const suyas = (porOperario[operarioId] = porOperario[operarioId] || []);
      if (!suyas.includes(fila.ubicacion)) suyas.push(fila.ubicacion);
    });

    const fallos = [];
    for (const [operarioId, ubicacionesDeEse] of Object.entries(porOperario)) {
      try {
        await pedir(
          `/api/proyectos/${estado.proyecto.id}/operarios/${operarioId}/asignacion`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            // El pedido reemplaza todo lo suyo: van también las que ya tenía.
            body: JSON.stringify({
              ubicaciones: [...new Set([
                ...ubicacionesEnRecuento(recuento.id, operarioId), ...ubicacionesDeEse,
              ])],
              pasada_id: recuento.id,
            }),
          },
        );
      } catch (error) {
        fallos.push(error.message);
      }
    }

    estado.recuento.seleccionadas = new Set();
    estado.recuento.operarioPorUbicacion = {};
    estado.recuento.gruposSeleccionados = new Set();
    estado.recuento.operarioPorGrupo = {};
    await refrescarRecuentoChecklist();
    await refrescarRecuentosAbiertos();

    if (fallos.length) alert(fallos.join("\n"));
  } catch (error) {
    alert(error.message);
  }
}

function dibujarFilaAvanceRecuento(item, pasadaId) {
  const operario = (estado.operarios || []).find((o) => o.nombre === item.operario);
  const quitar = operario && item.ubicaciones.length
    ? `<button class="secundario boton-quitar" type="button"
         data-recuento-quitar="${esc(operario.id)}"
         data-recuento-pasada="${esc(pasadaId)}">Quitar</button>`
    : "";
  return `
    <tr>
      <td>${esc(item.operario)}</td>
      <td>${esc(dondeCuenta(item.ubicaciones, pasadaId))}</td>
      <td class="num">${esc(item.total)}</td>
      <td class="num">${esc(item.contados)}</td>
      <td class="num">${esc(item.sin_contar)}</td>
      <td class="num">${esc(item.avance_pct)}%</td>
      <td>${quitar}</td>
    </tr>`;
}

/** Lo que tiene un operario en un recuento, en ubicaciones o en grupos. */
function dondeCuenta(ubicaciones, pasadaId) {
  if (estado.recuento.vista !== "grupo") return ubicaciones.join(", ");
  const suyas = new Set(ubicaciones);
  const items = estado.recuento.itemsPorPasada[pasadaId] || [];
  const grupos = [...new Set(items
    .filter((item) => suyas.has(item.ubicacion)).map(claveDeReparto))];
  return grupos.sort().map((grupo) => {
    const entero = ubicacionesDeClave(pasadaId, grupo).every((u) => suyas.has(u));
    return entero ? grupo : `${grupo} (una parte)`;
  }).join(", ");
}

function claveDeReparto(item) {
  return estado.recuento.vista === "grupo"
    ? item.grupo || "Sin grupo" : item.ubicacion || "Sin ubicación";
}

function ubicacionesDeClave(pasadaId, clave) {
  return [...new Set((estado.recuento.itemsPorPasada[pasadaId] || [])
    .filter((item) => claveDeReparto(item) === clave && item.ubicacion)
    .map((item) => item.ubicacion))];
}

function ubicacionesEnRecuento(pasadaId, operarioId) {
  const quien = (estado.operarios || []).find((o) => String(o.id) === String(operarioId));
  const avance = (estado.recuento.avancePorPasada[pasadaId] || [])
    .find((item) => quien && item.operario === quien.nombre);
  return avance ? avance.ubicaciones : [];
}

/**
 * Quién recuenta cada ubicación o grupo. Se puede sumar gente en cualquier
 * momento: dos operarios en lo mismo es válido.
 */
function dibujarRepartoDelRecuento(pasadaId) {
  const porClave = {};
  (estado.recuento.itemsPorPasada[pasadaId] || []).forEach((item) => {
    const clave = claveDeReparto(item);
    (porClave[clave] = porClave[clave] || []).push(item);
  });

  return Object.keys(porClave).sort().map((clave) => {
    const lista = porClave[clave];
    const contados = lista.filter((item) => item.contado).length;
    const lugares = ubicacionesDeClave(pasadaId, clave);
    const fichas = [];
    const libres = [];
    (estado.operarios || []).forEach((o) => {
      const suyas = ubicacionesEnRecuento(pasadaId, o.id);
      const cuantas = lugares.filter((u) => suyas.includes(u)).length;
      if (cuantas < lugares.length) {
        libres.push(`<option value="${esc(o.id)}">${esc(o.nombre)}</option>`);
      }
      if (!cuantas) return;
      const parte = cuantas < lugares.length ? " (una parte)" : "";
      fichas.push(`<span class="ficha-operario">${esc(o.nombre)}${parte}
        <button type="button" aria-label="Sacar" data-reparto-sacar="${esc(o.id)}"
          data-reparto-clave="${esc(clave)}" data-recuento-pasada="${esc(pasadaId)}">✕</button></span>`);
    });
    const sumar = lugares.length
      ? `<select data-reparto-sumar="${esc(clave)}" data-recuento-pasada="${esc(pasadaId)}">
           <option value="">+ Sumar operario</option>${libres.join("")}
         </select>`
      : "";
    return `
      <tr>
        <td>${esc(clave)}</td>
        <td class="num">${esc(contados)} de ${esc(lista.length)}</td>
        <td>${fichas.join(" ")} ${sumar}</td>
      </tr>`;
  }).join("");
}

async function guardarRepartoDeRecuento(operarioId, pasadaId, ubicaciones) {
  try {
    await pedir(
      `/api/proyectos/${estado.proyecto.id}/operarios/${operarioId}/asignacion`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ubicaciones, pasada_id: pasadaId }),
      },
    );
  } catch (error) {
    alert(error.message);
  }
  estado.recuento.ultimoDibujo = "";
  await refrescarRecuentosAbiertos();
}

function dibujarTarjetaRecuento(pasada, avance) {
  const porGrupo = estado.recuento.vista === "grupo";
  const tituloDelReparto = porGrupo ? "Grupo" : "Ubicación";
  const tituloDelDonde = porGrupo ? "Grupos" : "Ubicaciones";
  // Van todos los operarios, tengan o no algo de este recuento.
  const conAvance = new Set(avance.map((item) => item.operario));
  const sinAsignar = (estado.operarios || [])
    .filter((o) => !conAvance.has(o.nombre))
    .map((o) => ({
      operario: o.nombre, ubicaciones: [], total: 0, contados: 0,
      sin_contar: 0, avance_pct: 0,
    }));
  const filasAvance = [...avance, ...sinAsignar]
    .map((item) => dibujarFilaAvanceRecuento(item, pasada.id)).join("");

  return `
    <div class="tarjeta-recuento">
      <div class="encabezado-tarjeta-recuento">
        <h4>${esc(pasada.etiqueta)} — ${esc(pasada.cantidad_sku)} SKU</h4>
        <button class="secundario" type="button" data-recuento-borrar="${esc(pasada.id)}">
          Borrar
        </button>
      </div>
      <table class="detalle-operario">
        <thead>
          <tr>
            <th>${tituloDelReparto}</th>
            <th class="num">Recontados</th><th>Quién lo cuenta</th>
          </tr>
        </thead>
        <tbody>${dibujarRepartoDelRecuento(pasada.id)}</tbody>
      </table>
      <table class="detalle-operario">
        <thead>
          <tr>
            <th>Operario</th><th>${tituloDelDonde}</th>
            <th class="num">Asignado</th><th class="num">Contado</th>
            <th class="num">Sin contar</th><th class="num">% avance</th><th></th>
          </tr>
        </thead>
        <tbody>${filasAvance || '<tr><td colspan="7">No hay operarios cargados.</td></tr>'}</tbody>
      </table>
    </div>`;
}

/**
 * Las tarjetas de los recuentos abiertos, con su avance. Sí entra al
 * refresco automático: son datos de solo lectura y un botón, sin nada que
 * el redibujado pueda perder.
 */
async function refrescarRecuentosAbiertos() {
  if (!estado.proyecto) return;
  if ($("#vista-recuento").classList.contains("oculta")) return;

  const pasadas = await pedir(`/api/proyectos/${estado.proyecto.id}/pasadas`);
  const recuentos = pasadas.filter((p) => p.es_parcial && p.estado === "abierta");

  estado.recuento.avancePorPasada = {};
  const tarjetas = [];
  for (const pasada of recuentos) {
    const avance = await pedir(
      `/api/proyectos/${estado.proyecto.id}/pasadas/${pasada.id}/avance`);
    estado.recuento.avancePorPasada[pasada.id] = avance;
    estado.recuento.itemsPorPasada[pasada.id] = await pedir(
      `/api/proyectos/${estado.proyecto.id}/pasadas/${pasada.id}/articulos`);
    tarjetas.push(dibujarTarjetaRecuento(pasada, avance));
  }
  // Los recuentos borrados dejan de contar.
  Object.keys(estado.recuento.itemsPorPasada).forEach((id) => {
    if (!recuentos.some((p) => String(p.id) === id)) delete estado.recuento.itemsPorPasada[id];
  });

  const ultimo = recuentos[recuentos.length - 1];
  estado.recuento.abierto = ultimo ? ultimo.id : null;
  $("#sumar-recuento").classList.toggle("oculta", !ultimo);
  if (ultimo) $("#sumar-recuento").textContent = `Sumar lo marcado al ${ultimo.etiqueta}`;

  const dibujo = tarjetas.join("") || "<p>Ningún recuento abierto todavía.</p>";
  if (dibujo !== estado.recuento.ultimoDibujo) {
    estado.recuento.ultimoDibujo = dibujo;
    $("#recuentos-abiertos").innerHTML = dibujo;
  }
}

/** Saca a un operario de un recuento: su celular vuelve al conteo general. */
async function quitarDelRecuento(operarioId, pasadaId) {
  const operario = estado.operarios.find((o) => String(o.id) === String(operarioId));
  if (!confirm(`¿Sacar a ${operario ? operario.nombre : "este operario"} del recuento?`)) return;
  try {
    await pedir(
      `/api/proyectos/${estado.proyecto.id}/operarios/${operarioId}/asignacion`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ubicaciones: [], pasada_id: pasadaId }),
      },
    );
    await refrescarRecuentosAbiertos();
  } catch (error) {
    alert(error.message);
  }
}

async function marcarParaAjuste(casilla) {
  const articuloId = Number(casilla.dataset.ajuste);
  const marcado = casilla.checked;
  try {
    await pedir(`/api/proyectos/${estado.proyecto.id}/ajuste/${articuloId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ marcado }),
    });
    // La misma línea está en las dos vistas: se actualizan juntas.
    const fila = estado.recuento.filas.find((f) => f.id === articuloId);
    if (fila) fila.marcado_ajuste = marcado;
    document.querySelectorAll(`[data-ajuste="${articuloId}"]`)
      .forEach((otra) => { otra.checked = marcado; });
  } catch (error) {
    casilla.checked = !marcado;
    alert(error.message);
  }
}

/**
 * Borra un recuento abierto por error. El servidor es quien manda: rechaza
 * con 409 en cuanto tiene un conteo cargado, y ese mensaje es el que se le
 * muestra al responsable — no hay que adivinarlo acá con lo que ya bajó.
 */
async function borrarRecuento(pasadaId) {
  if (!estado.proyecto) return;
  if (!confirm("¿Borrar este recuento? No se puede deshacer.")) return;

  try {
    await pedir(`/api/proyectos/${estado.proyecto.id}/pasadas/${pasadaId}`, {
      method: "DELETE",
    });
    await refrescarRecuentosAbiertos();
  } catch (error) {
    alert(error.message);
  }
}

// --- Proyectos --------------------------------------------------------------

function dibujarProyecto(proyecto) {
  const boton = proyecto.estado === "abierta"
    ? `<button class="secundario" data-cerrar="${esc(proyecto.id)}">Cerrar</button>`
    : "";
  return `<li><strong>${esc(proyecto.nombre)}</strong> — ${esc(proyecto.estado)} ${boton}</li>`;
}

async function cargarProyectos() {
  const proyectos = await pedir("/api/proyectos");
  const abierta = proyectos.find((s) => s.estado === "abierta") || null;
  // El listado no trae la pasada: hace falta el detalle para saber cuál es
  // la general, la que usa el diálogo "Sectores" de Operarios.
  estado.proyecto = abierta ? await pedir(`/api/proyectos/${abierta.id}`) : null;

  $("#proyecto-actual").classList.remove("error");
  // El nombre va junto al título; a la derecha quedan solo los avisos.
  $("#titulo-proyecto").textContent = estado.proyecto
    ? ` - Proyecto ${estado.proyecto.nombre.replace(/^proyecto\s+/i, "")}`
    : "";
  $("#proyecto-actual").textContent = estado.proyecto ? "" : "Sin proyecto abierto";

  $("#lista-proyectos").innerHTML = proyectos.map(dibujarProyecto).join("")
    || "<li>Todavía no hay proyectos.</li>";

  if (estado.proyecto) {
    actualizarEnlacesDeExportacion();
    await refrescarTablero();
    actualizarEnlaceExportacionReparto();
    await refrescarReparto();
  } else {
    $("#tabla tbody").innerHTML = "";
    $("#metricas").innerHTML = "";
    $("#reparto-operarios").innerHTML = "";
  }
}

// --- Importación del maestro -----------------------------------------------

const CAMPOS = [
  ["id_orden", "Número de orden"], ["tipo", "Tipo"], ["material", "Material"],
  ["sku", "SKU (obligatorio)"], ["descripcion", "Descripción (obligatorio)"],
  ["grupo", "Grupo"], ["ubicacion", "Ubicación"], ["unidad", "Unidad"],
  ["stock_sistema", "Stock del sistema"], ["costo_unitario", "Costo unitario"],
  ["codigo_barras", "Código de barras"],
];

let archivoElegido = null;

function dibujarMapeo(encabezados) {
  return CAMPOS.map(([campo, rotulo]) => {
    const opciones = encabezados.map((encabezado) => {
      const coincide = encabezado.toLowerCase() === campo ? " selected" : "";
      return `<option${coincide}>${esc(encabezado)}</option>`;
    }).join("");

    return `
      <tr>
        <td><label for="mapeo-${campo}">${rotulo}</label></td>
        <td>
          <select id="mapeo-${campo}" data-campo="${campo}">
            <option value="">— sin asignar —</option>
            ${opciones}
          </select>
        </td>
      </tr>`;
  }).join("");
}

function dibujarClave(encabezados) {
  return encabezados.map((encabezado) => `
    <label class="opcion-clave">
      <input type="checkbox" data-clave="${esc(encabezado)}"> ${esc(encabezado)}
    </label>`).join("");
}

function dibujarCelda(celda) {
  return `<td>${esc(celda)}</td>`;
}

function dibujarFilaDeVistaPrevia(celdas) {
  return `<tr>${celdas.map(dibujarCelda).join("")}</tr>`;
}

function dibujarVistaPrevia(encabezados, filas) {
  const cabecera = encabezados.map((e) => `<th>${esc(e)}</th>`).join("");
  const cuerpo = filas.map(dibujarFilaDeVistaPrevia).join("");
  return `<thead><tr>${cabecera}</tr></thead><tbody>${cuerpo}</tbody>`;
}

async function previsualizarArchivo(archivo) {
  archivoElegido = archivo;
  const cuerpo = new FormData();
  cuerpo.append("archivo", archivo);

  try {
    const vista = await pedir("/api/maestro/previsualizar",
      { method: "POST", body: cuerpo });

    $("#tabla-mapeo").querySelector("tbody").innerHTML =
      dibujarMapeo(vista.encabezados);
    $("#clave-columnas").innerHTML = dibujarClave(vista.encabezados);
    $("#tabla-vista-previa").innerHTML =
      dibujarVistaPrevia(vista.encabezados, vista.filas);
    $("#mapeo").classList.remove("oculta");
    $("#resultado-importacion").innerHTML = "";
  } catch (error) {
    $("#mapeo").classList.add("oculta");
    $("#resultado-importacion").innerHTML =
      `<p class="error">${esc(error.message)}</p>`;
  }
}

function dibujarResultadoImportacion(resultado) {
  const descartadas = resultado.descartadas.length
    ? `<p>Se descartaron ${esc(resultado.descartadas.length)} filas sin SKU.</p>`
    : "";
  const advertencias = resultado.advertencias.length
    ? `<p class="aviso">${esc(resultado.advertencias.length)} filas con avisos. ` +
      `La primera: ${esc(resultado.advertencias[0].motivo)}…</p>`
    : "";

  return `<p>Se importaron <strong>${esc(resultado.importados)}</strong> ` +
    `artículos y ${esc(resultado.codigos)} códigos de barras.</p>` +
    descartadas + advertencias;
}

async function confirmarImportacion() {
  if (!estado.proyecto) {
    $("#resultado-importacion").innerHTML =
      '<p class="error">Primero creá un proyecto.</p>';
    return;
  }

  const mapeo = {};
  document.querySelectorAll("[data-campo]").forEach((select) => {
    if (select.value) mapeo[select.dataset.campo] = select.value;
  });

  const cuerpo = new FormData();
  cuerpo.append("archivo", archivoElegido);
  cuerpo.append("mapeo", JSON.stringify(mapeo));
  const clave = [...document.querySelectorAll("[data-clave]:checked")]
    .map((casilla) => casilla.dataset.clave);
  cuerpo.append("clave", JSON.stringify(clave));
  cuerpo.append("unidad_por_defecto", $("#unidad-defecto").value);

  const proyectoId = estado.proyecto.id;
  try {
    const resultado = await pedir(
      `/api/proyectos/${proyectoId}/maestro`,
      { method: "POST", body: cuerpo });

    $("#resultado-importacion").innerHTML = dibujarResultadoImportacion(resultado);
    await refrescarTablero();
  } catch (error) {
    $("#resultado-importacion").innerHTML =
      `<p class="error">${esc(error.message)}</p>`;
  }
}

// --- Operarios -------------------------------------------------------------

const MINUTOS_ACTIVO = 15;

/** Minutos transcurridos desde un timestamp ISO 8601 UTC hasta ahora. */
function minutosDesde(timestampIso) {
  return Math.max(0, Math.round((Date.now() - new Date(timestampIso).getTime()) / 60000));
}

/** "hace 2 min" / "hace 3 h", para el punto de actividad de un operario. */
function textoDeActividad(minutos) {
  if (minutos < 1) return "hace instantes";
  if (minutos < 60) return `hace ${minutos} min`;
  return `hace ${Math.round(minutos / 60)} h`;
}

/** El punto de actividad de un operario —cuándo mandó su último conteo—, o
 * nada si todavía no contó nada. No hay "conectado" de verdad: los celulares
 * trabajan offline y sincronizan cuando pueden, así que no hay ninguna
 * conexión abierta que mostrar. Verde hasta los MINUTOS_ACTIVO, rojo después:
 * pasado ese tiempo probablemente dejó de contar o se quedó sin señal. */
function dibujarActividad(ultimaActividad) {
  if (!ultimaActividad) return "";
  const minutos = minutosDesde(ultimaActividad);
  const clase = minutos <= MINUTOS_ACTIVO ? "activo" : "inactivo";
  return `
    <span class="actividad" title="Último conteo: ${ultimaActividad}">
      <span class="punto-actividad ${clase}"></span> ${textoDeActividad(minutos)}
    </span>`;
}

function dibujarOperario(operario, hayProyecto) {
  // Sin proyecto abierto no hay pasada a la cual asignar nada: el enlace no
  // aparece.
  const sectores = hayProyecto
    ? `<button class="secundario" data-sectores="${esc(operario.id)}">Sectores</button>`
    : "";
  // Sin ubicaciones asignadas no se muestra el renglón: un «Sectores: »
  // vacío no le dice nada a quien mira la tarjeta.
  const sectoresAsignados = operario.ubicaciones_asignadas.length
    ? `<p class="sectores-asignados">Sectores: ` +
      `${operario.ubicaciones_asignadas.map((u) => `<span class="chip-ubicacion">${esc(u)}</span>`).join("")}</p>`
    : "";
  // El token es lo único con lo que se vincula un celular. Va en un campo
  // de solo lectura para poder seleccionarlo y copiarlo: son 43 caracteres
  // al azar y copiarlos a ojo es garantía de error. El QR lo evita del
  // todo, y además le pasa al celular la dirección del servidor.
  return `
    <li class="operario">
      <div>
        <strong>${esc(operario.nombre)}</strong>
        ${dibujarActividad(esc(operario.ultima_actividad))}
        <div class="token">
          <input readonly value="${esc(operario.token_dispositivo)}"
                 aria-label="Token de ${esc(operario.nombre)}">
          <button class="secundario" data-copiar="${esc(operario.token_dispositivo)}">
            Copiar
          </button>
        </div>
        ${sectores ? `<div class="fila-sectores">${sectores}</div>` : ""}
        <p class="ayuda">Escaneá este código desde la app para vincular el celular.</p>
        ${sectoresAsignados}
      </div>
      <img class="qr" src="/api/operarios/${esc(operario.id)}/qr"
           alt="Código QR de vinculación de ${esc(operario.nombre)}">
    </li>`;
}

/** Lo que el diálogo de sectores está eligiendo: se guarda siempre por ubicación. */
const eleccionSectores = { ubicaciones: [], grupos: [], elegidas: new Set(), modo: "ubicacion" };

/** Una casilla del diálogo de sectores. `valor` es la ubicación o el grupo. */
function dibujarCasilla(valor, texto, marcada, parcial = false) {
  return `<label class="casilla">
    <input type="checkbox" value="${esc(valor)}"${marcada ? " checked" : ""}${parcial ? " data-parcial" : ""}> ${esc(texto)}
  </label>`;
}

function dibujarListaSectores() {
  const lista = $("#sectores-lista");
  if (eleccionSectores.modo === "grupo") {
    lista.innerHTML = eleccionSectores.grupos.map((g) => {
      const tildadas = g.ubicaciones.filter((u) => eleccionSectores.elegidas.has(u)).length;
      const todas = tildadas === g.ubicaciones.length;
      const texto = `${g.grupo} (${g.ubicaciones.length} ubic.)`;
      return dibujarCasilla(g.grupo, texto, todas, tildadas > 0 && !todas);
    }).join("");
    lista.querySelectorAll("input[data-parcial]").forEach((c) => { c.indeterminate = true; });
  } else {
    lista.innerHTML = eleccionSectores.ubicaciones.length
      ? eleccionSectores.ubicaciones.map((u) => dibujarCasilla(u, u, eleccionSectores.elegidas.has(u))).join("")
      : "<p>El maestro todavía no tiene ubicaciones cargadas.</p>";
  }
}

/** Tilda o destilda una ubicación, o todas las de un grupo. */
function alternarSector(valor, tildada) {
  const ubicaciones = eleccionSectores.modo === "grupo"
    ? (eleccionSectores.grupos.find((g) => g.grupo === valor) || { ubicaciones: [] }).ubicaciones
    : [valor];
  ubicaciones.forEach((u) => (tildada ? eleccionSectores.elegidas.add(u) : eleccionSectores.elegidas.delete(u)));
  dibujarListaSectores();
}

function cambiarModoSectores(modo) {
  eleccionSectores.modo = modo;
  dibujarListaSectores();
}

/**
 * Abre el diálogo de sectores para un operario.
 *
 * Sin `pasadaId`, reparte para la pasada general —el uso de siempre, desde
 * Operarios—. La pestaña Recuento pasa el id del recuento puntual, y las
 * casillas ya asignadas de esa pasada en particular (no las de la pasada
 * activa del operario, que puede ser otra).
 */
async function abrirSectores(operarioId, pasadaId = null, asignadasEnEsaPasada = null) {
  const operario = estado.operarios.find((o) => String(o.id) === String(operarioId));
  const idPasada = pasadaId || (estado.proyecto && estado.proyecto.pasada && estado.proyecto.pasada.id);
  // Sin pasada general abierta (solo quedan recuentos en curso) y sin una
  // pasada puntual indicada, no hay nada que repartir desde acá.
  if (!operario || !estado.proyecto || !idPasada) return;

  const asignadas = asignadasEnEsaPasada !== null
    ? asignadasEnEsaPasada
    : operario.ubicaciones_asignadas;

  try {
    const base = `/api/proyectos/${estado.proyecto.id}`;
    const [ubicaciones, grupos] = await Promise.all([
      pedir(`${base}/ubicaciones`), pedir(`${base}/grupos`),
    ]);

    eleccionSectores.ubicaciones = ubicaciones;
    eleccionSectores.grupos = grupos;
    eleccionSectores.elegidas = new Set(asignadas);
    eleccionSectores.modo = "ubicacion";

    // Por textContent: es el nombre de una persona, dato como cualquier otro.
    $("#sectores-titulo").textContent = `Sectores de ${operario.nombre}`;
    // Sin grupos en el maestro no hay nada que elegir por grupo.
    $("#sectores-modo").classList.toggle("oculta", grupos.length === 0);
    $("#modo-ubicacion").checked = true;
    dibujarListaSectores();

    $("#dialogo-sectores").dataset.operario = operarioId;
    $("#dialogo-sectores").dataset.pasada = idPasada;
    $("#dialogo-sectores").showModal();
  } catch (error) {
    alert(error.message);
  }
}

async function guardarSectores() {
  const dialogo = $("#dialogo-sectores");
  const operarioId = dialogo.dataset.operario;
  const pasadaId = Number(dialogo.dataset.pasada);
  const ubicaciones = [...eleccionSectores.elegidas];

  try {
    await pedir(
      `/api/proyectos/${estado.proyecto.id}/operarios/${operarioId}/asignacion`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ubicaciones, pasada_id: pasadaId }),
      },
    );
    dialogo.close();
    await cargarOperarios();
    // Si el diálogo se abrió desde un recuento, su avance cambió: quién
    // tiene qué asignado ahí ya no es lo que se veía antes de guardar.
    await refrescarRecuentosAbiertos();
  } catch (error) {
    alert(error.message);
  }
}

async function cargarInstalacion() {
  const iphone = await pedir("/api/iphone");
  // Por textContent: aunque la IP la arma el servidor, no es HTML.
  $("#direccion-iphone").textContent = iphone.url;
  const estado = await pedir("/api/instalacion");
  $("#instalacion").classList.toggle("oculta", !estado.disponible);
  // El `src` va acá y no en el HTML. Un `src` fijo se descarga aunque el
  // bloque esté escondido, y el navegador no reintenta: si el APK se copia
  // con el panel abierto, el bloque se desesconde con el QR roto y hay que
  // apretar F5. Poniéndolo recién cuando hay APK, aparece siempre entero.
  if (estado.disponible) {
    $("#qr-instalacion").src = "/api/instalacion/qr";
    // Por textContent: la versión sale de un archivo del disco, y un
    // archivo es dato como cualquier otro.
    $("#version-apk").textContent = descripcionDeLaVersion(estado);
  }
}

/** Qué versión está ofreciendo el panel, en una línea legible. */
function descripcionDeLaVersion(estado) {
  // Mismo formato de fecha que el tablero: sin la T ni la Z, que no le dicen
  // nada a quien lo lee.
  const cuando = (estado.publicado || "").replace("T", " ").replace("Z", "");

  // Si version no viene o viene vacía, tratar como desconocida. Normalizar
  // también para evitar "Versión undefined" o "Versión null" en pantalla.
  const version = (estado.version || "").trim();

  if (!version) {
    if (cuando) return `Versión desconocida · publicada el ${cuando}`;
    return "No sabemos qué versión es";
  }

  if (cuando) return `Versión ${version} · publicada el ${cuando}`;
  return `Versión ${version}`;
}

async function cargarOperarios() {
  const lista = await pedir("/api/operarios");
  // Se guarda para poder buscar por id al abrir el diálogo de sectores:
  // el click solo trae el id, no todo el operario.
  estado.operarios = lista;
  $("#lista-operarios").innerHTML =
    lista.map((o) => dibujarOperario(o, !!(estado.proyecto && estado.proyecto.pasada))).join("")
    || "<li>Todavía no hay operarios.</li>";
  await cargarInstalacion();
}

async function copiarToken(boton) {
  const token = boton.dataset.copiar;
  try {
    // El portapapeles del navegador solo existe en contextos seguros, y el
    // panel también se abre por IP (http://192.168.x.x). El campo de al lado
    // queda siempre como salida: se selecciona y se copia a mano.
    await navigator.clipboard.writeText(token);
    boton.textContent = "Copiado";
  } catch (error) {
    boton.previousElementSibling.select();
    boton.textContent = "Copiá con Ctrl+C";
  }
  setTimeout(() => { boton.textContent = "Copiar"; }, 2500);
}

// --- Novedades ---------------------------------------------------------------

/** Una versión publicada, con su título y las viñetas de lo que cambió. */
function dibujarNovedad(novedad) {
  return `
    <article class="novedad">
      <h3>${esc(novedad.titulo)}</h3>
      <ul>${novedad.items.map((item) => `<li>${esc(item)}</li>`).join("")}</ul>
    </article>`;
}

async function cargarNovedades() {
  const lista = await pedir("/api/novedades");
  $("#lista-novedades").innerHTML = lista.map(dibujarNovedad).join("")
    || "<p class=\"ayuda\">Todavía no hay novedades cargadas.</p>";
}

// --- Autenticación -----------------------------------------------------------

/** Tapa todo —pestañas y contenido— salvo la vista de autenticación pedida. */
function mostrarSoloVista(nombre) {
  document.querySelectorAll(".vista").forEach((vista) => vista.classList.add("oculta"));
  $(`#vista-${nombre}`).classList.remove("oculta");
  $("#pestanas").classList.add("oculta");
  $("#barra-derecha").classList.add("oculta");
}

/** Vuelve al panel de siempre, con el Tablero como pestaña activa. */
function mostrarPanel() {
  document.querySelectorAll(".vista").forEach((vista) => vista.classList.add("oculta"));
  $("#vista-tablero").classList.remove("oculta");
  $("#pestanas").classList.remove("oculta");
  $("#barra-derecha").classList.remove("oculta");
}

/** Pide el estado de auth y muestra la pantalla que corresponda. Nunca
 * dispara ningún otro pedido: eso queda para `arrancarPanel()`, y solo si
 * hay sesión. */
async function cargarEstadoDeAuth() {
  const auth = await pedir("/api/auth/estado");
  estado.usuarioActual = auth.usuario;
  $("#usuario-logueado").textContent = auth.usuario ?? "";
  $('[data-subvista="usuarios"]').classList.toggle("oculta", auth.rol !== "superusuario");
  $('[data-subvista="respaldo"]').classList.toggle("oculta", auth.rol !== "superusuario");

  const enRecuperacion = !$("#vista-recuperar").classList.contains("oculta");
  if (!auth.logueado && !enRecuperacion) {
    mostrarSoloVista("login");
  }
  return auth;
}

// `arrancarPanel()` se puede llamar más de una vez —doble click en "Entrar"
// o en "Ya lo escaneé, entrar" antes de que la primera llamada esconda la
// pantalla de auth—, y sin esta bandera cada llamada apilaría su propio
// `setInterval`, multiplicando el refresco automático para el resto de la
// sesión.
let refrescoIniciado = false;

async function arrancarPanel() {
  mostrarPanel();
  try {
    await cargarProyectos();
    await cargarOperarios();
  } catch (error) {
    $("#proyecto-actual").classList.add("error");
    $("#proyecto-actual").textContent = `No se pudo conectar: ${error.message}`;
  }
  if (!refrescoIniciado) {
    refrescoIniciado = true;
    setInterval(refrescarSinRomper, 4000);
  }
}

async function enviarLogin(evento) {
  evento.preventDefault();
  $("#login-error").textContent = "";
  $("#login-mensaje").textContent = "";
  try {
    await pedir("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        usuario: $("#login-usuario").value,
        clave: $("#login-clave").value,
        recordarme: $("#login-recordarme").checked,
      }),
    });
    await cargarEstadoDeAuth();
    await arrancarPanel();
  } catch (error) {
    $("#login-error").textContent = error.message;
  }
}

/** Resetea lo que haya quedado de un intento anterior antes de mostrar la
 * pantalla de recuperación de nuevo. */
function mostrarRecuperar() {
  $("#recuperar-mensaje").textContent = "";
  $("#recuperar-error").textContent = "";
  $("#form-recuperar-confirmar").classList.add("oculta");
  mostrarSoloVista("recuperar");
}

async function solicitarRecuperacion(evento) {
  evento.preventDefault();
  $("#recuperar-mensaje").textContent = "";
  $("#recuperar-error").textContent = "";
  try {
    const respuesta = await pedir("/api/auth/recuperar/solicitar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ usuario: $("#recuperar-usuario").value }),
    });
    $("#recuperar-mensaje").textContent = respuesta.mensaje;
    $("#form-recuperar-confirmar").classList.remove("oculta");
  } catch (error) {
    $("#recuperar-error").textContent = error.message;
  }
}

async function confirmarRecuperacion(evento) {
  evento.preventDefault();
  $("#recuperar-error").textContent = "";
  try {
    await pedir("/api/auth/recuperar/confirmar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        usuario: $("#recuperar-usuario").value,
        codigo: $("#recuperar-codigo").value,
        clave_nueva: $("#recuperar-clave-nueva").value,
      }),
    });
    mostrarSoloVista("login");
    $("#login-mensaje").textContent = "Contraseña cambiada. Iniciá sesión de nuevo.";
  } catch (error) {
    $("#recuperar-error").textContent = error.message;
  }
}

async function cerrarSesionDePanel() {
  await pedir("/api/auth/logout", { method: "POST" });
  location.reload();
}

function conectarEventosDeAuth() {
  $("#form-login").addEventListener("submit", enviarLogin);
  $("#cerrar-sesion-panel").addEventListener("click", cerrarSesionDePanel);

  $("#ir-a-recuperar").addEventListener("click", mostrarRecuperar);
  $("#volver-a-login").addEventListener("click", () => mostrarSoloVista("login"));
  $("#form-recuperar-solicitar").addEventListener("submit", solicitarRecuperacion);
  $("#form-recuperar-confirmar").addEventListener("submit", confirmarRecuperacion);

  $("#form-usuario-nuevo").addEventListener("submit", async (evento) => {
    evento.preventDefault();
    $("#usuario-nuevo-error").textContent = "";
    try {
      await pedir("/api/auth/cuentas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          usuario: $("#usuario-nuevo-nombre").value,
          clave: $("#usuario-nuevo-clave").value,
        }),
      });
      $("#usuario-nuevo-nombre").value = "";
      $("#usuario-nuevo-clave").value = "";
      await cargarUsuarios();
    } catch (error) {
      $("#usuario-nuevo-error").textContent = error.message;
    }
  });

  $("#lista-usuarios").addEventListener("click", (evento) => {
    const id = evento.target.dataset.bajaUsuario;
    if (id) darDeBajaUsuario(id);
  });

  $("#form-restaurar").addEventListener("submit", async (evento) => {
    evento.preventDefault();
    $("#restaurar-error").textContent = "";
    $("#restaurar-mensaje").textContent = "";

    const archivo = $("#restaurar-archivo").files[0];
    if (!archivo) return;
    if (!confirm(
      "¿Restaurar esta copia? Reemplaza todo lo contado hasta ahora. No se puede deshacer.",
    )) return;

    const cuerpo = new FormData();
    cuerpo.append("archivo", archivo);

    try {
      const resultado = await pedir("/api/respaldo/restaurar", { method: "POST", body: cuerpo });
      $("#restaurar-mensaje").textContent = resultado.mensaje;
      $("#form-restaurar").reset();
    } catch (error) {
      $("#restaurar-error").textContent = error.message;
    }
  });
}

function dibujarUsuario(cuenta) {
  const botonBaja = cuenta.usuario === estado.usuarioActual
    ? ""
    : `<button class="secundario" data-baja-usuario="${esc(cuenta.id)}">Dar de baja</button>`;
  return `<li>${esc(cuenta.usuario)} ${botonBaja}</li>`;
}

async function cargarUsuarios() {
  const lista = await pedir("/api/usuarios");
  $("#lista-usuarios").innerHTML = lista.map(dibujarUsuario).join("")
    || "<li>Todavía no hay usuarios.</li>";
}

async function darDeBajaUsuario(cuentaId) {
  if (!confirm("¿Dar de baja esta cuenta? No va a poder volver a entrar.")) return;
  try {
    await pedir(`/api/usuarios/${cuentaId}/desactivar`, { method: "POST" });
    await cargarUsuarios();
  } catch (error) {
    alert(error.message);
  }
}

// --- Tema --------------------------------------------------------------------

const CLAVE_TEMA = "control-de-stock-tema";

/** Antes de conectar nada: sin esto, la pantalla parpadea al tema del
 * sistema y recién después salta al que la persona había elegido. */
function aplicarTemaGuardado() {
  const guardado = localStorage.getItem(CLAVE_TEMA);
  if (guardado) document.documentElement.dataset.theme = guardado;
}

function alternarTema() {
  const oscuroAhora = document.documentElement.dataset.theme === "dark"
    || (!document.documentElement.dataset.theme
      && matchMedia("(prefers-color-scheme: dark)").matches);
  const nuevo = oscuroAhora ? "light" : "dark";
  document.documentElement.dataset.theme = nuevo;
  localStorage.setItem(CLAVE_TEMA, nuevo);
}

// --- Configuración -----------------------------------------------------------

// Importar maestro, Operarios, Proyecto y Usuarios comparten una sola
// pestaña con su propia barra lateral: son las cuatro pantallas de
// mantenimiento, las que se tocan una vez por inventario y no todo el
// tiempo como el Tablero.
const SUBVISTAS_CONFIGURACION = ["maestro", "operarios", "proyecto", "usuarios", "respaldo"];
let subvistaConfiguracionActual = "maestro";

function mostrarSubvistaConfiguracion(nombre) {
  subvistaConfiguracionActual = nombre;
  SUBVISTAS_CONFIGURACION.forEach((v) => $(`#vista-${v}`).classList.add("oculta"));
  $(`#vista-${nombre}`).classList.remove("oculta");
  document.querySelectorAll("#config-sidebar button")
    .forEach((b) => b.classList.toggle("activa", b.dataset.subvista === nombre));
  // Igual que con las pestañas de arriba: sin esto la lista quedaría vacía
  // hasta el próximo refresco automático.
  if (nombre === "usuarios") cargarUsuarios();
}

// --- Arranque --------------------------------------------------------------

function conectarEventos() {
  conectarEventosDeAuth();

  // Los navegadores frenan el setInterval de una pestaña en segundo plano: al
  // volver, refresca al toque en vez de esperar al próximo ciclo.
  document.addEventListener("visibilitychange", () => {
    // Solo con el panel ya abierto: en la pantalla de ingreso no hay nada que refrescar.
    if (document.visibilityState === "visible" && refrescoIniciado) refrescarSinRomper();
  });
  $("#cambiar-tema").addEventListener("click", alternarTema);

  // A pedido, para cuando el conteo de un operario tarda en llegar: pide los
  // datos al servidor en ese momento, no un refresco de pantalla (nada de
  // location.reload, que además perdería los filtros y lo desplegado).
  $("#actualizar-ahora").addEventListener("click", async () => {
    const boton = $("#actualizar-ahora");
    boton.disabled = true;
    $("#texto-actualizar").textContent = "Actualizando...";
    // Con una carga en curso se espera, para traer datos de este momento.
    while (refrescando) await new Promise((seguir) => setTimeout(seguir, 100));
    await refrescarSinRomper();
    boton.disabled = false;
    $("#texto-actualizar").textContent = "Actualizar";
  });

  document.querySelectorAll(".pestanas button").forEach((boton) => {
    boton.addEventListener("click", () => {
      document.querySelectorAll(".pestanas button")
        .forEach((otro) => otro.classList.remove("activa"));
      boton.classList.add("activa");
      document.querySelectorAll(".vista")
        .forEach((vista) => vista.classList.add("oculta"));
      $(`#vista-${boton.dataset.vista}`).classList.remove("oculta");
      // Sin esto, la pestaña recién abierta queda vacía hasta el próximo
      // tick del refresco automático, hasta 4 segundos después.
      if (boton.dataset.vista === "reparto") refrescarReparto();
      if (boton.dataset.vista === "recuento") {
        refrescarRecuentoChecklist();
        refrescarRecuentosAbiertos();
      }
      if (boton.dataset.vista === "novedades") cargarNovedades();
      // La vista de Configuración esconde sus cuatro sub-pantallas junto con
      // el resto de `.vista`: hay que volver a mostrar la que estaba activa.
      if (boton.dataset.vista === "configuracion") {
        mostrarSubvistaConfiguracion(subvistaConfiguracionActual);
      }
    });
  });

  document.querySelectorAll("#config-sidebar button").forEach((boton) => {
    boton.addEventListener("click", () => mostrarSubvistaConfiguracion(boton.dataset.subvista));
  });

  // Se espera a que termine de escribir: pedir todo con cada letra es lento.
  let esperaBusqueda;
  document.querySelectorAll(".plegar-recuentos")
    .forEach((boton) => boton.addEventListener("click", alternarDetalleDelConteo));

  $("#filtro-texto").addEventListener("input", (evento) => {
    estado.filtros.texto = evento.target.value;
    clearTimeout(esperaBusqueda);
    esperaBusqueda = setTimeout(pedirRefresco, 300);
  });

  ["estado", "ubicacion"].forEach((campo) => {
    $(`#filtro-${campo}`).addEventListener("change", (evento) => {
      estado.filtros[campo] = evento.target.value;
      pedirRefresco();
    });
  });

  const MARCAS = {
    "filtro-errores-carga": "solo_errores_carga",
    "filtro-agregados": "solo_agregados",
    "filtro-fuera-sector": "solo_fuera_sector",
  };
  const marcas = $("#filtro-marcas");
  const contarMarcas = () => {
    const cuantas = Object.values(MARCAS).filter((campo) => estado.filtros[campo]).length;
    marcas.querySelector("summary").textContent =
      cuantas ? `Más filtros (${cuantas})` : "Más filtros";
  };
  armarDesplegable(marcas, (casilla) => Boolean(estado.filtros[MARCAS[casilla.id]]),
    (tildadas) => {
      const ids = tildadas.map((casilla) => casilla.id);
      Object.entries(MARCAS).forEach(([id, campo]) => {
        estado.filtros[campo] = ids.includes(id);
      });
      contarMarcas();
      pedirRefresco();
    });

  armarDesplegable($("#filtro-grupo"),
    (casilla) => elegidosDe(estado.filtros.grupo).includes(casilla.value),
    (tildadas) => {
      estado.filtros.grupo = tildadas.map((casilla) => casilla.value).join(SEPARADOR);
      rotularGrupos();
      pedirRefresco();
    });

  $("#limpiar-filtros").addEventListener("click", () => {
    estado.filtros = {
      texto: "", estado: "", grupo: "", ubicacion: "",
      solo_errores_carga: false, solo_agregados: false, solo_fuera_sector: false,
    };
    $("#filtro-texto").value = "";
    document.querySelectorAll("#filtro-marcas input, #filtro-grupo input")
      .forEach((casilla) => { casilla.checked = false; });
    contarMarcas();
    rotularGrupos();
    ["estado", "ubicacion"].forEach((campo) => {
      $(`#filtro-${campo}`).value = "";
    });
    pedirRefresco();
  });

  $("#reparto-filtro-texto").addEventListener("input", (evento) => {
    estado.reparto.filtros.texto = evento.target.value;
    refrescarReparto();
  });

  ["estado", "ubicacion"].forEach((campo) => {
    $(`#reparto-filtro-${campo}`).addEventListener("change", (evento) => {
      estado.reparto.filtros[campo] = evento.target.value;
      refrescarReparto();
    });
  });

  $("#reparto-limpiar-filtros").addEventListener("click", () => {
    estado.reparto.filtros = { texto: "", estado: "", ubicacion: "" };
    $("#reparto-filtro-texto").value = "";
    ["estado", "ubicacion"].forEach((campo) => {
      $(`#reparto-filtro-${campo}`).value = "";
    });
    refrescarReparto();
  });

  document.querySelectorAll("#reparto-criterio [data-criterio]").forEach((boton) =>
    boton.addEventListener("click", () => mostrarCriterioReparto(boton.dataset.criterio)));

  $("#form-tolerancia").addEventListener("submit", async (evento) => {
    evento.preventDefault();
    if (!estado.proyecto) return;
    const pct = Number($("#tolerancia-pct").value);
    const minAbs = Math.round(Number($("#tolerancia-min-abs").value) * 1000);
    try {
      const proyecto = await pedir(`/api/proyectos/${estado.proyecto.id}/tolerancia`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pct, min_abs: minAbs }),
      });
      estado.proyecto.tolerancia_pct = proyecto.tolerancia_pct;
      estado.proyecto.tolerancia_min_abs = proyecto.tolerancia_min_abs;
      await refrescarRecuentoChecklist();
      await refrescarTablero();
    } catch (error) {
      alert(error.message);
    }
  });

  $("#recuento-filtro-texto").addEventListener("input", (evento) => {
    estado.recuento.filtroTexto = evento.target.value;
    refrescarRecuentoChecklist();
  });

  $("#recuento-ubicaciones").addEventListener("change", (evento) => {
    const ubicacionCasilla = evento.target.dataset.recuentoUbicacion;
    if (ubicacionCasilla) {
      if (evento.target.checked) estado.recuento.seleccionadas.add(ubicacionCasilla);
      else estado.recuento.seleccionadas.delete(ubicacionCasilla);
      return;
    }
    const ubicacionSelector = evento.target.dataset.recuentoOperario;
    if (ubicacionSelector) {
      if (evento.target.value) {
        estado.recuento.operarioPorUbicacion[ubicacionSelector] = evento.target.value;
      } else {
        delete estado.recuento.operarioPorUbicacion[ubicacionSelector];
      }
    }
  });

  $("#vista-recuento").addEventListener("change", (evento) => {
    if (evento.target.dataset.ajuste) marcarParaAjuste(evento.target);
  });

  $("#recuento-grupos").addEventListener("change", (evento) => {
    const casilla = evento.target.dataset.recuentoGrupo;
    if (casilla) {
      if (evento.target.checked) estado.recuento.gruposSeleccionados.add(casilla);
      else estado.recuento.gruposSeleccionados.delete(casilla);
      return;
    }
    const selector = evento.target.dataset.recuentoOperarioGrupo;
    if (selector) estado.recuento.operarioPorGrupo[selector] = evento.target.value;
  });

  $("#recuento-seleccionar-todos").addEventListener("click", () => {
    if (estado.recuento.vista === "grupo") {
      // Los que están a medio contar se descartan al redibujar.
      estado.recuento.filas.forEach((fila) =>
        estado.recuento.gruposSeleccionados.add(fila.grupo || "Sin grupo"));
      refrescarRecuentoChecklist();
      return;
    }
    Object.keys(agruparRecuentoPorUbicacion(estado.recuento.filas))
      .forEach((ubicacion) => estado.recuento.seleccionadas.add(ubicacion));
    refrescarRecuentoChecklist();
  });

  $("#recuento-deseleccionar-todos").addEventListener("click", () => {
    if (estado.recuento.vista === "grupo") estado.recuento.gruposSeleccionados.clear();
    else estado.recuento.seleccionadas.clear();
    refrescarRecuentoChecklist();
  });

  $("#abrir-recuento").addEventListener("click", () => abrirRecuento());
  $("#sumar-recuento").addEventListener("click",
    () => abrirRecuento(estado.recuento.abierto));

  $("#recuentos-abiertos").addEventListener("change", (evento) => {
    const clave = evento.target.dataset.repartoSumar;
    const operarioId = evento.target.value;
    if (!clave || !operarioId) return;
    const pasadaId = Number(evento.target.dataset.recuentoPasada);
    guardarRepartoDeRecuento(operarioId, pasadaId, [...new Set([
      ...ubicacionesEnRecuento(pasadaId, operarioId),
      ...ubicacionesDeClave(pasadaId, clave),
    ])]);
  });

  $("#recuentos-abiertos").addEventListener("click", (evento) => {
    const operarioId = evento.target.dataset.repartoSacar;
    if (!operarioId) return;
    const pasadaId = Number(evento.target.dataset.recuentoPasada);
    const fuera = ubicacionesDeClave(pasadaId, evento.target.dataset.repartoClave);
    guardarRepartoDeRecuento(operarioId, pasadaId,
      ubicacionesEnRecuento(pasadaId, operarioId).filter((u) => !fuera.includes(u)));
  });

  document.querySelectorAll("#recuento-criterio [data-vista-recuento]").forEach((boton) => {
    boton.addEventListener("click", () => mostrarVistaRecuento(boton.dataset.vistaRecuento));
  });
  if (localStorage.getItem("vista-recuento") === "grupo") mostrarVistaRecuento("grupo");

  $("#recuentos-abiertos").addEventListener("click", (evento) => {
    const pasadaABorrar = evento.target.dataset.recuentoBorrar;
    if (pasadaABorrar) borrarRecuento(Number(pasadaABorrar));
    const operarioAQuitar = evento.target.dataset.recuentoQuitar;
    if (operarioAQuitar) {
      quitarDelRecuento(operarioAQuitar, Number(evento.target.dataset.recuentoPasada));
    }
  });

  $("#archivo").addEventListener("change", (evento) => {
    if (evento.target.files.length) previsualizarArchivo(evento.target.files[0]);
  });

  $("#confirmar-importacion").addEventListener("click", confirmarImportacion);

  $("#lista-operarios").addEventListener("click", (evento) => {
    if (evento.target.dataset.copiar) copiarToken(evento.target);
    if (evento.target.dataset.sectores) abrirSectores(evento.target.dataset.sectores);
  });

  $("#guardar-sectores").addEventListener("click", guardarSectores);
  $("#sectores-lista").addEventListener("change", (evento) => {
    if (evento.target.type === "checkbox") alternarSector(evento.target.value, evento.target.checked);
  });
  document.querySelectorAll("input[name=modo-sectores]").forEach((radio) =>
    radio.addEventListener("change", () => cambiarModoSectores(radio.value)));
  $("#cerrar-sectores").addEventListener("click", () => $("#dialogo-sectores").close());

  $("#form-operario").addEventListener("submit", async (evento) => {
    evento.preventDefault();
    try {
      await pedir("/api/operarios", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nombre: $("#nombre-operario").value }),
      });
      $("#nombre-operario").value = "";
      await cargarOperarios();
    } catch (error) {
      alert(error.message);
    }
  });

  $("#form-proyecto").addEventListener("submit", async (evento) => {
    evento.preventDefault();
    try {
      await pedir("/api/proyectos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nombre: $("#nombre-proyecto").value }),
      });
      $("#nombre-proyecto").value = "";
      await cargarProyectos();
    } catch (error) {
      alert(error.message);
    }
  });

  $("#lista-proyectos").addEventListener("click", async (evento) => {
    const id = evento.target.dataset.cerrar;
    if (!id) return;
    if (!confirm("¿Cerrar el proyecto? No se van a poder cargar más conteos.")) return;
    try {
      await pedir(`/api/proyectos/${id}/cerrar`, { method: "POST" });
      await cargarProyectos();
    } catch (error) {
      alert(error.message);
    }
  });
}

async function iniciar() {
  aplicarTemaGuardado();
  conectarEventos();
  try {
    const auth = await cargarEstadoDeAuth();
    if (auth.logueado) await arrancarPanel();
  } catch (error) {
    mostrarSoloVista("login");
    $("#login-error").textContent = `No se pudo conectar: ${error.message}`;
  }
}

iniciar();
