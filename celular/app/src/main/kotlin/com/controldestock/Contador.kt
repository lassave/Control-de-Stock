package com.controldestock

import androidx.room.withTransaction
import com.controldestock.datos.ArticuloEntidad
import com.controldestock.datos.BaseLocal
import com.controldestock.datos.CodigoEntidad
import com.controldestock.datos.ConteoEntidad
import com.controldestock.datos.UnidadEntidad
import com.controldestock.datos.textoDeBusqueda
import com.controldestock.nucleo.ConteoLocal
import com.controldestock.nucleo.EstadoSync
import com.controldestock.nucleo.ConteoParaLista
import com.controldestock.nucleo.ContadoEnPasada
import com.controldestock.nucleo.EventoConteo
import com.controldestock.nucleo.OperarioActual
import com.controldestock.nucleo.ReglasDeSector
import com.controldestock.nucleo.Sector
import com.controldestock.nucleo.YaContado
import com.controldestock.nucleo.Reloj

sealed class Hallazgo {
    data class Encontrado(
        val articulo: ArticuloEntidad,
        val admiteDecimales: Boolean,
        val codigo: String,
    ) : Hallazgo()

    data class Desconocido(val codigo: String) : Hallazgo()

    /**
     * El código está en varias líneas —la misma pieza en otra ubicación o
     * condición—: el operario elige cuál está contando. Las opciones vienen
     * en el orden del recorrido.
     */
    data class Varios(val codigo: String, val opciones: List<Encontrado>) : Hallazgo()

    /**
     * El artículo existe, pero la pasada activa es un recuento y no lo tiene
     * marcado. A diferencia de `Desconocido`, no ofrece «Darlo de alta»: el
     * artículo ya existe, solo no toca en esta pasada.
     */
    data class FueraDePasada(val codigo: String, val descripcion: String) : Hallazgo()
}

/** Qué hay que hacer antes de abrir la ficha de un artículo. */
sealed class Veredicto {
    /** Se puede contar. */
    object Libre : Veredicto()

    /** No se puede contar: sin sectores asignados, o el artículo es de otra ubicación. */
    data class Bloqueado(val motivo: Sector) : Veredicto()

    /** Ya está contado. El operario decide si corregir (anular lo anterior) o dejarlo. */
    data class PideCorregir(val previo: YaContado) : Veredicto()
}

/**
 * Resuelve un código escaneado y guarda el conteo.
 *
 * Todo contra la base local: la pantalla confirma sin pedirle nada al
 * servidor, así el operario cuenta igual sin señal.
 */
class Contador(
    private val base: BaseLocal,
    private val reloj: Reloj,
) {

    suspend fun buscar(codigo: String): Hallazgo {
        val existentes = base.maestroDao().articulosPorCodigo(codigo)
        if (existentes.isEmpty()) return Hallazgo.Desconocido(codigo)

        // El bloqueo es local, sin ida y vuelta al servidor: la pasada activa
        // y sus SKU permitidos ya están guardados desde el último refresco.
        val vinculacion = base.vinculacionDao().actual()
        val posibles = if (vinculacion?.esParcial == true) {
            existentes.filter { base.pasadaItemDao().contiene(it.id) }
        } else {
            existentes
        }
        if (posibles.isEmpty()) {
            return Hallazgo.FueraDePasada(codigo, existentes.first().descripcion)
        }

        val opciones = posibles.map { articulo ->
            // Una unidad que no bajó en el maestro no puede dejar al operario
            // sin contar: se asume entera, que es el caso conservador.
            val admite = base.maestroDao().unidad(articulo.unidad)?.admiteDecimales == 1
            Hallazgo.Encontrado(articulo, admite, codigo)
        }
        // Si hay más de una, el código de barras no alcanza para distinguirlas.
        return opciones.singleOrNull() ?: Hallazgo.Varios(codigo, opciones)
    }

    /**
     * Resuelve un artículo ya elegido de la lista o de una búsqueda, sin
     * pasar por ningún código de barras.
     *
     * `null` cubre dos casos que se tratan igual: el artículo ya no existe
     * —la lista se armó con un refresco anterior y el maestro se volvió a
     * bajar— o quedó fuera de un recuento parcial que empezó mientras tanto.
     * Ninguno de los dos amerita distinguir del otro lado: no hay ficha que
     * abrir.
     */
    suspend fun buscarPorId(articuloId: Int): Hallazgo.Encontrado? {
        val articulo = base.maestroDao().porId(articuloId) ?: return null

        val vinculacion = base.vinculacionDao().actual()
        if (vinculacion?.esParcial == true && !base.pasadaItemDao().contiene(articulo.id)) {
            return null
        }

        val admite = base.maestroDao().unidad(articulo.unidad)?.admiteDecimales == 1
        val codigo = base.maestroDao().codigoDe(articulo.id) ?: articulo.sku
        return Hallazgo.Encontrado(articulo, admite, codigo)
    }

    /**
     * Busca por SKU o por descripción, para cuando la etiqueta está rota y
     * ni la cámara ni «A mano» sirven.
     *
     * Reutiliza `buscarPorId` para cada coincidencia: así hereda de una sola
     * vez el mismo filtro de recuento parcial que ya usa el resto del
     * conteo, en vez de repetirlo acá.
     */
    suspend fun buscarTexto(texto: String): List<Hallazgo.Encontrado> =
        base.maestroDao().buscar(texto).mapNotNull { buscarPorId(it.id) }

    suspend fun ubicaciones(): List<String> = base.maestroDao().ubicaciones()

    /**
     * Si este artículo se puede contar y si ya está contado. Todo contra la base
     * local, sin red: el aviso es tan fresco como el último refresco.
     */
    suspend fun verificar(articulo: ArticuloEntidad): Veredicto {
        val sector = ReglasDeSector.puedeContar(articulo.ubicacion, base.asignacionDao().todas())
        if (sector != Sector.Ok) return Veredicto.Bloqueado(sector)

        val vinculacion = base.vinculacionDao().actual() ?: return Veredicto.Libre
        val previo = ReglasDeSector.yaContado(
            articuloId = articulo.id,
            contadosServidor = base.contadoAjenoDao().todos().map {
                ContadoEnPasada(it.articuloId, it.uuid, it.operarioId, it.operario, it.cantidad)
            },
            conteosLocales = base.conteoDao().todos().map {
                ConteoParaLista(it.articuloId, it.uuid, it.cantidad, it.anulaUuid, it.estadoSync, it.pasadaId)
            },
            operario = OperarioActual(vinculacion.operarioId, vinculacion.operarioNombre),
            pasadaId = vinculacion.pasadaId,
        )
        return if (previo == null) Veredicto.Libre else Veredicto.PideCorregir(previo)
    }

    /**
     * Guarda el conteo. Con `corrigiendo`, primero anula esos conteos (quedan
     * registrados) y después carga el nuevo como el vigente.
     */
    suspend fun registrar(
        articulo: ArticuloEntidad,
        milesimas: Int,
        ubicacionReal: String?,
        observaciones: String?,
        corrigiendo: List<String> = emptyList(),
    ) {
        // El conteo viaja con el código de barras y no con el SKU: el
        // servidor resuelve solo por código, y un artículo con código propio
        // no tiene una fila donde el código sea su SKU.
        val codigo = base.maestroDao().codigoDe(articulo.id) ?: articulo.sku
        val vinculacion = base.vinculacionDao().actual()

        for (anulacion in ReglasDeSector.eventosDeCorreccion(corrigiendo, codigo, articulo.id.takeIf { it > 0 } ?: 0, reloj)) {
            base.conteoDao().guardar(
                ConteoEntidad.de(anulacion, articulo.id, articulo.proyectoId, vinculacion?.pasadaId ?: 0),
            )
        }

        val evento = EventoConteo.nuevo(
            codigo = codigo,
            cantidad = milesimas,
            reloj = reloj,
            ubicacionReal = ubicacionReal,
            observaciones = observaciones,
            articuloId = articulo.id.takeIf { it > 0 },
        )

        base.conteoDao().guardar(
            ConteoEntidad.de(evento, articulo.id, articulo.proyectoId, vinculacion?.pasadaId ?: 0),
        )
    }

    /** El catálogo de unidades, para que el alta ofrezca dónde elegir. */
    suspend fun unidades(): List<UnidadEntidad> = base.maestroDao().unidades()

    /** Los conteos que este celular ya hizo de ese artículo. */
    suspend fun conteosDe(articulo: ArticuloEntidad): List<ConteoLocal> =
        base.conteoDao().deArticulo(articulo.id).map { it.aLocal() }

    /**
     * Da de alta un código que no está en el maestro, con su primer conteo.
     *
     * El artículo nace acá, con un id provisional, y queda pendiente de
     * crearse en el servidor. Que exista en la base local es lo que hace que
     * el segundo escaneo del mismo pack muestre su ficha en vez de volver a
     * decir «desconocido»: en una estantería de packs iguales eso se repite
     * diez veces seguidas.
     *
     * Va todo en una transacción: un artículo sin su código no se puede
     * contar nunca más, y un conteo sin su artículo lo rechaza el servidor
     * para siempre.
     */
    suspend fun darDeAlta(
        codigo: String,
        descripcion: String,
        unidad: String,
        ubicacion: String?,
        milesimas: Int,
        observaciones: String?,
    ): ArticuloEntidad = base.withTransaction {
        val vinculacion = base.vinculacionDao().actual()

        val articulo = ArticuloEntidad(
            id = base.maestroDao().proximoIdLocal(),
            idOrden = base.maestroDao().proximoOrden(),
            // El servidor usa el código escaneado como SKU de las altas
            // rápidas: el celular hace lo mismo para que las dos filas se
            // parezcan mientras el alta no subió.
            sku = codigo,
            descripcion = descripcion,
            ubicacion = ubicacion,
            unidad = unidad,
            pasadaNumero = vinculacion?.pasadaNumero ?: 1,
            proyectoId = vinculacion?.proyectoId ?: 0,
            busqueda = textoDeBusqueda(descripcion, codigo, ubicacion),
            estadoAlta = EstadoSync.PENDIENTE.name,
            origen = "alta_rapida",
        )

        base.maestroDao().insertarArticulos(listOf(articulo))
        base.maestroDao().insertarCodigos(listOf(CodigoEntidad(codigo, articulo.id)))

        // La ubicación del alta es la del artículo, así que el conteo no
        // lleva corrección: corregir sería corregirse a sí mismo.
        registrar(articulo, milesimas, null, observaciones)

        articulo
    }
}
