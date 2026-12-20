<!--
  Notas de cada versión publicada, la más nueva arriba. Las lee el panel
  en la pestaña «Novedades» (GET /api/novedades).

  Formato: una línea "## <fecha o lo que sea> · build <N>" por versión,
  seguida de viñetas "- " con lo que cambió. Se edita a mano, antes o
  después de correr "Publicar app.bat".
-->

## 2026-12-19 · Excel y líneas por ubicación · build 335

- El maestro se puede importar directo desde Excel (.xlsx), sin pasar por CSV.
- Nueva opción «Una línea distinta por…»: la misma pieza en distintas ubicaciones o condiciones queda como líneas separadas que comparten código de barras; las filas totalmente iguales se suman.
- Solo se suman las filas idénticas, costo incluido: nunca se promedia el costo. Si la misma pieza, ubicación y condición trae otro costo, queda como otra línea (`…#2`).
- El código a mano ya viene con el comienzo que comparten los códigos del maestro (por ejemplo «G-»): solo se tipean los números. Se detecta solo; con códigos numéricos no cambia nada.
- En Android y en el iPhone, al escanear un código que está en varias líneas aparece la lista para elegir cuál se cuenta. Las apps de Android hay que actualizarlas.

## 2026-12-18 · web para iPhone

- Ahora se puede contar con un iPhone: el panel trae la guía para instalar la web del celular en la pantalla de inicio.
- Funciona como la app de Android: «Lo mío», escaneo con la cámara, conteo a mano o buscando, y sigue andando sin señal.
- Todavía no permite dar de alta un código nuevo ni anular un conteo desde el iPhone: eso se hace desde el panel.
- Conviene reservar la IP de la PC en el router, para que la web instalada no pierda la dirección.

## 2026-08-22 · build 226

- Botón de linterna en la pantalla de escaneo, para contar en depósitos oscuros.
- «Productos asignados» tiene un diseño nuevo: tarjetas por ubicación que se pueden colapsar, y tema oscuro o claro a elección.
- La app ya muestra su propia versión instalada, al pie de «Productos asignados».
