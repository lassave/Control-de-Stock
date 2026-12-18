import ipaddress

from cryptography import x509
from cryptography.hazmat.primitives.asymmetric import padding
from cryptography.x509.oid import ExtendedKeyUsageOID

from app import certificados


def _cargar(ruta):
    return x509.load_pem_x509_certificate(ruta.read_bytes())


def test_la_autoridad_se_crea_una_sola_vez(tmp_path):
    primera = certificados.asegurar_autoridad(tmp_path)
    contenido = primera.read_bytes()

    segunda = certificados.asegurar_autoridad(tmp_path)

    assert segunda == primera
    assert segunda.read_bytes() == contenido


def test_el_certificado_trae_las_ips_como_nombres_alternativos(tmp_path):
    certificados.asegurar_autoridad(tmp_path)

    crt, _ = certificados.emitir_certificado_servidor(
        tmp_path, ["192.168.1.20", "10.0.0.5"]
    )

    san = _cargar(crt).extensions.get_extension_for_class(
        x509.SubjectAlternativeName
    )
    ips = san.value.get_values_for_type(x509.IPAddress)
    assert ipaddress.ip_address("192.168.1.20") in ips
    assert ipaddress.ip_address("10.0.0.5") in ips
    assert ipaddress.ip_address("127.0.0.1") in ips


def test_el_certificado_esta_firmado_por_la_autoridad(tmp_path):
    raiz = _cargar(certificados.asegurar_autoridad(tmp_path))
    crt, _ = certificados.emitir_certificado_servidor(tmp_path, ["192.168.1.20"])
    servidor = _cargar(crt)

    raiz.public_key().verify(
        servidor.signature,
        servidor.tbs_certificate_bytes,
        padding.PKCS1v15(),
        servidor.signature_hash_algorithm,
    )
    assert servidor.issuer == raiz.subject


def test_la_validez_no_pasa_de_800_dias(tmp_path):
    certificados.asegurar_autoridad(tmp_path)
    crt, _ = certificados.emitir_certificado_servidor(tmp_path, ["192.168.1.20"])
    servidor = _cargar(crt)

    dias = (servidor.not_valid_after_utc - servidor.not_valid_before_utc).days

    assert dias <= 800


def test_el_certificado_sirve_para_servidor(tmp_path):
    certificados.asegurar_autoridad(tmp_path)
    crt, _ = certificados.emitir_certificado_servidor(tmp_path, ["192.168.1.20"])

    uso = _cargar(crt).extensions.get_extension_for_class(x509.ExtendedKeyUsage)

    assert ExtendedKeyUsageOID.SERVER_AUTH in uso.value


def test_no_se_regenera_si_las_ips_no_cambiaron(tmp_path):
    certificados.asegurar_autoridad(tmp_path)
    crt, _ = certificados.emitir_certificado_servidor(tmp_path, ["192.168.1.20"])
    antes = _cargar(crt).serial_number

    crt, _ = certificados.emitir_certificado_servidor(tmp_path, ["192.168.1.20"])

    assert _cargar(crt).serial_number == antes


def test_se_regenera_si_cambia_una_ip(tmp_path):
    certificados.asegurar_autoridad(tmp_path)
    crt, _ = certificados.emitir_certificado_servidor(tmp_path, ["192.168.1.20"])
    antes = _cargar(crt).serial_number

    crt, _ = certificados.emitir_certificado_servidor(tmp_path, ["192.168.1.99"])

    assert _cargar(crt).serial_number != antes
    san = _cargar(crt).extensions.get_extension_for_class(
        x509.SubjectAlternativeName
    )
    assert ipaddress.ip_address("192.168.1.99") in san.value.get_values_for_type(
        x509.IPAddress
    )
