import { RemitoController } from './remito.controller';
import { ClaveParaAnularGuiaException } from '../../despacho.exceptions';
import { ConfirmacionDeAdminPort } from '../../application/ports/confirmacion-de-admin.port';

const CLAVE_DEL_DUENO = 'clave-del-dueno';

class ClaveDelDueno extends ConfirmacionDeAdminPort {
  confirmar(clave: string): Promise<boolean> {
    return Promise.resolve(clave === CLAVE_DEL_DUENO);
  }
}

/**
 * #58 (revisión del 28-11-2026): anular una guía ya despachada devuelve al
 * stock todo lo que salió en el camión, y lo hacía cualquiera con el permiso
 * de guías. Ahora pide la clave de un administrador, como anular un cobro.
 */
describe('RemitoController · anular una guía', () => {
  const construir = () => {
    const anular = { execute: jest.fn().mockResolvedValue(undefined) };
    const nadie = {} as never;
    const controller = new RemitoController(
      nadie,
      nadie,
      nadie,
      nadie,
      nadie,
      anular as never,
      nadie,
      nadie,
      nadie,
      new ClaveDelDueno(),
    );
    return { controller, anular };
  };

  it('sin clave no anula nada', async () => {
    const { controller, anular } = construir();

    await expect(controller.anularRemito('guia-1', {})).rejects.toThrow(ClaveParaAnularGuiaException);
    expect(anular.execute).not.toHaveBeenCalled();
  });

  it('con una clave que no es de un administrador tampoco', async () => {
    const { controller, anular } = construir();

    await expect(controller.anularRemito('guia-1', { clave: 'adivinando' })).rejects.toThrow(
      ClaveParaAnularGuiaException,
    );
    expect(anular.execute).not.toHaveBeenCalled();
  });

  it('con la clave de un administrador, la anula', async () => {
    const { controller, anular } = construir();

    await controller.anularRemito('guia-1', { clave: CLAVE_DEL_DUENO });

    expect(anular.execute).toHaveBeenCalledWith({ remitoId: 'guia-1' });
  });
});
