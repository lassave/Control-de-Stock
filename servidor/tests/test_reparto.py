"""La pestaña que contesta quién tiene qué y cómo viene.

Se prueba sin levantar el servidor: la lógica vive en el servicio.
"""

import pytest

from app.repos import asignaciones, conteos, operarios, proyectos
from app.servicios import importacion, reparto, tablero


@pytest.fixture
def escenario(con):
    proyecto_id = proyectos.crear(con, "Cliente X")
    contenido = (
        "sku,detalle,grupo,ubic,stock\n"
        "A,Tornillo,Ferreteria,Deposito A,100\n"
        "B,Tuerca,Ferreteria,Deposito B,50\n"
        "C,Arandela,Bazar,,10\n"
    ).encode("utf-8")
    importacion.importar(con, proyecto_id, contenido, {
        "sku": "sku", "descripcion": "detalle", "grupo": "grupo", "ubicacion": "ubic",
        "stock_sistema": "stock",
    })
    pasada = proyectos.pasada_abierta(con, proyecto_id)
    return {
        "proyecto_id": proyecto_id,
        "pasada_id": pasada["id"],
        "juan": operarios.crear(con, "Juan"),
        "maria": operarios.crear(con, "Maria"),
    }


def fila_de(filas, sku):
    return next(f for f in filas if f["sku"] == sku)


def contar(con, escenario, operario, sku, cantidad, uuid, anula=None):
    return conteos.registrar(con, escenario["proyecto_id"], operario["id"], {
        "uuid": uuid,
        "codigo": sku,
        "cantidad": cantidad,
        "timestamp_dispositivo": "2026-08-16T10:00:00Z",
        "anula_uuid": anula,
    })


def test_muestra_a_quien_le_toca_cada_ubicacion(con, escenario):
    asignaciones.reemplazar(
        con, escenario["pasada_id"], escenario["juan"]["id"], ["Deposito A"]
    )

    filas = reparto.filas(con, escenario["proyecto_id"])

    assert fila_de(filas, "A")["asignado_a"] == ["Juan"]


def test_una_ubicacion_repartida_entre_dos_los_muestra_a_los_dos(con, escenario):
    """El panel permite asignarle la misma ubicación a más de una persona."""
    for quien in ("maria", "juan"):
        asignaciones.reemplazar(
            con, escenario["pasada_id"], escenario[quien]["id"], ["Deposito A"]
        )

    assert fila_de(reparto.filas(con, escenario["proyecto_id"]), "A")["asignado_a"] == [
        "Juan", "Maria",
    ]


def test_una_ubicacion_que_nadie_tiene_sale_sin_dueno(con, escenario):
    """Es la fila que más sirve: avisa del pasillo que nadie va a contar."""
    filas = reparto.filas(con, escenario["proyecto_id"])

    assert fila_de(filas, "A")["asignado_a"] == []


def test_un_articulo_sin_ubicacion_no_le_toca_a_nadie(con, escenario):
    asignaciones.reemplazar(
        con, escenario["pasada_id"], escenario["juan"]["id"], ["Deposito A"]
    )

    assert fila_de(reparto.filas(con, escenario["proyecto_id"]), "C")["asignado_a"] == []


def test_muestra_quien_conto(con, escenario):
    contar(con, escenario, escenario["juan"], "A", 40000, "u1")

    assert fila_de(reparto.filas(con, escenario["proyecto_id"]), "A")["contado_por"] == [
        "Juan",
    ]


def test_el_que_conto_tres_veces_aparece_una_sola(con, escenario):
    for numero in range(3):
        contar(con, escenario, escenario["juan"], "A", 10000, f"u{numero}")

    assert fila_de(reparto.filas(con, escenario["proyecto_id"]), "A")["contado_por"] == [
        "Juan",
    ]


def test_dos_que_contaron_el_mismo_articulo_salen_los_dos(con, escenario):
    contar(con, escenario, escenario["maria"], "A", 10000, "u1")
    contar(con, escenario, escenario["juan"], "A", 20000, "u2")

    assert fila_de(reparto.filas(con, escenario["proyecto_id"]), "A")["contado_por"] == [
        "Juan", "Maria",
    ]


def test_un_conteo_anulado_no_cuenta_ni_suma(con, escenario):
    contar(con, escenario, escenario["juan"], "A", 40000, "u1")
    contar(con, escenario, escenario["juan"], "A", 0, "u2", anula="u1")

    fila = fila_de(reparto.filas(con, escenario["proyecto_id"]), "A")

    assert fila["contado_por"] == []
    assert fila["contado"] is None


def test_el_total_y_el_estado_son_los_mismos_que_los_del_tablero(con, escenario):
    """Si derivan, las dos pestañas dicen cosas distintas del mismo SKU."""
    contar(con, escenario, escenario["juan"], "A", 40000, "u1")
    contar(con, escenario, escenario["maria"], "A", 15000, "u2")

    del_reparto = fila_de(reparto.filas(con, escenario["proyecto_id"]), "A")
    del_tablero = fila_de(tablero.filas(con, escenario["proyecto_id"]), "A")

    assert del_reparto["contado"] == del_tablero["ultimo_conteo"] == 55000
    assert del_reparto["estado"] == del_tablero["estado"]


def test_no_expone_el_stock_ni_el_costo(con, escenario):
    """Esta pestaña se exporta, y el CSV de «quién hizo qué» circula."""
    fila = fila_de(reparto.filas(con, escenario["proyecto_id"]), "A")

    assert "stock_sistema" not in fila
    assert "costo_unitario" not in fila


def test_arrastra_los_filtros_del_tablero(con, escenario):
    filas = reparto.filas(con, escenario["proyecto_id"], {"ubicacion": "Deposito B"})

    assert [f["sku"] for f in filas] == ["B"]


def test_las_asignaciones_salen_de_la_ultima_pasada_aunque_este_cerrada(con, escenario):
    """Quién hizo qué se mira sobre todo cuando el inventario ya cerró."""
    asignaciones.reemplazar(
        con, escenario["pasada_id"], escenario["juan"]["id"], ["Deposito A"]
    )
    proyectos.cerrar(con, escenario["proyecto_id"])

    assert fila_de(reparto.filas(con, escenario["proyecto_id"]), "A")["asignado_a"] == [
        "Juan",
    ]


# --- El resumen por operario --------------------------------------------------

def operario_de(resultado, nombre):
    return next(o for o in resultado if o["operario"] == nombre)


def test_avance_por_operario_cuenta_lo_propio(con, escenario):
    asignaciones.reemplazar(
        con, escenario["pasada_id"], escenario["juan"]["id"], ["Deposito A", "Deposito B"]
    )
    contar(con, escenario, escenario["juan"], "A", 40000, "u1")

    juan = operario_de(reparto.avance_por_operario(con, escenario["proyecto_id"]), "Juan")

    assert juan["total"] == 2
    assert juan["contados"] == 1
    assert juan["sin_contar"] == 1
    assert juan["avance_pct"] == 50.0
    assert juan["ubicaciones"] == ["Deposito A", "Deposito B"]


def test_avance_por_operario_cuenta_lo_que_conto_cualquiera(con, escenario):
    """«Contado» es que el artículo esté contado, lo haya contado quien sea
    —la misma pregunta que se hace el celular con «Lo mío»—, no que lo haya
    contado específicamente este operario.

    Antes decía lo contrario a propósito: esta tarjeta llegó a mostrar
    «le falta» a dos operarios que ya habían terminado su sector entre los
    dos, porque cada uno solo se llevaba el crédito de lo que había tocado
    con su propia mano.
    """
    asignaciones.reemplazar(
        con, escenario["pasada_id"], escenario["juan"]["id"], ["Deposito A"]
    )
    contar(con, escenario, escenario["maria"], "A", 40000, "u1")

    juan = operario_de(reparto.avance_por_operario(con, escenario["proyecto_id"]), "Juan")

    assert juan["contados"] == 1
    assert juan["avance_pct"] == 100.0


def test_dos_operarios_que_comparten_sector_lo_ven_completo_los_dos(con, escenario):
    """El caso real que lo hizo notar: Sofía y Javier se reparten el mismo
    sector para un barrido más rápido. Entre los dos lo terminan, pero sin
    este cambio ninguna de las dos tarjetas lo dice nunca —cada una muestra
    «le falta» lo que en realidad contó el compañero—.
    """
    asignaciones.reemplazar(
        con, escenario["pasada_id"], escenario["juan"]["id"], ["Deposito B"]
    )
    asignaciones.reemplazar(
        con, escenario["pasada_id"], escenario["maria"]["id"], ["Deposito B"]
    )
    contar(con, escenario, escenario["juan"], "B", 50000, "u1")

    resultado = reparto.avance_por_operario(con, escenario["proyecto_id"])
    juan = operario_de(resultado, "Juan")
    maria = operario_de(resultado, "Maria")

    assert juan["sin_contar"] == 0
    assert maria["sin_contar"] == 0
    assert juan["avance_pct"] == 100.0
    assert maria["avance_pct"] == 100.0


def test_avance_por_operario_omite_a_quien_no_tiene_nada_asignado(con, escenario):
    resultado = reparto.avance_por_operario(con, escenario["proyecto_id"])

    assert [o["operario"] for o in resultado] == []


def test_avance_por_operario_trae_el_detalle_ordenado(con, escenario):
    asignaciones.reemplazar(
        con, escenario["pasada_id"], escenario["juan"]["id"], ["Deposito A"]
    )

    juan = operario_de(reparto.avance_por_operario(con, escenario["proyecto_id"]), "Juan")

    assert [d["sku"] for d in juan["detalle"]] == ["A"]
    assert juan["detalle"][0]["contado"] is False


def test_avance_por_operario_respeta_los_filtros(con, escenario):
    asignaciones.reemplazar(
        con, escenario["pasada_id"], escenario["juan"]["id"], ["Deposito A", "Deposito B"]
    )

    juan = operario_de(
        reparto.avance_por_operario(con, escenario["proyecto_id"], {"ubicacion": "Deposito A"}),
        "Juan",
    )

    assert juan["total"] == 1
    assert [d["sku"] for d in juan["detalle"]] == ["A"]


# --- El resumen por grupo -----------------------------------------------------

def grupo_de(resultado, grupo):
    return next(g for g in resultado if g["grupo"] == grupo)


def test_avance_por_grupo_cuenta_lo_contado_por_cualquiera(con, escenario):
    """«Ferreteria» tiene a A (Deposito A) y B (Deposito B): da lo mismo
    quién cuente cada uno, el grupo avanza igual —no hay operario dueño de
    un grupo, por eso no hace falta mirar quién lo contó, solo si está
    contado—."""
    contar(con, escenario, escenario["juan"], "A", 40000, "u1")

    resultado = reparto.avance_por_grupo(con, escenario["proyecto_id"])
    ferreteria = grupo_de(resultado, "Ferreteria")

    assert ferreteria["total"] == 2
    assert ferreteria["contados"] == 1
    assert ferreteria["sin_contar"] == 1
    assert ferreteria["avance_pct"] == 50.0


def test_un_grupo_terminado_entre_dos_operarios_da_cien_por_ciento(con, escenario):
    """El caso real: dos operarios se reparten un grupo para ir más rápido."""
    contar(con, escenario, escenario["juan"], "A", 40000, "u1")
    contar(con, escenario, escenario["maria"], "B", 20000, "u2")

    resultado = reparto.avance_por_grupo(con, escenario["proyecto_id"])
    ferreteria = grupo_de(resultado, "Ferreteria")

    assert ferreteria["sin_contar"] == 0
    assert ferreteria["avance_pct"] == 100.0


def test_avance_por_grupo_ignora_los_articulos_sin_grupo(con):
    """Sin grupo no hay nada que agrupar: ese artículo no aparece en ningún
    resumen, en vez de juntarse bajo un grupo «vacío» que confundiría más
    de lo que ayuda."""
    proyecto_id = proyectos.crear(con, "Sin grupos")
    contenido = "sku,detalle,ubic\nA,Tornillo,Deposito A\n".encode("utf-8")
    importacion.importar(con, proyecto_id, contenido, {
        "sku": "sku", "descripcion": "detalle", "ubicacion": "ubic",
    })

    resultado = reparto.avance_por_grupo(con, proyecto_id)

    assert resultado == []


def test_avance_por_grupo_respeta_los_filtros(con, escenario):
    resultado = reparto.avance_por_grupo(
        con, escenario["proyecto_id"], {"ubicacion": "Deposito A"}
    )

    assert [g["grupo"] for g in resultado] == ["Ferreteria"]
    assert grupo_de(resultado, "Ferreteria")["total"] == 1


def test_avance_por_grupo_viene_ordenado_alfabeticamente(con, escenario):
    resultado = reparto.avance_por_grupo(con, escenario["proyecto_id"])

    assert [g["grupo"] for g in resultado] == ["Bazar", "Ferreteria"]


# --- El avance de un recuento puntual ------------------------------------------

def test_avance_de_pasada_cuenta_lo_marcado_para_ese_recuento(con, escenario):
    articulo_a = fila_de(tablero.filas(con, escenario["proyecto_id"]), "A")["id"]
    recuento = proyectos.abrir_pasada(con, escenario["proyecto_id"], [articulo_a])
    asignaciones.reemplazar(
        con, recuento["id"], escenario["juan"]["id"], ["Deposito A"]
    )

    resultado = reparto.avance_de_pasada(con, escenario["proyecto_id"], recuento["id"])

    juan = operario_de(resultado, "Juan")
    assert juan["total"] == 1
    assert juan["contados"] == 0
    assert juan["sin_contar"] == 1
    assert juan["avance_pct"] == 0.0
    assert juan["ubicaciones"] == ["Deposito A"]


def test_avance_de_pasada_refleja_lo_contado_en_ese_recuento(con, escenario):
    articulo_a = fila_de(tablero.filas(con, escenario["proyecto_id"]), "A")["id"]
    recuento = proyectos.abrir_pasada(con, escenario["proyecto_id"], [articulo_a])
    asignaciones.reemplazar(
        con, recuento["id"], escenario["juan"]["id"], ["Deposito A"]
    )
    contar(con, escenario, escenario["juan"], "A", 45000, "u1")

    juan = operario_de(
        reparto.avance_de_pasada(con, escenario["proyecto_id"], recuento["id"]), "Juan"
    )

    assert juan["contados"] == 1
    assert juan["avance_pct"] == 100.0


def test_avance_de_pasada_no_mezcla_lo_contado_en_otra_pasada(con, escenario):
    """Contar en el Conteo 1 no hace avanzar el recuento: son etapas distintas."""
    articulo_a = fila_de(tablero.filas(con, escenario["proyecto_id"]), "A")["id"]
    asignaciones.reemplazar(
        con, escenario["pasada_id"], escenario["juan"]["id"], ["Deposito A"]
    )
    contar(con, escenario, escenario["juan"], "A", 45000, "u1")

    recuento = proyectos.abrir_pasada(con, escenario["proyecto_id"], [articulo_a])
    asignaciones.reemplazar(
        con, recuento["id"], escenario["maria"]["id"], ["Deposito A"]
    )

    maria = operario_de(
        reparto.avance_de_pasada(con, escenario["proyecto_id"], recuento["id"]), "Maria"
    )

    assert maria["contados"] == 0


def test_avance_de_pasada_omite_a_quien_no_esta_asignado_ahi(con, escenario):
    articulo_a = fila_de(tablero.filas(con, escenario["proyecto_id"]), "A")["id"]
    recuento = proyectos.abrir_pasada(con, escenario["proyecto_id"], [articulo_a])

    resultado = reparto.avance_de_pasada(con, escenario["proyecto_id"], recuento["id"])

    assert resultado == []


def test_avance_de_pasada_con_pasada_inexistente_da_error(con, escenario):
    with pytest.raises(ValueError):
        reparto.avance_de_pasada(con, escenario["proyecto_id"], 999)
