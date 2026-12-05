import { AgregarEnUnidadAlternativaUseCase } from './agregar-en-unidad-alternativa.use-case';
import { UnidadAlternativaPort } from '../ports/unidad-alternativa.port';
import { ProductoSinUnidadAlternativaException } from '../../ventas.exceptions';

/**
 * LA PALTA DE A UNA, CUANDO SE VENDE POR KILO.
 *
 * Lo que se prueba acá es que la línea que queda guardada está en la UNIDAD
 * BASE: es lo único que hace que el stock descuente los kilos que de verdad
 * salieron de la góndola y que el documento declare la cantidad real.
 */
describe('AgregarEnUnidadAlternativa', () => {
  const PALTA = {
    nombre: 'Palta hass',
    unidad: 'unidad',
    precio: 600,
    equivalencia: 0.25,
    tasaIva: '19',
  };

  const puerto = (respuesta: typeof PALTA | null): UnidadAlternativaPort => ({
    consultar: jest.fn().mockResolvedValue(respuesta),
  });

  const agregarItem = () => ({ execute: jest.fn() });

  it('guarda la línea en KILOS, no en paltas', async () => {
    const item = agregarItem();
    await new AgregarEnUnidadAlternativaUseCase(item as any, puerto(PALTA)).execute({
      documentoId: 'venta-1',
      productoId: 'palta',
      cantidad: 3,
    });

    expect(item.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        linea: expect.objectContaining({ cantidad: 0.75 }),
      }),
    );
  });

  it('el total de la línea es EXACTO: tres paltas a $600 son $1.800', async () => {
    // El unitario por kilo se redondea hacia arriba y la diferencia va al
    // descuento, igual que en el pack: sin eso el cliente paga $1.799 o $1.801
    // y el cajero tiene que explicar por qué.
    const item = agregarItem();
    await new AgregarEnUnidadAlternativaUseCase(item as any, puerto(PALTA)).execute({
      documentoId: 'venta-1',
      productoId: 'palta',
      cantidad: 3,
    });

    const { linea } = item.execute.mock.calls[0][0];
    expect(linea.precioUnitarioBruto * linea.cantidad - linea.redondeo).toBe(1800);
  });

  it('el descuento nunca es negativo, que es lo único que el dominio no acepta', async () => {
    const item = agregarItem();
    await new AgregarEnUnidadAlternativaUseCase(
      item as any,
      puerto({ ...PALTA, precio: 500, equivalencia: 0.3 }),
    ).execute({ documentoId: 'venta-1', productoId: 'palta', cantidad: 7 });

    const { linea } = item.execute.mock.calls[0][0];
    expect(linea.redondeo).toBeGreaterThanOrEqual(0);
  });

  it('la descripción dice lo que el cliente pidió, no los kilos', async () => {
    const item = agregarItem();
    await new AgregarEnUnidadAlternativaUseCase(item as any, puerto(PALTA)).execute({
      documentoId: 'venta-1',
      productoId: 'palta',
      cantidad: 3,
    });

    const { linea } = item.execute.mock.calls[0][0];
    expect(linea.descripcion).toBe('Palta hass (3 unidad)');
  });

  it('un producto que se vende de una sola forma lo dice, en vez de cobrar cualquier cosa', async () => {
    const item = agregarItem();
    await expect(
      new AgregarEnUnidadAlternativaUseCase(item as any, puerto(null)).execute({
        documentoId: 'venta-1',
        productoId: 'lechuga',
        cantidad: 2,
      }),
    ).rejects.toThrow(ProductoSinUnidadAlternativaException);
    expect(item.execute).not.toHaveBeenCalled();
  });
});
