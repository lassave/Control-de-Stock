"""Descargar y restaurar la base entera desde el panel.

Restaurar reemplaza todo: no hay forma de deshacerlo salvo con otra copia.
Por eso valida el archivo antes de aceptarlo, y deja todo preparado para
aplicarse recién al próximo arranque —nunca mientras el proceso tiene la
base abierta—.
"""

import sqlite3

import pytest

from app import respaldo
from app.db import crear_esquema
from app.repos import proyectos


def _crear_base(ruta, con_datos=True):
    con = sqlite3.connect(str(ruta))
    con.row_factory = sqlite3.Row
    crear_esquema(con)
    if con_datos:
        proyectos.crear(con, "Cliente X")
    con.close()


def test_copia_para_descargar_trae_el_contenido_real(tmp_path):
    ruta_db = tmp_path / "inventario.db"
    _crear_base(ruta_db)

    copia = respaldo.copia_para_descargar(ruta_db)

    con = sqlite3.connect(str(copia))
    fila = con.execute("SELECT nombre FROM proyecto").fetchone()
    con.close()
    assert fila == ("Cliente X",)


def test_copia_para_descargar_sin_base_avisa_en_vez_de_fallar_feo(tmp_path):
    with pytest.raises(ValueError, match="no hay"):
        respaldo.copia_para_descargar(tmp_path / "no-existe.db")


def test_valida_que_el_archivo_sea_sqlite():
    with pytest.raises(ValueError, match="SQLite"):
        respaldo.validar_archivo_restaurable(_archivo_de_texto())


def _archivo_de_texto(contenido=b"esto no es una base"):
    import tempfile
    from pathlib import Path

    ruta = Path(tempfile.mktemp())
    ruta.write_bytes(contenido)
    return ruta


def test_valida_que_tenga_las_tablas_centrales(tmp_path):
    ruta = tmp_path / "vacio.db"
    con = sqlite3.connect(str(ruta))
    con.execute("CREATE TABLE lo_que_sea (id INTEGER)")
    con.commit()
    con.close()

    with pytest.raises(ValueError, match="Control de Stock"):
        respaldo.validar_archivo_restaurable(ruta)


def test_una_base_real_pasa_la_validacion(tmp_path):
    ruta = tmp_path / "inventario.db"
    _crear_base(ruta)

    respaldo.validar_archivo_restaurable(ruta)  # no debe tirar nada


def test_preparar_restauracion_deja_el_archivo_listo_sin_tocar_el_actual(tmp_path, monkeypatch):
    monkeypatch.setattr(respaldo, "CARPETA_BASE", tmp_path)
    monkeypatch.setattr(respaldo, "RUTA_DB", tmp_path / "inventario.db")
    monkeypatch.setattr(respaldo, "RUTA_PENDIENTE", tmp_path / "inventario.db.restaurar")
    monkeypatch.setattr(respaldo, "CARPETA_COPIAS_SEGURIDAD", tmp_path / "copias")

    _crear_base(respaldo.RUTA_DB)  # la base "actual", que no se debe tocar todavía
    subida = tmp_path / "subida.db"
    _crear_base(subida, con_datos=False)

    respaldo.preparar_restauracion(subida)

    assert respaldo.RUTA_PENDIENTE.exists()
    con = sqlite3.connect(str(respaldo.RUTA_DB))
    fila = con.execute("SELECT nombre FROM proyecto").fetchone()
    con.close()
    assert fila == ("Cliente X",)  # la base actual sigue intacta


def test_preparar_restauracion_rechaza_un_archivo_invalido(tmp_path, monkeypatch):
    monkeypatch.setattr(respaldo, "RUTA_PENDIENTE", tmp_path / "inventario.db.restaurar")

    with pytest.raises(ValueError):
        respaldo.preparar_restauracion(_archivo_de_texto())

    assert not respaldo.RUTA_PENDIENTE.exists()


def test_hay_restauracion_pendiente(tmp_path, monkeypatch):
    monkeypatch.setattr(respaldo, "RUTA_PENDIENTE", tmp_path / "inventario.db.restaurar")

    assert respaldo.hay_restauracion_pendiente() is False

    respaldo.RUTA_PENDIENTE.write_bytes(b"lo que sea")

    assert respaldo.hay_restauracion_pendiente() is True


@pytest.fixture
def entorno(tmp_path, monkeypatch):
    monkeypatch.setattr(respaldo, "CARPETA_BASE", tmp_path)
    monkeypatch.setattr(respaldo, "RUTA_DB", tmp_path / "inventario.db")
    monkeypatch.setattr(respaldo, "RUTA_PENDIENTE", tmp_path / "inventario.db.restaurar")
    monkeypatch.setattr(respaldo, "CARPETA_COPIAS_SEGURIDAD", tmp_path / "copias")
    return tmp_path


def test_aplicar_sin_nada_pendiente_no_hace_nada(entorno):
    assert respaldo.aplicar_restauracion_pendiente() is None


def test_aplicar_reemplaza_la_base_por_la_pendiente(entorno):
    _crear_base(respaldo.RUTA_DB)
    nueva = entorno / "nueva.db"
    _crear_base(nueva, con_datos=False)
    respaldo.preparar_restauracion(nueva)

    respaldo.aplicar_restauracion_pendiente()

    con = sqlite3.connect(str(respaldo.RUTA_DB))
    fila = con.execute("SELECT COUNT(*) FROM proyecto").fetchone()
    con.close()
    assert fila == (0,)  # la base nueva no tenía el proyecto de la vieja
    assert not respaldo.RUTA_PENDIENTE.exists()


def test_aplicar_deja_una_copia_de_la_base_anterior_por_las_dudas(entorno):
    _crear_base(respaldo.RUTA_DB)
    nueva = entorno / "nueva.db"
    _crear_base(nueva, con_datos=False)
    respaldo.preparar_restauracion(nueva)

    respaldo_anterior = respaldo.aplicar_restauracion_pendiente()

    assert respaldo_anterior is not None
    con = sqlite3.connect(str(respaldo_anterior))
    fila = con.execute("SELECT nombre FROM proyecto").fetchone()
    con.close()
    assert fila == ("Cliente X",)  # la copia tiene lo que tenía la base vieja


def test_aplicar_sin_base_previa_no_intenta_respaldar_nada(entorno):
    # Instalación nueva: todavía no hay inventario.db, así que no hay nada
    # que respaldar antes de aceptar la restauración.
    nueva = entorno / "nueva.db"
    _crear_base(nueva)
    respaldo.preparar_restauracion(nueva)

    respaldo_anterior = respaldo.aplicar_restauracion_pendiente()

    assert respaldo_anterior is None
    assert respaldo.RUTA_DB.exists()


def test_aplicar_borra_el_wal_y_shm_viejos_para_no_confundir_a_la_base_nueva(entorno):
    _crear_base(respaldo.RUTA_DB)
    # Simula lo que deja un cierre no del todo limpio del WAL.
    respaldo.RUTA_DB.with_name(respaldo.RUTA_DB.name + "-wal").write_bytes(b"restos")
    respaldo.RUTA_DB.with_name(respaldo.RUTA_DB.name + "-shm").write_bytes(b"restos")
    nueva = entorno / "nueva.db"
    _crear_base(nueva, con_datos=False)
    respaldo.preparar_restauracion(nueva)

    respaldo.aplicar_restauracion_pendiente()

    assert not respaldo.RUTA_DB.with_name(respaldo.RUTA_DB.name + "-wal").exists()
    assert not respaldo.RUTA_DB.with_name(respaldo.RUTA_DB.name + "-shm").exists()
