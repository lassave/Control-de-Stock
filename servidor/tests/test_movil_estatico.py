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
