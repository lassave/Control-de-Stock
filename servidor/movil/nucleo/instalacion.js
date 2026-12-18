// ¿Hay que pedirle al operario que instale la web en la pantalla de inicio?
//
// En iPhone, la web abierta en Safari y la instalada en la pantalla de inicio
// guardan sus datos por separado: lo que se vincula en una no existe en la otra.
// Por eso hay que instalar ANTES de vincular, y se avisa solo en iOS (ahí no
// corresponde decirlo en Android ni en una compu).

export function debeAvisarInstalacion({ standalone, userAgent }) {
  const esIos = /iPhone|iPad|iPod/.test(userAgent ?? "");
  return esIos && standalone !== true;
}
