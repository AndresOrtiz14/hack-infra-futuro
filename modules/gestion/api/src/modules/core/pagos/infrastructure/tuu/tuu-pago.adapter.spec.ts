import { DevolverEnLaMaquinaException, ProveedorRechazoElEnvioException } from '../../pagos.exceptions';
import { TuuPagoAdapter } from './tuu-pago.adapter';
import { TuuConfig } from './tuu.config';

/**
 * El adapter contra el Pago Remoto de TUU, con `fetch` de mentira: lo que
 * fija es el CONTRATO — qué manda HiGestio y cómo traduce lo que TUU responde.
 */
describe('TuuPagoAdapter', () => {
  const fetchOriginal = global.fetch;
  let adapter: TuuPagoAdapter;
  let llamadas: Array<{ url: string; init: RequestInit }>;

  function tuuResponde(cuerpo: Record<string, unknown> | string, status = 200): void {
    global.fetch = ((url: string | URL | Request, init?: RequestInit) => {
      llamadas.push({ url: url instanceof Request ? url.url : url.toString(), init: init ?? {} });
      const texto = typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo);
      return Promise.resolve(new Response(texto, { status }));
    });
  }

  const solicitud = {
    idempotencyKey: 'intento-1',
    serial: 'TJ44245N20440',
    credencial: 'clave-comercio',
    montoPesos: 12_500,
    medioPago: 'credito' as const,
    descripcion: 'Venta mostrador',
  };

  beforeEach(() => {
    adapter = new TuuPagoAdapter(new TuuConfig());
    llamadas = [];
  });

  afterEach(() => {
    global.fetch = fetchOriginal;
    delete process.env.TUU_SEGUNDOS_ENTRE_CONSULTAS;
  });

  it('el Create manda monto, serial, medio de pago y la API key en el header', async () => {
    tuuResponde({ status: 0 });

    const resultado = await adapter.enviarCobro(solicitud);

    expect(resultado.estado).toBe('en_terminal');
    const [llamada] = llamadas;
    expect(llamada.url).toBe('https://integrations.payment.haulmer.com/RemotePayment/v2/Create');
    expect((llamada.init.headers as Record<string, string>)['X-API-Key']).toBe('clave-comercio');
    expect(JSON.parse(llamada.init.body as string)).toMatchObject({
      idempotencyKey: 'intento-1',
      amount: 12_500,
      device: 'TJ44245N20440',
      paymentMethod: 1,
      description: 'Venta mostrador',
    });
  });

  it('sin preferencia de la caja no manda medio de pago: elige el cliente en la máquina', async () => {
    tuuResponde({ status: 0 });

    await adapter.enviarCobro({ ...solicitud, medioPago: null });

    expect(JSON.parse(llamadas[0].init.body as string)).not.toHaveProperty('paymentMethod');
  });

  it('un Create que TUU no tomó (4xx) es un rechazo con el motivo en palabras, sin el texto crudo', async () => {
    tuuResponde('Unauthorized: invalid api key', 401);

    const error = await adapter.enviarCobro(solicitud).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ProveedorRechazoElEnvioException);
    expect((error as ProveedorRechazoElEnvioException).motivo).toBe(
      'TUU no aceptó la llave de la máquina. Revísala en Configuración.',
    );
    expect((error as Error).message).not.toContain('Unauthorized');
  });

  it('si TUU trae su código de error, el motivo dice exactamente qué revisar (M2-CA2)', async () => {
    const casos: Array<[string, number, string]> = [
      [
        'KEY-003',
        401,
        'TUU no reconoce la llave de la máquina. Cópiala de nuevo desde tu Espacio de trabajo (allá se llama API key) ' +
          'y vuelve a conectar TUU.',
      ],
      [
        'MR-100',
        400,
        'Esa máquina no está asociada a la llave de la máquina que conectaste en TUU. ' +
          'Revisa la serie: está en la etiqueta de atrás de la máquina.',
      ],
      ['RP-028', 400, 'TUU no acepta un cobro por un monto tan chico.'],
      ['INT-MIDDLEWARE-429', 429, 'La máquina recibió otro cobro hace poco. Espera un minuto y vuelve a intentar.'],
    ];
    for (const [codigo, status, motivo] of casos) {
      tuuResponde({ code: codigo, message: 'Invalid API Key' }, status);

      const error = await adapter.enviarCobro(solicitud).catch((e: unknown) => e);

      expect((error as ProveedorRechazoElEnvioException).motivo).toBe(motivo);
      expect((error as Error).message).not.toContain('Invalid');
    }
  });

  it('un Create que TUU no contestó bien (5xx) NO es un rechazo: puede que la máquina lo tenga', async () => {
    tuuResponde('Bad gateway', 502);

    const error = await adapter.enviarCobro(solicitud).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(ProveedorRechazoElEnvioException);
  });

  const consulta = { idempotencyKey: 'k', referenciaProveedor: null, credencial: 'clave' };

  it('traduce los estados numéricos de TUU al idioma del dominio', async () => {
    // Pending(0)/Sent(1)/Processing(3) = seguir esperando.
    for (const codigo of [0, 1, 3]) {
      tuuResponde({ status: codigo });
      expect((await adapter.consultarCobro(consulta)).estado).toBe('en_terminal');
    }

    tuuResponde({ status: 5, authorizationCode: 'A99', cardBrand: 'Visa', last4: '4242', paymentMethod: 2 });
    const aprobado = await adapter.consultarCobro(consulta);
    expect(aprobado).toMatchObject({
      estado: 'aprobado',
      autorizacion: 'A99',
      tarjeta: { marca: 'Visa', ultimos4: '4242', tipo: 'debito' },
    });

    tuuResponde({ status: 4, message: 'Transaction declined: insufficient funds' });
    const rechazado = await adapter.consultarCobro(consulta);
    expect(rechazado.estado).toBe('rechazado');
    expect(rechazado.motivoRechazo).toBe('Fondos insuficientes');

    tuuResponde({ status: 2 });
    expect((await adapter.consultarCobro(consulta)).estado).toBe('cancelado');
  });

  it('un estado que no conoce se lanza como error, no se adivina', async () => {
    tuuResponde({ status: 42 });

    await expect(adapter.consultarCobro(consulta)).rejects.toThrow('estado desconocido');
  });

  it('sin credencial no llama a TUU (red de seguridad del adapter)', async () => {
    tuuResponde({ status: 0 });

    await expect(adapter.consultarCobro({ ...consulta, credencial: null })).rejects.toThrow('llave de TUU');
    expect(llamadas).toHaveLength(0);
  });

  it('no devuelve por API: dice qué hacer en la máquina', async () => {
    await expect(
      adapter.devolver({ idempotencyKey: 'd', referenciaProveedor: null, credencial: 'clave', montoPesos: 1_000, total: true }),
    ).rejects.toThrow(DevolverEnLaMaquinaException);
    // Y no sabe decir en qué modo está la máquina: el método opcional no existe.
    expect('estadoDeLaMaquina' in adapter).toBe(false);
  });

  it('respeta el límite de TUU entre consultas, y se puede ajustar', () => {
    expect(adapter.segundosEntreConsultas).toBe(60);

    process.env.TUU_SEGUNDOS_ENTRE_CONSULTAS = '10';

    expect(adapter.segundosEntreConsultas).toBe(10);
  });
});
