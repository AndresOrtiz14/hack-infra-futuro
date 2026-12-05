import { randomUUID } from 'node:crypto';
import { Promocion } from '@modules/catalogo/domain/entities/promocion.entity';
import { PromocionRepository } from '@modules/catalogo/domain/repositories/promocion.repository';
import { LineaParaPromocionar } from '../../application/ports/promocion-de-producto.port';
import { CatalogoPromocionAdapter } from './catalogo-promocion.adapter';

const CERVEZA = randomUUID();
const HIELO = randomUUID();

function promos(...vigentes: Promocion[]): PromocionRepository {
  return { vigentes: () => Promise.resolve(vigentes) } as unknown as PromocionRepository;
}

const linea = (productoId: string, cantidad: number, precio: number): LineaParaPromocionar => ({
  productoId,
  cantidad,
  precioUnitarioBruto: precio,
  tieneRebajaManual: false,
});

const suma = (rebajas: Array<{ descuento: number }>) => rebajas.reduce((s, r) => s + r.descuento, 0);

describe('el combo se valoriza con las unidades de cada renglón', () => {
  const combo = Promocion.crear({
    nombre: '6 cervezas + hielo $5.000',
    tipo: 'combo',
    precio: 5000,
    items: [
      { productoId: CERVEZA, cantidad: 6 },
      { productoId: HIELO, cantidad: 1 },
    ],
  });
  const sixPack = linea(CERVEZA, 6, 1000);
  const hielo = linea(HIELO, 1, 1000);
  const suelta = linea(CERVEZA, 1, 1500);

  it('rebaja lo mismo sin importar el orden de los renglones, con las más baratas adentro', async () => {
    const adapter = new CatalogoPromocionAdapter(promos(combo));
    const sueltaAlFinal = await adapter.rebajasPara([sixPack, hielo, suelta]);
    const sueltaPrimero = await adapter.rebajasPara([suelta, sixPack, hielo]);
    // Seis latas a $1.000 y el hielo a $1.000 valen $7.000: el combo rebaja $2.000.
    expect(suma(sueltaAlFinal)).toBe(2000);
    expect(suma(sueltaPrimero)).toBe(2000);
  });

  it('la lata suelta que no entró al combo se cobra entera', async () => {
    const rebajas = await new CatalogoPromocionAdapter(promos(combo)).rebajasPara([sixPack, hielo, suelta]);
    expect(rebajas.find((r) => r.indice === 2)).toBeUndefined();
  });
});

describe('las promociones se cobran solo si el negocio las usa', () => {
  const BEBIDA = randomUUID();
  const tres = Promocion.crear({ productoId: BEBIDA, nombre: 'Llevando 3, $1.000', tipo: 'llevando', cantidad: 3, precio: 1000 });
  const conAlcance = (alcance: { plan: string; modulosActivos: string[] | null } | null) => ({
    alcanceDe: () => Promise.resolve(alcance),
  });
  const carrito = [linea(BEBIDA, 3, 400)];

  it('con Promociones apagado no rebaja nada: se cobran los $1.200', async () => {
    const adapter = new CatalogoPromocionAdapter(promos(tres), undefined, conAlcance({ plan: 'inicio', modulosActivos: ['ventas'] }));
    expect(await adapter.rebajasPara(carrito)).toEqual([]);
  });

  it('un plan que no se conoce no alcanza: no rebaja nada, aunque haya quedado encendido', async () => {
    const adapter = new CatalogoPromocionAdapter(
      promos(tres),
      undefined,
      conAlcance({ plan: 'raro', modulosActivos: ['ventas', 'promociones'] }),
    );
    expect(await adapter.rebajasPara(carrito)).toEqual([]);
  });

  it('en el plan y encendido, rebaja: tres de $400 quedan en $1.000', async () => {
    const adapter = new CatalogoPromocionAdapter(
      promos(tres),
      undefined,
      conAlcance({ plan: 'inicio', modulosActivos: ['ventas', 'promociones'] }),
    );
    expect(suma(await adapter.rebajasPara(carrito))).toBe(200);
  });

  it('si no se sabe el alcance del negocio, decide como el candado: se aplican', async () => {
    const adapter = new CatalogoPromocionAdapter(promos(tres), undefined, conAlcance(null));
    expect(suma(await adapter.rebajasPara(carrito))).toBe(200);
  });
});

describe('las promociones se juzgan con el momento que se pide (12-11-2026)', () => {
  const BEBIDA = randomUUID();
  const tres = Promocion.crear({ productoId: BEBIDA, nombre: 'Llevando 3, $1.000', tipo: 'llevando', cantidad: 3, precio: 1000 });

  it('le pasa al catálogo la hora de la venta, y sin ella ninguna', async () => {
    const pedidas: Array<Date | undefined> = [];
    const repo = {
      vigentes: (el?: Date) => {
        pedidas.push(el);
        return Promise.resolve([tres]);
      },
    } as unknown as PromocionRepository;
    const adapter = new CatalogoPromocionAdapter(repo);
    const horaDeLaVenta = new Date('2026-11-11T22:30:00.000Z');

    await adapter.rebajasPara([linea(BEBIDA, 3, 400)], horaDeLaVenta);
    await adapter.rebajasPara([linea(BEBIDA, 3, 400)]);

    expect(pedidas).toEqual([horaDeLaVenta, undefined]);
  });
});

describe('con todas: las promos que el negocio tiene cargadas, prendidas o no (28-11-2026)', () => {
  const BEBIDA = randomUUID();
  const apagada = Promocion.crear({ productoId: BEBIDA, nombre: 'Llevando 3, $1.000', tipo: 'llevando', cantidad: 3, precio: 1000 });
  apagada.desactivar();

  it('mira la lista entera del negocio, aunque la promo esté apagada y el módulo también', async () => {
    const repo = {
      vigentes: () => Promise.resolve([]),
      listar: () => Promise.resolve([apagada]),
    } as unknown as PromocionRepository;
    const moduloApagado = { alcanceDe: () => Promise.resolve({ plan: 'pro', modulosActivos: [] }) };
    const adapter = new CatalogoPromocionAdapter(repo, undefined, moduloApagado);

    expect(await adapter.rebajasPara([linea(BEBIDA, 3, 400)])).toEqual([]);
    expect(suma(await adapter.rebajasPara([linea(BEBIDA, 3, 400)], undefined, { todas: true }))).toBe(200);
  });
});

/**
 * LA PROMO POR CANTIDAD MIRA EL PRODUCTO EN TODA LA CUENTA (#28 de la lista del
 * 29-11). El cajero pasó dos six-packs y quedaron dos renglones de 6: "llevando
 * 12, $10.000" no se aplicaba y el cliente pagaba precio lleno.
 */
describe('la promo por cantidad suma las unidades del mismo producto entre renglones', () => {
  const LATA = randomUUID();
  const QUESO = randomUUID();
  const doce = Promocion.crear({ productoId: LATA, nombre: 'Llevando 12, $10.000', tipo: 'llevando', cantidad: 12, precio: 10_000 });

  it('dos renglones de 6 latas a $1.000 entran a "llevando 12": rebaja $2.000, repartida entre los dos', async () => {
    const rebajas = await new CatalogoPromocionAdapter(promos(doce)).rebajasPara([linea(LATA, 6, 1000), linea(LATA, 6, 1000)]);

    expect(suma(rebajas)).toBe(2000);
    expect(rebajas).toEqual([
      { indice: 0, descuento: 1000, nombre: 'Llevando 12, $10.000' },
      { indice: 1, descuento: 1000, nombre: 'Llevando 12, $10.000' },
    ]);
  });

  it('da lo mismo que un solo renglón de 12, y otro producto en el medio no estorba', async () => {
    const adapter = new CatalogoPromocionAdapter(promos(doce));
    const enUno = await adapter.rebajasPara([linea(LATA, 12, 1000)]);
    const enDos = await adapter.rebajasPara([linea(LATA, 6, 1000), linea(HIELO, 1, 900), linea(LATA, 6, 1000)]);

    expect(suma(enUno)).toBe(2000);
    expect(suma(enDos)).toBe(2000);
    expect(enDos.find((r) => r.indice === 1)).toBeUndefined();
  });

  it('pesar dos veces el mismo producto también suma: 0,8 kg y 1,4 kg entran a "llevando 2 kg"', async () => {
    const dosKilos = Promocion.crear({ productoId: QUESO, nombre: '2 kg a $15.000', tipo: 'llevando', cantidad: 2, precio: 15_000 });

    const rebajas = await new CatalogoPromocionAdapter(promos(dosKilos)).rebajasPara([
      linea(QUESO, 0.8, 9000),
      linea(QUESO, 1.4, 9000),
    ]);

    // Entran 2 kg ($18.000) por $15.000: $3.000 de rebaja; los 0,2 kg que sobran van a precio normal.
    expect(suma(rebajas)).toBe(3000);
  });

  it('con 11 latas en dos renglones no hay grupo completo: no rebaja nada', async () => {
    const rebajas = await new CatalogoPromocionAdapter(promos(doce)).rebajasPara([linea(LATA, 6, 1000), linea(LATA, 5, 1000)]);

    expect(rebajas).toEqual([]);
  });
});
