package com.controldestock.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import com.controldestock.Hallazgo
import com.controldestock.nucleo.Cantidades
import com.controldestock.nucleo.Sector
import com.controldestock.nucleo.YaContado

/**
 * Lo que frena al operario antes de abrir la ficha: no es su sector, o el
 * artículo ya está contado. Mientras hay uno abierto la cámara no lee.
 */
sealed class Cartel {
    data class Bloqueado(val motivo: Sector) : Cartel()
    data class PideCorregir(val previo: YaContado, val hallazgo: Hallazgo.Encontrado) : Cartel()
}

/** «Juan», «Juan y Maria», «Juan, Maria y Ana». */
fun nombresEnFrase(nombres: List<String>): String = when (nombres.size) {
    0 -> ""
    1 -> nombres.first()
    else -> nombres.dropLast(1).joinToString(", ") + " y " + nombres.last()
}

/**
 * «Sumar» solo tiene sentido cuando el servidor mandó cuánto contó el
 * compañero —comparten sector—: sin la cantidad a la vista, el caso para
 * el que existe esta opción (encontrar el mismo SKU en dos rincones del
 * sector) no se distingue de un error de carga cualquiera.
 */
fun sePuedeSumar(previo: YaContado): Boolean =
    previo.otros.isNotEmpty() && previo.cantidadDeOtros != null

/** El texto de «ya fue contado»: dice quién, cuánto si comparten sector, y si
 * también fue el mismo operario. */
fun textoYaContado(previo: YaContado): String = buildList {
    val comparteSector = sePuedeSumar(previo)
    if (previo.otros.isNotEmpty()) {
        val cantidad = if (comparteSector) ": ${Cantidades.aTexto(previo.cantidadDeOtros!!)}" else ""
        add("Ya fue contado por ${nombresEnFrase(previo.otros)}$cantidad.")
    }
    if (previo.yo) add(if (previo.otros.isNotEmpty()) "Y también lo contaste vos." else "Ya lo contaste vos.")
    add(
        if (comparteSector) {
            "Si encontraste más en otro lugar del sector, sumalo. Corregir anula lo " +
                "anterior y lo reemplaza: usalo solo si hubo un error de carga."
        } else {
            "Corregir anula lo anterior y deja lo que cargues ahora. Usalo solo si hubo un error."
        },
    )
}.joinToString("\n")

@Composable
fun CartelDeConteo(
    cartel: Cartel,
    alCorregir: (Cartel.PideCorregir) -> Unit,
    alSumar: (Cartel.PideCorregir) -> Unit,
    alCerrar: () -> Unit,
) {
    when (cartel) {
        is Cartel.Bloqueado -> AlertDialog(
            onDismissRequest = alCerrar,
            title = {
                Text(if (cartel.motivo is Sector.SinSectores) "Todavía no tenés sectores" else "No es tu sector")
            },
            text = {
                Text(
                    when (val motivo = cartel.motivo) {
                        is Sector.OtroSector ->
                            "Este artículo está en ${motivo.ubicacion}, que no tenés asignada."
                        else ->
                            "No tenés ubicaciones asignadas, así que no podés contar. " +
                                "Pedile a quien reparte que te asigne las tuyas."
                    },
                )
            },
            confirmButton = { TextButton(onClick = alCerrar) { Text("Entendido") } },
        )

        is Cartel.PideCorregir -> AlertDialog(
            onDismissRequest = alCerrar,
            title = { Text("Este artículo ya fue contado") },
            text = {
                Column {
                    Text(textoYaContado(cartel.previo))
                    // Solo si comparten sector: sin la cantidad a la vista no
                    // hay con qué decidir cuánto sumar.
                    if (sePuedeSumar(cartel.previo)) {
                        TextButton(onClick = { alSumar(cartel) }) { Text("Sumar lo que encontré") }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { alCorregir(cartel) }) { Text("Corregir") } },
            dismissButton = { TextButton(onClick = alCerrar) { Text("Cancelar") } },
        )
    }
}
