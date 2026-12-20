"""Chequeo de salud del servidor: si no contesta, lo reinicia.

Cubre un caso que el reintento de `arrancar_servicio.bat` no ve: un corte de
red puede dejar el proceso vivo pero sordo (no cierra el socket, no sale),
así que el .bat nunca nota que hay que levantarlo de nuevo. Este chequeo sí
lo nota, porque prueba contestar un pedido real y no solo mirar si el
proceso existe.

Pensado para correr cada pocos minutos desde el Programador de tareas
(tarea "Control de Stock - Chequeo de salud"). Si el servidor no contesta,
mata el proceso y no hace nada más: quien lo vuelve a levantar es el mismo
reintento de siempre, en los 5 segundos que ya tenía de margen.
"""

import subprocess
import urllib.request

URL = "http://127.0.0.1:8000/"
SEGUNDOS_DE_ESPERA = 5


def servidor_responde():
    try:
        with urllib.request.urlopen(URL, timeout=SEGUNDOS_DE_ESPERA) as respuesta:
            return respuesta.status == 200
    except Exception:
        return False


def pids_de_iniciar_py(salida_wmic):
    """Los PID de los `python.exe` que están corriendo `iniciar.py`.

    Por línea de comando y no por nombre de proceso: en esta PC puede haber
    otros `python.exe` corriendo algo que no tiene nada que ver, y matarlos
    por las dudas sería peor que el problema que se quiere arreglar.
    """
    pids = []
    for linea in salida_wmic.splitlines():
        if "iniciar.py" in linea:
            pids.append(linea.strip().split()[-1])
    return pids


def matar_servidor_colgado():
    salida = subprocess.run(
        ["wmic", "process", "where", "name='python.exe'", "get", "CommandLine,ProcessId"],
        capture_output=True, text=True,
    ).stdout
    for pid in pids_de_iniciar_py(salida):
        subprocess.run(["taskkill", "/PID", pid, "/T", "/F"], capture_output=True)


def main():
    if servidor_responde():
        return
    print("El servidor no contesta, lo reinicio.")
    matar_servidor_colgado()


if __name__ == "__main__":
    main()
