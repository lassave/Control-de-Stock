import pytest

from app.servicios import lectura_archivo, lectura_xlsx
from tests.ayudas_xlsx import armar_xlsx


def test_lee_encabezados_y_filas_como_texto():
    contenido = armar_xlsx([("Hoja1", [
        ["Part No", "Descripción", "Cantidad"],
        ["G-042481", "Tornillo", 16],
    ])])

    encabezados, filas = lectura_xlsx.leer(contenido)

    assert encabezados == ["Part No", "Descripción", "Cantidad"]
    assert filas == [["G-042481", "Tornillo", "16"]]


def test_un_entero_guardado_como_decimal_no_lleva_punto_cero():
    # Excel guarda todos los números como decimales: 16 llega como 16.0.
    contenido = armar_xlsx([("Hoja1", [["a", "b"], ["x", 16.0]])])

    _, filas = lectura_xlsx.leer(contenido)

    assert filas == [["x", "16"]]


def test_conserva_los_decimales_sin_ruido():
    contenido = armar_xlsx([("Hoja1", [["a", "b", "c"], ["x", 28.4, 156105.1]])])

    _, filas = lectura_xlsx.leer(contenido)

    assert filas == [["x", "28.4", "156105.1"]]


def test_las_celdas_vacias_quedan_en_su_columna():
    contenido = armar_xlsx([("Hoja1", [["a", "b", "c"], ["1", None, "3"]])])

    _, filas = lectura_xlsx.leer(contenido)

    assert filas == [["1", "", "3"]]


def test_lee_la_primera_hoja():
    contenido = armar_xlsx([
        ("Stock", [["sku"], ["A"]]),
        ("Otra", [["x"], ["Z"]]),
    ])

    encabezados, filas = lectura_xlsx.leer(contenido)

    assert encabezados == ["sku"]
    assert filas == [["A"]]


def test_un_archivo_que_no_es_xlsx_se_rechaza_con_un_mensaje_claro():
    with pytest.raises(ValueError, match="Excel"):
        lectura_xlsx.leer(b"PK\x03\x04esto no es un zip valido")


def test_la_hoja_vacia_se_rechaza():
    contenido = armar_xlsx([("Hoja1", [])])

    with pytest.raises(ValueError, match="vacío"):
        lectura_xlsx.leer(contenido)


def test_una_columna_repetida_se_rechaza_como_en_csv():
    contenido = armar_xlsx([("Hoja1", [["sku", "SKU"], ["1", "2"]])])

    with pytest.raises(ValueError, match="duplicada"):
        lectura_xlsx.leer(contenido)


def test_el_lector_general_distingue_xlsx_de_csv():
    xlsx = armar_xlsx([("Hoja1", [["sku", "d"], ["1", "Tuerca"]])])
    csv = "sku,d\n1,Tuerca\n".encode("utf-8")

    assert lectura_archivo.leer(xlsx) == (["sku", "d"], [["1", "Tuerca"]])
    assert lectura_archivo.leer(csv) == (["sku", "d"], [["1", "Tuerca"]])


def test_un_decimal_muy_chico_no_sale_en_notacion_cientifica():
    contenido = armar_xlsx([("Hoja1", [["a", "b"], ["x", 0.00001]])])

    _, filas = lectura_xlsx.leer(contenido)

    assert filas == [["x", "0.00001"]]
