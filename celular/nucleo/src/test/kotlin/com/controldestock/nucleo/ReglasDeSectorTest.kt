package com.controldestock.nucleo

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ReglasDeSectorTest {

    private val yo = OperarioActual(id = 7, nombre = "Pablo")

    private fun ajeno(
        articuloId: Int, uuid: String, operarioId: Int, nombre: String, cantidad: Int? = null,
    ) = ContadoEnPasada(articuloId, uuid, operarioId, nombre, cantidad)

    private fun local(
        articuloId: Int, uuid: String, anula: String? = null,
        estado: EstadoSync = EstadoSync.PENDIENTE, pasadaId: Int = 1,
    ) = ConteoParaLista(articuloId, uuid, 1000, anula, estado, pasadaId)

    // --- solo se cuenta el sector asignado ---

    @Test
    fun `un articulo de una ubicacion asignada se puede contar`() {
        assertEquals(Sector.Ok, ReglasDeSector.puedeContar("W1-A0", listOf("W1-A0", "W1-B6")))
    }

    @Test
    fun `un articulo de otra ubicacion no es del sector`() {
        assertEquals(
            Sector.OtroSector("W2-C1"),
            ReglasDeSector.puedeContar("W2-C1", listOf("W1-A0")),
        )
    }

    @Test
    fun `sin sectores asignados no se cuenta nada`() {
        assertEquals(Sector.SinSectores, ReglasDeSector.puedeContar("W1-A0", emptyList()))
    }

    @Test
    fun `un articulo sin ubicacion no se bloquea`() {
        assertEquals(Sector.Ok, ReglasDeSector.puedeContar(null, listOf("W1-A0")))
    }

    // --- ya contado ---

    @Test
    fun `nada contado devuelve null`() {
        assertNull(ReglasDeSector.yaContado(1, emptyList(), emptyList(), yo, 1))
    }

    @Test
    fun `contado por otro operario dice quien`() {
        val r = ReglasDeSector.yaContado(1, listOf(ajeno(1, "u1", 3, "Juan")), emptyList(), yo, 1)

        assertEquals(YaContado(otros = listOf("Juan"), yo = false, uuids = listOf("u1")), r)
    }

    @Test
    fun `contado por el mismo operario aunque no haya subido`() {
        val r = ReglasDeSector.yaContado(1, emptyList(), listOf(local(1, "mio")), yo, 1)

        assertEquals(YaContado(otros = emptyList(), yo = true, uuids = listOf("mio")), r)
    }

    @Test
    fun `lo mio que ya subio figura una sola vez`() {
        val r = ReglasDeSector.yaContado(
            1, listOf(ajeno(1, "mio", 7, "Pablo")),
            listOf(local(1, "mio", estado = EstadoSync.ENVIADO)), yo, 1,
        )

        assertEquals(YaContado(emptyList(), true, listOf("mio")), r)
    }

    @Test
    fun `otro y yo se informan los dos`() {
        val r = ReglasDeSector.yaContado(
            1, listOf(ajeno(1, "u1", 3, "Juan"), ajeno(1, "u1b", 3, "Juan")),
            listOf(local(1, "mio")), yo, 1,
        )

        assertEquals(YaContado(listOf("Juan"), true, listOf("u1", "u1b", "mio")), r)
    }

    // --- cantidad del compañero, solo cuando comparten sector ---
    // El servidor manda `cantidad` en ContadoEnPasada únicamente si la
    // ubicación del artículo también es propia de quien pregunta (ver
    // contados_en_pasada en el servidor). Acá no hay que decidir eso de
    // nuevo: alcanza con sumar lo que venga.

    @Test
    fun `sin compartir sector no hay cantidad que sumar`() {
        val r = ReglasDeSector.yaContado(1, listOf(ajeno(1, "u1", 3, "Juan")), emptyList(), yo, 1)

        assertNull(r!!.cantidadDeOtros)
    }

    @Test
    fun `compartiendo sector la cantidad del companero viaja para poder sumarla`() {
        val r = ReglasDeSector.yaContado(
            1, listOf(ajeno(1, "u1", 3, "Juan", cantidad = 10000)), emptyList(), yo, 1,
        )

        assertEquals(10000, r!!.cantidadDeOtros)
    }

    @Test
    fun `dos companeros contaron lo mismo articulo se suman sus cantidades`() {
        val r = ReglasDeSector.yaContado(
            1,
            listOf(
                ajeno(1, "u1", 3, "Juan", cantidad = 10000),
                ajeno(1, "u2", 4, "Maria", cantidad = 5000),
            ),
            emptyList(), yo, 1,
        )

        assertEquals(15000, r!!.cantidadDeOtros)
    }

    @Test
    fun `lo mio no suma a cantidadDeOtros ya lo se, no hace falta que me lo digan`() {
        val r = ReglasDeSector.yaContado(
            1, listOf(ajeno(1, "u1", 3, "Juan", cantidad = 10000)), listOf(local(1, "mio")), yo, 1,
        )

        assertTrue(r!!.yo)
        assertEquals(10000, r.cantidadDeOtros)
    }

    @Test
    fun `un conteo que ya anule aca no cuenta`() {
        val r = ReglasDeSector.yaContado(
            1, listOf(ajeno(1, "u1", 3, "Juan")), listOf(local(1, "anula-1", anula = "u1")), yo, 1,
        )

        assertNull(r)
    }

    @Test
    fun `lo rechazado y lo de otra pasada o de otro articulo no cuenta`() {
        val r = ReglasDeSector.yaContado(
            1, listOf(ajeno(2, "otro-articulo", 3, "Juan")),
            listOf(local(1, "rechazado", estado = EstadoSync.RECHAZADO), local(1, "vieja", pasadaId = 0)),
            yo, 1,
        )

        assertNull(r)
    }

    // --- avance en la lista ---

    @Test
    fun `lo contado por otro figura hecho sin cantidad y entra en el avance`() {
        val articulos = listOf(
            ArticuloParaLista(1, 1, "S1", "Uno", "A", "UN", listOf("S1")),
            ArticuloParaLista(2, 2, "S2", "Dos", "A", "UN", listOf("S2")),
            ArticuloParaLista(3, 3, "S3", "Tres", "B", "UN", listOf("S3")),
            ArticuloParaLista(4, 4, "S4", "Cuatro", "Z", "UN", listOf("S4")),
        )

        val lista = ListaAsignada.armar(
            asignadas = listOf("A", "B"), articulos = articulos,
            conteos = listOf(ConteoParaLista(1, "u1", 1000, null, EstadoSync.PENDIENTE, 1)),
            pasadaActivaId = 1, articulosContadosPorOtros = setOf(3),
        )

        val renglonOtro = lista[1].renglones.single()
        assertTrue(renglonOtro.fueContado)
        assertNull(renglonOtro.contado)
        assertTrue(renglonOtro.porOtro)
        assertEquals(AvanceTotal(total = 3, contados = 2, porContar = 1), ListaAsignada.resumen(lista))
    }

    @Test
    fun `el resumen sin sectores es todo cero`() {
        assertEquals(AvanceTotal(0, 0, 0), ListaAsignada.resumen(emptyList()))
    }

    // --- corregir ---

    @Test
    fun `corregir genera una anulacion por cada conteo vigente`() {
        val reloj = object : Reloj { override fun ahora() = "2026-12-20T10:00:00Z" }

        val eventos = ReglasDeSector.eventosDeCorreccion(listOf("u1", "mio"), "G-1", 5, reloj)

        assertEquals(listOf("u1", "mio"), eventos.map { it.anulaUuid })
        assertTrue(eventos.all { it.cantidad == 0 && it.articuloId == 5 && it.codigo == "G-1" })
        assertEquals(2, eventos.map { it.uuid }.toSet().size)
    }
}
