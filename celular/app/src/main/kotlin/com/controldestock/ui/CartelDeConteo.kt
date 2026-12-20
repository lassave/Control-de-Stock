package com.controldestock.ui

import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import com.controldestock.Hallazgo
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

/** El texto de «ya fue contado»: dice quién, y si también fue el mismo operario. */
fun textoYaContado(previo: YaContado): String = buildList {
    if (previo.otros.isNotEmpty()) add("Ya fue contado por ${nombresEnFrase(previo.otros)}.")
    if (previo.yo) add(if (previo.otros.isNotEmpty()) "Y también lo contaste vos." else "Ya lo contaste vos.")
    add("Corregir anula lo anterior y deja lo que cargues ahora. Usalo solo si hubo un error.")
}.joinToString("\n")

@Composable
fun CartelDeConteo(
    cartel: Cartel,
    alCorregir: (Cartel.PideCorregir) -> Unit,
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
            text = { Text(textoYaContado(cartel.previo)) },
            confirmButton = { TextButton(onClick = { alCorregir(cartel) }) { Text("Corregir") } },
            dismissButton = { TextButton(onClick = alCerrar) { Text("Cancelar") } },
        )
    }
}
