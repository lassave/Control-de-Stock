"""Importación del maestro de artículos desde el CSV o Excel del ERP.

El mapeo de columnas se resuelve en pantalla y no en código: cada cliente
exporta con nombres y orden distintos, y tocar el código en cada
instalación no escala.
"""

from app import cantidades, reloj
from app.servicios import lectura_archivo

CAMPOS = [
    "id_orden", "tipo", "material", "sku", "descripcion", "grupo",
    "ubicacion", "unidad", "stock_sistema", "costo_unitario", "codigo_barras",
]

CAMPOS_OBLIGATORIOS = ["sku", "descripcion"]


def previsualizar(contenido, cantidad=5):
    """Encabezados y primeras filas, para armar el mapeo en pantalla."""
    encabezados, filas = lectura_archivo.leer(contenido)
    return {"encabezados": encabezados, "filas": filas[:cantidad]}


def _validar_mapeo(mapeo, encabezados):
    faltantes = [campo for campo in CAMPOS_OBLIGATORIOS if not mapeo.get(campo)]
    if faltantes:
        raise ValueError(
            "Faltan campos obligatorios en el mapeo: " + ", ".join(faltantes)
        )

    for campo, encabezado in mapeo.items():
        if campo not in CAMPOS:
            raise ValueError(f"El campo «{campo}» no es mapeable")
        if encabezado and encabezado not in encabezados:
            raise ValueError(
                f"La columna «{encabezado}» no existe en el archivo"
            )


def importar(con, proyecto_id, contenido, mapeo, unidad_por_defecto="UN", clave=None):
    """Carga el maestro en el proyecto. Devuelve el resumen de lo importado.

    `clave` es una lista de columnas que, junto con el SKU, identifican cada
    línea: la misma pieza en dos ubicaciones o condiciones son dos artículos
    (SKU «G-1|A-01|NORMAL»), que pueden compartir el código de barras. Las
    filas idénticas, costo incluido, se suman; el costo nunca se promedia.
    """
    encabezados, filas = lectura_archivo.leer(contenido)
    _validar_mapeo(mapeo, encabezados)
    for columna in clave or []:
        if columna not in encabezados:
            raise ValueError(f"La columna «{columna}» no existe en el archivo")

    indice = {campo: encabezados.index(col) for campo, col in mapeo.items() if col}
    numeros = list(range(2, len(filas) + 2))
    avisos_de_clave = []
    if clave:
        encabezados, filas, numeros, avisos_de_clave = _aplicar_clave(
            encabezados, filas, indice, [encabezados.index(c) for c in clave],
        )
    ahora = reloj.ahora()

    # La unidad tiene clave foránea: una desconocida abortaría la importación
    # entera con un error de restricción, justo lo contrario de la regla de
    # que una celda mala no frena el archivo. Se validan acá y las que no
    # existen caen en la unidad por defecto, avisando.
    unidades = {fila["codigo"] for fila in con.execute("SELECT codigo FROM unidad")}
    if unidad_por_defecto not in unidades:
        raise ValueError(f"La unidad por defecto «{unidad_por_defecto}» no existe")

    config = {
        "indice": indice,
        "encabezados": encabezados,
        "unidad_por_defecto": unidad_por_defecto,
        "unidades": unidades,
        "ahora": ahora,
        # Piso para los números de orden que haya que inventar: por encima de
        # todos los que el archivo trae explícitos. Sin esto, una celda
        # ilegible en la primera fila recibe el 1 y choca con el 1 explícito
        # de la fila siguiente, dejando dos artículos con el mismo número.
        "piso_orden": _mayor_orden_del_archivo(filas, indice),
    }
    estado = {
        "resultado": {
            "importados": 0, "codigos": 0, "descartadas": [],
            "advertencias": avisos_de_clave,
        },
        "vistos": {},   # sku -> id_orden ya asignado
        "ordenes": set(),
    }

    # Toda la importación es una sola transacción: un maestro a medio cargar
    # es peor que ninguno, porque el tablero lo muestra como si estuviera
    # completo y los artículos que faltan aparecen como no contados.
    with con:
        for numero_fila, fila in zip(numeros, filas):
            _cargar_fila(con, proyecto_id, fila, numero_fila, config, estado)

    return estado["resultado"]


def _aplicar_clave(encabezados, filas, indice, columnas):
    """Arma el SKU de cada línea con las columnas de la clave y suma repetidas.

    La clave va en una columna nueva al final: el SKU original sigue siendo
    legible desde su columna, que puede ser también la del código de barras.

    Solo se suman las filas idénticas, costo incluido. Si la misma clave
    aparece con otro costo, es otra línea (SKU con «#2», «#3»…): el costo de
    cada fila es un dato del cliente y promediarlo lo inventa. El costo no
    entra en el SKU porque el SKU viaja a los celulares y el costo no.

    Devuelve (encabezados, filas, números de fila originales, advertencias).
    """
    posicion_sku = indice["sku"]
    posicion_stock = indice.get("stock_sistema")
    posicion_costo = indice.get("costo_unitario")
    indice["sku"] = len(encabezados)

    resultado, numeros, avisos = [], [], []
    por_clave_y_costo = {}   # (clave, costo) -> posición en `resultado`
    lineas_de_clave = {}     # clave -> cuántas líneas distintas lleva
    total_de_linea = {}      # posición -> milésimas acumuladas

    for numero, fila in enumerate(filas, start=2):
        sku = fila[posicion_sku]
        if not sku:
            resultado.append(fila + [""])   # se descarta después, con su aviso
            numeros.append(numero)
            continue

        base = "|".join([sku] + [fila[c] for c in columnas])
        costo = _como_centavos(fila, posicion_costo)
        stock = _como_milesimas(fila, posicion_stock) or 0

        posicion = por_clave_y_costo.get((base, costo))
        if posicion is None:
            repeticion = lineas_de_clave.get(base, 0) + 1
            lineas_de_clave[base] = repeticion
            clave = base if repeticion == 1 else f"{base}#{repeticion}"
            posicion = len(resultado)
            por_clave_y_costo[(base, costo)] = posicion
            total_de_linea[posicion] = stock
            resultado.append(fila + [clave])
            numeros.append(numero)
            continue

        total_de_linea[posicion] += stock
        avisos.append({
            "fila": numero,
            "motivo": f"Se sumó a la línea «{resultado[posicion][-1]}» que ya estaba "
                      f"en la fila {numeros[posicion]}",
        })

    for posicion, total in total_de_linea.items():
        fila = resultado[posicion]
        if posicion_stock is not None and _como_milesimas(fila, posicion_stock) is not None:
            fila[posicion_stock] = cantidades.a_texto(total)

    return encabezados + ["«clave»"], resultado, numeros, avisos


def _como_milesimas(fila, posicion):
    if posicion is None or not fila[posicion]:
        return None
    try:
        return cantidades.a_milesimas(fila[posicion])
    except ValueError:
        return None


def _como_centavos(fila, posicion):
    if posicion is None or not fila[posicion]:
        return None
    try:
        return cantidades.a_centavos(fila[posicion])
    except ValueError:
        return None


def _mayor_orden_del_archivo(filas, indice):
    """El mayor número de orden que el archivo trae escrito, o 0."""
    posicion = indice.get("id_orden")
    if posicion is None:
        return 0

    mayor = 0
    for fila in filas:
        try:
            mayor = max(mayor, int(fila[posicion]))
        except (ValueError, IndexError):
            continue
    return mayor


def _cargar_fila(con, proyecto_id, fila, numero_fila, config, estado):
    """Carga una fila del maestro, acumulando los avisos en `estado`."""
    indice = config["indice"]
    encabezados = config["encabezados"]
    unidad_por_defecto = config["unidad_por_defecto"]
    unidades = config["unidades"]
    ahora = config["ahora"]

    resultado = estado["resultado"]
    vistos = estado["vistos"]
    ordenes = estado["ordenes"]
    descartadas = resultado["descartadas"]
    advertencias = resultado["advertencias"]

    def valor(campo):
        posicion = indice.get(campo)
        return fila[posicion] if posicion is not None else ""

    if len(fila) > len(encabezados):
        # Suele delatar una comilla sin cerrar o un separador dentro de un
        # campo. Se avisa y se sigue: el mapeo usa las columnas por posición.
        advertencias.append({
            "fila": numero_fila,
            "motivo": "Tiene más columnas que el encabezado",
        })

    sku = valor("sku")
    if not sku:
        descartadas.append({"fila": numero_fila, "motivo": "Sin SKU"})
        return

    repetido = sku in vistos
    if repetido:
        # El upsert deja la última, que es el comportamiento razonable, pero
        # el archivo trae un problema que conviene mirar.
        advertencias.append({
            "fila": numero_fila,
            "motivo": f"El SKU «{sku}» aparece más de una vez; queda el último",
        })

    descripcion = valor("descripcion")
    if not descripcion:
        advertencias.append({
            "fila": numero_fila,
            "motivo": "Sin descripción; se usó el SKU",
        })
        descripcion = sku

    # El correlativo sale de los números ya asignados y del mayor que trae el
    # archivo, no de la cantidad de importados: si no, una fila repetida
    # vuelve a consumir un número y dos artículos distintos terminan con el
    # mismo id_orden, que es el que define el orden de recorrido y de la
    # planilla del operario.
    siguiente_orden = max(max(ordenes, default=0), config["piso_orden"]) + 1

    if "id_orden" in indice:
        try:
            id_orden = int(valor("id_orden"))
        except ValueError:
            id_orden = siguiente_orden
            advertencias.append({
                "fila": numero_fila,
                "motivo": f"Número de orden inválido, se usó {id_orden}",
            })
    elif repetido:
        id_orden = vistos[sku]  # conserva el que ya tenía
    else:
        id_orden = siguiente_orden

    if id_orden in ordenes and not repetido:
        advertencias.append({
            "fila": numero_fila,
            "motivo": f"El número de orden {id_orden} ya lo usa otro artículo",
        })

    stock = 0
    if "stock_sistema" in indice:
        try:
            stock = cantidades.a_milesimas(valor("stock_sistema"))
        except ValueError:
            advertencias.append({
                "fila": numero_fila,
                "motivo": f"Stock «{valor('stock_sistema')}» inválido, se usó 0",
            })

    costo = None
    if "costo_unitario" in indice and valor("costo_unitario"):
        try:
            costo = cantidades.a_centavos(valor("costo_unitario"))
        except ValueError:
            advertencias.append({
                "fila": numero_fila,
                "motivo": f"Costo «{valor('costo_unitario')}» inválido, quedó vacío",
            })

    unidad = valor("unidad").upper() or unidad_por_defecto
    if unidad not in unidades:
        advertencias.append({
            "fila": numero_fila,
            "motivo": f"La unidad «{unidad}» no está en el catálogo; "
                      f"se usó {unidad_por_defecto}",
        })
        unidad = unidad_por_defecto

    con.execute(
        """
        INSERT INTO articulo (
            proyecto_id, id_orden, tipo, material, sku, descripcion, grupo,
            ubicacion, unidad, stock_sistema, costo_unitario, origen, creado_en
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'importado', ?)
        ON CONFLICT (proyecto_id, sku) DO UPDATE SET
            id_orden = excluded.id_orden,
            tipo = excluded.tipo,
            material = excluded.material,
            descripcion = excluded.descripcion,
            grupo = excluded.grupo,
            ubicacion = excluded.ubicacion,
            unidad = excluded.unidad,
            stock_sistema = excluded.stock_sistema,
            costo_unitario = excluded.costo_unitario
        """,
        (
            proyecto_id, id_orden, valor("tipo") or None, valor("material") or None,
            sku, descripcion, valor("grupo") or None, valor("ubicacion") or None,
            unidad, stock, costo, ahora,
        ),
    )

    # No se usa lastrowid: en un upsert que actualiza en vez de insertar,
    # SQLite deja el rowid del último INSERT exitoso, que puede ser de
    # otra fila. El SELECT por (proyecto_id, sku) siempre da el correcto.
    articulo_id = con.execute(
        "SELECT id FROM articulo WHERE proyecto_id = ? AND sku = ?",
        (proyecto_id, sku),
    ).fetchone()["id"]

    codigo = valor("codigo_barras") or sku
    ya_existe = con.execute(
        "SELECT 1 FROM codigo_barras WHERE articulo_id = ? AND codigo = ?",
        (articulo_id, codigo),
    ).fetchone()
    if not ya_existe:
        con.execute(
            "INSERT INTO codigo_barras (articulo_id, codigo) VALUES (?, ?)",
            (articulo_id, codigo),
        )
        resultado["codigos"] += 1

    if not repetido:
        resultado["importados"] += 1
    if repetido:
        ordenes.discard(vistos[sku])
    vistos[sku] = id_orden
    ordenes.add(id_orden)
