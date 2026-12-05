import { ServiciosDeTercerosController } from './servicios-de-terceros.controller';
import type { RegistrarOperacionDeServicioDto } from './dto/servicio-de-terceros.dto';

/**
 * LA COMISIÓN A MANO ES DE QUIEN ADMINISTRA LAS RECARGAS (hallazgo 2.3 del
 * ciclo del 01-12). La cajera anota recargas con el permiso de Vender; si manda
 * `comision`, se usa la del servicio.
 */
describe('ServiciosDeTercerosController: anotar una recarga', () => {
  function controller() {
    const registrar = { execute: jest.fn().mockResolvedValue({ id: 'op-1', comision: 0, aRendir: 0 }) };
    const sinUso = {} as never;
    const c = new ServiciosDeTercerosController(
      sinUso,
      sinUso,
      sinUso,
      registrar as never,
      sinUso,
      sinUso,
      sinUso,
      sinUso,
      sinUso,
    );
    return { c, registrar };
  }

  const dto = { recibido: 10000, comision: 10000, cuentaId: 'caja-1', medioPago: 'efectivo' } as RegistrarOperacionDeServicioDto;

  it('la cajera (solo Vender) manda comisión: no llega al caso de uso', async () => {
    const { c, registrar } = controller();
    await c.registrarOperacion('servicio-1', dto, { user: { esAdmin: false, modulos: ['ventas', 'tesoreria'] } as never });
    expect(registrar.execute).toHaveBeenCalledWith(expect.objectContaining({ servicioId: 'servicio-1', comision: undefined }));
  });

  it('quien tiene Recargas, o el administrador, sí la pone', async () => {
    for (const user of [
      { esAdmin: false, modulos: ['servicios_terceros'] },
      { esAdmin: true, modulos: [] },
    ]) {
      const { c, registrar } = controller();
      await c.registrarOperacion('servicio-1', dto, { user: user as never });
      expect(registrar.execute).toHaveBeenCalledWith(expect.objectContaining({ comision: 10000 }));
    }
  });
});
