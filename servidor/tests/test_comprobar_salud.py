"""Chequeo de salud del servidor: detecta un proceso vivo pero sordo.

Un corte de red puede dejar el proceso corriendo sin poder atender nada —no
sale, así que el reintento de `arrancar_servicio.bat` nunca lo nota—. Este
chequeo sí lo nota, porque prueba contestar un pedido real.
"""

from comprobar_salud import pids_de_iniciar_py, servidor_responde


def test_responde_bien_cuando_el_pedido_da_200(monkeypatch):
    class RespuestaFalsa:
        status = 200

        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

    monkeypatch.setattr(
        "comprobar_salud.urllib.request.urlopen", lambda *a, **k: RespuestaFalsa()
    )

    assert servidor_responde() is True


def test_no_responde_si_el_pedido_tira_una_excepcion(monkeypatch):
    def explota(*a, **k):
        raise OSError("sin conexión")

    monkeypatch.setattr("comprobar_salud.urllib.request.urlopen", explota)

    assert servidor_responde() is False


def test_no_responde_si_el_codigo_no_es_200(monkeypatch):
    class RespuestaFalsa:
        status = 500

        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

    monkeypatch.setattr(
        "comprobar_salud.urllib.request.urlopen", lambda *a, **k: RespuestaFalsa()
    )

    assert servidor_responde() is False


SALIDA_WMIC_DE_EJEMPLO = (
    'CommandLine                                            ProcessId  \n'
    '"C:\\Program Files\\Python312\\python.exe" iniciar.py   3172       \n'
    '\n'
    '\n'
    'CommandLine                                        ProcessId  \n'
    'otro-programa.exe algo                             9001       \n'
    '\n'
    '\n'
)


def test_encuentra_el_pid_del_que_corre_iniciar_py():
    assert pids_de_iniciar_py(SALIDA_WMIC_DE_EJEMPLO) == ["3172"]


def test_no_confunde_con_otros_procesos():
    assert "9001" not in pids_de_iniciar_py(SALIDA_WMIC_DE_EJEMPLO)


def test_sin_procesos_corriendo_devuelve_lista_vacia():
    assert pids_de_iniciar_py("CommandLine    ProcessId  \n") == []
