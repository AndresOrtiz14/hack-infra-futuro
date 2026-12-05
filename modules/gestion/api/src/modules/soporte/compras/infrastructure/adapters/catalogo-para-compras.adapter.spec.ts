import { Money } from '@shared/domain/value-objects/money.vo';
import { TasaIva } from '@shared/domain/value-objects/tasa-iva.vo';
import { Producto } from '@modules/catalogo/domain/entities/producto.entity';
import { InMemoryProductoRepository } from '@modules/catalogo/infrastructure/persistence/in-memory/in-memory-producto.repository';
import { CatalogoParaComprasAdapter } from './catalogo-para-compras.adapter';

/**
 * EL CATÁLOGO SE COMPLETA CON LAS COMPRAS (ILA, IL2), pero sin pisar lo que
 * alguien ya puso a mano: si la ficha dice vinos y la factura dice licores, se
 * queda vinos y lo decide una persona.
 */
describe('CatalogoParaComprasAdapter · guardar el impuesto a las bebidas', () => {
  const nuevo = (nombre: string, codigoIla: '24' | '25' | null = null) =>
    Producto.crear({ nombre, precio: Money.desdePesos(5000), tasaIvaDefault: TasaIva.IVA_19, codigoIla });

  it('lo guarda en la ficha que no tenía, y no toca la que ya tenía', async () => {
    const productos = new InMemoryProductoRepository();
    const pisco = nuevo('Pisco');
    const vino = nuevo('Vino', '25');
    await productos.guardar(pisco);
    await productos.guardar(vino);

    const actualizados = await new CatalogoParaComprasAdapter(productos).guardarIlaDondeFalte([
      { productoId: pisco.id.toString(), codigoIla: '24' },
      { productoId: vino.id.toString(), codigoIla: '24' },
      { productoId: 'no-existe', codigoIla: '24' },
    ]);

    expect(actualizados).toEqual([pisco.id.toString()]);
    expect((await productos.buscarPorId(pisco.id))?.codigoIla).toBe('24');
    expect((await productos.buscarPorId(vino.id))?.codigoIla).toBe('25');
  });
});
