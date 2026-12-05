import { AgregarConEnvaseUseCase } from './agregar-con-envase.use-case';
import { AgregarLineaVentaUseCase } from './agregar-linea-venta.use-case';
import { EnvaseDeProductoPort } from '../ports/envase-de-producto.port';
import { lineaVentaDesde, LineaVentaInput } from '../linea-venta.input';

/**
 * EL CASCO SIN IVA (24-10-2026): el renglón del envase copiaba la tasa de la
 * bebida y la garantía se cobraba con IVA.
 */
describe('Vender con envase retornable', () => {
  function armar() {
    const lineas: LineaVentaInput[] = [];
    const agregar = {
      execute: jest.fn((input: { linea: LineaVentaInput }) => {
        lineas.push(input.linea);
        return Promise.resolve();
      }),
    } as unknown as AgregarLineaVentaUseCase;
    const envases = {
      consultar: jest.fn().mockResolvedValue({ nombre: 'Bebida 1,5 L', precioProducto: 1990, deposito: 300, tasaIva: '19' }),
    } as unknown as EnvaseDeProductoPort;
    return { lineas, caso: new AgregarConEnvaseUseCase(agregar, envases) };
  }

  it('la bebida lleva su IVA y el casco va como garantía, sin IVA', async () => {
    const { lineas, caso } = armar();
    await caso.execute({ documentoId: 'venta-1', productoId: 'bebida-1', cantidad: 2, envasesDevueltos: 0 });

    expect(lineas[0]).toMatchObject({ tasaIva: '19', precioUnitarioBruto: 1990 });
    expect(lineas[1]).toMatchObject({ tasaIva: '0', garantiaEnvase: true, cantidad: 2, precioUnitarioBruto: 300 });
    const casco = lineaVentaDesde(lineas[1]);
    expect(casco.esGarantiaDeEnvase()).toBe(true);
    expect(casco.ivaLinea().pesos).toBe(0);
  });
});
