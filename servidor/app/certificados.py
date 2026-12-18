"""Autoridad de certificados propia y certificado HTTPS del servidor.

Safari solo da la cámara y el service worker a páginas con HTTPS. Un
certificado atado a una IP obligaría a reinstalarlo en cada iPhone cada vez
que cambie la IP del WiFi; por eso hay una autoridad propia que el iPhone
instala una sola vez, y el servidor emite con ella un certificado nuevo con
las IPs del momento.

La clave de la autoridad se queda en la PC del servidor y nunca se sirve:
solo se publica su certificado.
"""

import datetime
import ipaddress
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID

# Apple rechaza certificados de servidor con más de 825 días de validez.
DIAS_DE_VALIDEZ_SERVIDOR = 800
ANIOS_DE_VALIDEZ_AUTORIDAD = 10

# Al lado de la base y fuera de git (ver .gitignore).
CARPETA_POR_DEFECTO = Path(__file__).parent.parent / "certificados"

AUTORIDAD_CRT = "autoridad.crt"
AUTORIDAD_KEY = "autoridad.key"
SERVIDOR_CRT = "servidor.crt"
SERVIDOR_KEY = "servidor.key"
SERVIDOR_IPS = "servidor.ips"


def _ahora():
    return datetime.datetime.now(datetime.timezone.utc)


def _nueva_clave():
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)


def _guardar_clave(ruta, clave):
    ruta.write_bytes(
        clave.private_bytes(
            serialization.Encoding.PEM,
            serialization.PrivateFormat.PKCS8,
            serialization.NoEncryption(),
        )
    )


def _guardar_certificado(ruta, certificado):
    ruta.write_bytes(certificado.public_bytes(serialization.Encoding.PEM))


def asegurar_autoridad(carpeta):
    """Crea la autoridad si falta y devuelve la ruta de su certificado.

    Si ya existe no la toca: cambiarla obligaría a reinstalarla en todos los
    celulares.
    """
    carpeta = Path(carpeta)
    carpeta.mkdir(parents=True, exist_ok=True)
    crt = carpeta / AUTORIDAD_CRT
    key = carpeta / AUTORIDAD_KEY
    if crt.exists() and key.exists():
        return crt

    clave = _nueva_clave()
    nombre = x509.Name(
        [x509.NameAttribute(NameOID.COMMON_NAME, "Control de Stock (autoridad propia)")]
    )
    ahora = _ahora()
    certificado = (
        x509.CertificateBuilder()
        .subject_name(nombre)
        .issuer_name(nombre)
        .public_key(clave.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(ahora - datetime.timedelta(days=1))
        .not_valid_after(ahora + datetime.timedelta(days=365 * ANIOS_DE_VALIDEZ_AUTORIDAD))
        .add_extension(x509.BasicConstraints(ca=True, path_length=0), critical=True)
        .add_extension(
            x509.KeyUsage(
                digital_signature=True,
                key_cert_sign=True,
                crl_sign=True,
                content_commitment=False,
                key_encipherment=False,
                data_encipherment=False,
                key_agreement=False,
                encipher_only=False,
                decipher_only=False,
            ),
            critical=True,
        )
        .sign(clave, hashes.SHA256())
    )
    _guardar_clave(key, clave)
    _guardar_certificado(crt, certificado)
    return crt


def emitir_certificado_servidor(carpeta, ips):
    """Devuelve `(servidor.crt, servidor.key)` con las IPs dadas.

    Regenera solo si cambió el conjunto de IPs o falta algún archivo; con las
    mismas IPs reusa el certificado, así el servidor arranca igual cada día.
    """
    carpeta = Path(carpeta)
    asegurar_autoridad(carpeta)
    crt = carpeta / SERVIDOR_CRT
    key = carpeta / SERVIDOR_KEY
    registro = carpeta / SERVIDOR_IPS

    todas = sorted(set(ips) | {"127.0.0.1"})
    if crt.exists() and key.exists() and registro.exists():
        if registro.read_text(encoding="utf-8").split() == todas:
            return crt, key

    raiz_clave = serialization.load_pem_private_key(
        (carpeta / AUTORIDAD_KEY).read_bytes(), password=None
    )
    raiz = x509.load_pem_x509_certificate((carpeta / AUTORIDAD_CRT).read_bytes())

    clave = _nueva_clave()
    ahora = _ahora()
    certificado = (
        x509.CertificateBuilder()
        .subject_name(
            x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "Control de Stock")])
        )
        .issuer_name(raiz.subject)
        .public_key(clave.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(ahora - datetime.timedelta(days=1))
        .not_valid_after(ahora + datetime.timedelta(days=DIAS_DE_VALIDEZ_SERVIDOR - 1))
        .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
        .add_extension(
            x509.SubjectAlternativeName(
                [x509.IPAddress(ipaddress.ip_address(ip)) for ip in todas]
            ),
            critical=False,
        )
        .add_extension(
            x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]), critical=False
        )
        .sign(raiz_clave, hashes.SHA256())
    )
    _guardar_clave(key, clave)
    _guardar_certificado(crt, certificado)
    registro.write_text("\n".join(todas), encoding="utf-8")
    return crt, key
