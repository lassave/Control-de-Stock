"""Descargar y restaurar la base entera desde el panel.

Restaurar reemplaza `inventario.db` entero: todo lo que no esté en la copia
que se sube se pierde. Por eso el archivo se valida antes de aceptarlo, y
la restauración de verdad se aplica recién en el próximo arranque del
servidor —nunca con el proceso corriendo, porque reemplazar el archivo
mientras algo lo tiene abierto en modo WAL arruinaría tanto la base vieja
como la nueva—.
"""

import datetime
import shutil
import sqlite3
import tempfile
from pathlib import Path

CARPETA_BASE = Path(__file__).parent.parent
RUTA_DB = CARPETA_BASE / "inventario.db"
RUTA_PENDIENTE = CARPETA_BASE / "inventario.db.restaurar"
CARPETA_COPIAS_SEGURIDAD = CARPETA_BASE / "copias"

# Si faltan, no es una base de este sistema: puede ser cualquier otro
# archivo SQLite, o una base de una versión muy vieja de antes de que
# existieran estas tablas.
TABLAS_ESPERADAS = ("proyecto", "articulo", "conteo", "operario")


def copia_para_descargar(ruta_db=None):
    """Una copia consistente de la base, lista para mandar al navegador.

    Usa `backup()` y no copia los bytes del archivo: con el servidor
    corriendo en modo WAL, copiar los bytes a mano puede capturar una
    escritura a medias. Es una descarga a pedido, en un archivo temporal
    aparte de `copias/`: no tiene por qué competir con la retención de
    14 días del respaldo diario.
    """
    ruta_db = ruta_db or RUTA_DB
    if not Path(ruta_db).exists():
        raise ValueError("Todavía no hay una base para descargar.")

    destino = Path(tempfile.mkstemp(suffix=".db", prefix="inventario-descarga-")[1])
    origen_con = sqlite3.connect(str(ruta_db))
    destino_con = sqlite3.connect(str(destino))
    try:
        origen_con.backup(destino_con)
    finally:
        destino_con.close()
        origen_con.close()
    return destino


def validar_archivo_restaurable(ruta):
    """Revisa que `ruta` sea una base de este sistema, no cualquier archivo.

    No alcanza con la extensión: alguien puede subir cualquier cosa con
    nombre `inventario.db`. Se fija la firma de SQLite, que existan las
    tablas centrales, y que la base no esté dañada.
    """
    ruta = Path(ruta)
    with open(ruta, "rb") as archivo:
        firma = archivo.read(16)
    if firma != b"SQLite format 3\x00":
        raise ValueError("El archivo no es una base SQLite.")

    con = sqlite3.connect(str(ruta))
    try:
        tablas = {
            fila[0] for fila in con.execute(
                "SELECT name FROM sqlite_master WHERE type = 'table'"
            )
        }
        faltantes = [t for t in TABLAS_ESPERADAS if t not in tablas]
        if faltantes:
            raise ValueError(
                "No es una base de Control de Stock: faltan las tablas "
                + ", ".join(faltantes) + "."
            )

        resultado = con.execute("PRAGMA integrity_check").fetchone()[0]
        if resultado != "ok":
            raise ValueError(f"La base está dañada: {resultado}")
    finally:
        con.close()


def preparar_restauracion(ruta_subida):
    """Valida el archivo subido y lo deja listo para el próximo arranque.

    No toca `inventario.db` ahora: el proceso la tiene abierta, y
    reemplazarla con el servidor corriendo arruinaría la base en uso.
    """
    validar_archivo_restaurable(ruta_subida)
    RUTA_PENDIENTE.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(ruta_subida, RUTA_PENDIENTE)


def hay_restauracion_pendiente():
    return RUTA_PENDIENTE.exists()


def aplicar_restauracion_pendiente():
    """Si alguien dejó una restauración lista, la aplica. Se llama una sola
    vez al arrancar, antes de que cualquier conexión abra la base.

    Primero respalda la base actual —por las dudas la restauración
    resulte un error— y devuelve esa ruta, o None si no había nada
    pendiente o no había base previa que respaldar (una instalación
    nueva). Borra el WAL y el SHM que hayan quedado de la base vieja:
    pertenecen a su contenido anterior, no al de la base nueva, y
    dejarlos puestos podría confundir a SQLite al abrir la base nueva.
    """
    if not RUTA_PENDIENTE.exists():
        return None

    respaldo_anterior = None
    if RUTA_DB.exists():
        CARPETA_COPIAS_SEGURIDAD.mkdir(exist_ok=True)
        marca = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
        respaldo_anterior = CARPETA_COPIAS_SEGURIDAD / f"antes-de-restaurar-{marca}.db"

        origen_con = sqlite3.connect(str(RUTA_DB))
        destino_con = sqlite3.connect(str(respaldo_anterior))
        try:
            origen_con.backup(destino_con)
        finally:
            destino_con.close()
            origen_con.close()

        for sufijo in ("-wal", "-shm"):
            sidecar = RUTA_DB.with_name(RUTA_DB.name + sufijo)
            sidecar.unlink(missing_ok=True)
        RUTA_DB.unlink()

    RUTA_PENDIENTE.rename(RUTA_DB)
    return respaldo_anterior
