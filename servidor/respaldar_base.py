"""Copia de seguridad diaria de la base, con retención de 14 días.

Usa la API de respaldo de sqlite3 (`backup()`) y no una copia de archivo:
con el servidor corriendo en modo WAL, copiar los bytes del `.db` a mano
puede capturar una base a mitad de una escritura. `backup()` es la forma
segura de copiar una base que puede estar en uso, la misma que ya usa
"Actualizar servidor.bat" antes de bajar una versión nueva.

Pensado para correr una vez por día desde el Programador de tareas de
Windows. También se puede correr a mano para sacar una copia fuera de
horario.
"""

import datetime
import sqlite3
from pathlib import Path

CARPETA_BASE = Path(__file__).parent
RUTA_DB = CARPETA_BASE / "inventario.db"
CARPETA_COPIAS = CARPETA_BASE / "copias"
DIAS_DE_RETENCION = 14
PREFIJO = "inventario-"


def hacer_copia(ruta_db=RUTA_DB, carpeta_copias=CARPETA_COPIAS, ahora=None):
    """Copia `ruta_db` a `carpeta_copias` con la fecha y hora en el nombre.

    Devuelve la ruta de la copia creada, o None si todavía no hay base
    (un servidor recién instalado, antes del primer arranque).
    """
    if not ruta_db.exists():
        return None

    ahora = ahora or datetime.datetime.now()
    carpeta_copias.mkdir(exist_ok=True)
    nombre = f"{PREFIJO}{ahora.strftime('%Y%m%d-%H%M%S')}.db"
    destino = carpeta_copias / nombre

    origen_con = sqlite3.connect(str(ruta_db))
    destino_con = sqlite3.connect(str(destino))
    try:
        origen_con.backup(destino_con)
    finally:
        destino_con.close()
        origen_con.close()

    return destino


def limpiar_copias_viejas(carpeta_copias=CARPETA_COPIAS, dias=DIAS_DE_RETENCION, ahora=None):
    """Borra las copias de más de `dias` días. Devuelve cuántas borró.

    Se guía por la fecha en el nombre del archivo y no por la fecha de
    modificación: una copia restaurada desde otro lado, o movida con
    herramientas que no preservan el `mtime`, se borraría antes de tiempo.
    """
    if not carpeta_copias.exists():
        return 0

    limite = (ahora or datetime.datetime.now()) - datetime.timedelta(days=dias)
    borradas = 0

    for archivo in carpeta_copias.glob(f"{PREFIJO}*.db"):
        marca = archivo.stem[len(PREFIJO):]
        try:
            fecha = datetime.datetime.strptime(marca, "%Y%m%d-%H%M%S")
        except ValueError:
            continue  # Un archivo que no sigue el formato no se toca.

        if fecha < limite:
            archivo.unlink()
            borradas += 1

    return borradas


def main():
    copia = hacer_copia()
    if copia is None:
        print("Todavía no hay base para respaldar (inventario.db no existe).")
        return

    print(f"Copia guardada en {copia}")
    borradas = limpiar_copias_viejas()
    if borradas:
        print(f"Se borraron {borradas} copias de más de {DIAS_DE_RETENCION} días.")


if __name__ == "__main__":
    main()
