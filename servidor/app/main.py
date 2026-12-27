"""Punto de entrada del servidor."""

import mimetypes
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import RedirectResponse, FileResponse
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.staticfiles import StaticFiles

from app import certificados, db
from app.api import auth, dispositivos, panel, respaldo

RUTA_PANEL = Path(__file__).parent.parent / "panel"
RUTA_MOVIL = Path(__file__).parent.parent / "movil"

# En Windows el tipo de `.js` sale del registro y a veces es `text/plain`: con
# ese tipo el navegador se niega a ejecutar un módulo y la pantalla queda en
# blanco. Se fija acá para que no dependa de la PC que sirve.
mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("application/manifest+json", ".webmanifest")
mimetypes.add_type("application/wasm", ".wasm")
RUTA_DB_POR_DEFECTO = Path(__file__).parent.parent / "inventario.db"


class PanelQueSeRevalida(StaticFiles):
    """El panel, sirviéndose siempre con permiso del servidor.

    `StaticFiles` manda `ETag` y `Last-Modified` pero no `Cache-Control`, y
    con eso el navegador estima por su cuenta cuánto vale lo que ya bajó y
    lo reusa sin preguntar. Después de actualizar el sistema el panel viejo
    sigue corriendo, y no hay nada en pantalla que lo diga: acá quedó una
    pestaña con un `app.js` anterior al QR de vinculación, el celular no se
    podía vincular y el panel se veía perfecto.

    `no-cache` no prohíbe guardar: obliga a preguntar antes de reusar. Con
    el ETag, la respuesta habitual es un 304 sin cuerpo.
    """

    async def get_response(self, path, scope):
        respuesta = await super().get_response(path, scope)
        respuesta.headers["Cache-Control"] = "no-cache"
        return respuesta


class ComprimirTablero:
    """Comprime solo el tablero, que es lo pesado y se pide todo el tiempo.

    Las descargas (la app, la copia de la base) quedan como estaban.
    """

    def __init__(self, app):
        self.app = app
        self.comprimido = GZipMiddleware(app, minimum_size=1000, compresslevel=5)

    async def __call__(self, scope, receive, send):
        es_tablero = scope["type"] == "http" and scope["path"].endswith("/tablero")
        await (self.comprimido if es_tablero else self.app)(scope, receive, send)


def crear_app(ruta_db=None):
    ruta = str(ruta_db or RUTA_DB_POR_DEFECTO)

    @asynccontextmanager
    async def ciclo_de_vida(app):
        app.state.con = db.conectar(ruta)
        db.crear_esquema(app.state.con)
        yield
        app.state.con.close()

    app = FastAPI(title="Control de Stock", lifespan=ciclo_de_vida)
    app.add_middleware(ComprimirTablero)
    app.include_router(auth.router)
    app.include_router(panel.router)
    app.include_router(dispositivos.router)
    app.include_router(respaldo.router)

    @app.get("/app.apk")
    def descargar_apk():
        """La app para instalar en el celular.

        Sin prefijo /api porque esta dirección la escanea una persona desde
        un QR: cuanto más corta, más chico y más legible el código.
        """
        if not panel.RUTA_APK.exists():
            raise HTTPException(
                status_code=404, detail="Todavía no hay una app para instalar"
            )
        return FileResponse(
            panel.RUTA_APK,
            media_type=panel.MEDIA_APK,
            filename="control-de-stock.apk",
        )

    @app.get("/ca.crt")
    def descargar_autoridad():
        """La autoridad propia, para que el iPhone confíe en el servidor.

        Sin login a propósito: el iPhone todavía no confía en nada. Se publica
        solo el certificado; la clave no sale nunca de la carpeta de claves.
        """
        ruta = certificados.CARPETA_POR_DEFECTO / certificados.AUTORIDAD_CRT
        if not ruta.exists():
            raise HTTPException(
                status_code=404,
                detail="Todavía no hay certificado: arrancá el servidor y volvé a probar",
            )
        return FileResponse(
            ruta,
            media_type="application/x-x509-ca-cert",
            filename="control-de-stock.crt",
        )

    # La web del celular va antes que el panel: el panel se monta en la raíz y
    # se tragaría cualquier ruta que no haya tomado alguien antes.
    if RUTA_MOVIL.exists():
        # Sin esto «/m» no encuentra la montura de «/m/» y cae en el panel, que
        # contesta un 404: justo la dirección que alguien tipea en el iPhone.
        @app.get("/m", include_in_schema=False)
        def movil_sin_barra():
            return RedirectResponse("/m/")

        app.mount("/m", PanelQueSeRevalida(directory=RUTA_MOVIL, html=True), name="movil")

    # El panel se monta al final y en la raíz: cualquier ruta que no haya
    # tomado un router de la API cae acá como archivo estático.
    if RUTA_PANEL.exists():
        app.mount("/", PanelQueSeRevalida(directory=RUTA_PANEL, html=True), name="panel")

    return app


app = crear_app()
