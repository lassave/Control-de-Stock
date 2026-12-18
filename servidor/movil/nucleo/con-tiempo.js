// Le pone un tiempo máximo a algo que podría no terminar nunca.
//
// En el celular hay cosas que se pueden trabar sin avisar (un pedido a un servidor
// que no contesta, el almacenamiento del teléfono). Sin tiempo máximo, la pantalla
// se queda en «Vinculando…» para siempre y nadie sabe dónde falló.

export function conTiempo(promesa, ms, mensaje) {
  let temporizador;
  const limite = new Promise((_, rechazar) => {
    temporizador = setTimeout(() => rechazar(new Error(mensaje)), ms);
  });
  return Promise.race([promesa, limite]).finally(() => clearTimeout(temporizador));
}
