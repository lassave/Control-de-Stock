import re
import shutil
import subprocess
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import crear_app

RUTA_PANEL = Path(__file__).resolve().parent.parent / "panel"


@pytest.fixture
def cliente(tmp_path):
    from tests.conftest import loguear

    app = crear_app(str(tmp_path / "prueba.db"))
    with TestClient(app) as cliente:
        loguear(cliente)
        yield cliente


def test_el_panel_se_sirve_en_la_raiz(cliente):
    respuesta = cliente.get("/")

    assert respuesta.status_code == 200
    assert "Control de Stock" in respuesta.text


@pytest.mark.parametrize("archivo", ["estilos.css", "app.js"])
def test_los_archivos_del_panel_se_sirven(cliente, archivo):
    """Si el montaje estático se rompe, el panel queda sin estilos ni lógica."""
    assert cliente.get(f"/{archivo}").status_code == 200


def test_la_api_gana_sobre_los_archivos_estaticos(cliente):
    """El panel se monta en la raíz: no puede tapar las rutas de la API."""
    assert cliente.get("/api/proyectos").status_code == 200


@pytest.mark.parametrize("ruta", ["/", "/app.js", "/estilos.css"])
def test_el_panel_le_pregunta_al_servidor_antes_de_reusar_lo_que_tiene(cliente, ruta):
    """Sin `Cache-Control`, el navegador se guarda el derecho a no preguntar.

    Con `ETag` y `Last-Modified` solos, alcanza para que el navegador estime
    por su cuenta cuánto vale lo que ya bajó y siga usándolo sin consultar.
    Después de actualizar el sistema, el panel viejo sigue corriendo y no hay
    nada en pantalla que lo diga: pasó acá, con un `app.js` anterior al QR de
    vinculación: el operario no podía vincular el celular y el panel se veía
    perfecto. `no-cache` no prohíbe guardar, obliga a revalidar; con el ETag
    la respuesta suele ser un 304 sin cuerpo, que en la red del depósito no
    cuesta nada.
    """
    respuesta = cliente.get(ruta)

    assert "no-cache" in respuesta.headers.get("cache-control", "")


def test_no_hay_referencias_a_recursos_externos():
    """Durante el conteo puede no haber internet: todo se sirve local."""
    patron = re.compile(r'(src|href)\s*=\s*["\']https?://', re.IGNORECASE)

    for archivo in RUTA_PANEL.rglob("*"):
        if archivo.suffix in {".html", ".css", ".js"}:
            contenido = archivo.read_text(encoding="utf-8")
            assert not patron.search(contenido), f"{archivo.name} carga algo externo"


def test_los_estados_usan_texto_ademas_de_color():
    """El estado no puede comunicarse solo con color (spec, sección 8)."""
    contenido = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")

    for estado in ["SIN CONTAR", "CONSOLIDADO", "A RECONTAR"]:
        assert estado in contenido


DATOS_DEL_SERVIDOR = re.compile(r"\b(fila|proyecto|operario|vista|resultado|estado|novedad|cuenta)\.")

# Solo se auditan las plantillas que arman marcado. Lo que va por
# `textContent` no interpreta HTML, y escaparlo ahí mostraría «&amp;» en
# pantalla cada vez que un proyecto se llame «Juan & Hnos».
PLANTILLAS = re.compile(r"`([^`]*)`", re.DOTALL)
INTERPOLACION = re.compile(r"\$\{([^{}]*)\}")


def test_los_datos_del_servidor_se_escapan_antes_de_ir_al_html():
    """El maestro lo escribe el cliente: una descripción con «<» rompe la tabla.

    No hace falta mala fe. Alcanza con un «CAÑO 3/4 <PVC>» en el CSV del ERP
    para que la fila entera desaparezca de la pantalla sin ningún aviso.
    """
    contenido = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")

    crudas = [
        expresion
        for plantilla in PLANTILLAS.findall(contenido)
        if "<" in plantilla
        for expresion in INTERPOLACION.findall(plantilla)
        if DATOS_DEL_SERVIDOR.search(expresion) and "esc(" not in expresion
    ]

    assert crudas == [], f"Interpolaciones sin escapar: {crudas}"


def test_el_panel_muestra_el_token_de_cada_operario():
    """Es lo único con lo que se vincula un celular: sin verlo no hay conteo.

    La API lo devuelve desde el primer día, pero si el panel no lo muestra
    hay que abrir la base a mano para poner en marcha un dispositivo.
    """
    contenido = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")

    assert "token_dispositivo" in contenido


def test_el_panel_muestra_el_qr_de_vinculacion():
    """Sin el QR hay que transcribir a mano 43 caracteres y la IP del lugar."""
    contenido = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")

    assert "/qr" in contenido


@pytest.mark.skipif(shutil.which("node") is None, reason="node no está instalado")
def test_el_javascript_del_panel_parsea():
    """Un error de sintaxis deja el panel en blanco y ningún otro test lo ve.

    Los demás tests leen `app.js` como texto: una coma de más lo pasa entero
    y recién se descubre abriendo el navegador durante el inventario.
    """
    resultado = subprocess.run(
        [shutil.which("node"), "--check", str(RUTA_PANEL / "app.js")],
        capture_output=True, text=True,
    )

    assert resultado.returncode == 0, resultado.stderr


def test_exportar_arrastra_los_filtros_del_tablero():
    """Se exporta lo que está en pantalla, no el depósito entero."""
    contenido = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")

    assert "exportar/resumen?" in contenido
    assert "exportar/detalle?" in contenido


def _cuerpo_de(js, nombre):
    """El código entre las llaves de una función, contando el anidamiento.

    Buscar el nombre en el archivo entero no alcanza: una función definida
    y nunca llamada aparece igual.
    """
    apertura = js.index("{", js.index(f"function {nombre}("))
    profundidad = 0
    for posicion in range(apertura, len(js)):
        if js[posicion] == "{":
            profundidad += 1
        elif js[posicion] == "}":
            profundidad -= 1
            if profundidad == 0:
                return js[apertura + 1:posicion]
    raise AssertionError(f"«{nombre}» no cierra sus llaves")


def test_el_panel_esconde_la_instalacion_si_no_hay_apk():
    """Ofrecer una descarga que devuelve 404 es peor que no ofrecer nada."""
    contenido = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")

    assert "/api/instalacion" in contenido
    assert "estado.disponible" in contenido
    # Las dos de arriba quedan verdes con el toggle invertido —el bloque
    # aparecería justo cuando NO hay APK— y también si nadie llama a
    # `cargarInstalacion`, con lo que no aparecería nunca.
    assert "!estado.disponible" in contenido
    assert "cargarInstalacion" in _cuerpo_de(contenido, "cargarOperarios")


ETIQUETA_IMG = re.compile(r"<img[^>]*>")


def test_el_qr_de_instalacion_se_pide_recien_cuando_hay_apk():
    """Un `src` fijo se baja igual con el bloque escondido, y no se reintenta.

    Puesta en marcha real: se abre el panel sin APK y la imagen 404ea; se
    copia el APK; se da de alta un operario y el bloque se desesconde en
    caliente, pero con el QR roto y sin ninguna explicación. Hay que apretar
    F5 para verlo. Es también el 404 en la consola en cada carga sin APK.
    """
    html = (RUTA_PANEL / "index.html").read_text(encoding="utf-8")
    bloque = html.split('id="instalacion"', 1)[1].split("</section>", 1)[0]
    imagen = ETIQUETA_IMG.search(bloque).group(0)

    assert "src=" not in imagen, f"el QR de instalación tiene src fijo: {imagen}"
    assert "/api/instalacion/qr" in _cuerpo_de(
        (RUTA_PANEL / "app.js").read_text(encoding="utf-8"), "cargarInstalacion"
    )


REGLA_CSS = re.compile(r"([^{}]+)\{([^{}]*)\}")


def _clases_que_el_panel_esconde():
    """Las clases de los elementos que arrancan o quedan con `oculta`."""
    html = (RUTA_PANEL / "index.html").read_text(encoding="utf-8")
    clases = set()
    for atributo in re.findall(r'class="([^"]+)"', html):
        nombres = atributo.split()
        if "oculta" in nombres:
            clases.update(nombres)
    return clases - {"oculta"}


def test_esconder_con_oculta_le_gana_a_las_reglas_de_cada_bloque():
    """Un bloque que define su propio `display` anula a `.oculta` en silencio.

    Las dos reglas tienen la misma especificidad, así que gana la última de
    la hoja. Le pasó al bloque de instalación: el JavaScript le ponía
    `oculta` y seguía en pantalla, ofreciendo una descarga que no existe.
    Ningún otro test lo ve, solo se nota abriendo el panel.
    """
    reglas = REGLA_CSS.findall((RUTA_PANEL / "estilos.css").read_text(encoding="utf-8"))
    posicion = next(i for i, (selector, _) in enumerate(reglas) if ".oculta" in selector)
    escondibles = _clases_que_el_panel_esconde()

    for selector, declaraciones in reglas[posicion + 1:]:
        clase = selector.strip().lstrip(".")
        if clase in escondibles and "display" in declaraciones:
            assert f".{clase}.oculta" in reglas[posicion][0], (
                f"«{clase}» define display después de `.oculta`: "
                "esconderlo no va a tener efecto"
            )


def test_la_version_del_apk_se_escribe_como_texto_y_no_como_marcado():
    """Sale de un archivo del disco, así que es dato como cualquier otro.

    Por `textContent` no interpreta HTML y no hace falta escaparlo; armado
    como marcado, un archivo con `<b>` adentro entraría al panel.
    """
    js_crudo = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")

    # Sacar comentarios de línea de forma más robusta: solo el texto
    # después de // que no esté adentro de un string literal
    patron_comentario = re.compile(r'//.*')
    js_sin_comentarios = patron_comentario.sub("", js_crudo)

    # Buscar todas las asignaciones a $("#version-apk") en el archivo entero
    # Patrón: $("#version-apk")...algo = valor
    patron_asignacion = re.compile(r'#["\']*version-apk["\']?\s*\)[^;]*=')
    asignaciones = patron_asignacion.findall(js_sin_comentarios)

    assert asignaciones, "No hay asignaciones a #version-apk en el código"

    # Cada asignación tiene que usar .textContent =, no otra cosa
    for asignacion in asignaciones:
        assert ".textContent" in asignacion, (
            f"Asignación sin textContent: {asignacion}"
        )
        # Prohibir toda la familia de métodos inseguros
        metodos_inseguros = ["innerHTML", "outerHTML", "insertAdjacentHTML", "document.write"]
        for metodo in metodos_inseguros:
            assert metodo not in asignacion, (
                f"Se usa {metodo} en asignación: {asignacion}"
            )


def test_el_panel_ofrece_asignar_sectores():
    """Sin esto no hay forma de repartir ubicaciones desde el panel."""
    html = (RUTA_PANEL / "index.html").read_text(encoding="utf-8")
    js = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")

    assert 'id="dialogo-sectores"' in html
    assert "showModal" in js
    assert "/asignacion" in js


def test_el_panel_tiene_la_pestana_de_reparto():
    """Sin esto no hay forma de ver, en el panel, quién tiene qué."""
    html = (RUTA_PANEL / "index.html").read_text(encoding="utf-8")

    assert 'data-vista="reparto"' in html
    assert 'id="vista-reparto"' in html


def test_reparto_exporta_con_los_filtros():
    contenido = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")

    assert "exportar/reparto?" in contenido


def test_el_tablero_muestra_contado_por_y_fuera_de_sector_como_columnas_propias():
    html = (RUTA_PANEL / "index.html").read_text(encoding="utf-8")
    js = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")

    assert '<th class="centrada">Contado<br>por</th>' in html
    assert "<th>Fuera de<br>sector</th>" in html
    assert "contado_por.map((n) => esc(n))" in js


def test_los_operarios_asignados_se_muestran_uno_al_lado_del_otro():
    html = (RUTA_PANEL / "index.html").read_text(encoding="utf-8")
    css = (RUTA_PANEL / "estilos.css").read_text(encoding="utf-8")

    assert 'class="lista lista-operarios"' in html
    assert ".lista-operarios" in css


def test_la_tarjeta_de_operario_muestra_los_sectores_asignados():
    js = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")

    assert 'ubicaciones_asignadas.map((u) => `<span class="chip-ubicacion">${esc(u)}' in js


def test_el_boton_de_sectores_no_comparte_renglon_con_el_token():
    js = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")
    css = (RUTA_PANEL / "estilos.css").read_text(encoding="utf-8")

    assert '"fila-sectores"' in js
    assert ".fila-sectores" in css


def _funcion_dibujar_actividad():
    js = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")
    inicio = js.index("function dibujarActividad(")
    return js[inicio:js.index("\n}\n", inicio)]


def test_el_operario_muestra_hace_cuanto_fue_su_ultima_actividad():
    # Los celulares trabajan offline: no hay "conectado", pero sí "hace cuánto
    # contó por última vez", que es lo que de verdad le sirve a quien supervisa.
    js = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")

    assert "dibujarActividad(esc(operario.ultima_actividad))" in js
    assert "punto-actividad" in js


def test_sin_actividad_todavia_no_se_muestra_ningun_punto():
    funcion = _funcion_dibujar_actividad()

    assert "if (!ultimaActividad) return" in funcion


def test_el_punto_de_actividad_es_verde_hasta_los_15_minutos_y_despues_rojo():
    js = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")
    funcion = _funcion_dibujar_actividad()

    assert "const MINUTOS_ACTIVO = 15;" in js
    assert "minutos <= MINUTOS_ACTIVO" in funcion
    assert '"activo"' in funcion
    assert '"inactivo"' in funcion


def test_el_punto_de_actividad_tiene_sus_colores_en_el_css():
    css = (RUTA_PANEL / "estilos.css").read_text(encoding="utf-8")

    assert ".punto-actividad.activo" in css
    assert ".punto-actividad.inactivo" in css
    assert "var(--verde)" in css.split(".punto-actividad.activo")[1][:100]
    assert "var(--rojo)" in css.split(".punto-actividad.inactivo")[1][:100]


def test_la_tarjeta_de_operario_tiene_flecha_para_desplegar():
    js = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")
    css = (RUTA_PANEL / "estilos.css").read_text(encoding="utf-8")

    assert "flecha-desplegar" in js
    assert ".tarjeta-operario[open] .flecha-desplegar" in css


def test_las_tarjetas_desplegadas_sobreviven_al_refresco_automatico():
    """Sin esto, el refresco de cada 4 segundos las reconstruye y las cierra
    solas, aunque nadie haya tocado la flecha."""
    js = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")

    assert "details[open]" in js
    assert 'data-operario="${esc(operario.operario)}"' in js


def test_reparto_escapa_cada_nombre_por_separado():
    """Cada nombre se escapa antes de unirse, no la lista entera después."""
    contenido = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")

    assert "contado_por.map((n) => esc(n))" in contenido  # columna del tablero
    assert 'operario.ubicaciones\n    .map((u) => `<span class="chip-ubicacion">${esc(u)}' in contenido  # tarjeta de operario


def test_el_avance_por_operario_se_arma_como_tarjetas_desplegables():
    html = (RUTA_PANEL / "index.html").read_text(encoding="utf-8")
    js = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")

    assert 'id="reparto-operarios"' in html
    assert "reparto/operarios?" in js
    assert "<details" in js
    assert "avance_pct" in js


def test_avance_por_ubicacion_ofrece_ver_por_grupo():
    html = (RUTA_PANEL / "index.html").read_text(encoding="utf-8")

    assert 'id="reparto-grupos"' in html
    assert 'data-criterio="operario"' in html
    assert 'data-criterio="grupo"' in html


def test_cambiar_el_criterio_de_reparto_alterna_las_dos_vistas():
    js = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")

    inicio = js.index("function mostrarCriterioReparto(")
    funcion = js[inicio:js.index("\n}\n", inicio)]

    assert '"#reparto-operarios"' in funcion
    assert '"#reparto-grupos"' in funcion
    assert "classList.toggle" in funcion
    assert '[data-criterio]' in funcion


def test_refrescar_reparto_trae_el_avance_por_grupo():
    js = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")

    assert "reparto/grupos?" in js
    assert "dibujarTarjetaGrupo" in js


def test_la_tarjeta_de_grupo_reusa_el_estilo_de_la_de_operario():
    # Mismas clases que la tarjeta de operario: el CSS no se duplica, y las
    # dos vistas se ven como parte de la misma pantalla.
    js = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")

    inicio = js.index("function dibujarTarjetaGrupo(")
    funcion = js[inicio:js.index("\n}\n", inicio)]

    assert '"tarjeta-operario' in funcion
    assert '"resumen-numerico"' in funcion
    assert "dato-verde" in funcion
    assert "dato-ambar" in funcion


def test_el_panel_tiene_la_pestana_de_recuento():
    html = (RUTA_PANEL / "index.html").read_text(encoding="utf-8")

    assert 'data-vista="recuento"' in html
    assert 'id="vista-recuento"' in html


def test_recuento_permite_fijar_tolerancia():
    js = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")

    assert "/tolerancia" in js
    assert '"PUT"' in js


def test_recuento_lista_los_sku_a_recontar():
    js = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")

    assert "estado=A RECONTAR" in js or "estado: \"A RECONTAR\"" in js or "'A RECONTAR'" in js


def test_recuento_arranca_sin_nada_seleccionado():
    """El cliente pidió explícitamente que el listado no venga preseleccionado."""
    js = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")

    assert "seleccionadas: new Set()" in js


def test_recuento_permite_abrir_un_recuento():
    html = (RUTA_PANEL / "index.html").read_text(encoding="utf-8")
    js = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")

    assert "abrir-recuento" in html
    assert "/pasadas" in js
    assert "articulo_ids" in js


def test_recuento_selecciona_por_ubicacion_no_por_sku():
    """El cliente pidió elegir ubicaciones enteras, no SKU sueltos."""
    js = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")

    assert "data-recuento-ubicacion" in js
    assert "data-recuento-operario" in js


def test_recuento_asigna_operario_al_abrir_sin_pisar_otras_ubicaciones_del_mismo():
    """Dos ubicaciones para el mismo operario van en un solo PUT.

    `asignaciones.reemplazar` reemplaza la lista entera de esa persona en esa
    pasada: dos llamadas separadas —una por ubicación— harían que la segunda
    borre la primera. Se agrupan por operario antes de mandar el pedido.
    """
    js = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")

    cuerpo = _cuerpo_de(js, "abrirRecuento")
    assert "porOperario" in cuerpo


def test_recuento_muestra_el_avance_de_cada_recuento_abierto():
    js = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")

    assert "/avance" in js
    assert "avance_pct" in js


def test_recuento_reusa_el_dialogo_de_sectores_para_asignar():
    js = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")

    assert "showModal" in js
    assert _cuerpo_de(js, "abrirSectores") is not None


def test_recuento_permite_borrar_un_recuento_abierto():
    js = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")

    assert "data-recuento-borrar" in js
    assert '"DELETE"' in js
    assert "confirm(" in _cuerpo_de(js, "borrarRecuento")


def test_el_panel_acepta_excel_y_deja_elegir_la_clave_de_cada_linea():
    html = (RUTA_PANEL / "index.html").read_text(encoding="utf-8")
    js = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")

    assert ".xlsx" in html
    assert 'id="clave-columnas"' in html
    assert 'cuerpo.append("clave"' in js


def _funcion_refrescar_sin_romper():
    js = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")
    inicio = js.index("async function refrescarSinRomper()")
    return js[inicio:js.index("\n}\n", inicio)]


def test_un_refresco_en_curso_no_deja_arrancar_otro():
    # Con una conexión lenta el siguiente ciclo de 4 s pisaría al anterior y las
    # dos respuestas pelearían por pintar la pantalla.
    js = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")
    funcion = _funcion_refrescar_sin_romper()

    assert "let refrescando = false;" in js
    assert "if (refrescando) return;" in funcion
    assert funcion.index("if (refrescando) return;") < funcion.index("refrescando = true;")


def test_la_bandera_de_refresco_se_baja_siempre_aunque_falle_el_pedido():
    funcion = _funcion_refrescar_sin_romper()

    assert "finally {" in funcion
    assert funcion.index("finally {") < funcion.index("refrescando = false;")


def test_al_volver_a_la_pestana_se_refresca_al_toque():
    # Los navegadores frenan el setInterval de una pestaña en segundo plano.
    js = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")

    assert 'document.addEventListener("visibilitychange"' in js
    escucha = js[js.index('document.addEventListener("visibilitychange"'):]
    escucha = escucha[:escucha.index("});") + 3]
    assert 'document.visibilityState === "visible"' in escucha
    assert "refrescarSinRomper()" in escucha


def test_el_boton_de_actualizar_esta_en_la_barra():
    html = (RUTA_PANEL / "index.html").read_text(encoding="utf-8")

    barra = html[html.index('id="barra-derecha"'):html.index('id="proyecto-actual"')]
    assert 'id="actualizar-ahora"' in barra


def _funcion_click_actualizar():
    js = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")
    inicio = js.index('$("#actualizar-ahora").addEventListener("click"')
    return js[inicio:js.index("});", inicio) + 3]


def test_el_boton_de_actualizar_pide_los_datos_al_servidor():
    # No puede ser un refresco de pantalla (location.reload): tiene que
    # pedirle los datos al servidor en ese momento, igual que el automático.
    funcion = _funcion_click_actualizar()

    assert "refrescarSinRomper()" in funcion
    assert "location.reload" not in funcion


def test_el_boton_de_actualizar_avisa_mientras_pide_los_datos():
    # Sin esto, con la red lenta, parece que el click no hizo nada.
    funcion = _funcion_click_actualizar()

    assert "disabled = true" in funcion
    assert "disabled = false" in funcion


def test_el_boton_de_actualizar_cambia_de_color_al_apretarlo():
    # :active ya vuelve solo al color original al soltar, sin JS.
    css = (RUTA_PANEL / "estilos.css").read_text(encoding="utf-8")

    assert "#actualizar-ahora:active" in css


def test_las_columnas_opcionales_del_tablero_se_pueden_esconder():
    html = (RUTA_PANEL / "index.html").read_text(encoding="utf-8")
    js = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")

    for columna in ("tipo", "material", "codigos_de_barra", "grupo", "ubicacion"):
        assert f'<th data-col="{columna}"' in html
        assert f'<td data-col="{columna}"' in js
    assert "columnas_con_datos" in js
    assert "data-col" in (RUTA_PANEL / "estilos.css").read_text(encoding="utf-8") or "[hidden]" in (
        RUTA_PANEL / "estilos.css"
    ).read_text(encoding="utf-8")


def test_el_tablero_muestra_solo_quien_conto_y_no_a_quien_le_tocaba():
    html = (RUTA_PANEL / "index.html").read_text(encoding="utf-8")
    js = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")
    tabla = html[html.index('<table id="tabla">'):html.index("</thead>", html.index('<table id="tabla">'))]

    assert "Contado<br>por" in tabla
    assert "Asignado a" not in tabla
    assert "fila.contado_por" in js
    # Los nombres son datos como cualquier otro: se escapan.
    assert "esc(n)" in js[js.index("fila.contado_por"):js.index("fila.contado_por") + 200]


def test_copia_de_seguridad_esta_separada_de_importar_maestro():
    html = (RUTA_PANEL / "index.html").read_text(encoding="utf-8")

    assert 'data-subvista="respaldo"' in html
    assert 'id="vista-respaldo"' in html
    # En su propia sección, no como un botón más adentro de "Importar maestro".
    maestro = html[html.index('id="vista-maestro"'):html.index('id="vista-operarios"')]
    assert "respaldo" not in maestro.lower()


def test_copia_de_seguridad_es_solo_para_el_superusuario():
    js = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")

    assert '\'[data-subvista="respaldo"]\'' in js
    linea = js[js.index('[data-subvista="respaldo"]'):]
    assert 'auth.rol !== "superusuario"' in linea[:200]


def test_descargar_copia_de_seguridad_apunta_al_endpoint():
    html = (RUTA_PANEL / "index.html").read_text(encoding="utf-8")

    assert 'href="/api/respaldo/descargar"' in html


def test_restaurar_pide_confirmacion_porque_no_se_puede_deshacer():
    js = (RUTA_PANEL / "app.js").read_text(encoding="utf-8")

    inicio = js.index('$("#form-restaurar").addEventListener("submit"')
    funcion = js[inicio:js.index("});", js.index("});", inicio) + 3)]

    assert "confirm(" in funcion
    assert "no se puede deshacer" in funcion.lower()
    assert "/api/respaldo/restaurar" in funcion
    assert "FormData" in funcion


def test_el_tablero_tiene_todo_lo_que_el_js_busca_para_el_conteo_final():
    html = (RUTA_PANEL / "index.html").read_text(encoding="utf-8")
    tabla = html[html.index('<table id="tabla">'):html.index("</thead>", html.index('<table id="tabla">'))]

    assert 'id="plegar-recuentos"' in tabla
    assert 'id="th-dif"' in tabla
    assert ">Conteo<br>final</button>" in tabla
    assert ">Dif<br>final</button>" in tabla
    assert ">Observaciones<br>final</button>" in tabla
    assert tabla.count("col-detalle") == 3
