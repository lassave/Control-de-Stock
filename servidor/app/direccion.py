"""Qué dirección ven los celulares: la pública, si hay, o la IP de la red local.

En el depósito los celulares llegan por la IP de la PC. Con el servidor en
internet llegan por un dominio con HTTPS, que atiende un proxy delante de
este programa. Se indica con la variable de entorno CONTROL_DE_STOCK_URL_PUBLICA
(por ejemplo https://krypto.blackit.com.ar); sin ella todo sigue como siempre.

Vive en un solo lugar porque la usan el QR de vinculación, el QR de instalación,
la dirección del iPhone y el arranque: si cada uno la armara por su cuenta, un
día mostrarían direcciones distintas.
"""

import os

from app import red

VARIABLE = "CONTROL_DE_STOCK_URL_PUBLICA"
VARIABLE_PROXY_REMOTO = "CONTROL_DE_STOCK_PROXY_REMOTO"


def url_publica():
    """La dirección pública sin barra final, o None si no está configurada."""
    valor = os.environ.get(VARIABLE, "").strip().rstrip("/")
    if not valor:
        return None
    if not valor.startswith("https://"):
        # Por internet un token en claro es un token regalado.
        raise ValueError(
            f"{VARIABLE} tiene que empezar con https:// (vale «{valor}»)"
        )
    return valor


def para_celulares(puerto):
    """Dirección del servidor para el QR de vinculación y la descarga del APK."""
    return url_publica() or f"http://{red.ip_local()}:{puerto}"


def para_iphone():
    """Dónde abre el iPhone la web del celular."""
    publica = url_publica()
    if publica:
        return f"{publica}/m/"
    return f"https://{red.ip_local()}:{red.PUERTO_HTTPS}/m/"


def proxy_remoto():
    """True si el proxy del HTTPS corre en otra máquina y no en esta PC."""
    return os.environ.get(VARIABLE_PROXY_REMOTO, "").strip() == "1"


def host_de_escucha():
    """Con dirección pública y proxy en esta PC, este programa no se expone a la
    red: solo el proxy local le habla, por localhost. Si el proxy corre en otra
    máquina, tiene que seguir escuchando en la red para que ese proxy lo alcance."""
    if url_publica() and not proxy_remoto():
        return "127.0.0.1"
    return "0.0.0.0"
