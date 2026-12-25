package com.controldestock.nucleo

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/**
 * El parser del contrato.
 *
 * `ignoreUnknownKeys` no es una comodidad del test: el servidor manda más
 * campos de los que la app declara —`pasada` trae nueve y acá se usan tres—
 * así que con el parser por defecto de kotlinx la vinculación falla. Además
 * es lo que permite que el servidor agregue un campo sin coordinar una
 * versión de la app.
 */
val jsonDelContrato = Json { ignoreUnknownKeys = true }

/**
 * Los tipos que viajan entre el celular y el servidor.
 *
 * Los nombres en el JSON son los del servidor (snake_case) y se mapean con
 * @SerialName: cambiar uno de los dos lados sin el otro rompe los tests de
 * contrato en la PC, que es exactamente lo que se busca.
 *
 * Ninguna respuesta trae `stock_sistema` ni `costo_unitario`: el conteo es a
 * ciegas y el dato no debe existir en el dispositivo.
 */

@Serializable
data class OperarioRemoto(val id: Int, val nombre: String)

@Serializable
data class ProyectoRemoto(val id: Int, val nombre: String)

@Serializable
data class PasadaRemota(
    val id: Int,
    val numero: Int,
    val etiqueta: String,
)

@Serializable
data class RespuestaVinculacion(
    val operario: OperarioRemoto,
    val proyecto: ProyectoRemoto,
    val pasada: PasadaRemota,
)

@Serializable
data class OperarioParaIdentificar(
    val id: Int,
    val nombre: String,
    @SerialName("tiene_pin") val tienePin: Boolean,
)

@Serializable
data class RespuestaOperarios(val operarios: List<OperarioParaIdentificar>)

@Serializable
data class RespuestaIdentificacion(
    val operario: OperarioRemoto,
    val proyecto: ProyectoRemoto,
    val pasada: PasadaRemota,
    val token: String,
)

@Serializable
data class ArticuloRemoto(
    val id: Int,
    @SerialName("id_orden") val idOrden: Int,
    val tipo: String? = null,
    val material: String? = null,
    val sku: String,
    val descripcion: String,
    val grupo: String? = null,
    val ubicacion: String? = null,
    val unidad: String,
    // Por defecto «importado»: un servidor viejo que todavía no manda este
    // campo no puede dejar a la app sin poder parsear el maestro.
    val origen: String = "importado",
)

@Serializable
data class CodigoRemoto(
    val codigo: String,
    @SerialName("articulo_id") val articuloId: Int,
)

@Serializable
data class UnidadRemota(
    val codigo: String,
    val nombre: String,
    @SerialName("admite_decimales") val admiteDecimales: Int,
)

@Serializable
data class RespuestaMaestro(
    @SerialName("proyecto_id") val proyectoId: Int,
    val articulos: List<ArticuloRemoto>,
    val codigos: List<CodigoRemoto>,
    val unidades: List<UnidadRemota>,
)

@Serializable
data class ConteoRechazado(
    val uuid: String,
    val motivo: String,
    val reintentable: Boolean,
)

@Serializable
data class RespuestaConteos(
    val registrados: Int,
    val duplicados: Int,
    val rechazados: List<ConteoRechazado>,
)

@Serializable
data class RespuestaMisUbicaciones(
    @SerialName("pasada_id") val pasadaId: Int,
    @SerialName("pasada_numero") val pasadaNumero: Int,
    @SerialName("pasada_etiqueta") val pasadaEtiqueta: String,
    @SerialName("es_parcial") val esParcial: Boolean,
    @SerialName("articulos_permitidos") val articulosPermitidos: List<Int>,
    val ubicaciones: List<String>,
    // Lo que ya está contado en esta pasada, por cualquier operario. Un servidor
    // viejo no lo manda: sin eso no hay aviso, pero todo lo demás anda.
    val contados: List<ContadoRemoto> = emptyList(),
)

@Serializable
data class ContadoRemoto(
    @SerialName("articulo_id") val articuloId: Int,
    val uuid: String,
    @SerialName("operario_id") val operarioId: Int,
    val operario: String,
    // Solo viaja si la ubicación del artículo también es propia de quien
    // pregunta —comparten sector—. Sin eso, el conteo sigue siendo ciego.
    val cantidad: Int? = null,
)

@Serializable
data class RespuestaAlta(
    val id: Int,
    @SerialName("id_orden") val idOrden: Int,
    val sku: String,
    val descripcion: String,
    val unidad: String,
    val ubicacion: String? = null,
    val tipo: String? = null,
    val material: String? = null,
    val grupo: String? = null,
    val creado: Boolean,
)

/** Un conteo tal como se manda: los nombres son los que espera el servidor. */
@Serializable
data class ConteoParaEnviar(
    val uuid: String,
    val codigo: String,
    val cantidad: Int,
    @SerialName("timestamp_dispositivo") val timestampDispositivo: String,
    @SerialName("ubicacion_real") val ubicacionReal: String? = null,
    val observaciones: String? = null,
    @SerialName("anula_uuid") val anulaUuid: String? = null,
    @SerialName("articulo_id") val articuloId: Int? = null,
)

@Serializable
data class LoteDeConteos(val conteos: List<ConteoParaEnviar>)

fun EventoConteo.paraEnviar() = ConteoParaEnviar(
    uuid = uuid,
    codigo = codigo,
    cantidad = cantidad,
    timestampDispositivo = timestampDispositivo,
    ubicacionReal = ubicacionReal,
    observaciones = observaciones,
    anulaUuid = anulaUuid,
    articuloId = articuloId,
)
