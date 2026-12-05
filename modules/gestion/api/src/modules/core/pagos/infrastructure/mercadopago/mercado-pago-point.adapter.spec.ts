import { MaquinaConCobroEncoladoException, ProveedorRechazoElEnvioException } from '../../pagos.exceptions';
import { MOTIVO_ORDEN_DEVUELTA, MercadoPagoPointAdapter } from './mercado-pago-point.adapter';
import { MercadoPagoConfig } from './mercado-pago.config';

/**
 * El adapter contra la Orders API de Mercado Pago Point, con `fetch` de
 * mentira. Fija el contrato: orden `type: "point"` a la terminal, el order
 * id como referencia del proveedor, y la traducción de estados y errores.
 */
describe('MercadoPagoPointAdapter', () => {
  const fetchOriginal = global.fetch;
  let adapter: MercadoPagoPointAdapter;
  let llamadas: Array<{ url: string; init: RequestInit }>;

  /** Cada llamada consume la respuesta siguiente; la última se repite. */
  function mpResponde(...respuestas: Array<{ cuerpo: Record<string, unknown> | string; status?: number }>): void {
    global.fetch = ((url: string | URL | Request, init?: RequestInit) => {
      llamadas.push({ url: url instanceof Request ? url.url : url.toString(), init: init ?? {} });
      const { cuerpo, status } = respuestas.length > 1 ? respuestas.shift()! : respuestas[0];
      const texto = typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo);
      return Promise.resolve(new Response(texto, { status: status ?? 200 }));
    });
  }

  const solicitud = {
    idempotencyKey: 'intento-1',
    serial: 'NEWLAND_N950__N123',
    credencial: 'token-comercio',
    montoPesos: 12_500,
    medioPago: null,
    descripcion: 'Venta mostrador',
  };
  const consulta = { idempotencyKey: 'intento-1', referenciaProveedor: 'ORD-1', credencial: 'token' };

  beforeEach(() => {
    adapter = new MercadoPagoPointAdapter(new MercadoPagoConfig());
    llamadas = [];
  });

  afterEach(() => {
    global.fetch = fetchOriginal;
  });

  it('crea la orden point apuntada a la terminal y devuelve el order id como referencia', async () => {
    mpResponde({ cuerpo: { id: 'ORD00001111', status: 'created' }, status: 201 });

    const resultado = await adapter.enviarCobro(solicitud);

    expect(resultado).toEqual({ estado: 'en_terminal', referenciaProveedor: 'ORD00001111' });
    const [llamada] = llamadas;
    expect(llamada.url).toBe('https://api.mercadopago.com/v1/orders');
    const headers = llamada.init.headers as Record<string, string>;
    expect(headers['Authorization']).toBe('Bearer token-comercio');
    expect(headers['X-Idempotency-Key']).toBe('intento-1');
    expect(JSON.parse(llamada.init.body as string)).toMatchObject({
      type: 'point',
      external_reference: 'intento-1',
      transactions: { payments: [{ amount: '12500' }] },
      config: { point: { terminal_id: 'NEWLAND_N950__N123' } },
      description: 'Venta mostrador',
    });
  });

  /**
   * EL CUERPO REAL del 409 que rebotó toda la noche del 29-09-2026. Mercado
   * Pago lo escribe `already_queued_order_on_terminal`; el adaptador buscaba
   * `..._for_terminal`, que no existe, así que esto caía en "Mercado Pago no
   * aceptó el cobro" y mandaba a revisar la cuenta y la credencial para nada.
   */
  it('la orden ya encolada tiene su propio código y dice qué hacer, sin voseo ni texto crudo', async () => {
    mpResponde({
      cuerpo: {
        errors: [
          { code: 'already_queued_order_on_terminal', message: 'There is already a queued order on the terminal' },
        ],
      },
      status: 409,
    });

    const error = await adapter.enviarCobro(solicitud).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(MaquinaConCobroEncoladoException);
    // Sigue siendo un rechazo del envío: el intento queda rechazado, no en duda.
    expect(error).toBeInstanceOf(ProveedorRechazoElEnvioException);
    expect((error as MaquinaConCobroEncoladoException).code).toBe('MAQUINA_CON_COBRO_ENCOLADO');
    const motivo = (error as MaquinaConCobroEncoladoException).motivo;
    expect(motivo).toBe('La máquina tiene un cobro pendiente en su pantalla. Cancélalo ahí y vuelve a intentar.');
    expect(motivo).not.toMatch(/Mercado Pago no aceptó/);
    expect(motivo).not.toMatch(/cancelalo|esperá/);
    expect(motivo).not.toContain('already_queued');
  });

  /**
   * LA MISMA FRASE CON UN 5xx NO ES UN RECHAZO. El status manda: un 5xx (o un
   * 408) no dice que Mercado Pago no tomó el cobro, así que la orden puede
   * haber quedado creada y la máquina puede estar cobrando. Cerrarlo como
   * rechazado por el texto del cuerpo dejaría al cliente pagando un cobro que
   * HiGestio ya dio por perdido; queda sin respuesta y se sigue preguntando.
   */
  it('un 5xx que igual menciona la orden encolada NO se cierra como rechazo', async () => {
    mpResponde({ cuerpo: { errors: [{ code: 'already_queued_order_on_terminal' }] }, status: 502 });

    const error = await adapter.enviarCobro(solicitud).catch((e: unknown) => e);

    expect(error).not.toBeInstanceOf(ProveedorRechazoElEnvioException);
    expect((error as Error).message).toContain('no contestó el envío');
  });

  it('un envío que Mercado Pago no contestó bien (5xx) NO es un rechazo', async () => {
    mpResponde({ cuerpo: 'upstream error', status: 503 });

    const error = await adapter.enviarCobro(solicitud).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(ProveedorRechazoElEnvioException);
  });

  /**
   * PRESELECCIONAR, NO IMPONER. Probado en vivo el 30-09-2026: mandarlo en
   * `config` devuelve 201 y la máquina abre en ese medio; mandarlo dentro del
   * pago devuelve 400 `unsupported_properties`. Igual muestra el menú, así que
   * esto ahorra un toque y nada más.
   */
  it('preselecciona en la máquina el medio que marcó el cajero, y sin preferencia no manda nada', async () => {
    const configDe = (vuelta: number): { point?: unknown; payment_method?: unknown } =>
      (JSON.parse(llamadas[vuelta].init.body as string) as { config: { point?: unknown; payment_method?: unknown } }).config;

    mpResponde({ cuerpo: { id: 'ORD-1', status: 'created' }, status: 201 });
    await adapter.enviarCobro({ ...solicitud, medioPago: 'debito' });
    expect(configDe(0)).toEqual({
      point: { terminal_id: 'NEWLAND_N950__N123' },
      payment_method: { default_type: 'debit_card' },
    });

    await adapter.enviarCobro({ ...solicitud, medioPago: 'credito' });
    expect(configDe(1).payment_method).toEqual({ default_type: 'credit_card' });

    await adapter.enviarCobro({ ...solicitud, medioPago: null });
    expect(configDe(2).payment_method).toBeUndefined();
  });

  it('traduce los estados de la orden al idioma del dominio', async () => {
    for (const status of ['created', 'at_terminal']) {
      mpResponde({ cuerpo: { id: 'ORD-1', status } });
      expect((await adapter.consultarCobro(consulta)).estado).toBe('en_terminal');
    }

    // "Mira la máquina": para la caja es no saber, no seguir esperando.
    mpResponde({ cuerpo: { id: 'ORD-1', status: 'action_required' } });
    expect((await adapter.consultarCobro(consulta)).estado).toBe('sin_respuesta');

    mpResponde({ cuerpo: { id: 'ORD-1', status: 'expired', status_detail: 'expired' } });
    const vencido = await adapter.consultarCobro(consulta);
    expect(vencido.estado).toBe('rechazado');
    expect(vencido.motivoRechazo).toBe('Venció sin pagarse en la máquina');

    mpResponde({
      cuerpo: {
        id: 'ORD-1',
        status: 'failed',
        transactions: { payments: [{ status_detail: 'cc_rejected_insufficient_amount' }] },
      },
    });
    const fallido = await adapter.consultarCobro(consulta);
    expect(fallido).toMatchObject({ estado: 'rechazado', motivoRechazo: 'Fondos insuficientes' });

    mpResponde({ cuerpo: { id: 'ORD-1', status: 'canceled' } });
    expect((await adapter.consultarCobro(consulta)).estado).toBe('cancelado');
  });

  it('del pago aprobado saca la tarjeta que eligió el cliente y la autorización', async () => {
    mpResponde({
      cuerpo: {
        id: 'ORD-1',
        status: 'processed',
        transactions: {
          payments: [
            {
              id: 'PAY-1',
              authorization_code: '123456',
              payment_method: { id: 'debmaster', type: 'debit_card' },
              card: { last_four_digits: '9876' },
            },
          ],
        },
      },
    });

    const aprobado = await adapter.consultarCobro(consulta);

    expect(aprobado).toMatchObject({
      estado: 'aprobado',
      referenciaProveedor: 'ORD-1',
      autorizacion: '123456',
      tarjeta: { marca: 'Mastercard', ultimos4: '9876', tipo: 'debito' },
    });
    expect(aprobado.respuesta).toMatchObject({ status: 'processed' });
  });

  /**
   * EL CUERPO REAL de la Point Smart 2, cobro del 30-09-2026 por $2.000: el
   * cliente eligió EFECTIVO en la máquina y Mercado Pago lo informó sin tipo de
   * tarjeta. Antes esto salía con `tipo: null`, se registraba como débito y los
   * $2.000 del cajón quedaban anotados en la cuenta de la máquina.
   */
  it('el pago en efectivo que informó la máquina se traduce a efectivo, sin marca ni últimos cuatro', async () => {
    mpResponde({
      cuerpo: {
        id: 'ORD01JQ0000000000000000001',
        status: 'processed',
        status_detail: 'accredited',
        external_reference: 'dd82c76a-0000-4000-8000-000000000001',
        transactions: {
          payments: [
            {
              id: 'PAY-2000',
              status: 'processed',
              status_detail: 'accredited',
              amount: '2000',
              payment_method: { id: 'cash', type: 'cash' },
            },
          ],
        },
      },
    });

    const aprobado = await adapter.consultarCobro({ ...consulta, idempotencyKey: 'dd82c76a-0000-4000-8000-000000000001' });

    expect(aprobado.estado).toBe('aprobado');
    expect(aprobado.tarjeta).toEqual({ marca: null, ultimos4: null, tipo: 'efectivo' });
    expect(aprobado.montoPesos).toBe(2_000);
  });

  describe('P23: lo que contesta la máquina se compara con el cobro', () => {
    it('una orden devuelta no es un pago aprobado: es "no se cobró", con su motivo', async () => {
      mpResponde({ cuerpo: { id: 'ORD-1', status: 'refunded', transactions: { payments: [{ amount: '12500' }] } } });

      const devuelta = await adapter.consultarCobro(consulta);

      expect(devuelta).toMatchObject({ estado: 'rechazado', motivoRechazo: MOTIVO_ORDEN_DEVUELTA });
    });

    it('informa cuánto cobró la máquina, para que el dominio lo compare con la venta', async () => {
      mpResponde({ cuerpo: { id: 'ORD-1', status: 'processed', transactions: { payments: [{ amount: '1' }] } } });
      expect((await adapter.consultarCobro(consulta)).montoPesos).toBe(1);

      // Sin monto no se adivina: no se informa y no se compara.
      mpResponde({ cuerpo: { id: 'ORD-1', status: 'processed', transactions: { payments: [{}] } } });
      expect((await adapter.consultarCobro(consulta)).montoPesos).toBeUndefined();
    });

    it('una orden que dice ser de otro cobro no aprueba este: es "no se sabe"', async () => {
      mpResponde({ cuerpo: { id: 'ORD-1', status: 'processed', external_reference: 'intento-2' } });

      await expect(adapter.consultarCobro(consulta)).rejects.toThrow(/es de otro cobro/);
    });
  });

  it('consulta por el order id; sin referencia no pregunta y responde que no se sabe', async () => {
    mpResponde({ cuerpo: { id: 'ORD-1', status: 'created' } });
    await adapter.consultarCobro(consulta);
    expect(llamadas[0].url).toBe('https://api.mercadopago.com/v1/orders/ORD-1');

    const sinReferencia = await adapter.consultarCobro({ ...consulta, referenciaProveedor: null });
    expect(sinReferencia.estado).toBe('sin_respuesta');
    expect(llamadas).toHaveLength(1);
  });

  it('la cancelación manda la cabecera que libera la máquina, y tolera el error sin lanzar', async () => {
    // 202 es lo que contesta Mercado Pago al cancelar una orden que ya está en
    // la máquina, y solo con esta cabecera.
    mpResponde({ cuerpo: {}, status: 202 });
    await adapter.cancelarCobro(consulta);
    expect(llamadas[0].url).toBe('https://api.mercadopago.com/v1/orders/ORD-1/cancel');
    expect(llamadas[0].init.method).toBe('POST');
    expect((llamadas[0].init.headers as Record<string, string>)['x-allow-cancelable-status']).toBe('at_terminal');

    mpResponde({ cuerpo: { message: 'ya venció' }, status: 409 });
    await expect(adapter.cancelarCobro(consulta)).resolves.toBeUndefined();
  });

  it('un estado que no conoce se lanza como error, no se adivina', async () => {
    mpResponde({ cuerpo: { id: 'ORD-1', status: 'algo_nuevo' } });

    await expect(adapter.consultarCobro(consulta)).rejects.toThrow('estado desconocido');
  });

  it('devuelve el total por la orden, con su propia clave de idempotencia', async () => {
    mpResponde({ cuerpo: { id: 'ORD-1', transactions: { refunds: [{ id: 'REF-1', status: 'processed' }] } }, status: 201 });

    const devolucion = await adapter.devolver({
      idempotencyKey: 'devolucion-1',
      referenciaProveedor: 'ORD-1',
      credencial: 'token',
      montoPesos: 12_500,
      total: true,
    });

    expect(devolucion).toEqual({ estado: 'devuelta', referenciaDevolucion: 'REF-1' });
    expect(llamadas[0].url).toBe('https://api.mercadopago.com/v1/orders/ORD-1/refund');
    expect((llamadas[0].init.headers as Record<string, string>)['X-Idempotency-Key']).toBe('devolucion-1');
    expect(llamadas[0].init.body).toBeUndefined();
  });

  it('devuelve una parte indicando el pago y el monto', async () => {
    mpResponde(
      { cuerpo: { id: 'ORD-1', transactions: { payments: [{ id: 'PAY-9' }] } } },
      { cuerpo: { id: 'ORD-1', transactions: { refunds: [{ id: 'REF-2', status: 'in_process' }] } }, status: 201 },
    );

    const devolucion = await adapter.devolver({
      idempotencyKey: 'devolucion-2',
      referenciaProveedor: 'ORD-1',
      credencial: 'token',
      montoPesos: 2_000,
      total: false,
    });

    expect(devolucion.estado).toBe('en_proceso');
    expect(JSON.parse(llamadas[1].init.body as string)).toEqual({ transactions: [{ id: 'PAY-9', amount: '2000' }] });
  });

  it('dice si la máquina es del comercio y si está en modo integrado', async () => {
    mpResponde({
      cuerpo: {
        data: {
          terminals: [
            { id: 'OTRA', operating_mode: 'STANDALONE' },
            { id: 'NEWLAND_N950__N123', operating_mode: 'PDV' },
          ],
        },
      },
    });

    expect(await adapter.estadoDeLaMaquina({ serial: 'NEWLAND_N950__N123', credencial: 'token' })).toEqual({
      existe: true,
      modo: 'integrado',
    });
    expect(await adapter.estadoDeLaMaquina({ serial: 'OTRA', credencial: 'token' })).toEqual({
      existe: true,
      modo: 'normal',
    });
    expect(await adapter.estadoDeLaMaquina({ serial: 'NO-ESTA', credencial: 'token' })).toEqual({
      existe: false,
      modo: null,
    });
  });
});
