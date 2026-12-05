import { LoggerDeConsultasSinParametros } from './logger-de-consultas';

/**
 * LAS CONSULTAS SE VEN, SUS VALORES NO.
 *
 * El log de la CLI de migraciones queda en el log de cada despliegue de
 * Railway, y con `TYPEORM_LOGGING=true` el del servidor también. Lo que se fija
 * acá es que en ninguno de los dos aparezcan los parámetros.
 */
describe('El log de consultas de TypeORM', () => {
  const SECRETO = 'cofre-en-claro-RSASK-PRIVATE-KEY';
  let escrito: string[];

  beforeEach(() => {
    escrito = [];
    // Sin los colores de la consola: en el CI TypeORM resalta el SQL con
    // códigos ANSI entre cada palabra, y el texto deja de ser comparable.
    const guardar = (...args: unknown[]) => {
      escrito.push(args.map(String).join(' ').replace(/\u001b\[[0-9;]*m/g, ''));
    };
    jest.spyOn(console, 'log').mockImplementation(guardar);
    jest.spyOn(console, 'info').mockImplementation(guardar);
    jest.spyOn(console, 'warn').mockImplementation(guardar);
    jest.spyOn(console, 'error').mockImplementation(guardar);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('una consulta se escribe sin sus parámetros', () => {
    new LoggerDeConsultasSinParametros(true).logQuery('UPDATE "cafs" SET "archivo_xml" = $1 WHERE "id" = $2', [SECRETO, 'id']);

    expect(escrito.join('\n')).toContain('UPDATE "cafs" SET "archivo_xml" = $1');
    expect(escrito.join('\n')).not.toContain(SECRETO);
  });

  it('una consulta que falla, tampoco: ni los parámetros ni el valor que cita Postgres', () => {
    const delDriver = Object.assign(new Error(`invalid input syntax for type uuid: "${SECRETO}"`), {
      detail: `Failing row contains (${SECRETO}).`,
    });

    new LoggerDeConsultasSinParametros(true).logQueryError(delDriver, 'SELECT * FROM cafs WHERE id = $1', [SECRETO]);

    expect(escrito.join('\n')).toContain('invalid input syntax for type uuid');
    expect(escrito.join('\n')).not.toContain(SECRETO);
  });

  it('una consulta lenta, igual', () => {
    new LoggerDeConsultasSinParametros(true).logQuerySlow(5000, 'SELECT * FROM cafs WHERE id = $1', [SECRETO]);

    expect(escrito.join('\n')).not.toContain(SECRETO);
  });

  it('apagado no escribe nada', () => {
    new LoggerDeConsultasSinParametros(false).logQuery('SELECT 1', [SECRETO]);

    expect(escrito).toEqual([]);
  });
});
