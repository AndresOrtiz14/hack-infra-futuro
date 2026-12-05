import { ValidationError } from '@nestjs/common';
import { excepcionDeValidacionEnEspanol, nombreHumano } from './validacion-en-espanol';

function error(property: string, constraints: Record<string, string>, children: ValidationError[] = []): ValidationError {
  return { property, constraints, children } as ValidationError;
}

describe('excepcionDeValidacionEnEspanol', () => {
  it('traduce el constraint y nombra el campo como una persona', () => {
    const e = excepcionDeValidacionEnEspanol([error('precio', { isInt: 'precio must be an integer number' })]);
    const cuerpo = e.getResponse() as { message: string; code: string };
    expect(cuerpo.code).toBe('DATOS_INVALIDOS');
    expect(cuerpo.message).toBe('El precio tiene que ser un número entero, sin punto ni coma');
    expect(JSON.stringify(cuerpo)).not.toMatch(/must|should/);
  });

  it('respeta un mensaje que ya escribimos en español', () => {
    const e = excepcionDeValidacionEnEspanol([
      error('password', { minLength: 'La clave necesita al menos 8 caracteres' }),
    ]);
    expect((e.getResponse() as { message: string }).message).toBe('La clave necesita al menos 8 caracteres');
  });

  it('dice en qué renglón está el problema cuando la lista viene anidada', () => {
    const e = excepcionDeValidacionEnEspanol([
      error('lineas', {}, [error('1', {}, [error('cantidad', { min: 'cantidad must not be less than 1' })])]),
    ]);
    expect((e.getResponse() as { message: string }).message).toBe('Renglón 2: la cantidad tiene que ser 1 o más');
  });

  it('un campo desconocido igual sale en español', () => {
    const e = excepcionDeValidacionEnEspanol([error('stockMinimoRaro', { isNumber: 'stockMinimoRaro must be a number' })]);
    expect((e.getResponse() as { message: string }).message).toBe('"stock minimo raro" tiene que ser un número');
  });

  it('con varios errores devuelve una lista corta, sin repetidos', () => {
    const e = excepcionDeValidacionEnEspanol([
      error('nombre', { isString: 'nombre must be a string', minLength: 'nombre must be longer than or equal to 1 characters' }),
      error('email', { isEmail: 'email must be an email' }),
    ]);
    const m = (e.getResponse() as { message: string[] }).message;
    expect(m).toEqual(['El nombre tiene que ser texto', 'Falta el nombre', 'Revisa el correo: no parece un correo válido']);
  });

  it('nombreHumano usa el diccionario o separa el camelCase', () => {
    expect(nombreHumano('rut')).toBe('el RUT');
    expect(nombreHumano('unidadesPorBulto')).toBe('las unidades por bulto');
    expect(nombreHumano('credencial')).toBe('la credencial');
    expect(nombreHumano('cosaNuevaId')).toBe('"cosa nueva"');
  });
});
