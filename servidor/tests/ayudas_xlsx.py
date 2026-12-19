"""Arma un .xlsx mínimo a mano, para probar la lectura sin depender de Excel."""

import io
import zipfile
from xml.sax.saxutils import escape

TIPOS = '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/></Types>'
RELS = '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'
NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'


def _letra(indice):
    texto = ""
    indice += 1
    while indice:
        indice, resto = divmod(indice - 1, 26)
        texto = chr(65 + resto) + texto
    return texto


def armar_xlsx(hojas):
    """`hojas` es una lista de (nombre, filas); una celda numérica va como int o
    float, una de texto como str y una vacía como None."""
    compartidas = []

    def indice_de(texto):
        if texto not in compartidas:
            compartidas.append(texto)
        return compartidas.index(texto)

    archivos = {}
    for numero, (_, filas) in enumerate(hojas, start=1):
        xml_filas = []
        for n, fila in enumerate(filas, start=1):
            celdas = []
            for columna, valor in enumerate(fila):
                ref = f"{_letra(columna)}{n}"
                if valor is None:
                    continue
                if isinstance(valor, str):
                    celdas.append(f'<c r="{ref}" t="s"><v>{indice_de(valor)}</v></c>')
                else:
                    celdas.append(f'<c r="{ref}"><v>{valor!r}</v></c>')
            xml_filas.append(f'<row r="{n}">{"".join(celdas)}</row>')
        archivos[f"xl/worksheets/sheet{numero}.xml"] = (
            f'<?xml version="1.0" encoding="UTF-8"?><worksheet {NS}><sheetData>{"".join(xml_filas)}</sheetData></worksheet>'
        )

    hojas_xml = "".join(
        f'<sheet name="{escape(nombre)}" sheetId="{n}" r:id="rId{n}"/>'
        for n, (nombre, _) in enumerate(hojas, start=1)
    )
    archivos["xl/workbook.xml"] = f'<?xml version="1.0" encoding="UTF-8"?><workbook {NS}><sheets>{hojas_xml}</sheets></workbook>'
    relaciones = "".join(
        f'<Relationship Id="rId{n}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet{n}.xml"/>'
        for n in range(1, len(hojas) + 1)
    )
    archivos["xl/_rels/workbook.xml.rels"] = f'<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">{relaciones}</Relationships>'
    textos = "".join(f'<si><t xml:space="preserve">{escape(t)}</t></si>' for t in compartidas)
    archivos["xl/sharedStrings.xml"] = f'<?xml version="1.0" encoding="UTF-8"?><sst {NS}>{textos}</sst>'
    archivos["[Content_Types].xml"] = TIPOS
    archivos["_rels/.rels"] = RELS

    salida = io.BytesIO()
    with zipfile.ZipFile(salida, "w", zipfile.ZIP_DEFLATED) as zip_:
        for nombre, contenido in archivos.items():
            zip_.writestr(nombre, contenido)
    return salida.getvalue()
