/**
 * EL CANDADO DE LA SUITE: SOLO CORRE CONTRA UNA BASE LOCAL Y DE PRUEBAS.
 *
 * `limpiarTablas` vacía TODAS las tablas de la base a la que apunta
 * `DATABASE_URL_TEST`, y `crearAppDePruebas` la crea y la migra si falta. Eso
 * es lo que hace que cada prueba parta de cero, y también lo que la vuelve
 * peligrosa: nada comprobaba adónde apuntaba la variable. Con la base de
 * producción puesta ahí (por un túnel, por un `.env` que quedó de otra cosa,
 * por copiar un comando) la primera prueba borraba las ventas de todos los
 * negocios.
 *
 * Se piden las dos cosas a la vez, porque cada una sola deja pasar un caso:
 *
 *  - que el servidor sea esta máquina. Un nombre de base inocente en un
 *    servidor de afuera sigue siendo una base de afuera.
 *  - que el nombre de la base empiece con `gestio_test`. Un túnel por ssh hace
 *    que producción se vea en `localhost`, y la base de desarrollo de todos los
 *    días (`gestio`) también vive ahí.
 *
 * No hay variable para saltárselo. Quien necesite otra cosa cambia esta regla
 * en un PR, donde se ve.
 *
 * El mensaje dice el servidor y la base, nunca la dirección entera: trae la
 * clave.
 */
export const PREFIJO_DE_BASE_DE_PRUEBAS = 'gestio_test';

const SERVIDORES_DE_ESTA_MAQUINA = ['localhost', '127.0.0.1', '::1', '[::1]'];

export function exigirBaseDePruebas(direccion: string): string {
  let destino: URL;
  try {
    destino = new URL(direccion);
  } catch {
    throw new Error(
      'DATABASE_URL_TEST no es una dirección de Postgres que se pueda leer. Las pruebas no corren ' +
        'sin saber contra qué base van, porque vacían todas sus tablas.',
    );
  }

  const servidor = destino.hostname.toLowerCase();
  const base = decodeURIComponent(destino.pathname.replace(/^\//, ''));

  const esDeEstaMaquina = SERVIDORES_DE_ESTA_MAQUINA.includes(servidor);
  const esDePruebas = base.startsWith(PREFIJO_DE_BASE_DE_PRUEBAS);

  if (!esDeEstaMaquina || !esDePruebas) {
    throw new Error(
      `Las pruebas no corren contra la base "${base}" del servidor "${servidor}". ` +
        'Vacían todas las tablas de su base, así que solo corren contra una base de esta máquina ' +
        `(localhost) cuyo nombre empiece con "${PREFIJO_DE_BASE_DE_PRUEBAS}". ` +
        'Revisa DATABASE_URL_TEST; si no la pones, se usa la base de pruebas de siempre.',
    );
  }

  return direccion;
}
