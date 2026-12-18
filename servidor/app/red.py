"""Dirección de esta máquina en la red local.

Vive en `app` y no en `iniciar` porque la usan los dos: el arranque, para
mostrar la dirección en pantalla, y la API, para armar el QR de vinculación.
Duplicarla haría que un día muestren direcciones distintas.
"""

import socket

PUERTO_HTTPS = 8443


def ip_local():
    """La IP de esta máquina en la red local.

    Abrir un socket UDP hacia una dirección externa no envía nada, pero
    obliga al sistema a elegir la interfaz de salida. Es la forma
    confiable de saber con qué IP nos ven los celulares cuando hay varias
    placas de red (WiFi, Ethernet, VPN).
    """
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        sock.connect(("8.8.8.8", 80))
        return sock.getsockname()[0]
    except OSError:
        return socket.gethostbyname(socket.gethostname())
    finally:
        sock.close()


def ips_locales():
    """Todas las IPv4 de esta máquina que no son loopback, la principal primero.

    El certificado HTTPS tiene que nombrar cada una: si la PC tiene WiFi y
    Ethernet a la vez, el celular puede llegar por cualquiera de las dos.
    """
    principal = ip_local()
    ips = [principal]
    try:
        for *_, direccion in socket.getaddrinfo(
            socket.gethostname(), None, socket.AF_INET
        ):
            ip = direccion[0]
            if not ip.startswith("127.") and ip not in ips:
                ips.append(ip)
    except OSError:
        pass
    return ips
