"""Descargar y restaurar la base entera.

Es la operación más peligrosa que tiene el panel —restaurar reemplaza todo
lo contado hasta ese momento—, por eso vive en su propio módulo y exige
`requerir_superusuario` en cada ruta, para que la regla se revise de un
vistazo, igual que ya se hace con los endpoints de dispositivo.
"""

import datetime
import tempfile
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from starlette.background import BackgroundTask
from starlette.responses import FileResponse

from app import respaldo
from app.api.auth import requerir_superusuario

router = APIRouter(prefix="/api/respaldo")


@router.get("/descargar")
def descargar(_: dict = Depends(requerir_superusuario)):
    try:
        copia = respaldo.copia_para_descargar()
    except ValueError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error

    def _borrar_copia_temporal():
        # La copia es un archivo temporal armado solo para esta descarga: una
        # vez que el navegador la recibió, no tiene sentido dejarla. Si el
        # antivirus la tiene tomada justo en este instante, no pasa nada —
        # el sistema operativo termina limpiando su carpeta de temporales
        # solo, más tarde—.
        try:
            Path(copia).unlink(missing_ok=True)
        except OSError:
            pass

    marca = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
    return FileResponse(
        copia,
        media_type="application/octet-stream",
        filename=f"control-de-stock-{marca}.db",
        background=BackgroundTask(_borrar_copia_temporal),
    )


@router.post("/restaurar")
async def restaurar(
    archivo: UploadFile = File(...), _: dict = Depends(requerir_superusuario)
):
    contenido = await archivo.read()
    temporal = Path(tempfile.mkstemp(suffix=".db")[1])
    temporal.write_bytes(contenido)
    try:
        respaldo.preparar_restauracion(temporal)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    finally:
        # Lo que importa (dejar la restauración pendiente, o rechazarla ya)
        # ya pasó: que Windows no deje borrar este archivo temporal todavía
        # —el antivirus puede estar escaneándolo justo en este instante— no
        # tiene que tirar abajo un pedido que por lo demás salió bien.
        try:
            temporal.unlink(missing_ok=True)
        except OSError:
            pass

    return {
        "ok": True,
        "mensaje": "Lista. Reiniciá el servidor para que tome esta base.",
    }
