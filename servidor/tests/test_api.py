import pytest
from fastapi.testclient import TestClient

from app.main import crear_app


@pytest.fixture
def cliente(tmp_path):
    from tests.conftest import loguear

    app = crear_app(str(tmp_path / "prueba.db"))
    with TestClient(app) as cliente:
        loguear(cliente)
        yield cliente


@pytest.fixture
def proyecto(cliente):
    respuesta = cliente.post("/api/proyectos", json={"nombre": "Cliente X"})
    return respuesta.json()


CSV_MAESTRO = (
    "sku,detalle,stock\n"
    "A,Tornillo,100\n"
    "B,Tuerca,50\n"
).encode("utf-8")


def importar(cliente, proyecto_id):
    return cliente.post(
        f"/api/proyectos/{proyecto_id}/maestro",
        files={"archivo": ("maestro.csv", CSV_MAESTRO, "text/csv")},
        data={"mapeo": '{"sku": "sku", "descripcion": "detalle", "stock_sistema": "stock"}'},
    )


CSV_CON_UBICACION = (
    "sku,detalle,ubic\n"
    "A,Tornillo,Deposito A\n"
    "B,Tuerca,Deposito B\n"
).encode("utf-8")


def importar_con_ubicacion(cliente, proyecto_id):
    return cliente.post(
        f"/api/proyectos/{proyecto_id}/maestro",
        files={"archivo": ("maestro.csv", CSV_CON_UBICACION, "text/csv")},
        data={"mapeo": '{"sku": "sku", "descripcion": "detalle", "ubicacion": "ubic"}'},
    )


def test_crear_proyecto(cliente):
    respuesta = cliente.post("/api/proyectos", json={"nombre": "Cliente X"})

    assert respuesta.status_code == 200
    cuerpo = respuesta.json()
    assert cuerpo["nombre"] == "Cliente X"
    assert cuerpo["pasada"]["etiqueta"] == "Conteo 1"


def test_no_permite_dos_proyectos_abiertos(cliente, proyecto):
    respuesta = cliente.post("/api/proyectos", json={"nombre": "Otra"})

    assert respuesta.status_code == 409
    assert "proyecto abierto" in respuesta.json()["detail"]


def test_previsualizar_maestro(cliente):
    respuesta = cliente.post(
        "/api/maestro/previsualizar",
        files={"archivo": ("maestro.csv", CSV_MAESTRO, "text/csv")},
    )

    assert respuesta.status_code == 200
    assert respuesta.json()["encabezados"] == ["sku", "detalle", "stock"]


def test_importar_maestro(cliente, proyecto):
    respuesta = importar(cliente, proyecto["id"])

    assert respuesta.status_code == 200
    assert respuesta.json()["importados"] == 2


def test_mapeo_invalido_devuelve_400(cliente, proyecto):
    respuesta = cliente.post(
        f"/api/proyectos/{proyecto['id']}/maestro",
        files={"archivo": ("maestro.csv", CSV_MAESTRO, "text/csv")},
        data={"mapeo": '{"sku": "sku"}'},
    )

    assert respuesta.status_code == 400


def test_tablero_devuelve_filas_y_resumen(cliente, proyecto):
    importar(cliente, proyecto["id"])

    respuesta = cliente.get(f"/api/proyectos/{proyecto['id']}/tablero")

    assert respuesta.status_code == 200
    cuerpo = respuesta.json()
    assert len(cuerpo["filas"]) == 2
    assert cuerpo["resumen"]["articulos"] == 2


def test_tablero_acepta_filtros(cliente, proyecto):
    importar(cliente, proyecto["id"])

    respuesta = cliente.get(
        f"/api/proyectos/{proyecto['id']}/tablero", params={"texto": "torni"}
    )

    assert len(respuesta.json()["filas"]) == 1


def test_tablero_filtra_solo_agregados(cliente, proyecto):
    importar(cliente, proyecto["id"])
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()
    cliente.post(
        "/api/dispositivo/articulos",
        headers={"X-Token": operario["token_dispositivo"]},
        json={"codigo": "999", "descripcion": "Pack sin etiqueta", "unidad": "UN"},
    )

    respuesta = cliente.get(
        f"/api/proyectos/{proyecto['id']}/tablero", params={"solo_agregados": "true"}
    )

    filas = respuesta.json()["filas"]
    assert len(filas) == 1
    assert filas[0]["sku"] == "999"


def test_vincular_dispositivo(cliente, proyecto):
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()

    respuesta = cliente.post(
        "/api/dispositivo/vincular", headers={"X-Token": operario["token_dispositivo"]}
    )

    assert respuesta.status_code == 200
    cuerpo = respuesta.json()
    assert cuerpo["operario"]["nombre"] == "Juan"
    assert cuerpo["proyecto"]["id"] == proyecto["id"]


def test_vincular_con_token_invalido_devuelve_401(cliente, proyecto):
    respuesta = cliente.post(
        "/api/dispositivo/vincular", headers={"X-Token": "inventado"}
    )

    assert respuesta.status_code == 401


def test_maestro_para_dispositivo_no_expone_stock(cliente, proyecto):
    importar(cliente, proyecto["id"])
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()

    respuesta = cliente.get(
        "/api/dispositivo/maestro", headers={"X-Token": operario["token_dispositivo"]}
    )

    assert respuesta.status_code == 200
    articulos = respuesta.json()["articulos"]
    assert len(articulos) == 2
    for articulo in articulos:
        assert "stock_sistema" not in articulo
        assert "costo_unitario" not in articulo


def test_maestro_expone_el_origen_de_cada_articulo(cliente, proyecto):
    importar(cliente, proyecto["id"])
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()

    respuesta = cliente.get(
        "/api/dispositivo/maestro", headers={"X-Token": operario["token_dispositivo"]}
    )

    articulos = respuesta.json()["articulos"]
    assert len(articulos) == 2
    assert all(a["origen"] == "importado" for a in articulos)


def test_enviar_conteos(cliente, proyecto):
    importar(cliente, proyecto["id"])
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()

    respuesta = cliente.post(
        "/api/dispositivo/conteos",
        headers={"X-Token": operario["token_dispositivo"]},
        json={"conteos": [
            {"uuid": "u-1", "codigo": "A", "cantidad": 98000,
             "timestamp_dispositivo": "2026-08-10T10:00:00Z"},
        ]},
    )

    assert respuesta.status_code == 200
    assert respuesta.json()["registrados"] == 1


def test_reenviar_conteos_no_duplica(cliente, proyecto):
    importar(cliente, proyecto["id"])
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()
    cuerpo = {"conteos": [
        {"uuid": "u-1", "codigo": "A", "cantidad": 98000,
         "timestamp_dispositivo": "2026-08-10T10:00:00Z"},
    ]}
    encabezados = {"X-Token": operario["token_dispositivo"]}

    cliente.post("/api/dispositivo/conteos", headers=encabezados, json=cuerpo)
    respuesta = cliente.post("/api/dispositivo/conteos", headers=encabezados, json=cuerpo)

    assert respuesta.json()["duplicados"] == 1

    tablero = cliente.get(f"/api/proyectos/{proyecto['id']}/tablero").json()
    fila_a = next(f for f in tablero["filas"] if f["sku"] == "A")
    assert fila_a["ultimo_conteo"] == 98000


def test_exportar_resumen(cliente, proyecto):
    importar(cliente, proyecto["id"])

    respuesta = cliente.get(f"/api/proyectos/{proyecto['id']}/exportar/resumen")

    assert respuesta.status_code == 200
    assert "text/csv" in respuesta.headers["content-type"]

    lineas = respuesta.text.lstrip("﻿").splitlines()
    assert lineas[0].startswith("id_orden;tipo;material;sku")
    assert len(lineas) == 3  # encabezado + dos artículos


def test_exportar_tipo_inexistente_devuelve_404(cliente, proyecto):
    respuesta = cliente.get(f"/api/proyectos/{proyecto['id']}/exportar/inventado")

    assert respuesta.status_code == 404


def test_exportar_respeta_los_filtros_del_tablero(cliente, proyecto):
    """Se exporta lo que está en pantalla: si no, el archivo dice otra cosa."""
    importar(cliente, proyecto["id"])

    respuesta = cliente.get(
        f"/api/proyectos/{proyecto['id']}/exportar/resumen", params={"texto": "torni"}
    )

    lineas = respuesta.text.lstrip("﻿").splitlines()
    assert len(lineas) == 2  # encabezado + solo el tornillo


def test_exportar_lleva_bom_para_que_excel_lea_los_acentos(cliente, proyecto):
    importar(cliente, proyecto["id"])

    respuesta = cliente.get(f"/api/proyectos/{proyecto['id']}/exportar/resumen")

    assert respuesta.content.startswith(b"\xef\xbb\xbf")


@pytest.mark.parametrize("pedido", [
    lambda cliente: cliente.get("/api/proyectos/999/tablero"),
    lambda cliente: cliente.get("/api/proyectos/999/resumen"),
    lambda cliente: cliente.get("/api/proyectos/999"),
    lambda cliente: cliente.post("/api/proyectos/999/cerrar"),
    lambda cliente: cliente.get("/api/proyectos/999/exportar/resumen"),
    lambda cliente: cliente.put(
        "/api/proyectos/999/tolerancia", json={"pct": 2.0, "min_abs": 1000}
    ),
])
def test_un_proyecto_inexistente_devuelve_404_y_no_un_error_del_servidor(
    cliente, pedido
):
    """Un 500 le dice al panel «se rompió»; lo único que pasa es que no está."""
    assert pedido(cliente).status_code == 404


def test_tolerancia_mal_expresada_devuelve_400(cliente, proyecto):
    respuesta = cliente.put(
        f"/api/proyectos/{proyecto['id']}/tolerancia",
        json={"pct": 2.0, "min_abs": 1500.5},
    )

    assert respuesta.status_code == 400


def test_fijar_tolerancia_devuelve_el_proyecto_actualizado(cliente, proyecto):
    respuesta = cliente.put(
        f"/api/proyectos/{proyecto['id']}/tolerancia",
        json={"pct": 5.0, "min_abs": 2000},
    )

    assert respuesta.json()["tolerancia_pct"] == 5.0
    assert respuesta.json()["tolerancia_min_abs"] == 2000


def test_mapeo_que_no_es_json_devuelve_400(cliente, proyecto):
    respuesta = cliente.post(
        f"/api/proyectos/{proyecto['id']}/maestro",
        files={"archivo": ("maestro.csv", CSV_MAESTRO, "text/csv")},
        data={"mapeo": "esto no es json"},
    )

    assert respuesta.status_code == 400


def test_operario_repetido_devuelve_409(cliente):
    cliente.post("/api/operarios", json={"nombre": "Juan"})

    respuesta = cliente.post("/api/operarios", json={"nombre": "Juan"})

    assert respuesta.status_code == 409


def test_el_dispositivo_sin_proyecto_abierto_recibe_409(cliente):
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()

    respuesta = cliente.post(
        "/api/dispositivo/vincular", headers={"X-Token": operario["token_dispositivo"]}
    )

    assert respuesta.status_code == 409


def test_mis_conteos_devuelve_lo_que_mando_el_operario(cliente, proyecto):
    importar(cliente, proyecto["id"])
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()
    encabezados = {"X-Token": operario["token_dispositivo"]}
    cliente.post("/api/dispositivo/conteos", headers=encabezados, json={"conteos": [
        {"uuid": "u-1", "codigo": "A", "cantidad": 98000,
         "timestamp_dispositivo": "2026-08-10T10:00:00Z"},
    ]})

    respuesta = cliente.get("/api/dispositivo/mis-conteos", headers=encabezados)

    assert respuesta.status_code == 200
    assert [c["uuid"] for c in respuesta.json()] == ["u-1"]


def test_el_maestro_del_dispositivo_trae_los_codigos_de_barras(cliente, proyecto):
    """Sin códigos, el escáner del celular no encuentra ningún artículo."""
    importar(cliente, proyecto["id"])
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()

    cuerpo = cliente.get(
        "/api/dispositivo/maestro", headers={"X-Token": operario["token_dispositivo"]}
    ).json()

    assert {c["codigo"] for c in cuerpo["codigos"]} == {"A", "B"}
    assert len(cuerpo["unidades"]) == 8


def test_listar_proyectos(cliente, proyecto):
    respuesta = cliente.get("/api/proyectos")

    assert [s["id"] for s in respuesta.json()] == [proyecto["id"]]


def test_cerrar_proyecto_permite_abrir_otra(cliente, proyecto):
    cliente.post(f"/api/proyectos/{proyecto['id']}/cerrar")

    respuesta = cliente.post("/api/proyectos", json={"nombre": "Otra"})

    assert respuesta.status_code == 200


def test_el_qr_del_operario_se_sirve_como_svg(cliente):
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()

    respuesta = cliente.get(f"/api/operarios/{operario['id']}/qr")

    assert respuesta.status_code == 200
    assert "image/svg+xml" in respuesta.headers["content-type"]
    assert "<svg" in respuesta.text


def test_el_qr_no_apunta_a_loopback(cliente):
    """El celular tiene que llegar por la red, no a sí mismo."""
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()

    respuesta = cliente.get(f"/api/operarios/{operario['id']}/qr")

    assert "127.0.0.1" not in respuesta.text


def test_el_qr_de_un_operario_inexistente_devuelve_404(cliente):
    assert cliente.get("/api/operarios/999/qr").status_code == 404


def alta_rapida(cliente, token, **datos):
    cuerpo = {
        "codigo": "999", "descripcion": "Caño de bronce",
        "unidad": "UN", "ubicacion": "P-9",
    }
    cuerpo.update(datos)
    return cliente.post(
        "/api/dispositivo/articulos", headers={"X-Token": token}, json=cuerpo
    )


def test_alta_rapida_crea_el_articulo(cliente, proyecto):
    importar(cliente, proyecto["id"])
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()

    respuesta = alta_rapida(cliente, operario["token_dispositivo"])

    assert respuesta.status_code == 200
    assert respuesta.json()["descripcion"] == "Caño de bronce"


def test_lo_dado_de_alta_se_puede_contar_enseguida(cliente, proyecto):
    """Es el punto del alta rápida: destrabar el conteo, no anotar para después."""
    importar(cliente, proyecto["id"])
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()
    encabezados = {"X-Token": operario["token_dispositivo"]}
    alta_rapida(cliente, operario["token_dispositivo"], codigo="7790001001234")

    respuesta = cliente.post("/api/dispositivo/conteos", headers=encabezados, json={
        "conteos": [{"uuid": "u-9", "codigo": "7790001001234", "cantidad": 3000,
                     "timestamp_dispositivo": "2026-08-11T10:00:00Z"}],
    })

    assert respuesta.json()["registrados"] == 1


def test_lo_dado_de_alta_sin_codigo_tambien_se_puede_contar(cliente, proyecto):
    """El caso que motiva el SKU correlativo: producto sin etiqueta legible.

    Si el SKU generado no queda como código, el conteo vuelve rechazado y
    —peor— como no reintentable: la app lo descarta y el dato se pierde.
    """
    importar(cliente, proyecto["id"])
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()
    encabezados = {"X-Token": operario["token_dispositivo"]}
    alta = alta_rapida(cliente, operario["token_dispositivo"], codigo="").json()

    respuesta = cliente.post("/api/dispositivo/conteos", headers=encabezados, json={
        "conteos": [{"uuid": "u-7", "codigo": alta["sku"], "cantidad": 2000,
                     "timestamp_dispositivo": "2026-08-11T10:00:00Z"}],
    })

    assert respuesta.json()["registrados"] == 1


def test_el_alta_rapida_no_expone_stock_ni_costo(cliente, proyecto):
    importar(cliente, proyecto["id"])
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()

    respuesta = alta_rapida(cliente, operario["token_dispositivo"])

    # Sin esto el test pasa en verde contra un 404: el cuerpo de un error
    # tampoco trae stock, y la regla que se quiere fijar queda sin fijar.
    assert respuesta.status_code == 200
    cuerpo = respuesta.json()
    assert "stock_sistema" not in cuerpo
    assert "costo_unitario" not in cuerpo


def test_el_alta_rapida_con_una_unidad_que_no_es_texto_devuelve_400(cliente, proyecto):
    """Un cliente que serializa la unidad como número no puede colar un alta.

    Tomarlo como ausente daría de alta con «UN» algo que se cuenta en metros:
    el operario ve la unidad que no es y cuenta con la que no es.
    """
    importar(cliente, proyecto["id"])
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()

    respuesta = alta_rapida(cliente, operario["token_dispositivo"], unidad=5)

    assert respuesta.status_code == 400
    assert "unidad" in respuesta.json()["detail"]


def test_el_alta_rapida_con_una_ubicacion_que_no_es_texto_devuelve_400(cliente, proyecto):
    """Un pasillo numérico llega como número y la ubicación se perdería."""
    importar(cliente, proyecto["id"])
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()

    respuesta = alta_rapida(cliente, operario["token_dispositivo"], ubicacion=7)

    assert respuesta.status_code == 400
    assert "ubicación" in respuesta.json()["detail"]


def test_el_alta_rapida_sin_token_devuelve_401(cliente, proyecto):
    assert alta_rapida(cliente, "inventado").status_code == 401


def test_el_alta_rapida_con_datos_invalidos_devuelve_400(cliente, proyecto):
    importar(cliente, proyecto["id"])
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()

    respuesta = alta_rapida(cliente, operario["token_dispositivo"], descripcion="")

    assert respuesta.status_code == 400
    assert "descripción" in respuesta.json()["detail"]


def test_el_alta_rapida_con_un_cuerpo_que_no_es_objeto_devuelve_400(cliente, proyecto):
    """Un cliente a medio escribir manda una lista; eso es culpa del pedido."""
    importar(cliente, proyecto["id"])
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()

    respuesta = cliente.post(
        "/api/dispositivo/articulos",
        headers={"X-Token": operario["token_dispositivo"]},
        json=["a", "b"],
    )

    assert respuesta.status_code == 400
    assert "artículo" in respuesta.json()["detail"]


def cortes(texto_con_acento, texto_sin_acento):
    """Los dos modos en que un corte de red deja el cuerpo inservible.

    Para Python son fallas distintas, y hay que atrapar las dos. Si el corte
    cae adentro de un carácter acentuado —media eñe— los bytes ni siquiera
    forman texto y falla la decodificación. Si cae en cualquier otro lado, el
    texto se arma pero queda incompleto y falla el parseo. En un sistema en
    castellano el primero no es un borde raro.
    """
    return [
        pytest.param(texto_con_acento.encode()[:-1], id="adentro-de-la-enie"),
        pytest.param(texto_sin_acento.encode(), id="entre-caracteres"),
    ]


@pytest.mark.parametrize(
    "cuerpo", cortes('{"descripcion": "Cañ', '{"descripcion": "Cano'),
)
def test_el_alta_rapida_con_el_cuerpo_cortado_devuelve_422(cliente, proyecto, cuerpo):
    """Una conexión cortada a mitad de envío deja el cuerpo truncado.

    No es 400 a propósito, y la diferencia no es cosmética: el 400 del alta
    significa «leí tu artículo y lo rechazo por lo que es», y el celular lo
    usa para cerrar el alta y sus conteos para siempre. Un cuerpo cortado es
    lo contrario —el pedido no llegó entero— y reintentarlo funciona. Con el
    mismo código, un corte de WiFi le destruiría al operario conteos que se
    habrían subido solos.
    """
    importar(cliente, proyecto["id"])
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()

    respuesta = cliente.post(
        "/api/dispositivo/articulos",
        headers={"X-Token": operario["token_dispositivo"],
                 "Content-Type": "application/json"},
        content=cuerpo,
    )

    assert respuesta.status_code == 422
    assert "incompleto" in respuesta.json()["detail"]


@pytest.mark.parametrize(
    "cuerpo",
    cortes(
        '{"conteos": [{"ubicacion_real": "Pasillo ñ',
        '{"conteos": [{"ubicacion_real": "Pasillo A',
    ),
)
def test_los_conteos_con_el_cuerpo_cortado_devuelven_422(cliente, proyecto, cuerpo):
    """El mismo corte de red, en el endpoint por el que sube todo el trabajo."""
    importar(cliente, proyecto["id"])
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()

    respuesta = cliente.post(
        "/api/dispositivo/conteos",
        headers={"X-Token": operario["token_dispositivo"],
                 "Content-Type": "application/json"},
        content=cuerpo,
    )

    assert respuesta.status_code == 422
    assert "incompleto" in respuesta.json()["detail"]


def test_el_alta_rapida_aparece_en_el_tablero(cliente, proyecto):
    importar(cliente, proyecto["id"])
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()
    alta_rapida(cliente, operario["token_dispositivo"])

    filas = cliente.get(f"/api/proyectos/{proyecto['id']}/tablero").json()["filas"]

    nuevo = next(f for f in filas if f["descripcion"] == "Caño de bronce")
    assert nuevo["origen"] == "alta_rapida"


APK_FALSO = b"PK\x03\x04 esto hace de APK en los tests"


# Las dos fixturas apuntan `RUTA_APK` a un archivo de la carpeta temporal.
# Sin eso los tests miran `servidor/app.apk`, que existe o no según si esta
# máquina compiló la app: los mismos tests pasan hoy y fallan mañana.
@pytest.fixture
def sin_apk(monkeypatch, tmp_path):
    from app.api import panel as modulo_panel

    monkeypatch.setattr(modulo_panel, "RUTA_APK", tmp_path / "no-hay-app.apk")


@pytest.fixture
def con_apk(monkeypatch, tmp_path):
    from app.api import panel as modulo_panel

    apk = tmp_path / "app.apk"
    apk.write_bytes(APK_FALSO)
    monkeypatch.setattr(modulo_panel, "RUTA_APK", apk)
    return apk


def test_sin_apk_la_descarga_devuelve_404(cliente, sin_apk):
    assert cliente.get("/app.apk").status_code == 404


def test_sin_apk_la_instalacion_se_informa_como_no_disponible(cliente, sin_apk):
    """El panel no puede ofrecer una descarga que va a fallar."""
    respuesta = cliente.get("/api/instalacion")

    assert respuesta.status_code == 200
    assert respuesta.json()["disponible"] is False


def test_con_apk_presente_se_descarga(cliente, con_apk):
    respuesta = cliente.get("/app.apk")

    assert respuesta.status_code == 200
    assert respuesta.content == APK_FALSO
    assert "android.package-archive" in respuesta.headers["content-type"]


def test_con_apk_presente_la_instalacion_informa_la_direccion_de_red(cliente, con_apk):
    """El QR lo escanea un celular: 127.0.0.1 lo mandaría a sí mismo."""
    cuerpo = cliente.get("/api/instalacion").json()

    assert cuerpo["disponible"] is True
    assert cuerpo["url"].endswith("/app.apk")
    assert "127.0.0.1" not in cuerpo["url"]


def test_el_qr_de_instalacion_es_svg(cliente, con_apk):
    respuesta = cliente.get("/api/instalacion/qr")

    assert respuesta.status_code == 200
    assert "image/svg+xml" in respuesta.headers["content-type"]


def test_el_qr_de_instalacion_sin_apk_devuelve_404(cliente, sin_apk):
    assert cliente.get("/api/instalacion/qr").status_code == 404


def test_la_instalacion_informa_la_version_publicada(cliente, con_apk):
    """El responsable tiene que poder mirar el panel y saber si el cliente
    tiene la versión nueva o la vieja, sin desinstalar nada para comparar."""
    con_apk.with_name("app.apk.txt").write_text("2026-08-13 (build 42)", encoding="utf-8")

    cuerpo = cliente.get("/api/instalacion").json()

    assert cuerpo["version"] == "2026-08-13 (build 42)"


def test_sin_el_archivo_de_version_igual_se_informa_cuando_se_publico(cliente, con_apk):
    """Alguien copió un APK a mano. La fecha sale del archivo, así que no
    puede desactualizarse, y responde la misma pregunta."""
    cuerpo = cliente.get("/api/instalacion").json()

    assert cuerpo["version"] == ""
    assert cuerpo["publicado"].endswith("Z")


def test_la_fecha_de_publicacion_es_la_del_archivo(cliente, con_apk):
    import os
    from datetime import datetime, timezone

    # Construida y no escrita a mano: un número de época puesto a ojo se
    # equivoca de día y el test pasa a probar la aritmética del que lo
    # escribió.
    momento = datetime(2026, 8, 13, 12, 0, 0, tzinfo=timezone.utc).timestamp()
    os.utime(con_apk, (momento, momento))

    cuerpo = cliente.get("/api/instalacion").json()

    assert cuerpo["publicado"] == "2026-08-13T12:00:00Z"


def test_sin_apk_no_se_informa_ninguna_version(cliente, sin_apk):
    cuerpo = cliente.get("/api/instalacion").json()

    assert cuerpo["disponible"] is False
    assert cuerpo["version"] == ""
    assert cuerpo["publicado"] == ""


@pytest.fixture
def con_novedades(monkeypatch, tmp_path):
    from app.api import panel as modulo_panel

    archivo = tmp_path / "novedades.md"
    archivo.write_text("## build 223\n- Primer cambio\n", encoding="utf-8")
    monkeypatch.setattr(modulo_panel, "RUTA_NOVEDADES", archivo)
    return archivo


def test_las_novedades_se_devuelven_parseadas(cliente, con_novedades):
    cuerpo = cliente.get("/api/novedades").json()

    assert cuerpo == [{"titulo": "build 223", "items": ["Primer cambio"]}]


def test_sin_el_archivo_de_novedades_devuelve_lista_vacia(cliente, monkeypatch, tmp_path):
    from app.api import panel as modulo_panel

    monkeypatch.setattr(modulo_panel, "RUTA_NOVEDADES", tmp_path / "no-existe.md")

    assert cliente.get("/api/novedades").json() == []


def test_una_version_con_saltos_de_linea_no_ensucia_el_panel(cliente, con_apk):
    """El archivo lo escribe la publicación, pero es un archivo del disco:
    el que llegue con un salto de línea de más no puede romper el renglón."""
    con_apk.with_name("app.apk.txt").write_text(
        "2026-08-13 (build 42)\n", encoding="utf-8"
    )

    assert cliente.get("/api/instalacion").json()["version"] == "2026-08-13 (build 42)"


def test_archivo_de_version_en_utf16_se_informa_como_ausente(cliente, con_apk):
    """PowerShell Out-File escribe UTF-16 por defecto. Cmd escribe cp1252.
    Si el archivo no es UTF-8, no se puede leer sin romper /api/instalacion.
    La regla es: si falta o no se puede leer, se informa vacía."""
    archivo = con_apk.with_name("app.apk.txt")
    archivo.write_bytes("2026-08-13 (build 42)".encode("utf-16"))

    cuerpo = cliente.get("/api/instalacion").json()

    assert cuerpo["version"] == ""
    assert cuerpo["disponible"] is True


def test_archivo_de_version_con_bom_se_limpia(cliente, con_apk):
    """Set-Content -Encoding UTF8 de PowerShell antepone BOM.
    U+FEFF no es espacio en blanco, así que strip() no lo toca.
    La versión viajaría con un carácter invisible adelante, rompiendo
    cualquier comparación («¿es la misma versión?»)."""
    archivo = con_apk.with_name("app.apk.txt")
    # Escribo los bytes crudos: BOM UTF-8 (EF BB BF) + contenido
    archivo.write_bytes(b'\xef\xbb\xbf2026-08-13 (build 42)')

    cuerpo = cliente.get("/api/instalacion").json()

    assert cuerpo["version"] == "2026-08-13 (build 42)"
    assert "﻿" not in cuerpo["version"]


def test_archivo_de_version_multilinea_o_muy_largo_queda_en_una_linea(cliente, con_apk):
    """El docstring promete que no puede romper el renglón. Strip limpia
    las puntas pero adentro pasa cualquier cosa: varias líneas, un archivo
    de 3 MB. El panel debe quedarse con la primera línea y un largo sensato."""
    archivo = con_apk.with_name("app.apk.txt")
    contenido = "2026-08-13 (build 42)\nSEGUNDA LINEA\nTERCERA LINEA"
    archivo.write_text(contenido, encoding="utf-8")

    version = cliente.get("/api/instalacion").json()["version"]

    assert version == "2026-08-13 (build 42)"
    assert "\n" not in version


def test_directorio_donde_va_version_no_rompe_instalacion(cliente, con_apk):
    """Si en lugar del archivo hay una carpeta (o el archivo está bloqueado
    por antivirus), en Windows levanta PermissionError, no IsADirectoryError.
    La captura debe ser OSError, que es el padre de ambos. Si no, /api/instalacion
    devuelve 500 y el panel no puede mostrar el QR ni el enlace."""
    directorio = con_apk.with_name("app.apk.txt")
    directorio.mkdir()

    cuerpo = cliente.get("/api/instalacion").json()

    assert cuerpo["disponible"] is True
    assert cuerpo["version"] == ""


def test_version_muy_larga_se_trunca_a_largo_sensato(cliente, con_apk):
    """Una sola línea de 3 MB pasa entera sin el tope. El panel comparte
    el renglón con el QR: renderizar 3 millones de caracteres lo rompe."""
    archivo = con_apk.with_name("app.apk.txt")
    # Una línea con 10.000 caracteres (mucho más que una versión razonable)
    version_larga = "2026-08-13 (build 42)" + "x" * 10000
    archivo.write_text(version_larga, encoding="utf-8")

    version = cliente.get("/api/instalacion").json()["version"]

    # La versión debe truncarse a un largo sensato. Un número de versión
    # típico no excede 100 caracteres; permitimos hasta 200 para ser generoso.
    assert len(version) <= 200
    assert version.startswith("2026-08-13 (build 42)")


def test_ubicaciones_del_proyecto_abierto(cliente, proyecto):
    importar_con_ubicacion(cliente, proyecto["id"])

    respuesta = cliente.get(f"/api/proyectos/{proyecto['id']}/ubicaciones")

    assert respuesta.status_code == 200
    assert respuesta.json() == ["Deposito A", "Deposito B"]


def test_ubicaciones_de_proyecto_inexistente_da_404(cliente):
    assert cliente.get("/api/proyectos/9999/ubicaciones").status_code == 404


def test_operarios_traen_ubicaciones_asignadas_vacias_por_defecto(cliente, proyecto):
    cliente.post("/api/operarios", json={"nombre": "Juan"})

    respuesta = cliente.get("/api/operarios")

    assert respuesta.json()[0]["ubicaciones_asignadas"] == []


def test_asignar_ubicaciones_a_un_operario(cliente, proyecto):
    importar_con_ubicacion(cliente, proyecto["id"])
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()

    respuesta = cliente.put(
        f"/api/proyectos/{proyecto['id']}/operarios/{operario['id']}/asignacion",
        json={"ubicaciones": ["Deposito A"], "pasada_id": proyecto["pasada"]["id"]},
    )

    assert respuesta.status_code == 200
    assert respuesta.json()["ubicaciones"] == ["Deposito A"]

    lista = cliente.get("/api/operarios").json()
    juan = next(o for o in lista if o["id"] == operario["id"])
    assert juan["ubicaciones_asignadas"] == ["Deposito A"]


def test_asignar_reemplaza_lo_anterior(cliente, proyecto):
    importar_con_ubicacion(cliente, proyecto["id"])
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()
    cliente.put(
        f"/api/proyectos/{proyecto['id']}/operarios/{operario['id']}/asignacion",
        json={"ubicaciones": ["Deposito A"], "pasada_id": proyecto["pasada"]["id"]},
    )

    cliente.put(
        f"/api/proyectos/{proyecto['id']}/operarios/{operario['id']}/asignacion",
        json={"ubicaciones": ["Deposito B"], "pasada_id": proyecto["pasada"]["id"]},
    )

    lista = cliente.get("/api/operarios").json()
    juan = next(o for o in lista if o["id"] == operario["id"])
    assert juan["ubicaciones_asignadas"] == ["Deposito B"]


def test_asignar_a_un_operario_inexistente_da_404(cliente, proyecto):
    respuesta = cliente.put(
        f"/api/proyectos/{proyecto['id']}/operarios/9999/asignacion",
        json={"ubicaciones": [], "pasada_id": proyecto["pasada"]["id"]},
    )
    assert respuesta.status_code == 404


def test_asignar_con_el_proyecto_cerrado_da_409(cliente, proyecto):
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()
    cliente.post(f"/api/proyectos/{proyecto['id']}/cerrar")

    respuesta = cliente.put(
        f"/api/proyectos/{proyecto['id']}/operarios/{operario['id']}/asignacion",
        json={"ubicaciones": [], "pasada_id": proyecto["pasada"]["id"]},
    )

    assert respuesta.status_code == 409


def test_asignar_sin_lista_de_ubicaciones_da_400(cliente, proyecto):
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()

    respuesta = cliente.put(
        f"/api/proyectos/{proyecto['id']}/operarios/{operario['id']}/asignacion",
        json={},
    )

    assert respuesta.status_code == 400


# --- La lista de ubicaciones asignadas que baja el celular -------------------

def asignar(cliente, proyecto_id, operario_id, ubicaciones, pasada_id=None):
    if pasada_id is None:
        pasada_id = cliente.get(f"/api/proyectos/{proyecto_id}").json()["pasada"]["id"]
    return cliente.put(
        f"/api/proyectos/{proyecto_id}/operarios/{operario_id}/asignacion",
        json={"ubicaciones": ubicaciones, "pasada_id": pasada_id},
    )


def test_mis_ubicaciones_devuelve_lo_asignado(cliente, proyecto):
    importar_con_ubicacion(cliente, proyecto["id"])
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()
    asignar(cliente, proyecto["id"], operario["id"], ["Deposito B", "Deposito A"])

    respuesta = cliente.get(
        "/api/dispositivo/mis-ubicaciones",
        headers={"X-Token": operario["token_dispositivo"]},
    )

    assert respuesta.status_code == 200
    assert respuesta.json()["ubicaciones"] == ["Deposito A", "Deposito B"]
    assert respuesta.json()["pasada_id"] == proyecto["pasada"]["id"]


def test_mis_ubicaciones_sin_asignar_devuelve_lista_vacia(cliente, proyecto):
    """Que no le hayan repartido nada es una respuesta, no un error."""
    importar_con_ubicacion(cliente, proyecto["id"])
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()

    respuesta = cliente.get(
        "/api/dispositivo/mis-ubicaciones",
        headers={"X-Token": operario["token_dispositivo"]},
    )

    assert respuesta.status_code == 200
    assert respuesta.json()["ubicaciones"] == []


def test_mis_ubicaciones_no_trae_nada_mas(cliente, proyecto):
    """Un endpoint de dispositivo no puede engordar sin que alguien lo note."""
    importar_con_ubicacion(cliente, proyecto["id"])
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()

    cuerpo = cliente.get(
        "/api/dispositivo/mis-ubicaciones",
        headers={"X-Token": operario["token_dispositivo"]},
    ).json()

    assert set(cuerpo) == {
        "pasada_id", "pasada_numero", "pasada_etiqueta", "es_parcial",
        "articulos_permitidos", "ubicaciones", "contados",
    }


def test_mis_ubicaciones_con_token_inventado(cliente, proyecto):
    respuesta = cliente.get(
        "/api/dispositivo/mis-ubicaciones", headers={"X-Token": "inventado"}
    )

    assert respuesta.status_code == 401


def test_mis_ubicaciones_sin_proyecto_abierto(cliente, proyecto):
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()
    cliente.post(f"/api/proyectos/{proyecto['id']}/cerrar")

    respuesta = cliente.get(
        "/api/dispositivo/mis-ubicaciones",
        headers={"X-Token": operario["token_dispositivo"]},
    )

    assert respuesta.status_code == 409


def test_mis_ubicaciones_sin_conteo_abierto_avisa_en_vez_de_romper(cliente, proyecto):
    """Una lista vacia seria mentira: el celular la escribiria encima de la
    que tenia y le borraria el reparto al operario. Mejor decirle que ahora
    no se puede contestar, y que conserve lo suyo."""
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()
    con = cliente.app.state.con
    con.execute(
        "UPDATE pasada SET estado = 'cerrada' WHERE proyecto_id = ?", (proyecto["id"],)
    )
    con.commit()

    respuesta = cliente.get(
        "/api/dispositivo/mis-ubicaciones",
        headers={"X-Token": operario["token_dispositivo"]},
    )

    assert respuesta.status_code == 409
    assert "conteo" in respuesta.json()["detail"].lower()


# --- La pestaña de reparto ---------------------------------------------------

def test_ver_reparto(cliente, proyecto):
    importar_con_ubicacion(cliente, proyecto["id"])
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()
    asignar(cliente, proyecto["id"], operario["id"], ["Deposito A"])

    respuesta = cliente.get(f"/api/proyectos/{proyecto['id']}/reparto")

    assert respuesta.status_code == 200
    filas = respuesta.json()["filas"]
    fila_a = next(f for f in filas if f["sku"] == "A")
    assert fila_a["asignado_a"] == ["Juan"]


def test_ver_reparto_proyecto_inexistente(cliente):
    respuesta = cliente.get("/api/proyectos/999/reparto")

    assert respuesta.status_code == 404


def test_ver_reparto_respeta_los_filtros(cliente, proyecto):
    importar_con_ubicacion(cliente, proyecto["id"])

    respuesta = cliente.get(
        f"/api/proyectos/{proyecto['id']}/reparto", params={"ubicacion": "Deposito B"}
    )

    assert [f["sku"] for f in respuesta.json()["filas"]] == ["B"]


def test_exportar_reparto(cliente, proyecto):
    importar_con_ubicacion(cliente, proyecto["id"])

    respuesta = cliente.get(f"/api/proyectos/{proyecto['id']}/exportar/reparto")

    assert respuesta.status_code == 200
    assert "ubicacion;sku;descripcion" in respuesta.text


def test_ver_avance_por_operario(cliente, proyecto):
    importar_con_ubicacion(cliente, proyecto["id"])
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()
    asignar(cliente, proyecto["id"], operario["id"], ["Deposito A"])

    respuesta = cliente.get(f"/api/proyectos/{proyecto['id']}/reparto/operarios")

    assert respuesta.status_code == 200
    operarios = respuesta.json()["operarios"]
    assert operarios[0]["operario"] == "Juan"
    assert operarios[0]["total"] == 1


def test_ver_avance_por_operario_proyecto_inexistente(cliente):
    respuesta = cliente.get("/api/proyectos/999/reparto/operarios")

    assert respuesta.status_code == 404


def test_ver_avance_por_grupo(cliente, proyecto):
    cliente.post(
        f"/api/proyectos/{proyecto['id']}/maestro",
        files={"archivo": ("maestro.csv", (
            "sku,detalle,grupo,ubic\n"
            "A,Tornillo,Ferreteria,Deposito A\n"
            "B,Tuerca,Ferreteria,Deposito B\n"
        ).encode("utf-8"), "text/csv")},
        data={"mapeo": '{"sku": "sku", "descripcion": "detalle", '
                       '"grupo": "grupo", "ubicacion": "ubic"}'},
    )

    respuesta = cliente.get(f"/api/proyectos/{proyecto['id']}/reparto/grupos")

    assert respuesta.status_code == 200
    grupos = respuesta.json()["grupos"]
    assert grupos[0]["grupo"] == "Ferreteria"
    assert grupos[0]["total"] == 2


def test_ver_avance_por_grupo_proyecto_inexistente(cliente):
    respuesta = cliente.get("/api/proyectos/999/reparto/grupos")

    assert respuesta.status_code == 404


# --- Vincular resuelve la pasada activa del operario -------------------------

def test_vincular_devuelve_la_pasada_activa_del_operario(cliente, proyecto):
    """Con un recuento abierto y el operario asignado ahí, /vincular tiene
    que devolver ESA pasada, no la de numero mas alto por default."""
    importar_con_ubicacion(cliente, proyecto["id"])
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()

    con = cliente.app.state.con
    from app.repos import asignaciones as asignaciones_repo
    from app.repos import pasada_item as pasada_item_repo

    articulo_id = con.execute(
        "SELECT id FROM articulo WHERE proyecto_id = ? LIMIT 1", (proyecto["id"],)
    ).fetchone()["id"]
    cursor = con.execute(
        "INSERT INTO pasada (proyecto_id, numero, fecha_apertura) VALUES (?, 2, ?)",
        (proyecto["id"], "2026-08-17T10:00:00Z"),
    )
    pasada_2_id = cursor.lastrowid
    pasada_item_repo.agregar(con, pasada_2_id, [articulo_id])
    asignaciones_repo.reemplazar(con, pasada_2_id, operario["id"], ["Deposito A"])
    con.commit()

    respuesta = cliente.post(
        "/api/dispositivo/vincular",
        headers={"X-Token": operario["token_dispositivo"]},
    )

    assert respuesta.status_code == 200
    assert respuesta.json()["pasada"]["id"] == pasada_2_id
    assert respuesta.json()["pasada"]["numero"] == 2


def test_vincular_sin_pasada_activa_devuelve_409(cliente, proyecto):
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()
    con = cliente.app.state.con
    con.execute(
        "UPDATE pasada SET estado = 'cerrada' WHERE proyecto_id = ?", (proyecto["id"],)
    )
    con.commit()

    respuesta = cliente.post(
        "/api/dispositivo/vincular",
        headers={"X-Token": operario["token_dispositivo"]},
    )

    assert respuesta.status_code == 409


def test_vincular_operario_ajeno_al_recuento_sigue_en_la_general(cliente, proyecto):
    """El numero de pasada mas alto no puede ganar solo porque es el mas
    alto: si el operario no esta asignado ahi, le toca la general."""
    importar_con_ubicacion(cliente, proyecto["id"])
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()

    con = cliente.app.state.con
    con.execute(
        "INSERT INTO pasada (proyecto_id, numero, fecha_apertura) VALUES (?, 2, ?)",
        (proyecto["id"], "2026-08-17T10:00:00Z"),
    )
    con.commit()
    # Juan no está asignado a la pasada 2.

    respuesta = cliente.post(
        "/api/dispositivo/vincular",
        headers={"X-Token": operario["token_dispositivo"]},
    )

    assert respuesta.json()["pasada"]["numero"] == 1


# --- El proyecto expone la pasada general, no la de numero mas alto -------

def test_ver_proyecto_expone_la_pasada_general_con_un_recuento_abierto(cliente, proyecto):
    con = cliente.app.state.con
    con.execute(
        "INSERT INTO pasada (proyecto_id, numero, fecha_apertura) VALUES (?, 2, ?)",
        (proyecto["id"], "2026-08-17T10:00:00Z"),
    )
    con.commit()

    respuesta = cliente.get(f"/api/proyectos/{proyecto['id']}")

    assert respuesta.json()["pasada"]["numero"] == 1


# --- Asignar exige pasada_id y valida exclusividad de recuento -------------

def test_asignar_sin_pasada_id_devuelve_400(cliente, proyecto):
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()

    respuesta = cliente.put(
        f"/api/proyectos/{proyecto['id']}/operarios/{operario['id']}/asignacion",
        json={"ubicaciones": ["Deposito A"]},
    )

    assert respuesta.status_code == 400


def test_asignar_a_la_general_funciona_con_pasada_id_explicito(cliente, proyecto):
    importar_con_ubicacion(cliente, proyecto["id"])
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()
    pasada_general_id = proyecto["pasada"]["id"]

    respuesta = cliente.put(
        f"/api/proyectos/{proyecto['id']}/operarios/{operario['id']}/asignacion",
        json={"ubicaciones": ["Deposito A"], "pasada_id": pasada_general_id},
    )

    assert respuesta.status_code == 200
    assert respuesta.json()["ubicaciones"] == ["Deposito A"]


def test_asignar_a_un_segundo_recuento_abierto_se_rechaza(cliente, proyecto):
    importar_con_ubicacion(cliente, proyecto["id"])
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()
    con = cliente.app.state.con

    articulo_id = con.execute(
        "SELECT id FROM articulo WHERE proyecto_id = ? LIMIT 1", (proyecto["id"],)
    ).fetchone()["id"]

    from app.repos import pasada_item as pasada_item_repo

    cursor_1 = con.execute(
        "INSERT INTO pasada (proyecto_id, numero, fecha_apertura) VALUES (?, 2, ?)",
        (proyecto["id"], "2026-08-17T10:00:00Z"),
    )
    recuento_1 = cursor_1.lastrowid
    pasada_item_repo.agregar(con, recuento_1, [articulo_id])

    cursor_2 = con.execute(
        "INSERT INTO pasada (proyecto_id, numero, fecha_apertura) VALUES (?, 3, ?)",
        (proyecto["id"], "2026-08-17T10:00:00Z"),
    )
    recuento_2 = cursor_2.lastrowid
    pasada_item_repo.agregar(con, recuento_2, [articulo_id])
    con.commit()

    primera = cliente.put(
        f"/api/proyectos/{proyecto['id']}/operarios/{operario['id']}/asignacion",
        json={"ubicaciones": ["Deposito A"], "pasada_id": recuento_1},
    )
    assert primera.status_code == 200

    segunda = cliente.put(
        f"/api/proyectos/{proyecto['id']}/operarios/{operario['id']}/asignacion",
        json={"ubicaciones": ["Deposito B"], "pasada_id": recuento_2},
    )

    assert segunda.status_code == 409


def test_reasignar_dentro_del_mismo_recuento_no_se_bloquea(cliente, proyecto):
    importar_con_ubicacion(cliente, proyecto["id"])
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()
    con = cliente.app.state.con

    articulo_id = con.execute(
        "SELECT id FROM articulo WHERE proyecto_id = ? LIMIT 1", (proyecto["id"],)
    ).fetchone()["id"]

    from app.repos import pasada_item as pasada_item_repo

    cursor = con.execute(
        "INSERT INTO pasada (proyecto_id, numero, fecha_apertura) VALUES (?, 2, ?)",
        (proyecto["id"], "2026-08-17T10:00:00Z"),
    )
    recuento = cursor.lastrowid
    pasada_item_repo.agregar(con, recuento, [articulo_id])
    con.commit()

    cliente.put(
        f"/api/proyectos/{proyecto['id']}/operarios/{operario['id']}/asignacion",
        json={"ubicaciones": ["Deposito A"], "pasada_id": recuento},
    )

    respuesta = cliente.put(
        f"/api/proyectos/{proyecto['id']}/operarios/{operario['id']}/asignacion",
        json={"ubicaciones": ["Deposito A", "Deposito B"], "pasada_id": recuento},
    )

    assert respuesta.status_code == 200
    assert respuesta.json()["ubicaciones"] == ["Deposito A", "Deposito B"]


def test_listar_pasadas_devuelve_conteo_1(cliente, proyecto):
    respuesta = cliente.get(f"/api/proyectos/{proyecto['id']}/pasadas")

    assert respuesta.status_code == 200
    cuerpo = respuesta.json()
    assert len(cuerpo) == 1
    assert cuerpo[0]["etiqueta"] == "Conteo 1"
    assert cuerpo[0]["es_parcial"] is False


def test_abrir_pasada_crea_un_recuento(cliente, proyecto):
    importar(cliente, proyecto["id"])
    articulo_id = cliente.get(f"/api/proyectos/{proyecto['id']}/tablero").json()["filas"][0]["id"]

    respuesta = cliente.post(
        f"/api/proyectos/{proyecto['id']}/pasadas", json={"articulo_ids": [articulo_id]}
    )

    assert respuesta.status_code == 200
    cuerpo = respuesta.json()
    assert cuerpo["etiqueta"] == "Conteo 2"
    assert cuerpo["es_parcial"] is True

    pasadas = cliente.get(f"/api/proyectos/{proyecto['id']}/pasadas").json()
    assert len(pasadas) == 2


def test_abrir_pasada_sin_articulos_devuelve_400(cliente, proyecto):
    respuesta = cliente.post(f"/api/proyectos/{proyecto['id']}/pasadas", json={"articulo_ids": []})

    assert respuesta.status_code == 400


def test_abrir_pasada_en_proyecto_inexistente_devuelve_404(cliente):
    respuesta = cliente.post("/api/proyectos/999/pasadas", json={"articulo_ids": [1]})

    assert respuesta.status_code == 404


def test_abrir_pasada_con_proyecto_cerrado_devuelve_409(cliente, proyecto):
    importar(cliente, proyecto["id"])
    articulo_id = cliente.get(f"/api/proyectos/{proyecto['id']}/tablero").json()["filas"][0]["id"]
    cliente.post(f"/api/proyectos/{proyecto['id']}/cerrar")

    respuesta = cliente.post(
        f"/api/proyectos/{proyecto['id']}/pasadas", json={"articulo_ids": [articulo_id]}
    )

    assert respuesta.status_code == 409


def test_avance_de_pasada(cliente, proyecto):
    importar_con_ubicacion(cliente, proyecto["id"])
    articulo_a = cliente.get(f"/api/proyectos/{proyecto['id']}/tablero").json()["filas"][0]["id"]
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()

    recuento = cliente.post(
        f"/api/proyectos/{proyecto['id']}/pasadas", json={"articulo_ids": [articulo_a]}
    ).json()
    asignar(cliente, proyecto["id"], operario["id"], ["Deposito A"], pasada_id=recuento["id"])

    respuesta = cliente.get(f"/api/proyectos/{proyecto['id']}/pasadas/{recuento['id']}/avance")

    assert respuesta.status_code == 200
    cuerpo = respuesta.json()
    assert cuerpo[0]["operario"] == "Juan"
    assert cuerpo[0]["total"] == 1


def test_avance_de_pasada_inexistente_devuelve_404(cliente, proyecto):
    respuesta = cliente.get(f"/api/proyectos/{proyecto['id']}/pasadas/999/avance")

    assert respuesta.status_code == 404


def test_borrar_pasada_sin_conteos(cliente, proyecto):
    importar(cliente, proyecto["id"])
    articulo_id = cliente.get(f"/api/proyectos/{proyecto['id']}/tablero").json()["filas"][0]["id"]
    recuento = cliente.post(
        f"/api/proyectos/{proyecto['id']}/pasadas", json={"articulo_ids": [articulo_id]}
    ).json()

    respuesta = cliente.delete(f"/api/proyectos/{proyecto['id']}/pasadas/{recuento['id']}")

    assert respuesta.status_code == 200
    pasadas = cliente.get(f"/api/proyectos/{proyecto['id']}/pasadas").json()
    assert [p["id"] for p in pasadas] == [proyecto["pasada"]["id"]]


def test_borrar_pasada_con_conteos_devuelve_409(cliente, proyecto):
    importar(cliente, proyecto["id"])
    articulo_id = cliente.get(f"/api/proyectos/{proyecto['id']}/tablero").json()["filas"][0]["id"]
    recuento = cliente.post(
        f"/api/proyectos/{proyecto['id']}/pasadas", json={"articulo_ids": [articulo_id]}
    ).json()
    operario = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()
    cliente.post(
        "/api/dispositivo/vincular", headers={"X-Token": operario["token_dispositivo"]}
    )
    cliente.put(
        f"/api/proyectos/{proyecto['id']}/operarios/{operario['id']}/asignacion",
        json={"ubicaciones": ["Deposito A"], "pasada_id": recuento["id"]},
    )
    cliente.post(
        "/api/dispositivo/conteos",
        headers={"X-Token": operario["token_dispositivo"]},
        json={"conteos": [{
            "uuid": "u1", "codigo": "A", "cantidad": 1000,
            "timestamp_dispositivo": "2026-08-17T10:00:00Z",
        }]},
    )

    respuesta = cliente.delete(f"/api/proyectos/{proyecto['id']}/pasadas/{recuento['id']}")

    assert respuesta.status_code == 409


def test_borrar_pasada_general_devuelve_400(cliente, proyecto):
    respuesta = cliente.delete(f"/api/proyectos/{proyecto['id']}/pasadas/{proyecto['pasada']['id']}")

    assert respuesta.status_code == 400


def test_borrar_pasada_inexistente_devuelve_404(cliente, proyecto):
    respuesta = cliente.delete(f"/api/proyectos/{proyecto['id']}/pasadas/999")

    assert respuesta.status_code == 404


def test_listar_usuarios_incluye_la_cuenta_de_prueba(cliente):
    cuerpo = cliente.get("/api/usuarios").json()

    assert any(u["usuario"] == "prueba" for u in cuerpo)
    assert "clave_hash" not in cuerpo[0]
    assert "otp_secreto" not in cuerpo[0]


def test_dar_de_baja_un_usuario(cliente):
    creada = cliente.post(
        "/api/auth/cuentas", json={"usuario": "temporal", "clave": "clave-larga-123"}
    ).json()

    respuesta = cliente.post(f"/api/usuarios/{creada['id']}/desactivar")

    assert respuesta.status_code == 200
    usuarios = cliente.get("/api/usuarios").json()
    assert not any(u["usuario"] == "temporal" for u in usuarios)


def test_dar_de_baja_un_usuario_inexistente_da_404(cliente):
    assert cliente.post("/api/usuarios/999999/desactivar").status_code == 404


def test_no_se_puede_dar_de_baja_a_uno_mismo(cliente):
    propia = next(u for u in cliente.get("/api/usuarios").json() if u["usuario"] == "prueba")

    respuesta = cliente.post(f"/api/usuarios/{propia['id']}/desactivar")

    assert respuesta.status_code == 400
    usuarios = cliente.get("/api/usuarios").json()
    assert any(u["usuario"] == "prueba" for u in usuarios)


def test_listar_usuarios_rechaza_una_cuenta_menor(tmp_path):
    from tests.conftest import loguear

    app = crear_app(str(tmp_path / "prueba-menor.db"))
    with TestClient(app) as otro_cliente:
        loguear(otro_cliente, rol="menor")
        assert otro_cliente.get("/api/usuarios").status_code == 403


def test_dar_de_baja_rechaza_una_cuenta_menor(tmp_path):
    from tests.conftest import loguear

    app = crear_app(str(tmp_path / "prueba-menor2.db"))
    with TestClient(app) as otro_cliente:
        loguear(otro_cliente, rol="menor")
        assert otro_cliente.post("/api/usuarios/1/desactivar").status_code == 403


def test_listar_operarios_para_identificar(cliente, proyecto):
    cliente.post("/api/operarios", json={"nombre": "Juan"})
    cliente.post("/api/operarios", json={"nombre": "Ana", "pin": "1234"})
    token = cliente.post("/api/operarios", json={"nombre": "Pedro"}).json()["token_dispositivo"]

    respuesta = cliente.get("/api/dispositivo/operarios", headers={"X-Token": token})

    assert respuesta.status_code == 200
    listado = {o["nombre"]: o["tiene_pin"] for o in respuesta.json()["operarios"]}
    assert listado == {"Juan": False, "Ana": True, "Pedro": False}


def test_listar_operarios_con_token_invalido_devuelve_401(cliente, proyecto):
    respuesta = cliente.get("/api/dispositivo/operarios", headers={"X-Token": "inventado"})

    assert respuesta.status_code == 401


def test_identificarse_sin_pin(cliente, proyecto):
    juan = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()
    ana = cliente.post("/api/operarios", json={"nombre": "Ana"}).json()

    respuesta = cliente.post(
        "/api/dispositivo/identificar",
        headers={"X-Token": juan["token_dispositivo"]},
        json={"nombre": "Ana"},
    )

    assert respuesta.status_code == 200
    cuerpo = respuesta.json()
    assert cuerpo["operario"]["nombre"] == "Ana"
    assert cuerpo["proyecto"]["id"] == proyecto["id"]
    assert cuerpo["token"] == ana["token_dispositivo"]


def test_identificarse_con_pin_correcto(cliente, proyecto):
    juan = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()
    cliente.post("/api/operarios", json={"nombre": "Ana", "pin": "1234"})

    respuesta = cliente.post(
        "/api/dispositivo/identificar",
        headers={"X-Token": juan["token_dispositivo"]},
        json={"nombre": "Ana", "pin": "1234"},
    )

    assert respuesta.status_code == 200
    assert respuesta.json()["operario"]["nombre"] == "Ana"


def test_identificarse_con_pin_incorrecto_devuelve_400(cliente, proyecto):
    juan = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()
    cliente.post("/api/operarios", json={"nombre": "Ana", "pin": "1234"})

    respuesta = cliente.post(
        "/api/dispositivo/identificar",
        headers={"X-Token": juan["token_dispositivo"]},
        json={"nombre": "Ana", "pin": "0000"},
    )

    assert respuesta.status_code == 400
    assert "PIN no coincide" in respuesta.json()["detail"]


def test_identificarse_sin_el_pin_que_hace_falta_devuelve_400(cliente, proyecto):
    juan = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()
    cliente.post("/api/operarios", json={"nombre": "Ana", "pin": "1234"})

    respuesta = cliente.post(
        "/api/dispositivo/identificar",
        headers={"X-Token": juan["token_dispositivo"]},
        json={"nombre": "Ana"},
    )

    assert respuesta.status_code == 400
    assert "necesita un PIN" in respuesta.json()["detail"]


def test_identificarse_con_nombre_inexistente_devuelve_400(cliente, proyecto):
    juan = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()

    respuesta = cliente.post(
        "/api/dispositivo/identificar",
        headers={"X-Token": juan["token_dispositivo"]},
        json={"nombre": "Nadie"},
    )

    assert respuesta.status_code == 400
    assert "no existe" in respuesta.json()["detail"]


def test_identificarse_con_token_invalido_devuelve_401(cliente, proyecto):
    respuesta = cliente.post(
        "/api/dispositivo/identificar",
        headers={"X-Token": "inventado"},
        json={"nombre": "Juan"},
    )

    assert respuesta.status_code == 401


def test_identificarse_sin_proyecto_abierto_devuelve_409(cliente, proyecto):
    juan = cliente.post("/api/operarios", json={"nombre": "Juan"}).json()
    cliente.post(f"/api/proyectos/{proyecto['id']}/cerrar")

    respuesta = cliente.post(
        "/api/dispositivo/identificar",
        headers={"X-Token": juan["token_dispositivo"]},
        json={"nombre": "Juan"},
    )

    assert respuesta.status_code == 409


def test_importar_xlsx_con_clave_por_varias_columnas(cliente, proyecto):
    from tests.ayudas_xlsx import armar_xlsx

    xlsx = armar_xlsx([("Stock", [
        ["Part No", "Descripcion", "Ubicacion"],
        ["G-1", "Pieza", "A-01"],
        ["G-1", "Pieza", "B-02"],
    ])])

    respuesta = cliente.post(
        f"/api/proyectos/{proyecto['id']}/maestro",
        files={"archivo": ("stock.xlsx", xlsx, "application/octet-stream")},
        data={
            "mapeo": '{"sku": "Part No", "descripcion": "Descripcion", "codigo_barras": "Part No"}',
            "clave": '["Ubicacion"]',
        },
    )

    assert respuesta.status_code == 200
    assert respuesta.json()["importados"] == 2


def test_una_clave_que_no_es_una_lista_de_textos_devuelve_400(cliente, proyecto):
    respuesta = cliente.post(
        f"/api/proyectos/{proyecto['id']}/maestro",
        files={"archivo": ("maestro.csv", CSV_MAESTRO, "text/csv")},
        data={"mapeo": '{"sku": "sku", "descripcion": "detalle"}', "clave": '{"a": 1}'},
    )

    assert respuesta.status_code == 400


def test_grupos_del_proyecto_con_sus_ubicaciones(cliente, proyecto):
    csv = (
        "sku,detalle,rack,ubic\n"
        "A1,Uno,W1-A0,W1-A0-01\n"
        "A2,Dos,W1-A0,W1-A0-02\n"
        "A3,Tres,W1-A0,W1-A0-01\n"
        "B1,Cuatro,W2-B3,W2-B3-01\n"
        "C1,Cinco,,SIN-RACK\n"
    )
    cliente.post(
        f"/api/proyectos/{proyecto['id']}/maestro",
        files={"archivo": ("maestro.csv", csv, "text/csv")},
        data={"mapeo": '{"sku": "sku", "descripcion": "detalle", "grupo": "rack", "ubicacion": "ubic"}'},
    )

    respuesta = cliente.get(f"/api/proyectos/{proyecto['id']}/grupos")

    assert respuesta.status_code == 200
    assert respuesta.json() == [
        {"grupo": "W1-A0", "ubicaciones": ["W1-A0-01", "W1-A0-02"]},
        {"grupo": "W2-B3", "ubicaciones": ["W2-B3-01"]},
    ]


def test_grupos_de_proyecto_inexistente_da_404(cliente):
    assert cliente.get("/api/proyectos/9999/grupos").status_code == 404


def test_el_tablero_informa_que_columnas_tienen_datos(cliente, proyecto):
    importar_con_ubicacion(cliente, proyecto["id"])

    cuerpo = cliente.get(f"/api/proyectos/{proyecto['id']}/tablero").json()

    assert cuerpo["columnas_con_datos"] == ["ubicacion"]


# --- Descargar y restaurar la base entera ------------------------------------

def test_descargar_requiere_superusuario(tmp_path):
    from tests.conftest import loguear

    app = crear_app(str(tmp_path / "prueba-menor.db"))
    with TestClient(app) as otro_cliente:
        loguear(otro_cliente, rol="menor")
        assert otro_cliente.get("/api/respaldo/descargar").status_code == 403


def test_descargar_trae_la_base_real(cliente, tmp_path, monkeypatch, proyecto):
    from app import respaldo

    monkeypatch.setattr(respaldo, "RUTA_DB", tmp_path / "prueba.db")

    respuesta = cliente.get("/api/respaldo/descargar")

    assert respuesta.status_code == 200
    assert respuesta.content.startswith(b"SQLite format 3\x00")
    assert b"Cliente X" in respuesta.content  # el nombre del proyecto de la fixture


def test_restaurar_requiere_superusuario(tmp_path):
    from tests.conftest import loguear

    app = crear_app(str(tmp_path / "prueba-menor2.db"))
    with TestClient(app) as otro_cliente:
        loguear(otro_cliente, rol="menor")
        respuesta = otro_cliente.post(
            "/api/respaldo/restaurar",
            files={"archivo": ("base.db", b"lo que sea", "application/octet-stream")},
        )
        assert respuesta.status_code == 403


def test_restaurar_deja_lista_la_restauracion(cliente, tmp_path, monkeypatch):
    from app import respaldo

    pendiente = tmp_path / "pendiente.db.restaurar"
    monkeypatch.setattr(respaldo, "RUTA_PENDIENTE", pendiente)

    base_subida = respaldo.copia_para_descargar(tmp_path / "prueba.db")
    respuesta = cliente.post(
        "/api/respaldo/restaurar",
        files={"archivo": ("base.db", base_subida.read_bytes(), "application/octet-stream")},
    )

    assert respuesta.status_code == 200
    assert "reiniciá" in respuesta.json()["mensaje"].lower()
    assert pendiente.exists()


def test_restaurar_rechaza_un_archivo_que_no_es_una_base(cliente, tmp_path, monkeypatch):
    from app import respaldo

    pendiente = tmp_path / "pendiente.db.restaurar"
    monkeypatch.setattr(respaldo, "RUTA_PENDIENTE", pendiente)

    respuesta = cliente.post(
        "/api/respaldo/restaurar",
        files={"archivo": ("base.db", b"esto no es una base", "application/octet-stream")},
    )

    assert respuesta.status_code == 400
    assert not pendiente.exists()


def test_el_filtro_fuera_de_sector_se_combina_con_los_demas():
    from app.servicios.tablero import _pasa_filtros

    fila = {
        "fuera_asignacion": False, "origen": "alta_rapida",
        "posible_error_carga": None, "sku": "999", "descripcion": "Pack",
    }

    assert _pasa_filtros(fila, {"solo_agregados": True})
    assert not _pasa_filtros(fila, {"solo_fuera_sector": True})
    fila["fuera_asignacion"] = True
    assert _pasa_filtros(fila, {"solo_agregados": True, "solo_fuera_sector": True})


def test_el_tablero_viaja_comprimido(cliente, proyecto):
    importar(cliente, proyecto["id"])

    respuesta = cliente.get(
        f"/api/proyectos/{proyecto['id']}/tablero",
        headers={"Accept-Encoding": "gzip"},
    )

    assert respuesta.headers.get("content-encoding") == "gzip"
    assert respuesta.json()["filas"]


def test_los_codigos_de_cada_articulo_se_buscan_con_indice(cliente):
    plan = cliente.app.state.con.execute(
        "EXPLAIN QUERY PLAN SELECT codigo FROM codigo_barras WHERE articulo_id = 1"
    ).fetchall()

    assert "ix_codigo_barras_articulo" in str([tuple(paso) for paso in plan])


def test_con_el_conteo_abierto_solo_se_recuenta_un_grupo_terminado(cliente, proyecto):
    importar(cliente, proyecto["id"])
    con = cliente.app.state.con
    con.execute("UPDATE articulo SET grupo = 'G1'")
    con.commit()
    ids = [f["id"] for f in con.execute("SELECT id FROM articulo ORDER BY id").fetchall()]
    url = f"/api/proyectos/{proyecto['id']}/pasadas"

    respuesta = cliente.post(url, json={"articulo_ids": ids[:1]})

    assert respuesta.status_code == 400
    assert "G1 (faltan" in respuesta.json()["detail"]


def test_marcar_para_ajuste_cuenta_en_el_tablero_mientras_haya_diferencia(cliente, proyecto):
    importar(cliente, proyecto["id"])
    con = cliente.app.state.con
    articulo = con.execute("SELECT id FROM articulo ORDER BY id LIMIT 1").fetchone()["id"]
    url = f"/api/proyectos/{proyecto['id']}/ajuste/{articulo}"

    assert cliente.put(url, json={"marcado": True}).status_code == 200

    datos = cliente.get(f"/api/proyectos/{proyecto['id']}/tablero").json()
    assert [f["marcado_ajuste"] for f in datos["filas"] if f["id"] == articulo] == [True]
    # Sin contar no hay diferencia que ajustar.
    assert datos["resumen"]["para_ajuste"] == 0

    assert cliente.put(url, json={"marcado": False}).status_code == 200
    assert con.execute("SELECT COUNT(*) FROM ajuste").fetchone()[0] == 0
    assert cliente.put(url, json={"marcado": "si"}).status_code == 400
    ajeno = f"/api/proyectos/{proyecto['id']}/ajuste/999999"
    assert cliente.put(ajeno, json={"marcado": True}).status_code == 404


def test_a_un_recuento_abierto_se_le_suman_articulos(cliente, proyecto):
    importar(cliente, proyecto["id"])
    con = cliente.app.state.con
    con.execute("UPDATE articulo SET grupo = NULL")
    con.commit()
    ids = [f["id"] for f in con.execute("SELECT id FROM articulo ORDER BY id").fetchall()]
    base = f"/api/proyectos/{proyecto['id']}/pasadas"
    recuento = cliente.post(base, json={"articulo_ids": ids[:1]}).json()["id"]
    url = f"{base}/{recuento}/articulos"

    respuesta = cliente.post(url, json={"articulo_ids": ids[:2]})

    assert respuesta.json() == {"cantidad_sku": 2}
    assert [a["id"] for a in cliente.get(url).json()] and not any(
        a["contado"] for a in cliente.get(url).json()
    )
    assert cliente.post(url, json={"articulo_ids": [999999]}).status_code == 400
    assert cliente.post(f"{base}/1/articulos", json={"articulo_ids": ids}).status_code == 400


def test_dos_operarios_pueden_recontar_la_misma_ubicacion(cliente, proyecto):
    importar(cliente, proyecto["id"])
    con = cliente.app.state.con
    con.execute("UPDATE articulo SET grupo = NULL")
    con.commit()
    articulo = con.execute("SELECT id, ubicacion FROM articulo LIMIT 1").fetchone()
    recuento = cliente.post(
        f"/api/proyectos/{proyecto['id']}/pasadas",
        json={"articulo_ids": [articulo["id"]]},
    ).json()["id"]

    for nombre in ("Pablo", "Andrea"):
        operario = cliente.post("/api/operarios", json={"nombre": nombre}).json()
        respuesta = cliente.put(
            f"/api/proyectos/{proyecto['id']}/operarios/{operario['id']}/asignacion",
            json={"ubicaciones": [articulo["ubicacion"] or "P-1"], "pasada_id": recuento},
        )
        assert respuesta.status_code == 200


def test_lo_marcado_para_ajuste_pasa_a_estado_ajuste_y_se_puede_filtrar(cliente, proyecto):
    importar(cliente, proyecto["id"])
    con = cliente.app.state.con
    articulo = con.execute("SELECT id FROM articulo ORDER BY id LIMIT 1").fetchone()["id"]
    con.execute("UPDATE articulo SET grupo = 'CABLES'")
    con.execute("UPDATE articulo SET grupo = 'MOTORES' WHERE id = ?", (articulo,))
    con.execute("INSERT INTO ajuste (articulo_id, fecha) VALUES (?, 'hoy')", (articulo,))
    con.commit()
    url = f"/api/proyectos/{proyecto['id']}/tablero"

    # Sin contar sigue sin contar: el ajuste solo pisa lo que está fuera de tolerancia.
    assert cliente.get(url, params={"estado": "AJUSTE"}).json()["filas"] == []

    ambos = cliente.get(url, params={"grupo": "CABLES\x1fMOTORES"}).json()
    uno = cliente.get(url, params={"grupo": "MOTORES"}).json()
    assert len(ambos["filas"]) == con.execute("SELECT COUNT(*) FROM articulo").fetchone()[0]
    assert [f["id"] for f in uno["filas"]] == [articulo]
    assert uno["grupos"] == ["CABLES", "MOTORES"]
