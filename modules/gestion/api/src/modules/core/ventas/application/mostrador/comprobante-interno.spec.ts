import { InternoSinAutorizarException } from '../../ventas.exceptions';
import { ComprobanteVentaRepository } from '../../domain/repositories/comprobante-venta.repository';
import { ClaveDeAdminIncorrectaException } from './autorizar-descuento.use-case';
import {
  AutorizacionesDeInternoPort,
  AutorizarInternoUseCase,
  EmisionConElSiiPort,
  RevisarComprobanteInterno,
} from './comprobante-interno';

const AHORA = new Date('2026-11-28T20:00:00Z');

/** Las autorizaciones en memoria, con la misma regla que la tabla: una vez, por el mismo intento, 30 minutos. */
function enMemoria(): AutorizacionesDeInternoPort & { creadaEn: Map<string, Date>; dadaPor: Map<string, string | null> } {
  const creadaEn = new Map<string, Date>();
  const dadaPor = new Map<string, string | null>();
  const usadaPor = new Map<string, string>();
  return {
    creadaEn,
    dadaPor,
    registrar: (autorizadoPor) => {
      const id = `aut-${creadaEn.size + 1}`;
      creadaEn.set(id, AHORA);
      dadaPor.set(id, autorizadoPor ?? 'cajero-de-la-sesion');
      return Promise.resolve(id);
    },
    usar: (id, por, desde) => {
      const creada = creadaEn.get(id);
      const yaUsada = usadaPor.get(id);
      if (creada === undefined || creada < desde || (yaUsada !== undefined && yaUsada !== por)) return Promise.resolve(null);
      usadaPor.set(id, por);
      return Promise.resolve({ autorizadoPor: dadaPor.get(id) ?? null });
    },
  };
}

const ticket = { tipoDocumento: { codigo: 'ticket' } };
const boleta = { tipoDocumento: { codigo: 'boleta' } };

const emite = (si: boolean): EmisionConElSiiPort => ({ estaEncendida: () => Promise.resolve(si) });

/**
 * VENDER SIN BOLETA PIDE LA CLAVE DE UN ADMINISTRADOR SI EL NEGOCIO EMITE.
 *
 * El caso real: "Interno" se elegía con un toque y el servidor lo aceptaba de
 * cualquier cajero. En un negocio que emite con el SII eso es vender sin
 * boleta. Ahora la venta tiene que traer la autorización que un administrador
 * dio con su clave.
 */
describe('el comprobante interno en un negocio que emite con el SII', () => {
  it('SIN AUTORIZACIÓN NO SE ABRE la venta interna', async () => {
    const revisar = new RevisarComprobanteInterno(emite(true), enMemoria());
    await expect(revisar.revisar('ticket', { usadaPor: 'cobro:k1' }, AHORA)).rejects.toBeInstanceOf(InternoSinAutorizarException);
  });

  it('con la autorización del administrador pasa, y el reintento del mismo cobro también', async () => {
    const autorizaciones = enMemoria();
    const { autorizacionId } = await new AutorizarInternoUseCase({ confirmar: () => Promise.resolve(true) }, autorizaciones).execute({
      clave: 'la-del-jefe',
    });
    const revisar = new RevisarComprobanteInterno(emite(true), autorizaciones);

    await expect(revisar.revisar('ticket', { id: autorizacionId, usadaPor: 'cobro:k1' }, AHORA)).resolves.toBeDefined();
    await expect(revisar.revisar('ticket', { id: autorizacionId, usadaPor: 'cobro:k1' }, AHORA)).resolves.toBeDefined();
  });

  it('una autorización sirve para UNA venta: la siguiente pide la clave de nuevo', async () => {
    const autorizaciones = enMemoria();
    const id = await autorizaciones.registrar();
    const revisar = new RevisarComprobanteInterno(emite(true), autorizaciones);
    await revisar.revisar('ticket', { id, usadaPor: 'cobro:k1' }, AHORA);

    await expect(revisar.revisar('ticket', { id, usadaPor: 'cobro:k2' }, AHORA)).rejects.toThrow('venció o ya se usó');
  });

  it('vence a la media hora, como la del descuento', async () => {
    const autorizaciones = enMemoria();
    const id = await autorizaciones.registrar();
    const revisar = new RevisarComprobanteInterno(emite(true), autorizaciones);
    const despues = new Date(AHORA.getTime() + 31 * 60 * 1000);

    await expect(revisar.revisar('ticket', { id, usadaPor: 'cobro:k1' }, despues)).rejects.toBeInstanceOf(InternoSinAutorizarException);
  });

  it('con una clave que no es de administrador no se autoriza nada', async () => {
    const autorizaciones = enMemoria();
    const autorizar = new AutorizarInternoUseCase({ confirmar: () => Promise.resolve(false) }, autorizaciones);

    await expect(autorizar.execute({ clave: 'la-mia' })).rejects.toBeInstanceOf(ClaveDeAdminIncorrectaException);
    expect(autorizaciones.creadaEn.size).toBe(0);
  });

  // Hallazgo E de la revisión del 30-11: pasada la media hora, el reintento de
  // una venta que ya entró se rechazaba y la caja mostraba "no subió" una
  // venta que sí estaba. Lo que ya entró no se vuelve a juzgar.
  it('el reintento de una venta que ya entró pasa aunque la autorización haya vencido', async () => {
    const autorizaciones = enMemoria();
    const id = await autorizaciones.registrar();
    const yaEntro = {
      buscarPorClave: (clave: string) => Promise.resolve(clave === 'pos-1' ? ticket : null),
    } as unknown as ComprobanteVentaRepository;
    const revisar = new RevisarComprobanteInterno(emite(true), autorizaciones, yaEntro);
    await revisar.revisar('ticket', { id, usadaPor: 'cobro:pos-1', claveIdempotencia: 'pos-1' }, AHORA);
    const despues = new Date(AHORA.getTime() + 31 * 60 * 1000);

    await expect(
      revisar.revisar('ticket', { id, usadaPor: 'cobro:pos-1', claveIdempotencia: 'pos-1' }, despues),
    ).resolves.toBeUndefined();
    // Una venta nueva, con su propia clave, sigue pidiendo la autorización.
    await expect(
      revisar.revisar('ticket', { id, usadaPor: 'cobro:pos-2', claveIdempotencia: 'pos-2' }, despues),
    ).rejects.toBeInstanceOf(InternoSinAutorizarException);
  });

  it('la boleta y la factura no piden nada', async () => {
    const revisar = new RevisarComprobanteInterno(emite(true), enMemoria());
    await expect(revisar.revisar('boleta', { usadaPor: 'cobro:k1' }, AHORA)).resolves.toBeUndefined();
    await expect(revisar.revisar('factura', { usadaPor: 'cobro:k1' }, AHORA)).resolves.toBeUndefined();
  });
});

describe('el comprobante interno: lo que se arregló el 03-12-2026', () => {
  // H9: el atajo del reintento miraba solo si la clave tenía venta. Un retiro
  // que intentó con boleta y falló, pedido después como interno, pasaba sin clave.
  it('el atajo del reintento vale solo si la venta que ya existe es un interno', async () => {
    const conBoleta = {
      buscarPorClave: (clave: string) => Promise.resolve(clave === 'encargo:1' ? boleta : null),
    } as unknown as ComprobanteVentaRepository;
    const revisar = new RevisarComprobanteInterno(emite(true), enMemoria(), conBoleta);

    await expect(
      revisar.revisar('ticket', { usadaPor: 'encargo:1', claveIdempotencia: 'encargo:1' }, AHORA),
    ).rejects.toBeInstanceOf(InternoSinAutorizarException);
  });

  // H11: como en la venta sin costo, el administrador conectado no escribe su propia clave.
  it('con la sesión de un administrador pasa sin autorización, y dice que fue por eso', async () => {
    const autorizaciones = enMemoria();
    const revisar = new RevisarComprobanteInterno(emite(true), autorizaciones);

    await expect(revisar.revisar('ticket', { usadaPor: 'cobro:k1', esAdmin: true }, AHORA)).resolves.toEqual({
      autorizadoPor: null,
      porAdministrador: true,
    });
    expect(autorizaciones.creadaEn.size).toBe(0);
  });

  // H10: la autorización se anotaba a nombre del cajero de la sesión.
  it('la autorización queda a nombre del administrador que escribió la clave, y la venta lo sabe', async () => {
    const autorizaciones = enMemoria();
    const claves = { confirmar: () => Promise.resolve(true), quienAutoriza: () => Promise.resolve('admin-ana') };
    const { autorizacionId } = await new AutorizarInternoUseCase(claves, autorizaciones).execute({ clave: 'la-de-ana' });
    expect(autorizaciones.dadaPor.get(autorizacionId)).toBe('admin-ana');

    const revisar = new RevisarComprobanteInterno(emite(true), autorizaciones);
    await expect(revisar.revisar('ticket', { id: autorizacionId, usadaPor: 'cobro:k1' }, AHORA)).resolves.toEqual({
      autorizadoPor: 'admin-ana',
      porAdministrador: false,
    });
  });

  // Flujos del 02-12-2026: la bitácora quedaba a nombre de la cajera sin decir quién autorizó.
  it('la respuesta trae el nombre del administrador, para que la bitácora lo diga', async () => {
    const claves = {
      confirmar: () => Promise.resolve(true),
      quienAutoriza: () => Promise.resolve('admin-ana'),
      nombreDe: (id: string) => Promise.resolve(id === 'admin-ana' ? 'Ana' : null),
    };
    await expect(new AutorizarInternoUseCase(claves, enMemoria()).execute({ clave: 'la-de-ana' })).resolves.toMatchObject({
      autorizado: true,
      administrador: 'Ana',
    });
  });

  it('una clave que no es de ningún administrador no autoriza, aunque haya quien la diga', async () => {
    const autorizaciones = enMemoria();
    const claves = { confirmar: () => Promise.resolve(true), quienAutoriza: () => Promise.resolve(null) };

    await expect(new AutorizarInternoUseCase(claves, autorizaciones).execute({ clave: 'x' })).rejects.toBeInstanceOf(
      ClaveDeAdminIncorrectaException,
    );
    expect(autorizaciones.creadaEn.size).toBe(0);
  });
});

describe('el comprobante interno en un negocio que NO emite con el SII', () => {
  it('sigue como siempre: el interno es su documento de todos los días', async () => {
    const revisar = new RevisarComprobanteInterno(emite(false), enMemoria());
    await expect(revisar.revisar('ticket', { usadaPor: 'cobro:k1' }, AHORA)).resolves.toBeUndefined();
  });
});
