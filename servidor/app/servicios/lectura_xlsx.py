"""Lectura de planillas Excel (.xlsx) sin depender de ninguna librería.

Un .xlsx es un zip de XML. Solo hace falta la primera hoja, como texto: el
resto (formatos, fórmulas, colores) no le sirve a la importación. Se lee con
la biblioteca estándar para no sumar una dependencia que instalar en cada
servidor.
"""

import io
import re
import zipfile
from decimal import Decimal
from xml.etree import ElementTree

from app.servicios import lectura_csv

NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
NS_REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
NS_PAQUETE = "{http://schemas.openxmlformats.org/package/2006/relationships}"

# Un xlsx comprimido puede esconder gigas de XML (zip bomb). Una planilla de
# stock real, aun con cientos de miles de filas, queda muy por debajo.
MAXIMO_DESCOMPRIMIDO = 300 * 1024 * 1024

MENSAJE_INVALIDO = "El archivo no es una planilla de Excel (.xlsx) válida"


def es_xlsx(contenido: bytes) -> bool:
    return contenido[:4] == b"PK\x03\x04"


def _leer(zip_, nombre):
    info = zip_.getinfo(nombre)
    if info.file_size > MAXIMO_DESCOMPRIMIDO:
        raise ValueError("La planilla es demasiado grande")
    return zip_.read(nombre)


def _columna(referencia: str) -> int:
    letras = re.match(r"[A-Z]+", referencia).group()
    numero = 0
    for letra in letras:
        numero = numero * 26 + ord(letra) - 64
    return numero - 1


def _texto_de(elemento) -> str:
    return "".join(t.text or "" for t in elemento.iter(f"{NS}t"))


def _numero(texto: str) -> str:
    valor = float(texto)
    if valor == int(valor) and abs(valor) < 1e15:
        return str(int(valor))
    # `repr` puede dar notación científica (1e-05), que la importación no lee.
    return format(Decimal(repr(valor)), "f")


def _ruta_primera_hoja(zip_) -> str:
    libro = ElementTree.fromstring(_leer(zip_, "xl/workbook.xml"))
    hoja = libro.find(f"{NS}sheets/{NS}sheet")
    relaciones = ElementTree.fromstring(_leer(zip_, "xl/_rels/workbook.xml.rels"))
    destino = next(
        r.get("Target") for r in relaciones.iter(f"{NS_PAQUETE}Relationship")
        if r.get("Id") == hoja.get(f"{NS_REL}id")
    )
    return destino.lstrip("/") if destino.startswith("/") else f"xl/{destino}"


def leer(contenido: bytes) -> tuple[list[str], list[list[str]]]:
    """Devuelve (encabezados, filas) de la primera hoja, igual que el CSV."""
    try:
        zip_ = zipfile.ZipFile(io.BytesIO(contenido))
        compartidas = []
        if "xl/sharedStrings.xml" in zip_.namelist():
            raiz = ElementTree.fromstring(_leer(zip_, "xl/sharedStrings.xml"))
            compartidas = [_texto_de(si) for si in raiz.iter(f"{NS}si")]
        hoja = ElementTree.fromstring(_leer(zip_, _ruta_primera_hoja(zip_)))
    except (zipfile.BadZipFile, KeyError, StopIteration, AttributeError,
            ElementTree.ParseError):
        raise ValueError(MENSAJE_INVALIDO) from None

    todas = []
    for fila_xml in hoja.iter(f"{NS}row"):
        fila = []
        for celda in fila_xml.iter(f"{NS}c"):
            posicion = _columna(celda.get("r") or "A1")
            fila += [""] * (posicion - len(fila))
            tipo = celda.get("t")
            valor = celda.find(f"{NS}v")
            if tipo == "inlineStr":
                texto = _texto_de(celda)
            elif valor is None or valor.text is None:
                texto = ""
            elif tipo == "s":
                texto = compartidas[int(valor.text)]
            elif tipo in ("str", "e", "b"):
                texto = valor.text
            else:
                texto = _numero(valor.text)
            fila.append(texto.strip())
        if any(fila):
            todas.append(fila)

    return lectura_csv.armar_tabla(todas)
