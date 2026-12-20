package com.controldestock.nucleo

/**
 * El comienzo que comparten los códigos del maestro (por ejemplo «G-»), para que
 * el ingreso a mano ya venga con él y el operario solo tipee los números.
 * Contraparte de prefijo-de-codigos.js.
 *
 * Se calcula del maestro y no se configura: cada cliente codifica distinto, y
 * con códigos solo numéricos (EAN) no hay prefijo y no cambia nada.
 */
object PrefijoDeCodigos {

    private const val PROPORCION_MINIMA = 0.8

    fun de(codigos: List<String>): String {
        // Un código repetido en varias líneas no cuenta de más.
        val unicos = codigos.distinct()
        if (unicos.isEmpty()) return ""

        val cuentas = unicos.groupingBy { codigo -> codigo.takeWhile { !it.isDigit() } }.eachCount()
        val (prefijo, cantidad) = cuentas.entries.maxByOrNull { it.value }!!

        // Uno suelto de otro estilo (un alta rápida) no puede cambiarlo, pero si
        // no hay un estilo que domine es mejor no poner nada que uno equivocado.
        return if (prefijo.isNotEmpty() && cantidad.toDouble() / unicos.size >= PROPORCION_MINIMA) prefijo else ""
    }
}
