package com.controldestock.nucleo

/**
 * Qué puede contar el operario y qué ya está contado. Contraparte de
 * `reglas-de-sector.js` en la web del iPhone.
 *
 * Todo sale de lo guardado en el celular: tiene que andar sin señal. Lo que
 * contaron los demás es lo último que bajó el servidor, así que el aviso de
 * «ya fue contado» es tan fresco como la última sincronización.
 */

/** Quién está contando, para distinguir «lo contaste vos» de «lo contó otro». */
data class OperarioActual(val id: Int, val nombre: String)

/** Un conteo vigente de cualquier operario, tal como lo informa el servidor. */
data class ContadoEnPasada(
    val articuloId: Int,
    val uuid: String,
    val operarioId: Int,
    val operario: String,
)

sealed class Sector {
    object Ok : Sector()
    object SinSectores : Sector()
    data class OtroSector(val ubicacion: String) : Sector()
}

/** Quién contó ya un artículo. `uuids` son los conteos vigentes: corregir es anular cada uno. */
data class YaContado(val otros: List<String>, val yo: Boolean, val uuids: List<String>)

object ReglasDeSector {

    /**
     * Solo se cuenta lo asignado. Un operario sin sectores no cuenta nada: sin
     * eso, el que no tiene reparto cuenta lo de cualquiera y nadie se entera.
     * Un artículo sin ubicación en el maestro no tiene contra qué compararse y
     * no se bloquea.
     */
    fun puedeContar(ubicacion: String?, asignadas: List<String>): Sector = when {
        asignadas.isEmpty() -> Sector.SinSectores
        ubicacion == null || ubicacion in asignadas -> Sector.Ok
        else -> Sector.OtroSector(ubicacion)
    }

    fun yaContado(
        articuloId: Int,
        contadosServidor: List<ContadoEnPasada>,
        conteosLocales: List<ConteoParaLista>,
        operario: OperarioActual,
        pasadaId: Int,
    ): YaContado? {
        val anulados = conteosLocales.mapNotNull { it.anulaUuid }.toSet()
        // uuid -> (nombre, ¿es mío?). El orden de inserción es el orden de aparición.
        val vigentes = linkedMapOf<String, Pair<String, Boolean>>()

        for (c in contadosServidor) {
            if (c.articuloId != articuloId || c.uuid in anulados) continue
            vigentes[c.uuid] = c.operario to (c.operarioId == operario.id)
        }
        for (c in conteosLocales) {
            if (c.articuloId != articuloId || c.pasadaId != pasadaId) continue
            if (c.estadoSync == EstadoSync.RECHAZADO || c.anulaUuid != null || c.uuid in anulados) continue
            vigentes[c.uuid] = operario.nombre to true
        }
        if (vigentes.isEmpty()) return null

        val otros = vigentes.values.filter { !it.second }.map { it.first }.distinct()
        return YaContado(otros, vigentes.values.any { it.second }, vigentes.keys.toList())
    }

    /**
     * Las anulaciones que corrigen un conteo: la cantidad queda en cero y apunta
     * al conteo que ya no vale. El anulado no se borra, queda registrado.
     */
    fun eventosDeCorreccion(
        uuids: List<String>, codigo: String, articuloId: Int, reloj: Reloj,
    ): List<EventoConteo> = uuids.map { anulado ->
        EventoConteo.nuevo(codigo, 0, reloj, articuloId = articuloId).copy(anulaUuid = anulado)
    }
}
