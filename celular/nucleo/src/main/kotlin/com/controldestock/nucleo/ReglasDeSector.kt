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

/**
 * Un conteo vigente de cualquier operario, tal como lo informa el servidor.
 *
 * `cantidad` solo viaja cuando la ubicación del artículo también es propia
 * de quien pregunta —comparten sector—: el servidor decide eso, acá no hace
 * falta repetirlo.
 */
data class ContadoEnPasada(
    val articuloId: Int,
    val uuid: String,
    val operarioId: Int,
    val operario: String,
    val cantidad: Int? = null,
)

sealed class Sector {
    object Ok : Sector()
    object SinSectores : Sector()
    data class OtroSector(val ubicacion: String) : Sector()
}

/**
 * Quién contó ya un artículo. `uuids` son los conteos vigentes: corregir es
 * anular cada uno. `cantidadDeOtros` es la suma de lo que contaron los
 * compañeros, solo cuando el servidor la mandó —comparten sector—: es lo
 * que permite sumar lo que uno encuentra en vez de corregir a ciegas.
 */
data class YaContado(
    val otros: List<String>,
    val yo: Boolean,
    val uuids: List<String>,
    val cantidadDeOtros: Int? = null,
)

/** Lo que importa de un conteo vigente mientras se arma YaContado. */
private data class Vigente(val nombre: String, val esMio: Boolean, val cantidad: Int? = null)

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
        // uuid -> vigente. El orden de inserción es el orden de aparición.
        val vigentes = linkedMapOf<String, Vigente>()

        for (c in contadosServidor) {
            if (c.articuloId != articuloId || c.uuid in anulados) continue
            vigentes[c.uuid] = Vigente(c.operario, c.operarioId == operario.id, c.cantidad)
        }
        for (c in conteosLocales) {
            if (c.articuloId != articuloId || c.pasadaId != pasadaId) continue
            if (c.estadoSync == EstadoSync.RECHAZADO || c.anulaUuid != null || c.uuid in anulados) continue
            vigentes[c.uuid] = Vigente(operario.nombre, esMio = true)
        }
        if (vigentes.isEmpty()) return null

        val otros = vigentes.values.filter { !it.esMio }.map { it.nombre }.distinct()
        val cantidadDeOtros = vigentes.values
            .filter { !it.esMio }
            .mapNotNull { it.cantidad }
            .takeIf { it.isNotEmpty() }
            ?.sum()
        return YaContado(otros, vigentes.values.any { it.esMio }, vigentes.keys.toList(), cantidadDeOtros)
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
