"""Arranque del servidor con la dirección visible para los celulares."""

import asyncio
from pathlib import Path

import uvicorn

from app import certificados
from app.red import ip_local, ips_locales

PUERTO = 8000
PUERTO_HTTPS = 8443

# La autoridad propia y las claves viven al lado de la base y no entran a git.
CARPETA_CERTIFICADOS = Path(__file__).parent / "certificados"

# 127.0.0.1 y no «localhost»: en Windows, localhost resuelve primero a ::1 y
# el servidor escucha en IPv4. La dirección numérica abre siempre, y esta
# línea es lo único que tiene quien levanta el servidor para llegar al panel.
LOCAL = "127.0.0.1"


def mostrar_encabezado():
    """Lo único que ve quien levanta el servidor: tiene que alcanzar solo."""
    ip = ip_local()
    print("=" * 56)
    print("  CONTROL DE STOCK")
    print("=" * 56)
    print(f"  Panel:      http://{LOCAL}:{PUERTO}")
    print(f"  Celulares:  http://{ip}:{PUERTO}")
    print(f"  iPhone:     https://{ip}:{PUERTO_HTTPS}/m")
    print()
    print("  Dejá esta ventana abierta mientras dure el conteo.")
    print("  Para terminar, cerrala o apretá Ctrl+C.")
    print("=" * 56, flush=True)
    # El flush no es adorno: si alguien arranca el servidor con la salida
    # redirigida a un archivo de registro, Python se guarda todo en el buffer
    # y uvicorn no termina nunca, así que la dirección no aparece jamás.


async def servir():
    """Los dos servidores en un mismo proceso: HTTP como siempre y HTTPS.

    El HTTPS arranca con `lifespan="off"`: la conexión a la base la abre el
    ciclo de vida del servidor HTTP y las dos caras comparten el mismo `app`,
    así que abrirla dos veces solo pelearía por el archivo.
    """
    crt, key = certificados.emitir_certificado_servidor(
        CARPETA_CERTIFICADOS, ips_locales()
    )
    http = uvicorn.Server(
        uvicorn.Config("app.main:app", host="0.0.0.0", port=PUERTO, log_level="warning")
    )
    https = uvicorn.Server(
        uvicorn.Config(
            "app.main:app",
            host="0.0.0.0",
            port=PUERTO_HTTPS,
            log_level="warning",
            ssl_certfile=str(crt),
            ssl_keyfile=str(key),
            lifespan="off",
        )
    )
    await asyncio.gather(http.serve(), https.serve())


def main():
    mostrar_encabezado()
    asyncio.run(servir())


if __name__ == "__main__":
    main()
