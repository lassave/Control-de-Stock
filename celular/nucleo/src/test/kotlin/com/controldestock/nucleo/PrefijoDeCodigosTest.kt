package com.controldestock.nucleo

import org.junit.Assert.assertEquals
import org.junit.Test

class PrefijoDeCodigosTest {

    @Test
    fun `codigos con una letra y un guion en comun dan ese prefijo`() {
        assertEquals("G-", PrefijoDeCodigos.de(listOf("G-042481", "G-042482", "G-418612")))
    }

    @Test
    fun `el prefijo no incluye los digitos`() {
        assertEquals("G-", PrefijoDeCodigos.de(listOf("G-042481")))
        assertEquals("ABC-", PrefijoDeCodigos.de(listOf("ABC-12-3", "ABC-12-4")))
    }

    @Test
    fun `codigos solo numericos no tienen prefijo`() {
        assertEquals("", PrefijoDeCodigos.de(listOf("7790001", "7790002")))
    }

    @Test
    fun `sin codigos no hay prefijo`() {
        assertEquals("", PrefijoDeCodigos.de(emptyList()))
    }

    @Test
    fun `un codigo suelto de otro estilo no cambia el prefijo`() {
        val codigos = (0 until 20).map { "G-0000$it" } + "7799999"

        assertEquals("G-", PrefijoDeCodigos.de(codigos))
    }

    @Test
    fun `si ningun prefijo domina no se pone ninguno`() {
        assertEquals("", PrefijoDeCodigos.de(listOf("G-1", "H-2", "K-3", "7790")))
    }

    @Test
    fun `el mismo codigo repetido en varias lineas pesa una sola vez`() {
        val codigos = listOf("G-1", "G-1", "G-1", "G-1", "7790001", "7790002", "7790003")

        assertEquals("", PrefijoDeCodigos.de(codigos))
    }
}
