"""Lee el archivo que sube el usuario: Excel o CSV, según lo que sea."""

from app.servicios import lectura_csv, lectura_xlsx


def leer(contenido: bytes) -> tuple[list[str], list[list[str]]]:
    if lectura_xlsx.es_xlsx(contenido):
        return lectura_xlsx.leer(contenido)
    return lectura_csv.leer(contenido)
