package com.controldestock.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import com.controldestock.Hallazgo

/**
 * Un código de barras que está en varias líneas —la misma pieza en otra
 * ubicación o condición—: el operario elige cuál está contando.
 *
 * Nunca muestra el stock del sistema: el conteo es a ciegas.
 */
@Composable
fun DialogoElegirLinea(
    hallazgo: Hallazgo.Varios,
    alElegir: (Hallazgo.Encontrado) -> Unit,
    alCancelar: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = alCancelar,
        title = { Text(hallazgo.opciones.first().articulo.descripcion) },
        text = {
            Column(modifier = Modifier.fillMaxWidth().verticalScroll(rememberScrollState())) {
                Text("Este código está en ${hallazgo.opciones.size} lugares. ¿Cuál estás contando?")
                hallazgo.opciones.forEach { opcion ->
                    TextButton(onClick = { alElegir(opcion) }, modifier = Modifier.fillMaxWidth()) {
                        Text("${opcion.articulo.ubicacion ?: "Sin ubicación"} — ${opcion.articulo.sku}")
                    }
                }
            }
        },
        confirmButton = {},
        dismissButton = { TextButton(onClick = alCancelar) { Text("Cancelar") } },
    )
}
