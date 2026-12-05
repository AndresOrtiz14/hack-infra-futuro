import { randomUUID } from 'node:crypto';
import { Promocion } from '@modules/catalogo/domain/entities/promocion.entity';
import { PromocionRepository } from '@modules/catalogo/domain/repositories/promocion.repository';
import { CatalogoPromocionAdapter } from '../../infrastructure/adapters/catalogo-promocion.adapter';
import { ComprobanteVenta } from '../../domain/entities/comprobante-venta.entity';
import { ComprobanteVentaRepository } from '../../domain/repositories/comprobante-venta.repository';
import { lineaVentaDesde } from '../linea-venta.input';
import { AutorizacionesDeDescuentoPort, RevisarTopeDeDescuento, porcentajeDelDescuento } from '../mostrador/tope-de-descuento';
import { CrearComprobanteBorradorUseCase } from './crear-comprobante-borrador.use-case';

/**
 * EL REDONDEO DE UNA PRESENTACIÓN NO ES UN DESCUENTO A MANO (24-10-2026).
 *
 * El six-pack de $5.990 son 6 latas a $999 y sobran $4. Esos $4 iban al campo
 * descuento y el servidor los tomaba como rebaja a mano: el renglón perdía la
 * promoción y contaba para el tope. Ahora viajan en `redondeo`.
 */
const CERVEZA = randomUUID();

function repositorio(): ComprobanteVentaRepository & { guardado: ComprobanteVenta | null } {
  const repo = {
    guardado: null as ComprobanteVenta | null,
    guardar: (c: ComprobanteVenta) => {
      repo.guardado = c;
      return Promise.resolve();
    },
  };
  return repo as unknown as ComprobanteVentaRepository & { guardado: ComprobanteVenta | null };
}

function promos(...vigentes: Promocion[]): PromocionRepository {
  return { vigentes: () => Promise.resolve(vigentes) } as unknown as PromocionRepository;
}

const sinAutorizaciones: AutorizacionesDeDescuentoPort = {
  registrar: () => Promise.resolve('a1'),
  usar: () => Promise.resolve(false),
};

/** Tope del 0%: cualquier peso de rebaja a mano pide la clave. */
const topeCero = new RevisarTopeDeDescuento({ tope: () => Promise.resolve(0) }, sinAutorizaciones);

const sixPack = {
  productoId: CERVEZA,
  descripcion: 'Cristal lata (Six-pack)',
  cantidad: 6,
  precioUnitarioBruto: 999,
  tasaIva: '19',
  descuento: 4,
  redondeo: 4,
};

async function venta(repo: ReturnType<typeof repositorio>, promocion: PromocionRepository | null) {
  const uc = new CrearComprobanteBorradorUseCase(
    repo,
    promocion === null ? undefined : new CatalogoPromocionAdapter(promocion),
    undefined,
    topeCero,
  );
  await uc.execute({ tipoDocumento: 'boleta', clienteId: randomUUID(), fecha: new Date(), lineas: [sixPack] });
  return repo.guardado as ComprobanteVenta;
}

describe('el redondeo del renglón va aparte del descuento a mano', () => {
  it('sin promo, el six-pack se cobra $5.990 exacto y el tope del 0% no pide la clave', async () => {
    const c = await venta(repositorio(), null);
    expect(c.totales().total.pesos).toBe(5990);
    expect(c.lineas[0].descuento.pesos).toBe(4);
    expect(c.lineas[0].redondeo.pesos).toBe(4);
  });

  it('el six-pack con redondeo SÍ entra a la promo, y paga lo del cartel: "6 por $5.000" son $5.000', async () => {
    const promo = Promocion.crear({ productoId: CERVEZA, nombre: '6 por $5.000', tipo: 'llevando', cantidad: 6, precio: 5000 });
    const c = await venta(repositorio(), promos(promo));
    expect(c.totales().total.pesos).toBe(5000);
    expect(c.lineas[0].descripcion).toContain('6 por $5.000');
    expect(c.lineas[0].redondeo.pesos).toBe(4);
  });

  it('un descuento a mano de verdad sigue sacando la promo', async () => {
    const promo = Promocion.crear({ productoId: CERVEZA, nombre: '6 por $5.000', tipo: 'llevando', cantidad: 6, precio: 5000 });
    const repo = repositorio();
    const uc = new CrearComprobanteBorradorUseCase(repo, new CatalogoPromocionAdapter(promos(promo)));
    await uc.execute({
      tipoDocumento: 'boleta',
      clienteId: randomUUID(),
      fecha: new Date(),
      lineas: [{ ...sixPack, descuento: 994 }],
    });
    expect((repo.guardado as ComprobanteVenta).totales().total.pesos).toBe(5000);
    expect((repo.guardado as ComprobanteVenta).lineas[0].descripcion).not.toContain('6 por');
  });

  it('el % del descuento a mano no cuenta el redondeo', () => {
    expect(porcentajeDelDescuento(lineaVentaDesde(sixPack))).toBe(0);
    expect(porcentajeDelDescuento(lineaVentaDesde({ ...sixPack, descuento: 604 }))).toBe(10);
  });

  it('el redondeo va dentro del descuento y nunca lo pasa', () => {
    const linea = lineaVentaDesde({ ...sixPack, descuento: 14 });
    expect(linea.descuento.pesos).toBe(14);
    expect(linea.descuentoSinRedondeo().pesos).toBe(10);
    expect(() => lineaVentaDesde({ ...sixPack, descuento: 2 })).toThrow();
  });

  it('una pantalla de antes (sin `redondeo`) cobra igual que siempre', async () => {
    const repo = repositorio();
    await new CrearComprobanteBorradorUseCase(repo).execute({
      tipoDocumento: 'boleta',
      clienteId: randomUUID(),
      fecha: new Date(),
      lineas: [{ ...sixPack, redondeo: undefined }],
    });
    expect((repo.guardado as ComprobanteVenta).totales().total.pesos).toBe(5990);
  });
});
