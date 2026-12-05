import { Money } from '@shared/domain/value-objects/money.vo';
import { TasaIva } from '@shared/domain/value-objects/tasa-iva.vo';
import { Producto } from './entities/producto.entity';
import { CodigoProducto } from './value-objects/codigo-producto.vo';
import { presentacionesDesdeCamposViejos, renglonDePresentacion } from './presentaciones';
import { PresentacionInvalidaException, SkuInvalidoException } from '../catalogo.exceptions';

const lata = () =>
  Producto.crear({
    nombre: 'Cristal lata 470',
    precio: Money.desdePesos(1200),
    tasaIvaDefault: TasaIva.desdeCodigo('19'),
    codigo: CodigoProducto.crear('7802100000005'),
    unidad: 'un',
  });

const sixPack = { nombre: 'Six-pack', equivalencia: 6, precio: Money.desdePesos(6500), paraVender: true, paraComprar: false };
const caja = {
  nombre: 'Caja',
  equivalencia: 24,
  precio: Money.desdePesos(24000),
  codigos: [CodigoProducto.crear('17802100000002')],
  paraVender: true,
  paraComprar: true,
};

describe('Las presentaciones del producto', () => {
  describe('la lista', () => {
    it('la lata, el six-pack y la caja en un solo producto, cada uno con lo que trae y su precio', () => {
      const producto = lata();
      producto.definirPresentaciones([
        { ...sixPack, codigos: [CodigoProducto.crear('7802100000012')] },
        caja,
      ]);
      expect(producto.presentaciones.map((p) => [p.nombre, p.equivalencia, p.precio?.pesos])).toEqual([
        ['Six-pack', 6, 6500],
        ['Caja', 24, 24000],
      ]);
      expect(producto.presentacionPorCodigo(CodigoProducto.crear('7802100000012'))?.nombre).toBe('Six-pack');
    });

    it('sin precio, se cobra el de la unidad base por lo que trae', () => {
      const producto = lata();
      producto.definirPresentaciones([{ nombre: 'Pack de 4', equivalencia: 4, paraVender: true, paraComprar: false }]);
      expect(producto.precioDePresentacion(producto.presentaciones[0])).toBe(4800);
    });

    it('corregir conserva el id y sacar una es no mandarla', () => {
      const producto = lata();
      producto.definirPresentaciones([sixPack, caja]);
      const [seis] = producto.presentaciones;
      producto.definirPresentaciones([{ ...sixPack, id: seis.id, precio: Money.desdePesos(6300) }]);
      expect(producto.presentaciones).toHaveLength(1);
      expect(producto.presentaciones[0].id).toBe(seis.id);
      expect(producto.presentaciones[0].precio?.pesos).toBe(6300);
    });

    it('la palta equivale a 0,25 kg: la equivalencia admite decimales', () => {
      const producto = lata();
      producto.definirPresentaciones([{ nombre: 'Unidad', equivalencia: 0.25, precio: Money.desdePesos(600), paraVender: true, paraComprar: false }]);
      expect(producto.presentaciones[0].equivalencia).toBe(0.25);
    });

    it('lo mal escrito se dice en palabras y deja la lista como estaba', () => {
      const producto = lata();
      producto.definirPresentaciones([sixPack]);
      const antes = producto.presentaciones;
      expect(() => producto.definirPresentaciones([{ ...sixPack, nombre: ' ' }])).toThrow(PresentacionInvalidaException);
      expect(() => producto.definirPresentaciones([{ ...sixPack, equivalencia: 0 }])).toThrow(/cuánto trae/);
      expect(() => producto.definirPresentaciones([{ ...sixPack, paraVender: false, paraComprar: false }])).toThrow(
        /vender, para comprar o para las dos/,
      );
      expect(() => producto.definirPresentaciones([sixPack, { ...caja, nombre: 'six-pack' }])).toThrow(/dos que se llaman/);
      expect(producto.presentaciones).toBe(antes);
    });

    it('el código de la caja no puede ser el de la lata, ni el de otra presentación', () => {
      const producto = lata();
      expect(() =>
        producto.definirPresentaciones([{ ...sixPack, codigos: [CodigoProducto.crear('7802100000005')] }]),
      ).toThrow(/ya es de "Cristal lata 470" suelto/);
      expect(() =>
        producto.definirPresentaciones([
          { ...sixPack, codigos: [CodigoProducto.crear('7802100000012')] },
          { ...caja, codigos: [CodigoProducto.crear('7802100000012')] },
        ]),
      ).toThrow(/mismo código/);
    });

    it('y al revés: a la lata no se le puede poner el código de su caja', () => {
      const producto = lata();
      producto.definirPresentaciones([caja]);
      expect(() => producto.agregarCodigo(CodigoProducto.crear('17802100000002'))).toThrow(/ya es de "Caja"/);
      expect(() => producto.corregir({ codigo: CodigoProducto.crear('17802100000002') })).toThrow(/ya es de "Caja"/);
    });
  });

  describe('comprar en una presentación', () => {
    it('diez cajas de 24 son 240 latas; sin decir cuál, la de compra de siempre', () => {
      const producto = lata();
      producto.definirPresentaciones([{ nombre: 'Caja de 12', equivalencia: 12, paraVender: false, paraComprar: true }, caja]);
      const de24 = producto.presentaciones[1];
      expect(producto.unidadesDeBultos(10, de24.id)).toBe(240);
      // La primera que sirve para comprar es la de siempre.
      expect(producto.unidadesDeBultos(10)).toBe(120);
      // Una presentación que ya no existe cae en la de siempre, no en cero.
      expect(producto.unidadesDeBultos(10, 'otra')).toBe(120);
    });

    it('sin presentaciones, la cantidad pasa tal cual', () => {
      expect(lata().unidadesDeBultos(7)).toBe(7);
    });
  });

  describe('las rutas viejas siguen funcionando, traducidas a presentaciones', () => {
    it('el bulto de compra es una presentación para comprar, y se lee como antes', () => {
      const producto = lata();
      producto.definirFraccionamiento({ presentacion: 'Saco de 25 kg', unidadesPorBulto: 25 });
      expect(producto.presentaciones).toHaveLength(1);
      expect(producto.presentaciones[0]).toMatchObject({ nombre: 'Saco de 25 kg', equivalencia: 25, paraComprar: true, paraVender: false, origen: 'bulto' });
      expect(producto.presentacion).toBe('Saco de 25 kg');
      expect(producto.unidadesPorBulto).toBe(25);
      expect(producto.seFracciona()).toBe(true);
      expect(producto.unidadesDeBultos(2)).toBe(50);
      // Volver a escribirlo corrige la misma, no suma otra.
      const id = producto.presentaciones[0].id;
      producto.definirFraccionamiento({ presentacion: null, unidadesPorBulto: 20 });
      expect(producto.presentaciones).toHaveLength(1);
      expect(producto.presentaciones[0]).toMatchObject({ id, nombre: 'Bulto de 20', equivalencia: 20 });
      producto.definirFraccionamiento({ presentacion: 'Saco', unidadesPorBulto: 0 });
      expect(producto.presentaciones).toHaveLength(0);
      expect(producto.unidadesPorBulto).toBeNull();
    });

    it('el pack y la segunda unidad son presentaciones para vender', () => {
      const producto = lata();
      producto.definirPack(6, Money.desdePesos(6500));
      producto.definirUnidadAlternativa('unidad', Money.desdePesos(600), 0.25);
      expect(producto.seVendePorPack()).toBe(true);
      expect(producto.unidadesPorPack).toBe(6);
      expect(producto.precioPack?.pesos).toBe(6500);
      expect(producto.seVendeEnDosUnidades()).toBe(true);
      expect(producto.unidadAlternativa).toBe('unidad');
      expect(producto.precioUnidadAlternativa?.pesos).toBe(600);
      expect(producto.equivalenciaUnidadAlternativa).toBe(0.25);
      expect(producto.presentaciones.map((p) => p.origen)).toEqual(['pack', 'alternativa']);
      producto.definirPack(null, null);
      expect(producto.seVendePorPack()).toBe(false);
      expect(producto.presentaciones.map((p) => p.origen)).toEqual(['alternativa']);
    });

    it('una caja de la ficha nueva para comprar también se lee como el bulto de antes', () => {
      const producto = lata();
      producto.definirPresentaciones([sixPack, caja]);
      expect(producto.presentacion).toBe('Caja');
      expect(producto.unidadesPorBulto).toBe(24);
    });
  });

  describe('el renglón de venta, en unidades base', () => {
    it('un six-pack a $6.500: 6 latas, el total exacto, la diferencia al descuento', () => {
      const r = renglonDePresentacion(1, 6500, 6);
      expect(r.cantidad).toBe(6);
      expect(r.precioUnitario).toBe(1084);
      expect(r.precioUnitario * r.cantidad - r.descuento).toBe(6500);
      expect(r.descuento).toBeGreaterThanOrEqual(0);
    });

    it('tres paltas de 0,25 kg a $600: 0,75 kg y $1.800 justos', () => {
      const r = renglonDePresentacion(3, 600, 0.25);
      expect(r.cantidad).toBeCloseTo(0.75, 4);
      expect(Math.round(r.precioUnitario * r.cantidad - r.descuento)).toBe(1800);
    });
  });

  describe('lo que ya estaba cargado', () => {
    it('el bulto, el pack y la segunda unidad pasan a presentaciones con su origen, y leer dos veces da lo mismo', () => {
      const viejos = {
        presentacion: null,
        unidadesPorBulto: 12.5,
        unidadesPorPack: 6,
        precioPack: Money.desdePesos(6500),
        unidadAlternativa: 'unidad',
        precioUnidadAlternativa: Money.desdePesos(600),
        equivalenciaUnidadAlternativa: 0.25,
      };
      const lista = presentacionesDesdeCamposViejos('p-1', viejos);
      expect(lista.map((p) => [p.nombre, p.origen, p.paraVender, p.paraComprar])).toEqual([
        ['Bulto de 12,5', 'bulto', false, true],
        ['Pack de 6', 'pack', true, false],
        ['unidad', 'alternativa', true, false],
      ]);
      expect(presentacionesDesdeCamposViejos('p-1', viejos).map((p) => p.id)).toEqual(lista.map((p) => p.id));
    });

    it('nada cargado, nada de presentaciones', () => {
      expect(
        presentacionesDesdeCamposViejos('p-1', {
          presentacion: 'Saco',
          unidadesPorBulto: null,
          unidadesPorPack: 6,
          precioPack: null,
          unidadAlternativa: null,
          precioUnidadAlternativa: null,
          equivalenciaUnidadAlternativa: null,
        }),
      ).toEqual([]);
    });
  });

  describe('el SKU', () => {
    it('se guarda recortado y en mayúsculas; vacío es no tener', () => {
      const producto = lata();
      producto.definirSku('  cr-470 ');
      expect(producto.sku).toBe('CR-470');
      producto.corregir({ sku: '' });
      expect(producto.sku).toBeNull();
    });

    it('uno muy largo se dice', () => {
      expect(() => lata().definirSku('X'.repeat(41))).toThrow(SkuInvalidoException);
    });
  });
});
