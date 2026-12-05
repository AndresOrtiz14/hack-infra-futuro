import { Money } from '@shared/domain/value-objects/money.vo';
import { TasaIva } from '@shared/domain/value-objects/tasa-iva.vo';
import { Producto } from './producto.entity';
import { CodigoProducto } from '../value-objects/codigo-producto.vo';

/**
 * La misma mercadería con más de un código de barras.
 *
 * El caso es de todos los días en el almacén: la misma bebida convive en
 * góndola con el envase viejo y el nuevo, y cada uno trae su código. Con un
 * código por ficha, el segundo no lo encontraba la pistola y el cajero daba de
 * alta el producto otra vez: dos fichas, el stock partido en dos, y la
 * reposición calculada sobre la mitad.
 */
describe('los códigos de barra de un producto', () => {
  const nuevo = (codigo?: string) =>
    Producto.crear({
      nombre: 'Bebida 1,5 L',
      precio: Money.desdePesos(1990),
      tasaIvaDefault: TasaIva.desdeCodigo('19'),
      codigo: codigo === undefined ? null : CodigoProducto.crear(codigo),
    });

  it('el segundo código se suma sin tocar el principal', () => {
    const producto = nuevo('7801');

    producto.agregarCodigo(CodigoProducto.crear('7802'));

    expect(producto.codigo?.valor).toBe('7801');
    expect(producto.todosLosCodigos.map((c) => c.valor)).toEqual(['7801', '7802']);
  });

  it('un producto sin código toma el primero como principal', () => {
    // Es lo normal en la verdulería: el producto se carga a mano y recién
    // después alguien le escanea el envase.
    const producto = nuevo();

    producto.agregarCodigo(CodigoProducto.crear('7801'));

    expect(producto.codigo?.valor).toBe('7801');
    expect(producto.codigosAlternativos).toHaveLength(0);
  });

  it('agregar el mismo código dos veces no lo duplica', () => {
    // El cajero escanea de nuevo por las dudas. Que ya esté no es un error:
    // quiso que ese código encuentre este producto y ya lo encuentra.
    const producto = nuevo('7801');

    producto.agregarCodigo(CodigoProducto.crear('7802'));
    producto.agregarCodigo(CodigoProducto.crear('7802'));
    producto.agregarCodigo(CodigoProducto.crear('7801'));

    expect(producto.todosLosCodigos.map((c) => c.valor)).toEqual(['7801', '7802']);
  });

  it('sacar el principal asciende al siguiente, no deja al producto sin código', () => {
    // Dejarlo sin principal escondería en los listados un código que la pistola
    // igual encuentra, y nadie entendería por qué el producto "no tiene código".
    const producto = nuevo('7801');
    producto.agregarCodigo(CodigoProducto.crear('7802'));

    producto.quitarCodigo(CodigoProducto.crear('7801'));

    expect(producto.codigo?.valor).toBe('7802');
    expect(producto.codigosAlternativos).toHaveLength(0);
  });

  it('sacar un alternativo deja el principal donde estaba', () => {
    const producto = nuevo('7801');
    producto.agregarCodigo(CodigoProducto.crear('7802'));

    producto.quitarCodigo(CodigoProducto.crear('7802'));

    expect(producto.codigo?.valor).toBe('7801');
    expect(producto.todosLosCodigos).toHaveLength(1);
  });

  it('sacar el único código deja el producto sin código, que es válido', () => {
    // Hay productos sin código: la fruta suelta, el pan por kilo.
    const producto = nuevo('7801');

    producto.quitarCodigo(CodigoProducto.crear('7801'));

    expect(producto.codigo).toBeNull();
  });
});
