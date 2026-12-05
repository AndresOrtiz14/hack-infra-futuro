import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * QUE NINGÚN CRON QUEDE CORRIENDO DURANTE LA SUITE.
 *
 * Esto no prueba un caso de negocio: prueba que la suite no se pise a sí misma.
 *
 * Los crons se levantan con `ScheduleModule.forRoot()` dentro de la app de
 * pruebas, así que un tick de cualquiera de ellos puede dispararse **mientras
 * corre otra suite** y escribir en la base que esa suite acaba de limpiar. Es
 * la explicación de los rojos que no se reproducían: los síntomas eran de
 * setup (401 en todo, 404 por configuración inexistente), no de negocio, y la
 * misma suite en la misma posición pasaba en una corrida y fallaba en otra.
 *
 * El test recorre el código buscando `@Cron(` y falla si un job no tiene
 * interruptor o si el interruptor no está apagado en `variables-de-entorno.ts`.
 * O sea: el día que alguien agregue un cron nuevo, se entera acá y no tres
 * semanas después en un rojo intermitente.
 */
describe('los crons están apagados durante la suite', () => {
  const RAIZ = join(__dirname, '..', 'src');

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

  /** Los archivos que declaran al menos un `@Cron(...)`. */
  const archivosConCron = fuentes(RAIZ).filter((archivo) =>
    /@Cron\(/.test(readFileSync(archivo, 'utf8')),
  );

  it('hay crons que revisar (si esto falla, el detector se rompió)', () => {
    // Sin esta comprobación, un cambio que rompa el recorrido dejaría los dos
    // tests de abajo pasando sobre una lista vacía.
    expect(archivosConCron.length).toBeGreaterThan(0);
  });

  it('cada archivo con @Cron declara un interruptor *_ENABLED', () => {
    const sinInterruptor = archivosConCron.filter(
      (archivo) => !/[A-Z_]+_ENABLED/.test(readFileSync(archivo, 'utf8')),
    );

    // `vencer-trials.cron.ts` fue el que faltaba: corría a medianoche sin
    // ninguna forma de apagarlo.
    expect(sinInterruptor).toEqual([]);
  });

  it('y todos esos interruptores están en "false" mientras corre la suite', () => {
    const interruptores = new Set<string>();
    for (const archivo of archivosConCron) {
      for (const coincidencia of readFileSync(archivo, 'utf8').matchAll(/([A-Z][A-Z0-9_]*_ENABLED)/g)) {
        interruptores.add(coincidencia[1]);
      }
    }

    const prendidos = [...interruptores].filter((nombre) => process.env[nombre] !== 'false');

    expect(prendidos).toEqual([]);
  });
});
