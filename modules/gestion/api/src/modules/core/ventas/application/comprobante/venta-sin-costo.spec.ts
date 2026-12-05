import { InMemoryComprobanteVentaRepository } from '../../infrastructure/persistence/in-memory/in-memory-comprobante-venta.repository';
import {
  AutorizacionesDeDescuentoPort,
  RevisarTopeDeDescuento,
  SinCostoSinAutorizarException,
} from '../mostrador/tope-de-descuento';
import { CrearComprobanteBorradorInput, CrearComprobanteBorradorUseCase } from './crear-comprobante-borrador.use-case';

/** Las autorizaciones que dio un administrador: hasta `porcentaje`, y quién las gastó. */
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

const SIN_TOPE = { tope: () => Promise.resolve(null) };

const venta = (extra: Partial<CrearComprobanteBorradorInput> = {}): CrearComprobanteBorradorInput => ({
  tipoDocumento: 'ticket',
  clienteId: 'consumidor-final',
  fecha: new Date('2026-11-29T12:00:00Z'),
  formaPago: 'sin_costo',
  lineas: [{ descripcion: 'Pisco 35°', cantidad: 2, precioUnitarioBruto: 6990, tasaIva: '19' }],
  claveIdempotencia: 'cobro-1',
  ...extra,
});

/**
 * LA VENTA SIN COSTO LA ABRE UN ADMINISTRADOR (#4 de la lista del 29-11-2026).
 *
 * `sin_costo` saca la mercadería del stock y no espera plata, y ninguna
 * pantalla la usa: por la API la abría cualquiera con el permiso de Vender. Se
 * queda (el restaurant o una cortesía la pueden necesitar), pero la abre un
 * administrador, o quien traiga su autorización por la venta entera.
 */
describe('la venta sin costo', () => {
  const armar = (guardadas = autorizaciones(null)) =>
    new CrearComprobanteBorradorUseCase(
      new InMemoryComprobanteVentaRepository(),
      undefined,
      undefined,
      new RevisarTopeDeDescuento(SIN_TOPE, guardadas),
    );

  it('sin ser administrador y sin su autorización, no se abre', async () => {
    await expect(armar().execute(venta())).rejects.toBeInstanceOf(SinCostoSinAutorizarException);
    await expect(armar().execute(venta({ esAdmin: false, autorizacionDescuentoId: '' }))).rejects.toThrow(
      'Una venta sin costo regala la mercadería: la autoriza un administrador. Pide su clave.',
    );
  });

  it('una autorización por menos que la venta entera no alcanza', async () => {
    await expect(armar(autorizaciones(30)).execute(venta({ autorizacionDescuentoId: 'a1' }))).rejects.toBeInstanceOf(
      SinCostoSinAutorizarException,
    );
  });

  it('con la autorización de un administrador por la venta entera, se abre y queda gastada por ese intento', async () => {
    const guardadas = autorizaciones(100);

    const { id } = await armar(guardadas).execute(venta({ autorizacionDescuentoId: 'a1' }));

    expect(id).not.toBe('');
    expect(guardadas.usadas).toEqual(['cobro:cobro-1']);
  });

  it('el administrador la abre sin más', async () => {
    const { id } = await armar().execute(venta({ esAdmin: true }));

    expect(id).not.toBe('');
  });

  it('sin con qué revisarla, tampoco se abre', async () => {
    const sinTope = new CrearComprobanteBorradorUseCase(new InMemoryComprobanteVentaRepository());
    await expect(sinTope.execute(venta({ autorizacionDescuentoId: 'a1' }))).rejects.toBeInstanceOf(
      SinCostoSinAutorizarException,
    );
  });

  it('al contado y a crédito, nada cambia', async () => {
    await expect(armar().execute(venta({ formaPago: 'contado' }))).resolves.toBeDefined();
    await expect(armar().execute(venta({ formaPago: 'credito' }))).resolves.toBeDefined();
  });
});
