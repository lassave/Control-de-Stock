@echo off
chcp 65001 > nul
cd /d "%~dp0"

REM Se corre en el servidor. Guarda una copia de la base y baja de GitHub lo
REM ultimo que se subio con "Subir a produccion.bat". Despues, "Iniciar servidor.bat".

where git > nul 2>&1
if errorlevel 1 (
    echo.
    echo Falta instalar Git en esta PC: https://git-scm.com/download/win
    echo.
    pause
    exit /b 1
)

REM Con el servidor andando, bajar archivos nuevos lo dejaria a medias.
netstat -ano | findstr /R /C:":8000 .*LISTENING" > nul
if not errorlevel 1 (
    echo.
    echo El servidor esta en marcha. Cerra la ventana negra de "Iniciar servidor"
    echo y volve a hacer doble clic aca.
    echo.
    pause
    exit /b 1
)

REM Una copia de la base antes de tocar nada: un cambio puede traer migraciones.
if exist "servidor\inventario.db" if exist "servidor\.venv\Scripts\python.exe" (
    if not exist "servidor\copias" mkdir "servidor\copias"
    servidor\.venv\Scripts\python.exe -c "import sqlite3,datetime; o=sqlite3.connect('servidor/inventario.db'); d=sqlite3.connect('servidor/copias/inventario-'+datetime.datetime.now().strftime('%%Y%%m%%d-%%H%%M')+'.db'); o.backup(d); d.close(); o.close(); print('Copia de la base guardada en servidor\\copias')"
    if errorlevel 1 (
        echo.
        echo No se pudo copiar la base. No se actualiza nada.
        echo.
        pause
        exit /b 1
    )
)

echo.
echo Buscando la ultima version...
git pull --ff-only origin master
if errorlevel 1 (
    echo.
    echo No se pudo actualizar. Si dice que hay cambios locales, avisame antes de
    echo seguir: no se pisa nada.
    echo.
    pause
    exit /b 1
)

echo.
echo Listo. Version instalada:
git log --oneline -1
echo.
echo Ahora hace doble clic en "Iniciar servidor.bat".
echo.
pause
