import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

// VIVE ACÁ Y NO ADENTRO DE `migrations/` A PROPÓSITO: el datasource carga las
// migraciones con el glob `migrations/*.{ts,js}` (typeorm-datasource.ts), así
// que un spec dentro de esa carpeta se cargaría como si fuera una migración.

const CARPETA = join(__dirname, 'migrations');

/**
 * El par que YA colisiona y que a propósito no se renombra.
 *
 * TypeORM identifica una migración aplicada por el `name` que guarda en la
 * tabla `migrations`, y las dos clases lo fijan a mano con el timestamp
 * adentro. Renumerar cambia ese `name`, TypeORM la ve como nunca aplicada y la
 * vuelve a correr — y `PlanInicioSinModulosPyme` es un UPDATE que le saca
 * módulos a los tenants del plan `inicio`, con el `down()` vacío a propósito.
 * En una base con datos reales eso es pérdida silenciosa.
 *
 * Hoy no rompe nada porque tocan tablas distintas. Lo que este test impide es
 * que aparezca una colisión NUEVA, que es cuando el problema se vuelve real.
 */
const COLISION_HEREDADA = ['1784860000000'];

describe('migraciones', () => {
  it('ninguna comparte timestamp con otra', () => {
    const timestamps = readdirSync(CARPETA)
      .filter((archivo) => archivo.endsWith('.ts'))
      .map((archivo) => archivo.split('-')[0]);

    const vistos = new Set<string>();
    const repetidos = new Set<string>();
    for (const timestamp of timestamps) {
      if (vistos.has(timestamp)) {
        repetidos.add(timestamp);
      }
      vistos.add(timestamp);
    }

    const nuevos = [...repetidos].filter((t) => !COLISION_HEREDADA.includes(t));

    // Con un empate, el orden entre las dos lo decide cómo el sistema de
    // archivos devuelva el glob: no hay garantía de que una máquina, el CI y
    // producción las apliquen en el mismo orden.
    expect(nuevos).toEqual([]);
  });

  it('el timestamp de cada archivo coincide con el del nombre de su clase', () => {
    // Si no coinciden, el orden de aplicación (que sale del nombre de la clase)
    // no es el que sugiere el nombre del archivo, y eso es imposible de leer.
    const desalineadas: string[] = [];

    for (const archivo of readdirSync(CARPETA).filter((a) => a.endsWith('.ts'))) {
      const timestampDelArchivo = archivo.split('-')[0];
      const contenido = readFileSync(join(CARPETA, archivo), 'utf8');
      const clase = contenido.match(/export class \w+?(\d{13,})\s+implements/);
      if (!clase || clase[1] !== timestampDelArchivo) {
        desalineadas.push(archivo);
      }
    }

    expect(desalineadas).toEqual([]);
  });
});
