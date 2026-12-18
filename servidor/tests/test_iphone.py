import pytest
from fastapi.testclient import TestClient

from app import certificados, red
from app.main import RUTA_PANEL, crear_app


@pytest.fixture
def carpeta(tmp_path, monkeypatch):
    destino = tmp_path / "certificados"
    monkeypatch.setattr(certificados, "CARPETA_POR_DEFECTO", destino)
    return destino


@pytest.fixture
def cliente_sin_sesion(tmp_path, carpeta):
    with TestClient(crear_app(str(tmp_path / "prueba.db"))) as cliente:
        yield cliente


def test_ca_crt_devuelve_la_raiz_sin_login(cliente_sin_sesion, carpeta):
    """El iPhone todavía no confía en nada ni tiene sesión: tiene que poder bajarla."""
    certificados.asegurar_autoridad(carpeta)

    respuesta = cliente_sin_sesion.get("/ca.crt")

    assert respuesta.status_code == 200
    assert respuesta.headers["content-type"].startswith("application/x-x509-ca-cert")
    assert respuesta.text.startswith("-----BEGIN CERTIFICATE-----")
    assert "PRIVATE KEY" not in respuesta.text


def test_ca_crt_sin_raiz_da_404_claro(cliente_sin_sesion):
    respuesta = cliente_sin_sesion.get("/ca.crt")

    assert respuesta.status_code == 404
    assert "todavía" in respuesta.json()["detail"].lower()


def test_el_panel_explica_como_instalar_en_iphone():
    html = (RUTA_PANEL / "index.html").read_text(encoding="utf-8")

    assert "/ca.crt" in html
    assert "Perfil" in html


def test_el_panel_informa_la_direccion_https_del_iphone(tmp_path, carpeta):
    from tests.conftest import loguear

    with TestClient(crear_app(str(tmp_path / "prueba.db"))) as cliente:
        loguear(cliente)

        respuesta = cliente.get("/api/iphone")

    assert respuesta.status_code == 200
    assert respuesta.json()["url"] == f"https://{red.ip_local()}:{red.PUERTO_HTTPS}/m/"
