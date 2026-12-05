import { lineaVentaDesde } from '../linea-venta.input';
import {
  AutorizacionesDeDescuentoPort,
  DescuentoSinAutorizarException,
  RevisarTopeDeDescuento,
  porcentajeContraLaLista,
  porcentajeDelDescuento,
} from './tope-de-descuento';

const linea = (descuento: number, cantidad = 1) =>
  lineaVentaDesde({ descripcion: 'Queso', cantidad, precioUnitarioBruto: 10000, tasaIva: '19', descuento });

function autorizaciones(porcentaje: number | null): AutorizacionesDeDescuentoPort & { usadas: string[] } {
  const usadas: string[] = [];
  return {
    usadas,
    registrar: () => Promise.resolve('a1'),
    usar: (_id: string, pedido: number, usadaPor: string) => {
      if (porcentaje === null || pedido > porcentaje) return Promise.resolve(false);
      usadas.push(usadaPor);
      return Promise.resolve(true);
    },
  };
}

const conTope = (tope: number | null) => ({ tope: () => Promise.resolve(tope) });

describe('el tope del descuento a mano, revisado por el servidor', () => {
  it('cuenta el % igual que la pantalla: un decimal sobre lo que vale el renglón', () => {
    expect(porcentajeDelDescuento(linea(2000))).toBe(20);
    expect(porcentajeDelDescuento(linea(3333))).toBe(33.3);
    expect(porcentajeDelDescuento(linea(0))).toBe(0);
  });

  it('hasta el tope no pide nada', async () => {
    const revisar = new RevisarTopeDeDescuento(conTope(20), autorizaciones(null));
    await expect(revisar.revisar([linea(2000)], null)).resolves.toBeUndefined();
  });

  it('sin tope del negocio no pide nada', async () => {
    const revisar = new RevisarTopeDeDescuento(conTope(null), autorizaciones(null));
    await expect(revisar.revisar([linea(9000)], null)).resolves.toBeUndefined();
  });

  it('sobre el tope y sin autorización, rechaza', async () => {
    const revisar = new RevisarTopeDeDescuento(conTope(20), autorizaciones(50));
    await expect(revisar.revisar([linea(5000)], { usadaPor: 'cobro:1' })).rejects.toBeInstanceOf(
      DescuentoSinAutorizarException,
    );
  });

  it('la autorización tiene que alcanzar al mayor % de la cuenta', async () => {
    const revisar = new RevisarTopeDeDescuento(conTope(20), autorizaciones(30));
    await expect(revisar.revisar([linea(2500), linea(5000)], { id: 'a1', usadaPor: 'cobro:1' })).rejects.toBeInstanceOf(
      DescuentoSinAutorizarException,
    );
  });

  it('con una que alcanza, pasa y queda gastada por ese cobro', async () => {
    const guardadas = autorizaciones(50);
    const revisar = new RevisarTopeDeDescuento(conTope(20), guardadas);
    await revisar.revisar([linea(5000)], { id: 'a1', usadaPor: 'cobro:1' });
    expect(guardadas.usadas).toEqual(['cobro:1']);
  });

  it('bajar la cantidad con el mismo descuento en pesos sube el %: lo que se autorizó al 20% en 10 ya no alcanza en 4', () => {
    expect(porcentajeDelDescuento(linea(20000, 10))).toBe(20);
    expect(porcentajeDelDescuento(linea(20000, 4))).toBe(50);
  });
});

describe('el precio bajo el de lista también es descuento (24-10-2026)', () => {
  const lata = (precioUnitarioBruto: number, cantidad = 2, extra: { descuento?: number; redondeo?: number } = {}) =>
    lineaVentaDesde({ productoId: '9f1c2b3a-0000-4000-8000-000000000001', descripcion: 'Lata', cantidad, precioUnitarioBruto, tasaIva: '19', ...extra });

  it('mandar la lata a $600 cuando la lista dice $1.200 es un 50% de descuento', () => {
    expect(porcentajeContraLaLista(lata(600), 1200)).toBe(50);
  });

  it('a precio de lista, o más caro, es la cuenta de siempre', () => {
    expect(porcentajeContraLaLista(lata(1200, 2, { descuento: 240 }), 1200)).toBe(10);
    expect(porcentajeContraLaLista(lata(1500), 1200)).toBe(0);
  });

  it('la diferencia de redondear (la etiqueta de la balanza, el six-pack) no cuenta', () => {
    // Seis latas a $999 con $4 de redondeo: $5.990, el precio del six-pack.
    expect(porcentajeContraLaLista(lata(999, 6, { descuento: 4, redondeo: 4 }), 5990 / 6)).toBe(0);
  });

  it('revisar compara con el catálogo solo cuando se le pide', async () => {
    const listas = { preciosDeReferencia: jest.fn().mockResolvedValue([1200]) };
    const revisar = new RevisarTopeDeDescuento(conTope(20), autorizaciones(null), listas);
    await expect(revisar.revisar([lata(600)], null)).resolves.toBeUndefined();
    await expect(revisar.revisar([lata(600)], null, undefined, { clienteId: null })).rejects.toBeInstanceOf(
      DescuentoSinAutorizarException,
    );
  });

  it('si el catálogo no contesta, la venta no se cae por eso', async () => {
    const listas = { preciosDeReferencia: jest.fn().mockRejectedValue(new Error('sin base')) };
    const revisar = new RevisarTopeDeDescuento(conTope(20), autorizaciones(null), listas);
    await expect(revisar.revisar([lata(600)], null, undefined, { clienteId: null })).resolves.toBeUndefined();
  });
});
