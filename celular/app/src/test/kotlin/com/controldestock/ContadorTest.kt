package com.controldestock

import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import com.controldestock.datos.ArticuloEntidad
import com.controldestock.datos.BaseLocal
import com.controldestock.datos.CodigoEntidad
import com.controldestock.datos.ContadoAjenoEntidad
import com.controldestock.datos.UnidadEntidad
import com.controldestock.datos.VinculacionEntidad
import com.controldestock.datos.textoDeBusqueda
import com.controldestock.nucleo.EstadoSync
import com.controldestock.nucleo.Sector
import com.controldestock.nucleo.YaContado
import com.controldestock.nucleo.Reloj
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

class RelojDeContador(private val instante: String) : Reloj {
    override fun ahora() = instante
}

@RunWith(RobolectricTestRunner::class)
class ContadorTest {

    private lateinit var base: BaseLocal
    private val reloj = RelojDeContador("2026-08-12T10:00:00Z")

    @Before
    fun preparar() = runTest {
        base = Room.inMemoryDatabaseBuilder(
            ApplicationProvider.getApplicationContext(),
            BaseLocal::class.java,
        ).build()

        base.maestroDao().reemplazarMaestro(
            articulos = listOf(
                ArticuloEntidad(
                    id = 1, idOrden = 1, sku = "A-1", descripcion = "Fideos",
                    unidad = "UN", ubicacion = "P-1", pasadaNumero = 1, proyectoId = 1,
                    busqueda = textoDeBusqueda("Fideos", "A-1", "P-1"),
                ),
                ArticuloEntidad(
                    id = 2, idOrden = 2, sku = "A-2", descripcion = "Harina",
                    unidad = "KG", ubicacion = "P-2", pasadaNumero = 1, proyectoId = 1,
                    busqueda = textoDeBusqueda("Harina", "A-2", "P-2"),
                ),
            ),
            codigos = listOf(CodigoEntidad("7790001", 1), CodigoEntidad("7790002", 2)),
            unidades = listOf(
                UnidadEntidad("UN", "Unidad", 0),
                UnidadEntidad("KG", "Kilogramo", 1),
            ),
        )
    }

    @After
    fun terminar() = base.close()

    private fun contador() = Contador(base, reloj)

    @Test
    fun `encuentra el articulo por el codigo escaneado`() = runTest {
        val hallazgo = contador().buscar("7790001")

        assertTrue(hallazgo is Hallazgo.Encontrado)
        assertEquals("Fideos", (hallazgo as Hallazgo.Encontrado).articulo.descripcion)
    }

    @Test
    fun `dice si la unidad admite decimales`() = runTest {
        // Es lo que decide si medio kilo se carga sin preguntar o pide
        // confirmación.
        val fideos = contador().buscar("7790001") as Hallazgo.Encontrado
        val harina = contador().buscar("7790002") as Hallazgo.Encontrado

        assertEquals(false, fideos.admiteDecimales)
        assertEquals(true, harina.admiteDecimales)
    }

    @Test
    fun `un codigo que no esta en el maestro se reporta como desconocido`() = runTest {
        val hallazgo = contador().buscar("no-existe")

        assertEquals(Hallazgo.Desconocido("no-existe"), hallazgo)
    }

    @Test
    fun `una unidad que no esta en el catalogo no rompe el escaneo`() = runTest {
        // El maestro puede traer una unidad que no bajó: no se puede dejar al
        // operario sin poder contar por eso.
        base.maestroDao().insertarArticulos(
            listOf(
                ArticuloEntidad(
                    id = 3, idOrden = 3, sku = "A-3", descripcion = "Raro",
                    unidad = "XX", ubicacion = null, pasadaNumero = 1, proyectoId = 1,
                    busqueda = textoDeBusqueda("Raro", "A-3", null),
                ),
            ),
        )
        base.maestroDao().insertarCodigos(listOf(CodigoEntidad("7790003", 3)))

        val hallazgo = contador().buscar("7790003") as Hallazgo.Encontrado

        assertEquals(false, hallazgo.admiteDecimales)
    }

    @Test
    fun `registrar guarda el conteo pendiente en la base local`() = runTest {
        val articulo = (contador().buscar("7790001") as Hallazgo.Encontrado).articulo

        contador().registrar(articulo, 48000, null, null)

        val guardado = base.conteoDao().todos().single()
        assertEquals(48000, guardado.cantidad)
        assertEquals("7790001", guardado.codigo)
        assertEquals(EstadoSync.PENDIENTE, guardado.estadoSync)
        assertEquals("2026-08-12T10:00:00Z", guardado.timestampDispositivo)
    }

    @Test
    fun `el conteo viaja con un codigo de barras real y no con el sku`() = runTest {
        // El servidor resuelve solo por código de barras. Mandar el SKU falla
        // en los artículos que tienen un código propio distinto.
        val articulo = (contador().buscar("7790001") as Hallazgo.Encontrado).articulo

        contador().registrar(articulo, 1000, null, null)

        assertEquals("7790001", base.conteoDao().todos().single().codigo)
    }

    @Test
    fun `guarda la ubicacion real y las observaciones cuando las hay`() = runTest {
        val articulo = (contador().buscar("7790001") as Hallazgo.Encontrado).articulo

        contador().registrar(articulo, 1000, "P-9", "Estaba en otro estante")

        val guardado = base.conteoDao().todos().single()
        assertEquals("P-9", guardado.ubicacionReal)
        assertEquals("Estaba en otro estante", guardado.observaciones)
    }

    @Test
    fun `el conteo queda atado al proyecto del maestro`() = runTest {
        val articulo = (contador().buscar("7790001") as Hallazgo.Encontrado).articulo

        contador().registrar(articulo, 1000, null, null)

        assertEquals(1, base.conteoDao().todos().single().proyectoId)
    }

    @Test
    fun `dos escaneos del mismo articulo son dos conteos`() = runTest {
        // Dentro de una pasada los conteos suman: el mismo producto puede
        // estar en dos estantes.
        val articulo = (contador().buscar("7790001") as Hallazgo.Encontrado).articulo

        contador().registrar(articulo, 1000, null, null)
        contador().registrar(articulo, 2000, null, null)

        assertEquals(2, base.conteoDao().todos().size)
    }

    @Test
    fun `las ubicaciones del maestro estan disponibles para corregir`() = runTest {
        assertEquals(listOf("P-1", "P-2"), contador().ubicaciones())
    }

    @Test
    fun `el alta deja el articulo, su codigo y su primer conteo`() = runTest {
        val articulo = contador().darDeAlta(
            codigo = "7790999", descripcion = "Pack por 6", unidad = "UN",
            ubicacion = "P-3", milesimas = 6000, observaciones = null,
        )

        assertEquals("Pack por 6", base.maestroDao().porCodigo("7790999")?.descripcion)
        val conteo = base.conteoDao().todos().single()
        assertEquals("7790999", conteo.codigo)
        assertEquals(6000, conteo.cantidad)
        assertEquals(articulo.id, conteo.articuloId)
    }

    @Test
    fun `el articulo dado de alta queda pendiente de crearse en el servidor`() = runTest {
        contador().darDeAlta("7790999", "Pack por 6", "UN", null, 6000, null)

        val pendiente = base.maestroDao().altasPendientes().single()
        assertEquals("Pack por 6", pendiente.descripcion)
        assertEquals(EstadoSync.PENDIENTE.name, pendiente.estadoAlta)
    }

    @Test
    fun `el id del articulo dado de alta no pisa a ninguno del maestro`() = runTest {
        // Los del servidor son positivos. Sin esto, bajar el maestro de nuevo
        // reemplazaría el artículo nuevo por otro con el mismo número.
        val articulo = contador().darDeAlta("7790999", "Pack por 6", "UN", null, 6000, null)

        assertTrue("el id tiene que ser negativo: ${articulo.id}", articulo.id < 0)
    }

    @Test
    fun `el segundo escaneo del producto recien dado de alta ya lo encuentra`() = runTest {
        // Es lo que hace que en una estantería de packs iguales el operario
        // escriba la descripción una sola vez.
        contador().darDeAlta("7790999", "Pack por 6", "UN", null, 6000, null)

        val hallazgo = contador().buscar("7790999")

        assertTrue(hallazgo is Hallazgo.Encontrado)
        assertEquals("Pack por 6", (hallazgo as Hallazgo.Encontrado).articulo.descripcion)
    }

    @Test
    fun `el alta respeta la unidad elegida y si admite decimales`() = runTest {
        contador().darDeAlta("7790999", "Harina suelta", "KG", null, 3500, null)

        val hallazgo = contador().buscar("7790999") as Hallazgo.Encontrado

        assertEquals("KG", hallazgo.articulo.unidad)
        assertEquals(true, hallazgo.admiteDecimales)
    }

    @Test
    fun `el alta queda atada al proyecto y a la pasada del celular`() = runTest {
        base.vinculacionDao().guardar(
            VinculacionEntidad(
                url = "http://172.16.11.12:8000", token = "abc",
                operarioId = 1, operarioNombre = "Juan", proyectoId = 7,
                pasadaId = 3, pasadaNumero = 2, pasadaEtiqueta = "Conteo 2",
            ),
        )

        val articulo = contador().darDeAlta("7790999", "Pack por 6", "UN", null, 6000, null)

        assertEquals(7, articulo.proyectoId)
        assertEquals(2, articulo.pasadaNumero)
        assertEquals(7, base.conteoDao().todos().single().proyectoId)
    }

    @Test
    fun `fuera de un recuento parcial cualquier articulo del maestro se encuentra`() = runTest {
        val hallazgo = contador().buscar("7790001")

        assertTrue(hallazgo is Hallazgo.Encontrado)
    }

    @Test
    fun `dentro de un recuento parcial un articulo no permitido queda fuera de pasada`() = runTest {
        base.vinculacionDao().guardar(
            VinculacionEntidad(
                url = "http://172.16.11.12:8000", token = "abc",
                operarioId = 1, operarioNombre = "Juan", proyectoId = 1,
                pasadaId = 2, pasadaNumero = 2, pasadaEtiqueta = "Conteo 2",
                esParcial = true,
            ),
        )
        base.pasadaItemDao().reemplazar(listOf(2)) // solo Harina, no Fideos

        val hallazgo = contador().buscar("7790001")

        assertEquals(Hallazgo.FueraDePasada("7790001", "Fideos"), hallazgo)
    }

    @Test
    fun `dentro de un recuento parcial un articulo permitido se encuentra igual`() = runTest {
        base.vinculacionDao().guardar(
            VinculacionEntidad(
                url = "http://172.16.11.12:8000", token = "abc",
                operarioId = 1, operarioNombre = "Juan", proyectoId = 1,
                pasadaId = 2, pasadaNumero = 2, pasadaEtiqueta = "Conteo 2",
                esParcial = true,
            ),
        )
        base.pasadaItemDao().reemplazar(listOf(1)) // Fideos sí está

        val hallazgo = contador().buscar("7790001")

        assertTrue(hallazgo is Hallazgo.Encontrado)
    }

    @Test
    fun `el conteo queda atado a la pasada activa del celular`() = runTest {
        base.vinculacionDao().guardar(
            VinculacionEntidad(
                url = "http://172.16.11.12:8000", token = "abc",
                operarioId = 1, operarioNombre = "Juan", proyectoId = 1,
                pasadaId = 5, pasadaNumero = 2, pasadaEtiqueta = "Conteo 2",
            ),
        )
        val articulo = (contador().buscar("7790001") as Hallazgo.Encontrado).articulo

        contador().registrar(articulo, 1000, null, null)

        assertEquals(5, base.conteoDao().todos().single().pasadaId)
    }

    @Test
    fun `los conteos de un articulo se pueden leer para avisar de repetidos`() = runTest {
        // Tres conteos y no uno: con uno solo, leer la tabla entera y sin
        // ordenar pasaría igual. Quien avisa del repetido se queda con el
        // último de la lista, así que si viniera al revés le diría al
        // operario la cantidad y la hora del conteo más viejo, y si viniera
        // sin filtrar, las de un producto que no tiene en la mano.
        val fideos = (contador().buscar("7790001") as Hallazgo.Encontrado).articulo
        val harina = (contador().buscar("7790002") as Hallazgo.Encontrado).articulo
        contador().registrar(fideos, 24000, null, null)
        contador().registrar(harina, 99000, null, null)
        contador().registrar(fideos, 12000, null, null)

        val previos = contador().conteosDe(fideos)

        assertEquals(2, previos.size)
        assertEquals(listOf(24000, 12000), previos.map { it.evento.cantidad })
        assertTrue(
            "no puede traer el conteo de otro artículo",
            previos.none { it.evento.codigo == "7790002" },
        )
    }

    @Test
    fun `buscarPorId encuentra el articulo por su id`() = runTest {
        val hallazgo = contador().buscarPorId(1)

        assertEquals("Fideos", hallazgo?.articulo?.descripcion)
    }

    @Test
    fun `buscarPorId devuelve null si el articulo no existe`() = runTest {
        assertEquals(null, contador().buscarPorId(999))
    }

    @Test
    fun `buscarPorId respeta el recuento parcial`() = runTest {
        base.vinculacionDao().guardar(
            VinculacionEntidad(
                url = "http://172.16.11.12:8000", token = "abc",
                operarioId = 1, operarioNombre = "Juan", proyectoId = 1,
                pasadaId = 2, pasadaNumero = 2, pasadaEtiqueta = "Conteo 2",
                esParcial = true,
            ),
        )
        base.pasadaItemDao().reemplazar(listOf(2)) // solo Harina, no Fideos

        assertEquals(null, contador().buscarPorId(1))
    }

    @Test
    fun `el alta rapida nace marcada como agregado`() = runTest {
        contador().darDeAlta("7790999", "Pack por 6", "UN", null, 6000, null)

        val nuevo = base.maestroDao().porCodigo("7790999")
        assertEquals("alta_rapida", nuevo?.origen)
    }

    @Test
    fun `buscarTexto encuentra por descripcion`() = runTest {
        val resultados = contador().buscarTexto("fide")

        assertEquals(1, resultados.size)
        assertEquals("Fideos", resultados[0].articulo.descripcion)
    }

    @Test
    fun `buscarTexto encuentra por sku`() = runTest {
        val resultados = contador().buscarTexto("A-2")

        assertEquals("Harina", resultados.single().articulo.descripcion)
    }

    @Test
    fun `buscarTexto sin coincidencias devuelve lista vacia`() = runTest {
        assertTrue(contador().buscarTexto("no existe nada con esto").isEmpty())
    }

    @Test
    fun `buscarTexto no trae lo que quedo fuera de un recuento parcial`() = runTest {
        base.vinculacionDao().guardar(
            VinculacionEntidad(
                url = "http://172.16.11.12:8000", token = "abc",
                operarioId = 1, operarioNombre = "Juan", proyectoId = 1,
                pasadaId = 2, pasadaNumero = 2, pasadaEtiqueta = "Conteo 2",
                esParcial = true,
            ),
        )
        base.pasadaItemDao().reemplazar(listOf(2)) // solo Harina, no Fideos

        assertTrue(contador().buscarTexto("fide").isEmpty())
    }

    // --- Un mismo código en varias líneas (otra ubicación o condición) ---

    private suspend fun compartirCodigo() {
        base.maestroDao().insertarArticulos(
            listOf(
                ArticuloEntidad(
                    id = 10, idOrden = 20, sku = "G-1|B-02|NORMAL", descripcion = "Pieza",
                    unidad = "UN", ubicacion = "B-02", pasadaNumero = 1, proyectoId = 1,
                    busqueda = textoDeBusqueda("Pieza", "G-1|B-02|NORMAL", "B-02"),
                ),
                ArticuloEntidad(
                    id = 11, idOrden = 10, sku = "G-1|A-01|NORMAL", descripcion = "Pieza",
                    unidad = "UN", ubicacion = "A-01", pasadaNumero = 1, proyectoId = 1,
                    busqueda = textoDeBusqueda("Pieza", "G-1|A-01|NORMAL", "A-01"),
                ),
            ),
        )
        base.maestroDao().insertarCodigos(listOf(CodigoEntidad("G-1", 10), CodigoEntidad("G-1", 11)))
    }

    @Test
    fun `un codigo en varias lineas ofrece todas en el orden del recorrido`() = runTest {
        compartirCodigo()

        val hallazgo = contador().buscar("G-1")

        assertTrue(hallazgo is Hallazgo.Varios)
        assertEquals(listOf(11, 10), (hallazgo as Hallazgo.Varios).opciones.map { it.articulo.id })
        assertEquals("G-1", hallazgo.codigo)
    }

    @Test
    fun `en un recuento parcial solo se ofrecen las lineas marcadas`() = runTest {
        compartirCodigo()
        base.vinculacionDao().guardar(
                        VinculacionEntidad(
                url = "http://172.16.11.12:8000", token = "abc",
                operarioId = 1, operarioNombre = "Juan", proyectoId = 1,
                pasadaId = 2, pasadaNumero = 2, pasadaEtiqueta = "Conteo 2",
                esParcial = true,
            ),
        )
        base.pasadaItemDao().reemplazar(listOf(10))

        val hallazgo = contador().buscar("G-1")

        assertEquals(10, (hallazgo as Hallazgo.Encontrado).articulo.id)
    }

    @Test
    fun `el conteo de un articulo del servidor viaja con su id`() = runTest {
        compartirCodigo()
        val articulo = base.maestroDao().porId(10)!!

        contador().registrar(articulo, 1000, null, null)

        assertEquals(10, base.conteoDao().todos().single().aEvento().articuloId)
    }

    @Test
    fun `un alta pendiente no manda un id provisional`() = runTest {
        val alta = contador().darDeAlta("999", "Nuevo", "UN", null, 1000, null)

        assertTrue(alta.id < 0)
        assertEquals(null, base.conteoDao().todos().single().aEvento().articuloId)
    }

    // --- solo el sector asignado, y lo ya contado no se pisa ---

    private suspend fun vincularComoPablo() {
        base.vinculacionDao().guardar(
            VinculacionEntidad(
                url = "http://x", token = "t", operarioId = 7, operarioNombre = "Pablo",
                proyectoId = 1, pasadaId = 1, pasadaNumero = 1, pasadaEtiqueta = "Conteo 1",
            ),
        )
    }

    private suspend fun fideos() = base.maestroDao().porId(1)!!

    @Test
    fun `sin sectores asignados no se puede contar`() = runTest {
        vincularComoPablo()

        assertEquals(Veredicto.Bloqueado(Sector.SinSectores), contador().verificar(fideos()))
    }

    @Test
    fun `un articulo de otro sector queda bloqueado`() = runTest {
        vincularComoPablo()
        base.asignacionDao().reemplazar(listOf("P-2"))

        assertEquals(Veredicto.Bloqueado(Sector.OtroSector("P-1")), contador().verificar(fideos()))
    }

    @Test
    fun `un articulo del sector sin nada contado queda libre`() = runTest {
        vincularComoPablo()
        base.asignacionDao().reemplazar(listOf("P-1"))

        assertEquals(Veredicto.Libre, contador().verificar(fideos()))
    }

    @Test
    fun `un articulo contado por otro pide corregir y dice quien`() = runTest {
        vincularComoPablo()
        base.asignacionDao().reemplazar(listOf("P-1"))
        base.contadoAjenoDao().reemplazar(listOf(ContadoAjenoEntidad("u-juan", 1, 3, "Juan")))

        assertEquals(
            Veredicto.PideCorregir(YaContado(listOf("Juan"), false, listOf("u-juan"))),
            contador().verificar(fideos()),
        )
    }

    @Test
    fun `un articulo que ya conte yo pide corregir`() = runTest {
        vincularComoPablo()
        base.asignacionDao().reemplazar(listOf("P-1"))
        contador().registrar(fideos(), 5000, null, null)

        val veredicto = contador().verificar(fideos()) as Veredicto.PideCorregir

        assertTrue(veredicto.previo.yo)
        assertEquals(1, veredicto.previo.uuids.size)
    }

    @Test
    fun `corregir anula lo anterior y deja lo nuevo como vigente`() = runTest {
        vincularComoPablo()
        base.asignacionDao().reemplazar(listOf("P-1"))
        base.contadoAjenoDao().reemplazar(listOf(ContadoAjenoEntidad("u-juan", 1, 3, "Juan")))

        contador().registrar(fideos(), 9000, null, null, corrigiendo = listOf("u-juan"))

        val guardados = base.conteoDao().todos()
        assertEquals(2, guardados.size)
        val anulacion = guardados.single { it.anulaUuid != null }
        assertEquals("u-juan", anulacion.anulaUuid)
        assertEquals(0, anulacion.cantidad)
        assertEquals(1, anulacion.articuloId)
        assertEquals(9000, guardados.single { it.anulaUuid == null }.cantidad)
        // Ya no figura como contado: el conteo de Juan quedó anulado.
        assertEquals(
            YaContado(emptyList(), true, listOf(guardados.single { it.anulaUuid == null }.uuid)),
            (contador().verificar(fideos()) as Veredicto.PideCorregir).previo,
        )
    }
}
