"""Respaldo diario de la base y su retención de 14 días."""

import datetime
import sqlite3

import pytest

from respaldar_base import hacer_copia, limpiar_copias_viejas


@pytest.fixture
def base_de_prueba(tmp_path):
    ruta = tmp_path / "inventario.db"
    con = sqlite3.connect(str(ruta))
    con.execute("CREATE TABLE articulo (id INTEGER PRIMARY KEY, nombre TEXT)")
    con.execute("INSERT INTO articulo (nombre) VALUES ('CAÑO 3/4')")
    con.commit()
    con.close()
    return ruta


def test_copia_el_contenido_de_la_base(tmp_path, base_de_prueba):
    carpeta = tmp_path / "copias"
    ahora = datetime.datetime(2026, 12, 20, 3, 15, 0)

    destino = hacer_copia(base_de_prueba, carpeta, ahora=ahora)

    assert destino == carpeta / "inventario-20261220-031500.db"
    con = sqlite3.connect(str(destino))
    fila = con.execute("SELECT nombre FROM articulo").fetchone()
    con.close()
    assert fila == ("CAÑO 3/4",)


def test_sin_base_todavia_no_hace_nada(tmp_path):
    destino = hacer_copia(tmp_path / "no-existe.db", tmp_path / "copias")
    assert destino is None
    assert not (tmp_path / "copias").exists()


def test_borra_solo_las_copias_de_mas_de_catorce_dias(tmp_path):
    carpeta = tmp_path / "copias"
    carpeta.mkdir()
    ahora = datetime.datetime(2026, 12, 20, 3, 15, 0)

    vieja = carpeta / "inventario-20261201-031500.db"
    limite = carpeta / "inventario-20261206-031500.db"  # exactamente 14 días: se conserva
    nueva = carpeta / "inventario-20261219-031500.db"
    for archivo in (vieja, limite, nueva):
        archivo.touch()

    borradas = limpiar_copias_viejas(carpeta, dias=14, ahora=ahora)

    assert borradas == 1
    assert not vieja.exists()
    assert limite.exists()
    assert nueva.exists()


def test_no_toca_archivos_con_un_nombre_que_no_entiende(tmp_path):
    carpeta = tmp_path / "copias"
    carpeta.mkdir()
    raro = carpeta / "inventario-antes-de-migrar.db"
    raro.write_text("algo")

    borradas = limpiar_copias_viejas(carpeta, dias=14, ahora=datetime.datetime(2026, 12, 20))

    assert borradas == 0
    assert raro.exists()
