import { FacturaCompraController } from './factura-compra.controller';
import { ClaveParaAnularCompraException } from '../../compras.exceptions';
import { ConfirmacionDeAdminPort } from '../../application/ports/confirmacion-de-admin.port';

const CLAVE_DEL_DUENO = 'clave-del-dueno';

class ClaveDelDueno extends ConfirmacionDeAdminPort {
  confirmar(clave: string): Promise<boolean> {
    return Promise.resolve(clave === CLAVE_DEL_DUENO);
  }
}

/**
 * ANULAR UNA COMPRA PIDE LA CLAVE DE UN ADMINISTRADOR (revisión del
 * 28-11-2026). Antes cualquiera con el permiso de Gastos anulaba una compra de
 * cualquier fecha: la mercadería salía del stock, el costo se revertía y la
 * deuda con el proveedor desaparecía.
 */
describe('FacturaCompraController · anular una compra', () => {
  const construir = () => {
    const anular = { execute: jest.fn().mockResolvedValue(undefined) };
    const nadie = {} as never;
    const controller = new FacturaCompraController(
      nadie,
      nadie,
      anular as never,
      nadie,
      nadie,
      nadie,
      nadie,
      nadie,
      nadie,
      nadie,
      nadie,
      nadie,
      new ClaveDelDueno(),
    );
    return { controller, anular };
  };

  it('sin clave no anula nada', async () => {
    const { controller, anular } = construir();

    await expect(controller.anularFactura('compra-1', {})).rejects.toThrow(ClaveParaAnularCompraException);
    expect(anular.execute).not.toHaveBeenCalled();
  });

  it('con una clave que no es de un administrador tampoco', async () => {
    const { controller, anular } = construir();

    await expect(controller.anularFactura('compra-1', { clave: 'adivinando' })).rejects.toThrow(
      ClaveParaAnularCompraException,
    );
    expect(anular.execute).not.toHaveBeenCalled();
  });

  it('con la clave de un administrador, la anula', async () => {
    const { controller, anular } = construir();

    await controller.anularFactura('compra-1', { clave: CLAVE_DEL_DUENO });

    expect(anular.execute).toHaveBeenCalledWith({ facturaId: 'compra-1' });
  });
});
