import { BadRequestException } from '@nestjs/common';
import { diasAcotados, exigirDia } from './dia-de-la-consulta';

describe('exigirDia', () => {
  it('un día bien escrito pasa tal cual', () => {
    expect(exigirDia('2026-11-13', 'el día de las rutas')).toBe('2026-11-13');
    expect(exigirDia(' 2026-02-28 ', 'el día')).toBe('2026-02-28');
  });

  it.each([undefined, '', 'hoy', '13-11-2026', '2026-13-01', '2026-02-31', '2026-11-13T10:00:00Z', 20261113])(
    '%p responde 400 con qué mandar, no un error interno',
    (valor) => {
      try {
        exigirDia(valor, 'el día de las rutas');
        throw new Error('debió rechazarlo');
      } catch (error) {
        expect(error).toBeInstanceOf(BadRequestException);
        expect((error as BadRequestException).getResponse()).toMatchObject({
          statusCode: 400,
          code: 'DIA_INVALIDO',
          message: 'Indica el día de las rutas como AAAA-MM-DD, por ejemplo 2026-11-13.',
        });
      }
    },
  );
});

describe('diasAcotados', () => {
  it('sin valor, con texto o con un negativo usa el valor por defecto', () => {
    expect(diasAcotados(undefined, 7, 3650)).toBe(7);
    expect(diasAcotados('', 7, 3650)).toBe(7);
    expect(diasAcotados('pronto', 7, 3650)).toBe(7);
    expect(diasAcotados('-3', 7, 3650)).toBe(7);
  });

  it('un número normal pasa entero', () => {
    expect(diasAcotados('30', 7, 3650)).toBe(30);
    expect(diasAcotados('30.9', 7, 3650)).toBe(30);
    expect(diasAcotados('0', 7, 3650)).toBe(0);
  });

  it('un número enorme queda en el tope en vez de reventar más adelante', () => {
    expect(diasAcotados('2147483648', 7, 3650)).toBe(3650);
    expect(diasAcotados('1e300', 7, 3650)).toBe(3650);
  });
});
