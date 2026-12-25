package com.controldestock.datos

import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey
import com.controldestock.nucleo.ConteoLocal
import com.controldestock.nucleo.EstadoSync
import com.controldestock.nucleo.EventoConteo

/**
 * La base local del celular.
 *
 * Es la fuente de verdad mientras se cuenta: la app nunca consulta al
 * servidor para trabajar, solo para sincronizar. Con o sin señal se comporta
 * igual.
 *
 * Las cantidades se guardan como enteros en milésimas, igual que en el
 * servidor y por el mismo motivo: sumar decimales en punto flotante acumula
 * error y un inventario suma miles de veces.
 */

@Entity(tableName = "vinculacion")
data class VinculacionEntidad(
    // Una sola vinculación por dispositivo: revincular con otro operario
    // reemplaza la anterior, para que los conteos no se atribuyan a quien no
    // contó.
    @PrimaryKey val id: Int = 1,
    val url: String,
    val token: String,
    val operarioId: Int,
    val operarioNombre: String,
    val proyectoId: Int,
    val pasadaId: Int,
    val pasadaNumero: Int,
    val pasadaEtiqueta: String,
    // Si la pasada activa es un recuento. Cuando lo es, solo los SKU de
    // `pasada_item` se pueden contar: `Contador.buscar` bloquea el resto
    // localmente, sin ida y vuelta al servidor.
    val esParcial: Boolean = false,
)

@Entity(tableName = "articulo")
data class ArticuloEntidad(
    @PrimaryKey val id: Int,
    val idOrden: Int,
    val tipo: String? = null,
    val material: String? = null,
    val sku: String,
    val descripcion: String,
    val grupo: String? = null,
    val ubicacion: String? = null,
    val unidad: String,
    // A qué pasada pertenece. Hoy siempre 1: cuando existan las pasadas
    // sucesivas, agregar la columna obligaría a migrar la base de cada
    // dispositivo en medio de un inventario.
    val pasadaNumero: Int,
    // De qué proyecto es. Un celular que se revincula a otro inventario no
    // puede seguir mostrando el maestro del anterior.
    val proyectoId: Int = 0,
    // Descripción, SKU y ubicación juntos, en minúscula y sin acentos.
    // El LIKE de SQLite solo pliega mayúsculas en ASCII, así que buscar
    // «caño» no encontraría «CAÑO galvanizado» — y los maestros de ERP
    // vienen en mayúsculas, con el castellano lleno de eñes.
    val busqueda: String = "",
    // Vacío si el artículo vino del maestro. Si nació acá, por un alta
    // rápida, en qué anda esa alta contra el servidor: PENDIENTE, ENVIADO o
    // RECHAZADO.
    //
    // Es texto y no el enum: la columna admite nulo, y el conversor de
    // EstadoSync es para columnas obligatorias. Room no admite dos
    // conversores para el mismo tipo.
    val estadoAlta: String? = null,
    // Por qué el servidor no la aceptó, para poder mostrárselo al operario.
    val motivoRechazo: String? = null,
    // De dónde salió: 'importado' del maestro, o 'alta_rapida' si nació en
    // un celular durante el conteo. Es lo que pinta la etiqueta AGREGADO —
    // a diferencia de `estadoAlta`, no se limpia cuando el maestro se
    // reimporta: sale del `origen` que el servidor conserva para siempre.
    val origen: String = "importado",
)

/** Minúsculas y sin acentos, para que la búsqueda encuentre lo que se ve. */
fun plegar(texto: String): String =
    java.text.Normalizer.normalize(texto.lowercase(), java.text.Normalizer.Form.NFD)
        .replace(Regex("\\p{Mn}+"), "")

/** El texto contra el que busca el operario. */
fun textoDeBusqueda(descripcion: String, sku: String, ubicacion: String?): String =
    plegar(listOfNotNull(descripcion, sku, ubicacion).joinToString(" "))

@Entity(
    tableName = "codigo",
    primaryKeys = ["codigo", "articuloId"],
    indices = [Index("codigo")],
)
data class CodigoEntidad(
    val codigo: String,
    val articuloId: Int,
)

@Entity(tableName = "unidad")
data class UnidadEntidad(
    @PrimaryKey val codigo: String,
    val nombre: String,
    val admiteDecimales: Int,
)

@Entity(tableName = "conteo")
data class ConteoEntidad(
    @PrimaryKey val uuid: String,
    val articuloId: Int,
    // De qué proyecto es este conteo. Sin esto, un pendiente que quedó de un
    // inventario cerrado se sincroniza contra el proyecto abierto hoy: el
    // servidor resuelve por «el» proyecto abierto, así que el conteo de ayer
    // entra al inventario de hoy sin que nada lo señale.
    val proyectoId: Int = 0,
    val codigo: String,
    val cantidad: Int,
    val ubicacionReal: String? = null,
    val observaciones: String? = null,
    // Si el conteo cayó fuera de lo asignado. Hoy siempre 0, por el mismo
    // motivo que pasadaNumero.
    val fueraAsignacion: Int = 0,
    // A qué pasada pertenece. Con recuentos concurrentes, un tilde del
    // Conteo 1 no puede contar como avance de un recuento abierto después
    // sobre el mismo artículo: `ListaAsignada.armar` filtra por esto.
    val pasadaId: Int = 0,
    val timestampDispositivo: String,
    val anulaUuid: String? = null,
    val estadoSync: EstadoSync = EstadoSync.PENDIENTE,
    val motivoRechazo: String? = null,
) {
    fun aEvento() = EventoConteo(
        uuid = uuid,
        codigo = codigo,
        cantidad = cantidad,
        timestampDispositivo = timestampDispositivo,
        ubicacionReal = ubicacionReal,
        observaciones = observaciones,
        anulaUuid = anulaUuid,
        // Un id negativo es de un alta que todavía no existe en el servidor:
        // mandarlo apuntaría a cualquier otro artículo.
        articuloId = articuloId.takeIf { it > 0 },
    )

    fun aLocal() = ConteoLocal(aEvento(), estadoSync, motivoRechazo)

    companion object {
        fun de(
            evento: EventoConteo, articuloId: Int, proyectoId: Int = 0, pasadaId: Int = 0,
        ) = ConteoEntidad(
            uuid = evento.uuid,
            articuloId = articuloId,
            proyectoId = proyectoId,
            pasadaId = pasadaId,
            codigo = evento.codigo,
            cantidad = evento.cantidad,
            ubicacionReal = evento.ubicacionReal,
            observaciones = evento.observaciones,
            timestampDispositivo = evento.timestampDispositivo,
            anulaUuid = evento.anulaUuid,
        )
    }
}

/** Un artículo que nació en el celular y todavía no existe en el servidor. */
val ArticuloEntidad.esAltaPendiente: Boolean
    get() = estadoAlta == EstadoSync.PENDIENTE.name

/**
 * Una ubicación asignada al operario, tal como la bajó del servidor.
 *
 * Tabla propia y no una columna de `vinculacion`: esa fila se reemplaza
 * entera con `@Insert(REPLACE)`, y actualizar el reparto por ahí podría
 * pisar `url` y `token` y desvincular el celular. El reparto es logística
 * de la pasada, que cambia varias veces por día; la vinculación es «quién
 * soy».
 */
@Entity(tableName = "asignacion")
data class AsignacionEntidad(
    @PrimaryKey val ubicacion: String,
)

/**
 * Los SKU permitidos en la pasada activa, cuando es un recuento parcial.
 *
 * Tan simple como `AsignacionEntidad`, por el mismo motivo: se reemplaza
 * entera en cada refresco, no se calcula una diferencia. Vacía significa
 * «sin recorte», igual que `esParcial = false` en `VinculacionEntidad`.
 */
@Entity(tableName = "pasada_item")
data class PasadaItemEntidad(
    @PrimaryKey val articuloId: Int,
)

/**
 * Lo que ya está contado en la pasada activa, por cualquier operario, tal como
 * lo informó el servidor en el último refresco. Es lo que permite avisar «ya
 * fue contado por Juan» sin red, y —si comparte sector con quien pregunta—
 * sumar lo que encuentra en vez de corregir a ciegas.
 *
 * `cantidad` solo viene con valor cuando el servidor decidió que corresponde
 * (mismo sector); si no, sigue sin viajar y el conteo sigue siendo ciego.
 *
 * Se reemplaza entera en cada refresco, como `AsignacionEntidad`. La clave es el
 * uuid del conteo porque un artículo puede tener más de uno vigente.
 */
@Entity(tableName = "contado_ajeno")
data class ContadoAjenoEntidad(
    @PrimaryKey val uuid: String,
    val articuloId: Int,
    val operarioId: Int,
    val operario: String,
    val cantidad: Int? = null,
)
