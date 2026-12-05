import { MercadoPagoMaquinasAdapter } from './mercado-pago-maquinas.adapter';
import { MercadoPagoConfig } from './mercado-pago.config';
import { CredencialRechazadaException } from '../../pagos.exceptions';

/**
 * Las máquinas Point contra un `fetch` de mentira, con las respuestas de la
 * documentación (mp-point/configure-terminal).
 */
describe('MercadoPagoMaquinasAdapter', () => {
  const fetchOriginal = global.fetch;
  let llamadas: Array<{ url: string; init: RequestInit }>;
  let respuestas: Array<{ status: number; cuerpo: unknown }>;
  const adapter = () => new MercadoPagoMaquinasAdapter(new MercadoPagoConfig());

  beforeEach(() => {
    delete process.env.MERCADOPAGO_API_URL;
    llamadas = [];
    respuestas = [];
    global.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      llamadas.push({ url: String(url), init: init ?? {} });
      const siguiente = respuestas.shift() ?? { status: 500, cuerpo: {} };
      return new Response(JSON.stringify(siguiente.cuerpo), { status: siguiente.status });
    }) as typeof fetch;
  });

  afterEach(() => {
    global.fetch = fetchOriginal;
  });

  it('lista las máquinas con su serie de etiqueta, su modelo y si están en modo integrado', async () => {
    respuestas.push({
      status: 200,
      cuerpo: {
        data: {
          terminals: [
            { id: 'NEWLAND_N950__N950NCB801293324', pos_id: '23545678', store_id: '12354567', operating_mode: 'PDV' },
            { id: 'PAX_A910__A910SMART0001', pos_id: '2', store_id: '1', operating_mode: 'STANDALONE' },
            { id: 'RARO', operating_mode: 'UNDEFINED' },
          ],
        },
        paging: { total: 3, offset: 0, limit: 50 },
      },
    });

    const maquinas = await adapter().listar('APP_USR-token');

    expect(maquinas).toEqual([
      {
        serial: 'NEWLAND_N950__N950NCB801293324',
        modelo: 'Newland N950',
        serieEnLaEtiqueta: 'N950NCB801293324',
        modo: 'integrado',
      },
      { serial: 'PAX_A910__A910SMART0001', modelo: 'Pax A910', serieEnLaEtiqueta: 'A910SMART0001', modo: 'normal' },
      { serial: 'RARO', modelo: null, serieEnLaEtiqueta: 'RARO', modo: 'normal' },
    ]);
    expect(llamadas[0].url).toBe('https://api.mercadopago.com/terminals/v1/list?limit=50&offset=0');
    expect((llamadas[0].init.headers as Record<string, string>)['Authorization']).toBe('Bearer APP_USR-token');
  });

  it('recorre todas las páginas', async () => {
    const pagina = (desde: number, cuantas: number) =>
      Array.from({ length: cuantas }, (_, i) => ({ id: `PAX_A910__S${desde + i}`, operating_mode: 'PDV' }));
    respuestas.push(
      { status: 200, cuerpo: { data: { terminals: pagina(0, 50) }, paging: { total: 60, offset: 0, limit: 50 } } },
      { status: 200, cuerpo: { data: { terminals: pagina(50, 10) }, paging: { total: 60, offset: 50, limit: 50 } } },
    );

    const maquinas = await adapter().listar('token');

    expect(maquinas).toHaveLength(60);
    expect(llamadas.map((l) => l.url)).toEqual([
      'https://api.mercadopago.com/terminals/v1/list?limit=50&offset=0',
      'https://api.mercadopago.com/terminals/v1/list?limit=50&offset=50',
    ]);
  });

  it('un token que Mercado Pago ya no acepta se avisa como credencial rechazada', async () => {
    respuestas.push({ status: 401, cuerpo: { errorKey: 'unauthorized' } });

    await expect(adapter().listar('token-revocado')).rejects.toThrow(CredencialRechazadaException);
  });

  it('un 403 al pedir las máquinas habla de la cuenta, no de "esta máquina": todavía no se eligió ninguna', async () => {
    respuestas.push({ status: 403, cuerpo: { errorKey: 'forbidden' } });

    await expect(adapter().listar('token-sin-permiso')).rejects.toThrow(
      'Mercado Pago no deja ver las máquinas de esta cuenta. Revisa que la llave de la máquina (el Access Token) ' +
        'sea de producción y de la cuenta donde está tu Point.',
    );
  });

  it('un 403 al integrar SÍ habla de esa máquina', async () => {
    respuestas.push({ status: 403, cuerpo: { errorKey: 'forbidden' } });

    await expect(adapter().pasarAModoIntegrado('token', 'X__Y')).rejects.toThrow(
      'Mercado Pago no deja integrar esta máquina',
    );
  });

  it('pasa la máquina a modo PDV con el id completo', async () => {
    respuestas.push({
      status: 200,
      cuerpo: { terminals: [{ id: 'NEWLAND_N950__N950NCB801293324', operating_mode: 'PDV' }] },
    });

    await adapter().pasarAModoIntegrado('token', 'NEWLAND_N950__N950NCB801293324');

    expect(llamadas[0].url).toBe('https://api.mercadopago.com/terminals/v1/setup');
    expect(llamadas[0].init.method).toBe('PATCH');
    expect(JSON.parse(llamadas[0].init.body as string)).toEqual({
      terminals: [{ id: 'NEWLAND_N950__N950NCB801293324', operating_mode: 'PDV' }],
    });
  });

  it('la caja de Mercado Pago que ya tiene otra máquina integrada se explica en palabras', async () => {
    respuestas.push({ status: 412, cuerpo: { errorKey: 'Only one pos-store with PDV mode ON or SUSPENDED is allowed' } });

    await expect(adapter().pasarAModoIntegrado('token', 'X__Y')).rejects.toThrow(
      'En Mercado Pago cada caja admite una sola máquina integrada',
    );
  });
});
