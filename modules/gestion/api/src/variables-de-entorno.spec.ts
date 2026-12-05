import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  VARIABLES_DE_ENTORNO,
  exigirVariablesDeEntorno,
  variablesFaltantes,
} from './variables-de-entorno';

/**
 * La matriz de variables de entorno: que exija lo que tiene que exigir, y que
 * no se quede vieja.
 *
 * El segundo describe es el que importa a la larga. Una lista escrita a mano se
 * desactualiza el día que alguien agrega un `process.env.LO_QUE_SEA` y no se
 * acuerda de declararlo; ahí la matriz pasa a mentir, que es peor que no
 * tenerla. El test recorre el código y falla si aparece una lectura sin
 * declarar.
 */
describe('variables de entorno', () => {
  describe('qué exige', () => {
    it('en producción, sin las obligatorias, no arranca', () => {
      expect(() => exigirVariablesDeEntorno({ NODE_ENV: 'production' })).toThrow(/DATABASE_URL/);
    });

    it('las nombra TODAS de una vez, no la primera', () => {
      // Quien configura el servicio quiere una sola pasada, no descubrir la
      // siguiente en cada deploy.
      let mensaje = '';
      try {
        exigirVariablesDeEntorno({ NODE_ENV: 'production' });
      } catch (error) {
        mensaje = error instanceof Error ? error.message : '';
      }

      const obligatorias = VARIABLES_DE_ENTORNO.filter((v) => v.exigencia === 'produccion');
      for (const variable of obligatorias) {
        expect(mensaje).toContain(variable.nombre);
      }
    });

    it('avisa cuáles fallan abiertas, que son las que no se notan', () => {
      // `JWT_SECRET` sin declarar no rompe nada visible: la app arranca y firma
      // con una cadena que está en el repositorio.
      let mensaje = '';
      try {
        exigirVariablesDeEntorno({ NODE_ENV: 'production' });
      } catch (error) {
        mensaje = error instanceof Error ? error.message : '';
      }

      expect(mensaje).toContain('anda MAL sin avisar');
    });

    /**
     * Un entorno de producción con todo puesto.
     *
     * `NODE_ENV` se fija DESPUÉS del bucle a propósito: también está declarada
     * en la matriz, así que el bucle la pisaría con 'un-valor' y entonces
     * `variablesFaltantes` cortaría por "no es producción" y el test pasaría
     * sin probar nada.
     */
    function entornoCompletoDeProduccion(): NodeJS.ProcessEnv {
      const entorno: NodeJS.ProcessEnv = {};
      for (const variable of VARIABLES_DE_ENTORNO) {
        entorno[variable.nombre] = 'un-valor';
      }
      entorno.NODE_ENV = 'production';
      return entorno;
    }

    it('con todas puestas, arranca', () => {
      expect(() => exigirVariablesDeEntorno(entornoCompletoDeProduccion())).not.toThrow();
    });

    it('una variable declarada pero vacía cuenta como ausente', () => {
      // El caso del secreto rotado a medias: la variable existe, el valor no.
      const entorno = entornoCompletoDeProduccion();
      entorno.JWT_SECRET = '   ';

      expect(variablesFaltantes(entorno).map((v) => v.nombre)).toEqual(['JWT_SECRET']);
    });

    it('fuera de producción no exige nada: el desarrollo anda sin configurar', () => {
      expect(variablesFaltantes({ NODE_ENV: 'development' })).toEqual([]);
      expect(variablesFaltantes({ NODE_ENV: 'test' })).toEqual([]);
    });

    it('no hay nombres repetidos', () => {
      const nombres = VARIABLES_DE_ENTORNO.map((v) => v.nombre);
      expect(new Set(nombres).size).toBe(nombres.length);
    });
  });

  describe('que no se quede vieja', () => {
    /** Todos los `.ts` del código, sin los tests. */
    function fuentes(directorio: string, acumulado: string[] = []): string[] {
      for (const entrada of readdirSync(directorio)) {
        const camino = join(directorio, entrada);
        if (statSync(camino).isDirectory()) {
          fuentes(camino, acumulado);
        } else if (camino.endsWith('.ts') && !camino.endsWith('.spec.ts')) {
          acumulado.push(camino);
        }
      }
      return acumulado;
    }

    it('toda lectura de process.env en el código está declarada en la matriz', () => {
      const declaradas = new Set(VARIABLES_DE_ENTORNO.map((v) => v.nombre));
      const sinDeclarar = new Map<string, string>();

      for (const archivo of fuentes(__dirname)) {
        const contenido = readFileSync(archivo, 'utf8');
        for (const coincidencia of contenido.matchAll(/process\.env\.([A-Z][A-Z0-9_]*)/g)) {
          const nombre = coincidencia[1];
          if (!declaradas.has(nombre) && !sinDeclarar.has(nombre)) {
            sinDeclarar.set(nombre, archivo);
          }
        }
      }

      // El mensaje dice dónde está la lectura, para no tener que buscarla.
      const detalle = [...sinDeclarar].map(([nombre, archivo]) => `${nombre} (${archivo})`).join('\n  ');
      expect(detalle).toBe('');
    });

    it('y toda variable declarada se lee en alguna parte del código', () => {
      // Al revés: una entrada que ya nadie lee es documentación que miente.
      const codigo = fuentes(__dirname)
        .map((archivo) => readFileSync(archivo, 'utf8'))
        .join('\n');

      const huerfanas = VARIABLES_DE_ENTORNO.filter((v) => !codigo.includes(v.nombre));

      expect(huerfanas.map((v) => v.nombre)).toEqual([]);
    });
  });
});
