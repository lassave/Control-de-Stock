"""Arranque del servidor con la dirección visible para los celulares."""

import asyncio
import uvicorn

from app import certificados, direccion, respaldo
from app.red import PUERTO_HTTPS, ip_local, ips_locales

PUERTO = 8000

# 127.0.0.1 y no «localhost»: en Windows, localhost resuelve primero a ::1 y
# el servidor escucha en IPv4. La dirección numérica abre siempre, y esta
# línea es lo único que tiene quien levanta el servidor para llegar al panel.
LOCAL = "127.0.0.1"


def mostrar_encabezado():
    """Lo único que ve quien levanta el servidor: tiene que alcanzar solo."""
    print("=" * 56)
    print("  CONTROL DE STOCK")
    print("=" * 56)
    print(f"  Panel:      http://{LOCAL}:{PUERTO}")
    if direccion.url_publica():
        # Atiende un proxy con HTTPS: el celular entra por el dominio.
        print(f"  Celulares:  {direccion.para_celulares(PUERTO)}")
        print(f"  iPhone:     {direccion.para_iphone()}")
    else:
        ip = ip_local()
        print(f"  Celulares:  http://{ip}:{PUERTO}")
        print(f"  iPhone:     https://{ip}:{PUERTO_HTTPS}/m/")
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
    http = uvicorn.Server(
        uvicorn.Config(
            "app.main:app", host=direccion.host_de_escucha(), port=PUERTO,
            log_level="warning",
        )
    )
    if direccion.url_publica():
        # El HTTPS lo pone el proxy con el certificado del dominio: el de la red
        # local y su segundo puerto no hacen falta ni conviene exponerlos.
        await http.serve()
        return

    crt, key = certificados.emitir_certificado_servidor(
        certificados.CARPETA_POR_DEFECTO, ips_locales()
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
    # Antes que nada, y antes de que cualquier conexión abra la base: una
    # restauración pedida desde el panel queda pendiente hasta el próximo
    # arranque, porque reemplazar el archivo con el proceso anterior
    # corriendo arruinaría tanto la base vieja como la nueva.
    respaldo_anterior = respaldo.aplicar_restauracion_pendiente()
    if respaldo_anterior:
        print(f"Se restauró una base nueva. La anterior quedó en {respaldo_anterior}", flush=True)

    mostrar_encabezado()
    asyncio.run(servir())


if __name__ == "__main__":
    main()
