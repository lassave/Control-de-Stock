import pytest

from app.repos import asignaciones, operarios, proyectos
from app.servicios import importacion


@pytest.fixture
def escenario(con):
    proyecto_id = proyectos.crear(con, "Cliente X")
    contenido = (
        "sku,detalle,ubic\n"
        "A,Tornillo,Deposito A\n"
        "B,Tuerca,Deposito B\n"
    ).encode("utf-8")
    importacion.importar(con, proyecto_id, contenido, {
        "sku": "sku", "descripcion": "detalle", "ubicacion": "ubic",
    })
    juan = operarios.crear(con, "Juan")
    pasada = proyectos.pasada_abierta(con, proyecto_id)
    return {"proyecto_id": proyecto_id, "juan": juan, "pasada_id": pasada["id"]}


def test_reemplazar_guarda_las_ubicaciones(con, escenario):
    asignaciones.reemplazar(
        con, escenario["pasada_id"], escenario["juan"]["id"],
        ["Deposito A", "Deposito B"],
    )

    assert asignaciones.de_operario(
        con, escenario["pasada_id"], escenario["juan"]["id"]
    ) == ["Deposito A", "Deposito B"]


def test_reemplazar_borra_lo_anterior(con, escenario):
    asignaciones.reemplazar(
        con, escenario["pasada_id"], escenario["juan"]["id"], ["Deposito A"]
    )
    asignaciones.reemplazar(
        con, escenario["pasada_id"], escenario["juan"]["id"], ["Deposito B"]
    )

    assert asignaciones.de_operario(
        con, escenario["pasada_id"], escenario["juan"]["id"]
    ) == ["Deposito B"]


def test_sin_asignar_devuelve_vacio(con, escenario):
    assert asignaciones.de_operario(
        con, escenario["pasada_id"], escenario["juan"]["id"]
    ) == []


def test_reemplazar_por_vacio_deja_sin_asignacion(con, escenario):
    asignaciones.reemplazar(
        con, escenario["pasada_id"], escenario["juan"]["id"], ["Deposito A"]
    )
    asignaciones.reemplazar(con, escenario["pasada_id"], escenario["juan"]["id"], [])

    assert asignaciones.de_operario(
        con, escenario["pasada_id"], escenario["juan"]["id"]
    ) == []


def test_una_pasada_nueva_arranca_sin_asignaciones(con, escenario):
    """Un reconteo es justamente para que otra persona revise un sector."""
    asignaciones.reemplazar(
        con, escenario["pasada_id"], escenario["juan"]["id"], ["Deposito A"]
    )

    cursor = con.execute(
        "INSERT INTO pasada (proyecto_id, numero, fecha_apertura) VALUES (?, 2, ?)",
        (escenario["proyecto_id"], "2026-08-16T10:00:00Z"),
    )
    pasada_2_id = cursor.lastrowid

    assert asignaciones.de_operario(con, pasada_2_id, escenario["juan"]["id"]) == []


def test_ubicaciones_distintas_del_maestro(con, escenario):
    assert asignaciones.ubicaciones_distintas(con, escenario["proyecto_id"]) == [
        "Deposito A", "Deposito B",
    ]


def test_ubicaciones_distintas_ignora_articulos_sin_ubicacion(con):
    proyecto_id = proyectos.crear(con, "Cliente Y")
    contenido = "sku,detalle\nA,Tornillo\n".encode("utf-8")
    importacion.importar(con, proyecto_id, contenido, {
        "sku": "sku", "descripcion": "detalle",
    })

    assert asignaciones.ubicaciones_distintas(con, proyecto_id) == []


def test_operarios_con_ubicaciones_sin_proyecto_abierta(con):
    """Sin proyecto abierto no hay pasada a la cual asignar nada."""
    operarios.crear(con, "Juan")

    lista = asignaciones.operarios_con_ubicaciones(con)

    assert lista[0]["ubicaciones_asignadas"] == []
    assert lista[0]["ultima_actividad"] is None


def test_operarios_con_ubicaciones_de_la_pasada_abierta(con, escenario):
    asignaciones.reemplazar(
        con, escenario["pasada_id"], escenario["juan"]["id"], ["Deposito A"]
    )

    lista = asignaciones.operarios_con_ubicaciones(con)
    juan = next(o for o in lista if o["id"] == escenario["juan"]["id"])

    assert juan["ubicaciones_asignadas"] == ["Deposito A"]


def test_operarios_con_ubicaciones_sin_contar_nada_no_tiene_actividad(con, escenario):
    """El operario existe y tiene proyecto, pero todavía no mandó ningún conteo."""
    lista = asignaciones.operarios_con_ubicaciones(con)
    juan = next(o for o in lista if o["id"] == escenario["juan"]["id"])

    assert juan["ultima_actividad"] is None


def test_operarios_con_ubicaciones_trae_la_ultima_actividad(con, escenario, monkeypatch):
    """Para el punto de actividad del Tablero de Operarios: cuándo mandó su
    último conteo, sin mantener ninguna conexión abierta —los celulares
    trabajan offline y sincronizan cuando pueden—."""
    from app import reloj

    monkeypatch.setattr(reloj, "ahora", lambda: "2026-12-20T10:00:00Z")
    _contar(con, escenario, escenario["juan"], "A", "u-1")
    monkeypatch.setattr(reloj, "ahora", lambda: "2026-12-20T10:05:00Z")
    _contar(con, escenario, escenario["juan"], "B", "u-2")

    lista = asignaciones.operarios_con_ubicaciones(con)
    juan = next(o for o in lista if o["id"] == escenario["juan"]["id"])

    assert juan["ultima_actividad"] == "2026-12-20T10:05:00Z"


def test_operarios_con_ubicaciones_sin_pasada_abierta_no_rompe(con, escenario):
    """Un proyecto abierto cuyo conteo se cerró: hoy esto sale como 500.

    Es inalcanzable desde el panel —crear y cerrar mueven proyecto y pasada
    juntas—, pero el reconteo lo va a abrir, y el radio de la falla es un
    endpoint global. Sin asignaciones que mostrar, lista vacía.
    """
    con.execute(
        "UPDATE pasada SET estado = 'cerrada' WHERE proyecto_id = ?",
        (escenario["proyecto_id"],),
    )

    lista = asignaciones.operarios_con_ubicaciones(con)

    assert lista[0]["ubicaciones_asignadas"] == []


def test_asignados_por_articulo(con, escenario):
    """Es la funcion compartida que usan tanto el tablero como el reparto."""
    asignaciones.reemplazar(
        con, escenario["pasada_id"], escenario["juan"]["id"], ["Deposito A"]
    )

    articulo_a = con.execute(
        "SELECT id FROM articulo WHERE proyecto_id = ? AND sku = 'A'",
        (escenario["proyecto_id"],),
    ).fetchone()["id"]

    resultado = asignaciones.asignados_por_articulo(con, escenario["proyecto_id"])

    assert resultado == {articulo_a: ["Juan"]}


def test_asignados_por_articulo_sin_pasada_devuelve_vacio(con):
    con.execute(
        "INSERT INTO proyecto (nombre, fecha_creacion) VALUES ('Suelta', ?)",
        ("2026-08-17T10:00:00Z",),
    )
    proyecto_id = con.execute("SELECT id FROM proyecto WHERE nombre = 'Suelta'").fetchone()["id"]

    assert asignaciones.asignados_por_articulo(con, proyecto_id) == {}


# --- de_operario_en_proyecto trae la pasada activa, no siempre la general ----

def test_de_operario_en_proyecto_devuelve_la_pasada_general_sin_recuento(con, escenario):
    asignaciones.reemplazar(
        con, escenario["pasada_id"], escenario["juan"]["id"], ["Deposito A"]
    )

    resultado = asignaciones.de_operario_en_proyecto(
        con, escenario["proyecto_id"], escenario["juan"]["id"]
    )

    assert resultado["pasada_id"] == escenario["pasada_id"]
    assert resultado["pasada_numero"] == 1
    assert resultado["pasada_etiqueta"] == "Conteo 1"
    assert resultado["es_parcial"] is False
    assert resultado["articulos_permitidos"] == []
    assert resultado["ubicaciones"] == ["Deposito A"]


def test_de_operario_en_proyecto_devuelve_el_recuento_cuando_esta_asignado(con, escenario):
    from app.repos import pasada_item

    articulo_a = con.execute(
        "SELECT id FROM articulo WHERE proyecto_id = ? AND sku = 'A'",
        (escenario["proyecto_id"],),
    ).fetchone()["id"]
    cursor = con.execute(
        "INSERT INTO pasada (proyecto_id, numero, fecha_apertura) VALUES (?, 2, ?)",
        (escenario["proyecto_id"], "2026-08-17T10:00:00Z"),
    )
    pasada_2 = cursor.lastrowid
    pasada_item.agregar(con, pasada_2, [articulo_a])
    asignaciones.reemplazar(con, pasada_2, escenario["juan"]["id"], ["Deposito A"])

    resultado = asignaciones.de_operario_en_proyecto(
        con, escenario["proyecto_id"], escenario["juan"]["id"]
    )

    assert resultado["pasada_id"] == pasada_2
    assert resultado["pasada_numero"] == 2
    assert resultado["pasada_etiqueta"] == "Conteo 2"
    assert resultado["es_parcial"] is True
    assert resultado["articulos_permitidos"] == [articulo_a]


# --- asignados_por_articulo y operarios_con_ubicaciones con recuentos ------

def test_asignados_por_articulo_con_recuento_muestra_los_dos(con, escenario):
    """Un articulo dentro del recuento suma el responsable general -toda la
    ubicacion- y el del recuento -ese SKU puntual-."""
    from app.repos import pasada_item

    maria = operarios.crear(con, "Maria")
    asignaciones.reemplazar(con, escenario["pasada_id"], maria["id"], ["Deposito A"])

    articulo_a = con.execute(
        "SELECT id FROM articulo WHERE proyecto_id = ? AND sku = 'A'",
        (escenario["proyecto_id"],),
    ).fetchone()["id"]
    cursor = con.execute(
        "INSERT INTO pasada (proyecto_id, numero, fecha_apertura) VALUES (?, 2, ?)",
        (escenario["proyecto_id"], "2026-08-17T10:00:00Z"),
    )
    pasada_2 = cursor.lastrowid
    pasada_item.agregar(con, pasada_2, [articulo_a])
    asignaciones.reemplazar(con, pasada_2, escenario["juan"]["id"], ["Deposito A"])

    resultado = asignaciones.asignados_por_articulo(con, escenario["proyecto_id"])

    assert resultado[articulo_a] == ["Juan", "Maria"]


def test_asignados_por_articulo_fuera_del_recuento_solo_el_general(con, escenario):
    """El SKU C (Deposito A, fuera del recuento) no recibe al asignado del
    recuento -que solo marco al SKU A-, solo al general."""
    from app.repos import pasada_item

    con.execute(
        "INSERT INTO articulo (proyecto_id, id_orden, sku, descripcion, unidad, "
        "ubicacion, creado_en) VALUES (?, 3, 'C', 'Tuerca', 'UN', 'Deposito A', ?)",
        (escenario["proyecto_id"], "2026-08-17T10:00:00Z"),
    )
    articulo_c = con.execute(
        "SELECT id FROM articulo WHERE proyecto_id = ? AND sku = 'C'",
        (escenario["proyecto_id"],),
    ).fetchone()["id"]

    maria = operarios.crear(con, "Maria")
    asignaciones.reemplazar(con, escenario["pasada_id"], maria["id"], ["Deposito A"])

    articulo_a = con.execute(
        "SELECT id FROM articulo WHERE proyecto_id = ? AND sku = 'A'",
        (escenario["proyecto_id"],),
    ).fetchone()["id"]
    cursor = con.execute(
        "INSERT INTO pasada (proyecto_id, numero, fecha_apertura) VALUES (?, 2, ?)",
        (escenario["proyecto_id"], "2026-08-17T10:00:00Z"),
    )
    pasada_2 = cursor.lastrowid
    pasada_item.agregar(con, pasada_2, [articulo_a])
    asignaciones.reemplazar(con, pasada_2, escenario["juan"]["id"], ["Deposito A"])

    resultado = asignaciones.asignados_por_articulo(con, escenario["proyecto_id"])

    assert resultado.get(articulo_c, []) == ["Maria"]


def test_operarios_con_ubicaciones_usa_la_pasada_activa_de_cada_uno(con, escenario):
    from app.repos import pasada_item

    articulo_a = con.execute(
        "SELECT id FROM articulo WHERE proyecto_id = ? AND sku = 'A'",
        (escenario["proyecto_id"],),
    ).fetchone()["id"]
    cursor = con.execute(
        "INSERT INTO pasada (proyecto_id, numero, fecha_apertura) VALUES (?, 2, ?)",
        (escenario["proyecto_id"], "2026-08-17T10:00:00Z"),
    )
    pasada_2 = cursor.lastrowid
    pasada_item.agregar(con, pasada_2, [articulo_a])
    asignaciones.reemplazar(con, pasada_2, escenario["juan"]["id"], ["Deposito B"])

    lista = asignaciones.operarios_con_ubicaciones(con)
    juan = next(o for o in lista if o["id"] == escenario["juan"]["id"])

    assert juan["ubicaciones_asignadas"] == ["Deposito B"]


def test_operarios_con_ubicaciones_ajeno_al_recuento_muestra_lo_general(con, escenario):
    """Con un recuento abierto, un operario que no esta asignado ahi tiene
    que seguir viendo lo que le toca en la pasada general, no una lista
    vacia por mirar la pasada equivocada."""
    from app.repos import pasada_item

    articulo_a = con.execute(
        "SELECT id FROM articulo WHERE proyecto_id = ? AND sku = 'A'",
        (escenario["proyecto_id"],),
    ).fetchone()["id"]
    asignaciones.reemplazar(con, escenario["pasada_id"], escenario["juan"]["id"], ["Deposito A"])

    maria = operarios.crear(con, "Maria")
    cursor = con.execute(
        "INSERT INTO pasada (proyecto_id, numero, fecha_apertura) VALUES (?, 2, ?)",
        (escenario["proyecto_id"], "2026-08-17T10:00:00Z"),
    )
    pasada_2 = cursor.lastrowid
    pasada_item.agregar(con, pasada_2, [articulo_a])
    asignaciones.reemplazar(con, pasada_2, maria["id"], ["Deposito B"])
    # Juan no está en el recuento: sigue en la general con "Deposito A".

    lista = asignaciones.operarios_con_ubicaciones(con)
    juan = next(o for o in lista if o["id"] == escenario["juan"]["id"])

    assert juan["ubicaciones_asignadas"] == ["Deposito A"]


# --- «contados»: lo que ya contó cualquiera en la pasada del operario ---------

def _contar(con, escenario, operario, sku, uuid, anula=None, cantidad=5000):
    from app.repos import conteos

    conteos.registrar(con, escenario["proyecto_id"], operario["id"], {
        "uuid": uuid, "codigo": sku, "cantidad": 0 if anula else cantidad,
        "timestamp_dispositivo": "2026-12-20T10:00:00Z",
        **({"anula_uuid": anula} if anula else {}),
    })


def test_contados_trae_lo_que_conto_otro_operario_con_su_nombre(con, escenario):
    maria = operarios.crear(con, "Maria")
    _contar(con, escenario, maria, "A", "u-maria")

    resultado = asignaciones.de_operario_en_proyecto(
        con, escenario["proyecto_id"], escenario["juan"]["id"]
    )

    assert len(resultado["contados"]) == 1
    contado = resultado["contados"][0]
    assert contado["uuid"] == "u-maria"
    assert contado["operario_id"] == maria["id"]
    assert contado["operario"] == "Maria"
    assert "cantidad" not in contado  # el conteo es ciego: no se cuenta cuánto contó


def test_contados_lleva_la_cantidad_si_comparte_la_ubicacion_de_quien_pregunta(con, escenario):
    """Dos operarios que comparten sector pueden encontrar el mismo SKU en
    dos rincones distintos: para que el segundo pueda sumar lo que encontró
    en vez de adivinar, acá sí hace falta la cantidad. Sigue sin ser un
    listado de cuánto contó cualquiera: solo asoma donde la ubicación
    también es propia de quien pregunta.
    """
    maria = operarios.crear(con, "Maria")
    asignaciones.reemplazar(
        con, escenario["pasada_id"], escenario["juan"]["id"], ["Deposito A"]
    )
    _contar(con, escenario, maria, "A", "u-maria", cantidad=10000)

    resultado = asignaciones.de_operario_en_proyecto(
        con, escenario["proyecto_id"], escenario["juan"]["id"]
    )

    assert resultado["contados"][0]["cantidad"] == 10000


def test_contados_no_lleva_la_cantidad_fuera_del_sector_compartido(con, escenario):
    """Mismo caso, pero Juan tiene asignada otra ubicación: ahí sigue sin
    ver cuánto contó Maria, porque no comparten sector."""
    maria = operarios.crear(con, "Maria")
    asignaciones.reemplazar(
        con, escenario["pasada_id"], escenario["juan"]["id"], ["Deposito B"]
    )
    _contar(con, escenario, maria, "A", "u-maria", cantidad=10000)  # A es Deposito A

    resultado = asignaciones.de_operario_en_proyecto(
        con, escenario["proyecto_id"], escenario["juan"]["id"]
    )

    assert "cantidad" not in resultado["contados"][0]


def test_contados_no_incluye_lo_anulado_ni_la_anulacion(con, escenario):
    maria = operarios.crear(con, "Maria")
    _contar(con, escenario, maria, "A", "u-1")
    _contar(con, escenario, maria, "A", "u-2", anula="u-1")
    _contar(con, escenario, maria, "A", "u-3", cantidad=7000)

    resultado = asignaciones.de_operario_en_proyecto(
        con, escenario["proyecto_id"], escenario["juan"]["id"]
    )

    assert [c["uuid"] for c in resultado["contados"]] == ["u-3"]


def test_contados_es_vacio_si_nadie_conto(con, escenario):
    resultado = asignaciones.de_operario_en_proyecto(
        con, escenario["proyecto_id"], escenario["juan"]["id"]
    )

    assert resultado["contados"] == []


def test_contados_solo_mira_la_pasada_del_operario(con, escenario):
    maria = operarios.crear(con, "Maria")
    _contar(con, escenario, maria, "A", "u-viejo")
    con.execute("UPDATE pasada SET estado = 'cerrada' WHERE id = ?", (escenario["pasada_id"],))
    con.execute(
        "INSERT INTO pasada (proyecto_id, numero, fecha_apertura) VALUES (?, 2, ?)",
        (escenario["proyecto_id"], "2026-12-21T10:00:00Z"),
    )
    con.commit()

    resultado = asignaciones.de_operario_en_proyecto(
        con, escenario["proyecto_id"], escenario["juan"]["id"]
    )

    assert resultado["contados"] == []
