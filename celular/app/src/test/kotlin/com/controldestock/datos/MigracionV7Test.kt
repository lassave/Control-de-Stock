package com.controldestock.datos

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

// Copiado de app/schemas/com.controldestock.datos.BaseLocal/6.json.
private val ESQUEMA_V6 = listOf(
    "CREATE TABLE IF NOT EXISTS `vinculacion` (`id` INTEGER NOT NULL, `url` TEXT NOT NULL, `token` TEXT NOT NULL, `operarioId` INTEGER NOT NULL, `operarioNombre` TEXT NOT NULL, `proyectoId` INTEGER NOT NULL, `pasadaId` INTEGER NOT NULL, `pasadaNumero` INTEGER NOT NULL, `pasadaEtiqueta` TEXT NOT NULL, `esParcial` INTEGER NOT NULL, PRIMARY KEY(`id`))",
    "CREATE TABLE IF NOT EXISTS `articulo` (`id` INTEGER NOT NULL, `idOrden` INTEGER NOT NULL, `tipo` TEXT, `material` TEXT, `sku` TEXT NOT NULL, `descripcion` TEXT NOT NULL, `grupo` TEXT, `ubicacion` TEXT, `unidad` TEXT NOT NULL, `pasadaNumero` INTEGER NOT NULL, `proyectoId` INTEGER NOT NULL, `busqueda` TEXT NOT NULL, `estadoAlta` TEXT, `motivoRechazo` TEXT, `origen` TEXT NOT NULL, PRIMARY KEY(`id`))",
    "CREATE TABLE IF NOT EXISTS `codigo` (`codigo` TEXT NOT NULL, `articuloId` INTEGER NOT NULL, PRIMARY KEY(`codigo`, `articuloId`))",
    "CREATE INDEX IF NOT EXISTS `index_codigo_codigo` ON `codigo` (`codigo`)",
    "CREATE TABLE IF NOT EXISTS `unidad` (`codigo` TEXT NOT NULL, `nombre` TEXT NOT NULL, `admiteDecimales` INTEGER NOT NULL, PRIMARY KEY(`codigo`))",
    "CREATE TABLE IF NOT EXISTS `conteo` (`uuid` TEXT NOT NULL, `articuloId` INTEGER NOT NULL, `proyectoId` INTEGER NOT NULL, `codigo` TEXT NOT NULL, `cantidad` INTEGER NOT NULL, `ubicacionReal` TEXT, `observaciones` TEXT, `fueraAsignacion` INTEGER NOT NULL, `pasadaId` INTEGER NOT NULL, `timestampDispositivo` TEXT NOT NULL, `anulaUuid` TEXT, `estadoSync` TEXT NOT NULL, `motivoRechazo` TEXT, PRIMARY KEY(`uuid`))",
    "CREATE TABLE IF NOT EXISTS `asignacion` (`ubicacion` TEXT NOT NULL, PRIMARY KEY(`ubicacion`))",
    "CREATE TABLE IF NOT EXISTS `pasada_item` (`articuloId` INTEGER NOT NULL, PRIMARY KEY(`articuloId`))",
)

private const val HASH_V6 = "cafaeb325557830763f910078dca37ad"

@RunWith(RobolectricTestRunner::class)
class MigracionV7Test {

    private val contexto = ApplicationProvider.getApplicationContext<Context>()

    private fun crearBaseVieja(nombre: String, poblar: (SQLiteDatabase) -> Unit): String {
        val archivo = contexto.getDatabasePath(nombre)
        archivo.parentFile?.mkdirs()
        archivo.delete()

        val vieja = SQLiteDatabase.openOrCreateDatabase(archivo, null)
        ESQUEMA_V6.forEach(vieja::execSQL)
        vieja.execSQL(
            "CREATE TABLE IF NOT EXISTS room_master_table " +
                "(id INTEGER PRIMARY KEY, identity_hash TEXT)",
        )
        vieja.execSQL(
            "INSERT OR REPLACE INTO room_master_table (id, identity_hash) VALUES (42, ?)",
            arrayOf(HASH_V6),
        )
        poblar(vieja)
        vieja.version = 6
        vieja.close()

        return archivo.absolutePath
    }

    private fun abrirMigrada(ruta: String): BaseLocal =
        Room.databaseBuilder(contexto, BaseLocal::class.java, ruta)
            .addMigrations(BaseLocal.MIGRACION_6_7, BaseLocal.MIGRACION_7_8)
            .build()

    @Test
    fun `una base vieja migra con la lista de contados vacia y sus conteos intactos`() = runTest {
        val ruta = crearBaseVieja("v6-con-conteo.db") { vieja ->
            vieja.execSQL(
                "INSERT INTO conteo (uuid, articuloId, proyectoId, codigo, cantidad, " +
                    "fueraAsignacion, pasadaId, timestampDispositivo, estadoSync) " +
                    "VALUES ('u1', 7, 3, 'A-1', 5000, 0, 1, '2026-12-20T10:00:00Z', 'PENDIENTE')",
            )
        }

        val base = abrirMigrada(ruta)

        assertEquals(emptyList<ContadoAjenoEntidad>(), base.contadoAjenoDao().todos())
        assertEquals(1, base.conteoDao().todos().size)
        base.close()
    }

    @Test
    fun `reemplazar deja solo lo ultimo que informo el servidor`() = runTest {
        val base = abrirMigrada(crearBaseVieja("v6-vacia.db") {})

        base.contadoAjenoDao().reemplazar(listOf(ContadoAjenoEntidad("a", 1, 3, "Juan")))
        base.contadoAjenoDao().reemplazar(listOf(ContadoAjenoEntidad("b", 2, 4, "Maria")))

        assertEquals(listOf(ContadoAjenoEntidad("b", 2, 4, "Maria")), base.contadoAjenoDao().todos())
        base.close()
    }
}
