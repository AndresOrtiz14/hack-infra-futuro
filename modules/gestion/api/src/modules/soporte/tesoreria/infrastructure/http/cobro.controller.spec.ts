import { NotFoundException } from '@nestjs/common';
import { CobroController } from './cobro.controller';
import { ClaveIncorrectaException } from '../../tesoreria.exceptions';
import { RegistrarCobroUseCase } from '../../application/cobro/registrar-cobro.use-case';
import { AnularCobroUseCase } from '../../application/cobro/anular-cobro.use-case';
import { ConsultarCobroUseCase } from '../../application/cobro/consultar-cobro.use-case';

/**
 * ANULAR UN COBRO PIDE LA CLAVE DE UN ADMINISTRADOR (auditoría del front
 * 12-11-2026, C2). Con solo el permiso de Vender, el cajero cobraba $20.000 en
 * efectivo, anulaba el cobro y se llevaba los billetes con el cierre cuadrado.
 */
describe('CobroController: anular un cobro', () => {
  const cobro = { id: 'cobro-1', clienteId: 'cli-1', medioPago: 'efectivo', total: 20000, estado: 'pagado' };

  function armar(existe = true) {
    const anular = { execute: jest.fn(() => Promise.resolve()) };
    const consultar = { execute: jest.fn(() => Promise.resolve(existe ? cobro : null)) };
    // La identidad de mentira: acepta una sola clave de administrador.
    const identidad = { confirmar: jest.fn((clave: string) => Promise.resolve(clave === 'la-del-jefe')) };
    const controller = new CobroController(
      {} as unknown as RegistrarCobroUseCase,
      anular as unknown as AnularCobroUseCase,
      consultar as unknown as ConsultarCobroUseCase,
      identidad,
    );
    return { controller, anular, identidad };
  }

  it('sin clave no anula nada', async () => {
    const { controller, anular } = armar();

    await expect(controller.anularCobro('cobro-1', {})).rejects.toBeInstanceOf(ClaveIncorrectaException);
    expect(anular.execute).not.toHaveBeenCalled();
  });

  it('con una clave que no es de administrador tampoco', async () => {
    const { controller, anular } = armar();

    await expect(controller.anularCobro('cobro-1', { clave: 'la-del-cajero' })).rejects.toBeInstanceOf(
      ClaveIncorrectaException,
    );
    expect(anular.execute).not.toHaveBeenCalled();
  });

  it('con la clave de un administrador anula y contesta el monto, que es lo que anota la bitácora', async () => {
    const { controller, anular } = armar();

    const respuesta = await controller.anularCobro('cobro-1', { clave: 'la-del-jefe' });

    expect(anular.execute).toHaveBeenCalledWith({ cobroId: 'cobro-1' });
    expect(respuesta).toEqual({ id: 'cobro-1', total: 20000, medioPago: 'efectivo' });
  });

  it('un cobro que no existe se contesta antes de mirar la clave: un id inventado no sirve para adivinarla', async () => {
    const { controller, identidad } = armar(false);

    await expect(controller.anularCobro('inventado', { clave: 'cualquiera' })).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(identidad.confirmar).not.toHaveBeenCalled();
  });
});
