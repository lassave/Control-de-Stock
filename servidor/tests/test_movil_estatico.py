import json
import re

import pytest
from fastapi.testclient import TestClient

from app.main import RUTA_MOVIL, crear_app


@pytest.fixture
def cliente(tmp_path):
    with TestClient(crear_app(str(tmp_path / "prueba.db"))) as cliente:
        yield cliente


def test_la_web_del_celular_se_sirve_en_m(cliente):
    respuesta = cliente.get("/m/")

    assert respuesta.status_code == 200
    assert "Control de Stock" in respuesta.text


def test_el_manifiesto_es_instalable(cliente):
    respuesta = cliente.get("/m/manifest.webmanifest")

    assert respuesta.status_code == 200
    manifiesto = json.loads(respuesta.text)
    assert manifiesto["display"] == "standalone"
    assert manifiesto["start_url"] == "/m/"
    assert manifiesto["scope"] == "/m/"
    assert manifiesto["name"] == "Control de Stock"


def test_los_modulos_js_se_sirven_con_tipo_javascript(cliente):
    """Con otro tipo, el navegador se niega a ejecutar un módulo: pantalla en blanco."""
    respuesta = cliente.get("/m/app.js")

    assert respuesta.status_code == 200
    assert "javascript" in respuesta.headers["content-type"]


def test_la_web_del_celular_se_revalida(cliente):
    respuesta = cliente.get("/m/")

    assert "no-cache" in respuesta.headers.get("cache-control", "")


def test_la_web_del_celular_no_carga_nada_externo():
    """Durante el conteo puede no haber internet: todo se sirve local."""
    atributo = re.compile(r'(src|href)\s*=\s*["\']https?://', re.IGNORECASE)
    importacion = re.compile(r'(import|from)\s*\(?\s*["\']https?://', re.IGNORECASE)
    css = re.compile(r'url\(\s*["\']?https?://', re.IGNORECASE)

    revisados = 0
    for archivo in RUTA_MOVIL.rglob("*"):
        if archivo.suffix not in {".html", ".css", ".js", ".webmanifest"}:
            continue
        contenido = archivo.read_text(encoding="utf-8")
        revisados += 1
        for patron in (atributo, importacion, css):
            assert not patron.search(contenido), f"{archivo.name} carga algo externo"
    assert revisados >= 4


def test_el_decodificador_wasm_se_sirve_con_su_tipo(cliente):
    """Con otro tipo, el navegador se niega a compilarlo en streaming."""
    respuesta = cliente.get("/m/vendor/zxing_reader.wasm")

    assert respuesta.status_code == 200
    assert respuesta.headers["content-type"] == "application/wasm"
    assert respuesta.content[:4] == b"\x00asm"


def test_la_licencia_del_decodificador_viaja_con_el_decodificador(cliente):
    assert cliente.get("/m/vendor/LICENSE-zxing-wasm.txt").status_code == 200


def _archivos_del_service_worker():
    """Las rutas que el service worker guarda, tal como las escribe sw.js."""
    texto = (RUTA_MOVIL / "sw.js").read_text(encoding="utf-8")
    bloque = re.search(r"const ARCHIVOS = \[(.*?)\];", texto, re.S).group(1)
    return re.findall(r'"(/m/[^"]*)"', bloque)


def _archivo_de(ruta):
    relativa = ruta.removeprefix("/m/")
    return RUTA_MOVIL / (relativa or "index.html")


def test_el_service_worker_se_sirve_en_m(cliente):
    respuesta = cliente.get("/m/sw.js")

    assert respuesta.status_code == 200
    assert "javascript" in respuesta.headers["content-type"]
    # Se revalida siempre: es lo que permite que una versión nueva llegue.
    assert respuesta.headers["cache-control"] == "no-cache"


def test_todos_los_archivos_del_service_worker_existen():
    rutas = _archivos_del_service_worker()

    assert rutas
    faltantes = [r for r in rutas if not _archivo_de(r).is_file()]
    assert faltantes == []


def test_el_service_worker_guarda_todos_los_archivos_de_la_aplicacion():
    """Un archivo que falte en la lista se rompe recién sin señal, en el depósito."""
    guardadas = {_archivo_de(r).resolve() for r in _archivos_del_service_worker()}
    no_viajan = {"sw.js", "package.json"}

    sobrantes = [
        p for p in RUTA_MOVIL.rglob("*")
        if p.is_file()
        and "pruebas" not in p.relative_to(RUTA_MOVIL).parts
        and p.name not in no_viajan
        and not p.name.startswith("LICENSE")
        and p.resolve() not in guardadas
    ]

    assert [str(p.relative_to(RUTA_MOVIL)) for p in sobrantes] == []


def test_el_manifiesto_declara_los_iconos_y_existen():
    manifiesto = json.loads((RUTA_MOVIL / "manifest.webmanifest").read_text(encoding="utf-8"))

    tamanios = {i["sizes"] for i in manifiesto["icons"]}
    assert {"192x192", "512x512"} <= tamanios
    for icono in manifiesto["icons"]:
        assert (RUTA_MOVIL / icono["src"]).is_file()


def test_la_pagina_declara_el_icono_para_la_pantalla_de_inicio_del_iphone(cliente):
    texto = cliente.get("/m/").text

    ruta = re.search(r'rel="apple-touch-icon" href="([^"]+)"', texto).group(1)
    assert (RUTA_MOVIL / ruta).is_file()


def test_la_direccion_sin_barra_final_lleva_a_la_web_del_celular(cliente):
    """«/m» sin barra caía en el panel y daba un 404 con JSON: es lo que se tipea."""
    respuesta = cliente.get("/m", follow_redirects=False)

    assert respuesta.status_code in (301, 307, 308)
    assert respuesta.headers["location"].endswith("/m/")
    assert cliente.get("/m").status_code == 200
