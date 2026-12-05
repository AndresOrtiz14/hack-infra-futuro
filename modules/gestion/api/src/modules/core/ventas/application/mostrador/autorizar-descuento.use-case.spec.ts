import { AutorizarDescuentoUseCase, ClaveDeAdminIncorrectaException } from './autorizar-descuento.use-case';

describe('AutorizarDescuentoUseCase · el descuento sobre el tope', () => {
  it('con la clave de un administrador, se autoriza', async () => {
    const caso = new AutorizarDescuentoUseCase({ confirmar: (c) => Promise.resolve(c === 'la-del-jefe') });

    await expect(caso.execute({ clave: 'la-del-jefe' })).resolves.toEqual({ autorizado: true });
  });

  it('con otra clave, no: el cajero solo no puede regalar más que el tope', async () => {
    const caso = new AutorizarDescuentoUseCase({ confirmar: () => Promise.resolve(false) });

    await expect(caso.execute({ clave: 'la-mia' })).rejects.toBeInstanceOf(ClaveDeAdminIncorrectaException);
  });

  it('autorizada, queda guardada con su % y devuelve el id que la venta trae de vuelta', async () => {
    const guardadas: unknown[] = [];
    const caso = new AutorizarDescuentoUseCase(
      { confirmar: () => Promise.resolve(true) },
      {
        registrar: (a) => {
          guardadas.push(a);
          return Promise.resolve('autorizacion-1');
        },
        usar: () => Promise.resolve(false),
      },
    );

    const r = await caso.execute({ clave: 'la-del-jefe', porcentaje: 40, monto: 2000, sobre: 'Queso' });

    expect(r).toEqual({ autorizado: true, autorizacionId: 'autorizacion-1' });
    expect(guardadas).toEqual([{ porcentaje: 40, monto: 2000, sobre: 'Queso' }]);
  });

  it('con la clave mala no se guarda nada', async () => {
    const registrar = jest.fn();
    const caso = new AutorizarDescuentoUseCase({ confirmar: () => Promise.resolve(false) }, { registrar, usar: jest.fn() });

    await expect(caso.execute({ clave: 'x', porcentaje: 40 })).rejects.toBeInstanceOf(ClaveDeAdminIncorrectaException);
    expect(registrar).not.toHaveBeenCalled();
  });

  // Flujos del 02-12-2026: como vender sin boleta (H10), la autorización queda
  // a nombre de quien escribió la clave, y la respuesta trae su nombre para la bitácora.
  it('queda a nombre del administrador que escribió la clave, y dice su nombre', async () => {
    const guardadas: unknown[] = [];
    const caso = new AutorizarDescuentoUseCase(
      {
        confirmar: () => Promise.resolve(true),
        quienAutoriza: () => Promise.resolve('admin-ana'),
        nombreDe: () => Promise.resolve('Ana'),
      },
      {
        registrar: (a) => {
          guardadas.push(a);
          return Promise.resolve('autorizacion-1');
        },
        usar: () => Promise.resolve(false),
      },
    );

    const r = await caso.execute({ clave: 'la-de-ana', porcentaje: 40, monto: 2000, sobre: 'Queso' });

    expect(r).toEqual({ autorizado: true, autorizacionId: 'autorizacion-1', administrador: 'Ana' });
    expect(guardadas).toEqual([{ porcentaje: 40, monto: 2000, sobre: 'Queso', autorizadoPor: 'admin-ana' }]);
  });
});
