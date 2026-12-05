/**
 * LA SUITE NO CORRE CONTRA UNA BASE QUE NO SEA LOCAL Y DE PRUEBAS.
 *
 * Cada prueba parte de cero porque `limpiarTablas` vacía todas las tablas de la
 * base de `DATABASE_URL_TEST`. Con esa variable apuntando a otra parte, lo que
 * se vacía es otra cosa. Acá se prueba la regla que lo impide y, sobre todo,
 * que el archivo que carga Jest antes de cada suite la aplica: si se niega ahí,
 * nadie alcanza a conectarse.
 *
 * No toca la base. Vive en este nivel porque es el que carga ese archivo.
 */
import { exigirBaseDePruebas } from './utils/base-de-pruebas';

describe('el candado de la suite de pruebas', () => {
  describe('la regla', () => {
    it('deja pasar la base de pruebas de esta máquina', () => {
      const deSiempre = 'postgres://gestio:gestio_dev@localhost:5433/gestio_test_1';
      const conNombrePropio = 'postgres://gestio:gestio_dev@127.0.0.1:5433/gestio_test_mi_rama';

      expect(exigirBaseDePruebas(deSiempre)).toBe(deSiempre);
      expect(exigirBaseDePruebas(conNombrePropio)).toBe(conNombrePropio);
      expect(() => exigirBaseDePruebas('postgres://gestio:gestio_dev@[::1]:5433/gestio_test_2')).not.toThrow();
      expect(() => exigirBaseDePruebas('postgres://gestio:gestio_dev@LOCALHOST:5433/gestio_test_2')).not.toThrow();
    });

    it('se niega con un servidor de afuera, aunque la base se llame como una de pruebas', () => {
      expect(() => exigirBaseDePruebas('postgres://higestio:secreta@64.176.27.203:5432/gestio_test_1')).toThrow(
        /no corren contra la base "gestio_test_1" del servidor "64\.176\.27\.203"/,
      );
      expect(() => exigirBaseDePruebas('postgres://u:p@bases-postgres:5432/gestio_test')).toThrow(/no corren/);
    });

    it('se niega con una base que no es de pruebas, aunque esté en esta máquina', () => {
      // Un túnel por ssh deja producción en localhost, y la base de desarrollo
      // de todos los días vive ahí también.
      expect(() => exigirBaseDePruebas('postgres://higestio:secreta@localhost:5432/higestio')).toThrow(
        /no corren contra la base "higestio"/,
      );
      expect(() => exigirBaseDePruebas('postgres://gestio:gestio_dev@localhost:5433/gestio')).toThrow(/no corren/);
      expect(() => exigirBaseDePruebas('postgres://gestio:gestio_dev@localhost:5433/')).toThrow(/no corren/);
    });

    it('se niega con algo que no es una dirección', () => {
      expect(() => exigirBaseDePruebas('higestio')).toThrow(/no es una dirección/);
      expect(() => exigirBaseDePruebas('')).toThrow(/no es una dirección/);
    });

    it('el mensaje no repite la clave de la base', () => {
      let mensaje = '';
      try {
        exigirBaseDePruebas('postgres://higestio:clave-muy-secreta@db.afuera.cl:5432/higestio');
      } catch (error) {
        mensaje = (error as Error).message;
      }

      expect(mensaje).toContain('db.afuera.cl');
      expect(mensaje).not.toContain('clave-muy-secreta');
    });
  });

  describe('lo que carga Jest antes de cada suite', () => {
    const urlDeEstaCorrida = process.env.DATABASE_URL_TEST;
    const baseDeEstaCorrida = process.env.DATABASE_URL;

    afterEach(() => {
      if (urlDeEstaCorrida === undefined) delete process.env.DATABASE_URL_TEST;
      else process.env.DATABASE_URL_TEST = urlDeEstaCorrida;
      if (baseDeEstaCorrida === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = baseDeEstaCorrida;
      jest.resetModules();
    });

    function cargarElEntornoDePruebas(): void {
      jest.isolateModules(() => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports -- hay que volver a ejecutar el módulo con otro entorno
        require('./utils/variables-de-entorno');
      });
    }

    it('se niega antes de conectarse si la variable apunta a producción', () => {
      process.env.DATABASE_URL_TEST = 'postgres://higestio:secreta@64.176.27.203:5432/higestio';

      expect(cargarElEntornoDePruebas).toThrow(/no corren contra la base "higestio"/);
      // Y no alcanzó a dejarla como la base de la aplicación.
      expect(process.env.DATABASE_URL).toBe(baseDeEstaCorrida);
    });

    it('con una base local y de pruebas carga como siempre', () => {
      process.env.DATABASE_URL_TEST = 'postgres://gestio:gestio_dev@localhost:5433/gestio_test_candado';

      expect(cargarElEntornoDePruebas).not.toThrow();
      expect(process.env.DATABASE_URL).toBe('postgres://gestio:gestio_dev@localhost:5433/gestio_test_candado');
    });
  });
});
