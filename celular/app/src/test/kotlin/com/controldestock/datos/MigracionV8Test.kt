package com.controldestock.datos

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

// Copiado de app/schemas/com.controldestock.datos.BaseLocal/7.json.
private val ESQUEMA_V7 = listOf(
    "CREATE TABLE IF NOT EXISTS `vinculacion` (`id` INTEGER NOT NULL, `url` TEXT NOT NULL, `token` TEXT NOT NULL, `operarioId` INTEGER NOT NULL, `operarioNombre` TEXT NOT NULL, `proyectoId` INTEGER NOT NULL, `pasadaId` INTEGER NOT NULL, `pasadaNumero` INTEGER NOT NULL, `pasadaEtiqueta` TEXT NOT NULL, `esParcial` INTEGER NOT NULL, PRIMARY KEY(`id`))",
    "CREATE TABLE IF NOT EXISTS `articulo` (`id` INTEGER NOT NULL, `idOrden` INTEGER NOT NULL, `tipo` TEXT, `material` TEXT, `sku` TEXT NOT NULL, `descripcion` TEXT NOT NULL, `grupo` TEXT, `ubicacion` TEXT, `unidad` TEXT NOT NULL, `pasadaNumero` INTEGER NOT NULL, `proyectoId` INTEGER NOT NULL, `busqueda` TEXT NOT NULL, `estadoAlta` TEXT, `motivoRechazo` TEXT, `origen` TEXT NOT NULL, PRIMARY KEY(`id`))",
    "CREATE TABLE IF NOT EXISTS `codigo` (`codigo` TEXT NOT NULL, `articuloId` INTEGER NOT NULL, PRIMARY KEY(`codigo`, `articuloId`))",
    "CREATE INDEX IF NOT EXISTS `index_codigo_codigo` ON `codigo` (`codigo`)",
    "CREATE TABLE IF NOT EXISTS `unidad` (`codigo` TEXT NOT NULL, `nombre` TEXT NOT NULL, `admiteDecimales` INTEGER NOT NULL, PRIMARY KEY(`codigo`))",
    "CREATE TABLE IF NOT EXISTS `conteo` (`uuid` TEXT NOT NULL, `articuloId` INTEGER NOT NULL, `proyectoId` INTEGER NOT NULL, `codigo` TEXT NOT NULL, `cantidad` INTEGER NOT NULL, `ubicacionReal` TEXT, `observaciones` TEXT, `fueraAsignacion` INTEGER NOT NULL, `pasadaId` INTEGER NOT NULL, `timestampDispositivo` TEXT NOT NULL, `anulaUuid` TEXT, `estadoSync` TEXT NOT NULL, `motivoRechazo` TEXT, PRIMARY KEY(`uuid`))",
    "CREATE TABLE IF NOT EXISTS `asignacion` (`ubicacion` TEXT NOT NULL, PRIMARY KEY(`ubicacion`))",
    "CREATE TABLE IF NOT EXISTS `pasada_item` (`articuloId` INTEGER NOT NULL, PRIMARY KEY(`articuloId`))",
    "CREATE TABLE IF NOT EXISTS `contado_ajeno` (`uuid` TEXT NOT NULL, `articuloId` INTEGER NOT NULL, `operarioId` INTEGER NOT NULL, `operario` TEXT NOT NULL, PRIMARY KEY(`uuid`))",
)

private const val HASH_V7 = "f78d6d653c97eac2f6b56f6e10f14fdc"

@RunWith(RobolectricTestRunner::class)
class MigracionV8Test {

    private val contexto = ApplicationProvider.getApplicationContext<Context>()

    private fun crearBaseVieja(nombre: String, poblar: (SQLiteDatabase) -> Unit): String {
        val archivo = contexto.getDatabasePath(nombre)
        archivo.parentFile?.mkdirs()
        archivo.delete()

        val vieja = SQLiteDatabase.openOrCreateDatabase(archivo, null)
        ESQUEMA_V7.forEach(vieja::execSQL)
        vieja.execSQL(
            "CREATE TABLE IF NOT EXISTS room_master_table " +
                "(id INTEGER PRIMARY KEY, identity_hash TEXT)",
        )
        vieja.execSQL(
            "INSERT OR REPLACE INTO room_master_table (id, identity_hash) VALUES (42, ?)",
            arrayOf(HASH_V7),
        )
        poblar(vieja)
        vieja.version = 7
        vieja.close()

        return archivo.absolutePath
    }

    private fun abrirMigrada(ruta: String): BaseLocal =
        Room.databaseBuilder(contexto, BaseLocal::class.java, ruta)
            .addMigrations(BaseLocal.MIGRACION_7_8)
            .build()

    @Test
    fun `una base vieja migra con cantidad nula para lo que ya tenia guardado`() = runTest {
        val ruta = crearBaseVieja("v7-con-contado-ajeno.db") { vieja ->
            vieja.execSQL(
                "INSERT INTO contado_ajeno (uuid, articuloId, operarioId, operario) " +
                    "VALUES ('u1', 7, 3, 'Juan')",
            )
        }

        val base = abrirMigrada(ruta)

        val contados = base.contadoAjenoDao().todos()
        assertEquals(1, contados.size)
        assertNull(contados.single().cantidad)
        base.close()
    }

    @Test
    fun `reemplazar guarda la cantidad nueva`() = runTest {
        val base = abrirMigrada(crearBaseVieja("v7-vacia.db") {})

        base.contadoAjenoDao().reemplazar(listOf(ContadoAjenoEntidad("a", 1, 3, "Juan", cantidad = 10000)))

        assertEquals(10000, base.contadoAjenoDao().todos().single().cantidad)
        base.close()
    }
}
