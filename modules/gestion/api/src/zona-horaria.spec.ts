import { readFileSync } from 'fs';
import { join } from 'path';
import { ZONA_DE_CHILE, avisoDeZonaHoraria, fijarZonaDeChile } from './zona-horaria';

/**
 * LA HORA DEL PROCESO ES LA DE CHILE, aunque falte la variable del servicio:
 * con el proceso en UTC, la boleta de las 21:00 sale con la fecha de mañana.
 */
describe('La zona horaria del proceso', () => {
  it('sin TZ, queda la de Chile', () => {
    const entorno: NodeJS.ProcessEnv = {};
    fijarZonaDeChile(entorno);
    expect(entorno.TZ).toBe(ZONA_DE_CHILE);
  });

  it('una TZ puesta a propósito se respeta', () => {
    const entorno: NodeJS.ProcessEnv = { TZ: 'UTC' };
    fijarZonaDeChile(entorno);
    expect(entorno.TZ).toBe('UTC');
  });

  it('al arrancar avisa si el proceso no quedó en hora de Chile, y calla si quedó', () => {
    expect(avisoDeZonaHoraria('UTC')).toContain('Revisa la variable TZ');
    expect(avisoDeZonaHoraria(ZONA_DE_CHILE)).toBeNull();
  });

  it('main.ts la importa antes que todo lo demás', () => {
    const main = readFileSync(join(__dirname, 'main.ts'), 'utf8');
    // En Windows, con core.autocrlf, main.ts llega con CRLF: cortar solo por
    // '\n' deja un '\r' al final de cada línea.
    const primerImport = main.split(/\r?\n/).find((linea) => linea.startsWith('import '));
    expect(primerImport).toBe("import './zona-horaria';");
  });
});
