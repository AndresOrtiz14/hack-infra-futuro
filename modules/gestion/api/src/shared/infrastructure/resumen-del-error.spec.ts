import { QueryFailedError } from 'typeorm';
import { resumenDelError } from './resumen-del-error';

/** El error tal como lo arma TypeORM cuando Postgres rechaza una consulta. */
function errorDeConsulta(mensaje: string, delDriver: Record<string, unknown>, parametros: unknown[]): QueryFailedError {
  return new QueryFailedError(
    'INSERT INTO identidad_usuarios (id, email, password_hash) VALUES ($1, $2, $3)',
    parametros,
    Object.assign(new Error(mensaje), delDriver),
  );
}

/**
 * EL LOG NO GUARDA DATOS DE NADIE.
 *
 * Lo que se fija acá es que, de un error de consulta, al log llega lo que sirve
 * para diagnosticar (código, tabla, restricción, dónde pasó) y no los
 * parámetros ni la fila que Postgres repite en su `detail`.
 */
describe('El resumen del error para el log', () => {
  const HASH = '$2b$10$abcdefghijklmnopqrstuuJ8m3l4Q5h6kZr0e1T2y3U4i5O6p7A8s';
  const CORREO = 'don.claudio@ejemplo.cl';

  it('de una consulta que falla, NO escribe los parámetros ni la fila', () => {
    const error = errorDeConsulta(
      'duplicate key value violates unique constraint "UQ_identidad_usuarios_email"',
      {
        code: '23505',
        table: 'identidad_usuarios',
        constraint: 'UQ_identidad_usuarios_email',
        detail: `Key (email)=(${CORREO}) already exists.`,
      },
      ['00000000-0000-4000-8000-000000000001', CORREO, HASH],
    );

    const resumen = resumenDelError(error);

    expect(resumen).not.toContain(CORREO);
    expect(resumen).not.toContain(HASH);
    expect(resumen).not.toContain('VALUES');
    // Y sí lo que sirve para saber qué pasó y dónde.
    expect(resumen).toContain('23505');
    expect(resumen).toContain('tabla=identidad_usuarios');
    expect(resumen).toContain('restricción=UQ_identidad_usuarios_email');
    expect(resumen).toMatch(/\n\s+at /);
  });

  it('cuando Postgres cita el valor que rechazó, el valor no pasa', () => {
    const error = errorDeConsulta(
      'invalid input syntax for type timestamp with time zone: "12.345.678-5"',
      { code: '22007' },
      ['12.345.678-5'],
    );

    const resumen = resumenDelError(error);

    expect(resumen).not.toContain('12.345.678-5');
    expect(resumen).toContain('invalid input syntax for type timestamp with time zone');
  });

  it('de un error con datos colgando (los headers de un pedido, por ejemplo), solo el nombre, el mensaje y la pila', () => {
    const error = Object.assign(new Error('La pasarela respondió 500'), {
      config: { headers: { Authorization: 'Bearer secreto-de-verdad' } },
      body: { email: CORREO },
    });

    const resumen = resumenDelError(error);

    expect(resumen.startsWith('Error: La pasarela respondió 500')).toBe(true);
    expect(resumen).not.toContain('secreto-de-verdad');
    expect(resumen).not.toContain(CORREO);
  });

  it('de algo que no es un Error, solo el tipo', () => {
    expect(resumenDelError({ password: 'hunter2' })).toBe('(se lanzó algo que no es un Error: object)');
  });

  it('la causa se resume igual, sin sus datos', () => {
    const causa = errorDeConsulta('null value in column "rut"', { code: '23502', table: 'clientes_clientes' }, [CORREO]);
    const error = new Error('No se pudo guardar el cliente', { cause: causa });

    const resumen = resumenDelError(error);

    expect(resumen).toContain('causa: QueryFailedError 23502');
    expect(resumen).not.toContain(CORREO);
  });
});
