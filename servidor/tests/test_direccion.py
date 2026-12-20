import pytest
from fastapi.testclient import TestClient

from app import direccion, red
from app.main import crear_app
from app.servicios import vinculacion

PUBLICA = "https://krypto.blackit.com.ar"


@pytest.fixture
def sin_publica(monkeypatch):
    monkeypatch.delenv(direccion.VARIABLE, raising=False)


@pytest.fixture
def con_publica(monkeypatch):
    monkeypatch.setenv(direccion.VARIABLE, PUBLICA)


def test_sin_configurar_no_hay_direccion_publica(sin_publica):
    assert direccion.url_publica() is None


def test_la_direccion_publica_se_lee_sin_barra_final(monkeypatch):
    monkeypatch.setenv(direccion.VARIABLE, f" {PUBLICA}/ ")

    assert direccion.url_publica() == PUBLICA


@pytest.mark.parametrize("valor", ["krypto.blackit.com.ar", "http://krypto.blackit.com.ar", "ftp://x"])
def test_una_direccion_publica_sin_https_se_rechaza(monkeypatch, valor):
    # Por internet un token en claro es un token regalado: nunca http.
    monkeypatch.setenv(direccion.VARIABLE, valor)

    with pytest.raises(ValueError, match="https"):
        direccion.url_publica()


def test_los_celulares_usan_la_direccion_publica_si_existe(con_publica):
    assert direccion.para_celulares(8000) == PUBLICA


def test_los_celulares_usan_la_ip_local_si_no_hay_publica(sin_publica):
    assert direccion.para_celulares(8000) == f"http://{red.ip_local()}:8000"


def test_el_iphone_usa_la_direccion_publica_si_existe(con_publica):
    assert direccion.para_iphone() == f"{PUBLICA}/m/"


def test_el_iphone_usa_la_ip_local_si_no_hay_publica(sin_publica):
    assert direccion.para_iphone() == f"https://{red.ip_local()}:{red.PUERTO_HTTPS}/m/"


def test_con_direccion_publica_se_escucha_solo_en_local(con_publica):
    # Quien atiende afuera es el proxy con el certificado; el servidor no se expone.
    assert direccion.host_de_escucha() == "127.0.0.1"


def test_con_proxy_en_otra_maquina_se_escucha_en_toda_la_red(con_publica, monkeypatch):
    # Un NAS u otra PC hace de proxy y llega por la IP de la red, no por localhost.
    monkeypatch.setenv(direccion.VARIABLE_PROXY_REMOTO, "1")

    assert direccion.proxy_remoto() is True
    assert direccion.host_de_escucha() == "0.0.0.0"


def test_sin_la_variable_de_proxy_remoto_se_escucha_solo_en_local(con_publica, monkeypatch):
    monkeypatch.delenv(direccion.VARIABLE_PROXY_REMOTO, raising=False)

    assert direccion.proxy_remoto() is False
    assert direccion.host_de_escucha() == "127.0.0.1"


def test_sin_direccion_publica_se_escucha_en_toda_la_red(sin_publica):
    assert direccion.host_de_escucha() == "0.0.0.0"


@pytest.fixture
def cliente(tmp_path):
    from tests.conftest import loguear

    with TestClient(crear_app(str(tmp_path / "prueba.db"))) as cliente:
        loguear(cliente)
        yield cliente


def test_el_panel_informa_la_direccion_publica_del_iphone(cliente, con_publica):
    assert cliente.get("/api/iphone").json()["url"] == f"{PUBLICA}/m/"


def test_el_qr_del_operario_lleva_la_direccion_publica(cliente, con_publica, monkeypatch):
    llevado = {}
    monkeypatch.setattr(vinculacion, "svg", lambda texto: llevado.setdefault("texto", texto) and "<svg/>")
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()

    cliente.get(f"/api/operarios/{operario['id']}/qr")

    assert f'"u":"{PUBLICA}"' in llevado["texto"]


def test_la_instalacion_del_apk_usa_la_direccion_publica(cliente, con_publica, tmp_path, monkeypatch):
    from app.api import panel

    apk = tmp_path / "app.apk"
    apk.write_bytes(b"apk")
    monkeypatch.setattr(panel, "RUTA_APK", apk)

    cuerpo = cliente.get("/api/instalacion").json()

    assert cuerpo["disponible"] is True
    assert cuerpo["url"] == f"{PUBLICA}/app.apk"
