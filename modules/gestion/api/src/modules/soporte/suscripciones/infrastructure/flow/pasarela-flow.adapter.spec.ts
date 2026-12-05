import {
  CorreoNoSirveParaCobrarException,
  PagoNoEncontradoException,
  PasarelaNoRespondeException,
} from '../../suscripciones.exceptions';
import { EnlacesDeCobro } from '../configuracion/configuracion-de-pasarela';
import { ClienteFlow } from './cliente-flow';
import { firmarParametrosFlow } from './firma-flow';
import { PasarelaFlowAdapter, idDelPlanEnFlow, nombreDelItemEnFlow } from './pasarela-flow.adapter';

/**
 * El adaptador de Flow con `fetch` de mentira: ninguna llamada sale a la red.
 *
 * Lo que fija es el CONTRATO con Flow según su documentación: a qué servicio se
 * llama, con qué parámetros, que cada llamado vaya firmado, y cómo se traduce
 * lo que Flow contesta.
 */
describe('PasarelaFlowAdapter', () => {
  const fetchOriginal = global.fetch;
  const SECRETA = 'secreta-de-prueba';
  const API_KEY = 'API-KEY-DE-PRUEBA';

  interface Llamada {
    metodo: string;
    url: URL;
    parametros: Record<string, string>;
  }

  let llamadas: Llamada[];
  let respuestas: Array<(llamada: Llamada) => Response>;

  function flowResponde(...siguientes: Array<(llamada: Llamada) => Response>): void {
    respuestas.push(...siguientes);
  }

  const json = (cuerpo: unknown, status = 200) => () => new Response(JSON.stringify(cuerpo), { status });

  function adaptador(ambiente: 'sandbox' | 'produccion' = 'sandbox'): PasarelaFlowAdapter {
    return new PasarelaFlowAdapter(
      new ClienteFlow({ apiKey: API_KEY, secretKey: SECRETA, ambiente }),
      new EnlacesDeCobro({ API_URL_PUBLICA: 'https://api.higestio.com/api' }),
    );
  }

  beforeEach(() => {
    llamadas = [];
    respuestas = [];
    const fetchFalso: typeof fetch = (entrada: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const url = new URL(entrada instanceof Request ? entrada.url : entrada.toString());
      const metodo = init?.method ?? 'GET';
      const cuerpoDelPost = typeof init?.body === 'string' ? init.body : '';
      const parametros = Object.fromEntries(new URLSearchParams(metodo === 'GET' ? url.search : cuerpoDelPost).entries());
      const llamada = { metodo, url, parametros };
      llamadas.push(llamada);
      const siguiente = respuestas.shift();
      if (siguiente === undefined) {
        return Promise.reject(new Error(`Llamada a Flow no esperada: ${metodo} ${url.pathname}`));
      }
      try {
        return Promise.resolve(siguiente(llamada));
      } catch (error) {
        return Promise.reject(error instanceof Error ? error : new Error(String(error)));
      }
    };
    global.fetch = fetchFalso;
  });

  afterEach(() => {
    global.fetch = fetchOriginal;
  });

  /** Cada llamado lleva la apiKey y una firma que Flow puede verificar. */
  function expectFirmado(llamada: Llamada): void {
    expect(llamada.parametros.apiKey).toBe(API_KEY);
    const { s, ...firmados } = llamada.parametros;
    expect(s).toBe(firmarParametrosFlow(firmados, SECRETA));
  }

  it('crea el cliente con el id del negocio como externalId, firmado y como formulario', async () => {
    flowResponde(json({ customerId: 'cus_onoolldvec', externalId: 'negocio-1' }));

    const id = await adaptador().registrarCliente({ negocioId: 'negocio-1', nombre: 'Los Aromos', correo: 'rosa@losaromos.cl' });

    expect(id).toBe('cus_onoolldvec');
    const [llamada] = llamadas;
    expect(llamada.metodo).toBe('POST');
    expect(llamada.url.toString()).toBe('https://sandbox.flow.cl/api/customer/create');
    expect(llamada.parametros).toMatchObject({ name: 'Los Aromos', email: 'rosa@losaromos.cl', externalId: 'negocio-1' });
    expectFirmado(llamada);
  });

  it('un correo que Flow no acepta es CORREO_NO_SIRVE_PARA_COBRAR, con el correo a la vista, no una caída', async () => {
    // Lo que contestó el sandbox el 18-09-2026 a un correo de example.com.
    flowResponde(json({ code: 501, message: 'Internal Server Error - email is not valid' }, 401));

    const error = await adaptador()
      .registrarCliente({ negocioId: 'negocio-1', nombre: 'Los Aromos', correo: 'rosa@losaromos.cll' })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(CorreoNoSirveParaCobrarException);
    expect(error).toMatchObject({ code: 'CORREO_NO_SIRVE_PARA_COBRAR' });
    expect((error as Error).message).toContain('rosa@losaromos.cll');
  });

  it('cualquier otro rechazo al crear el cliente sigue siendo PASARELA_NO_RESPONDE', async () => {
    flowResponde(json({ code: 108, message: 'Invalid apiKey' }, 401));

    await expect(
      adaptador().registrarCliente({ negocioId: 'negocio-1', nombre: 'Los Aromos', correo: 'rosa@losaromos.cl' }),
    ).rejects.toBeInstanceOf(PasarelaNoRespondeException);
  });

  it('en producción llama a www.flow.cl', async () => {
    flowResponde(json({ customerId: 'cus_1' }));

    await adaptador('produccion').registrarCliente({ negocioId: 'n', nombre: 'N', correo: 'n@n.cl' });

    expect(llamadas[0].url.origin + llamadas[0].url.pathname).toBe('https://www.flow.cl/api/customer/create');
  });

  it('pide la inscripción con la vuelta a la API pública y arma la dirección con el token', async () => {
    flowResponde(json({ url: 'https://sandbox.flow.cl/app/customer/disclaimer.php', token: '41097C28B5BD78C7' }));

    const { url, token } = await adaptador().prepararInscripcion({
      suscripcionId: 'sus-local-1',
      clienteExternoId: 'cus_onoolldvec',
      subdominio: 'losaromos',
      origenDeVuelta: 'https://higestio.com',
    });

    expect(url).toBe('https://sandbox.flow.cl/app/customer/disclaimer.php?token=41097C28B5BD78C7');
    // El mismo token que traerá la vuelta: se guarda por si la vuelta no llega.
    expect(token).toBe('41097C28B5BD78C7');
    expect(llamadas[0].url.pathname).toBe('/api/customer/register');
    expect(llamadas[0].parametros).toMatchObject({
      customerId: 'cus_onoolldvec',
      url_return: 'https://api.higestio.com/api/suscripcion/pasarela/retorno/sus-local-1',
    });
    expectFirmado(llamadas[0]);
  });

  it('lee el resultado de la inscripción por GET y guarda solo marca y últimos 4', async () => {
    flowResponde(
      json({
        status: '1',
        customerId: 'cus_onoolldvec',
        creditCardType: 'Visa',
        last4CardDigits: '0366',
        cardNumber: '457630 **** **** 0366',
      }),
    );

    const resultado = await adaptador().resultadoDeInscripcion('tok-vuelta');

    expect(resultado).toEqual({
      inscrita: true,
      clienteExternoId: 'cus_onoolldvec',
      tarjeta: { marca: 'Visa', ultimos4: '0366' },
    });
    expect(llamadas[0].metodo).toBe('GET');
    expect(llamadas[0].url.pathname).toBe('/api/customer/getRegisterStatus');
    expect(llamadas[0].parametros.token).toBe('tok-vuelta');
    expectFirmado(llamadas[0]);
  });

  it('una inscripción no registrada no es inscrita', async () => {
    flowResponde(json({ status: '0', customerId: 'cus_onoolldvec' }));

    expect((await adaptador().resultadoDeInscripcion('tok')).inscrita).toBe(false);
  });

  const suscripcionDeFlow = {
    subscriptionId: 'sus_azcyjj9ycd',
    planId: 'higestio-inicio-39990',
    customerId: 'cus_onoolldvec',
    status: 1,
    cancel_at_period_end: 0,
    morose: 0,
    next_invoice_date: '2026-10-15 00:00:00',
    invoices: [
      {
        id: 1034,
        status: 1,
        amount: 39990,
        period_start: '2026-09-15 00:00:00',
        period_end: '2026-10-14 00:00:00',
        attemp_count: 1,
        payment: { flowOrder: 3567899, status: 2 },
      },
    ],
  };

  it('la primera vez crea el plan mensual con el monto del backend y el aviso de pagos, y suscribe', async () => {
    flowResponde(
      json({ code: 1000, message: 'plan not found' }, 401),
      json({ planId: 'higestio-inicio-39990', status: 1, urlCallback: 'https://api.higestio.com/api/suscripcion/pasarela/confirmacion' }),
      json(suscripcionDeFlow),
    );

    const externa = await adaptador().crearSuscripcion({
      clienteExternoId: 'cus_onoolldvec',
      plan: 'inicio',
      periodicidad: 'mensual', monto: 39990,
      inicio: null,
    });

    expect(llamadas.map((l) => `${l.metodo} ${l.url.pathname}`)).toEqual([
      'GET /api/plans/get',
      'POST /api/plans/create',
      'POST /api/subscription/create',
    ]);
    expect(llamadas[1].parametros).toMatchObject({
      planId: 'higestio-inicio-39990',
      name: 'HiGestio',
      currency: 'CLP',
      amount: '39990',
      interval: '3',
      interval_count: '1',
      urlCallback: 'https://api.higestio.com/api/suscripcion/pasarela/confirmacion',
    });
    expect(llamadas[2].parametros).toMatchObject({ planId: 'higestio-inicio-39990', customerId: 'cus_onoolldvec' });
    // Sin fecha de inicio, Flow cobra el primer mes al suscribir.
    expect(llamadas[2].parametros.subscription_start).toBeUndefined();
    llamadas.forEach(expectFirmado);

    expect(externa).toEqual({
      id: 'sus_azcyjj9ycd',
      terminada: false,
      cancelaAlFinDelPeriodo: false,
      morosa: false,
      proximoCobro: new Date('2026-10-15T03:00:00.000Z'),
      cobros: [
        {
          referencia: 'importe-1034',
          estado: 'pagado',
          rechazado: false,
          monto: 39990,
          periodoDesde: new Date('2026-09-15T03:00:00.000Z'),
          // El 14 de octubre está pagado entero: el período termina al empezar el 15.
          periodoHasta: new Date('2026-10-15T03:00:00.000Z'),
          ordenDePago: '3567899',
        },
      ],
    });
  });

  describe('antes de suscribir, la que el cliente ya tiene (que la tarjeta no se cobre dos veces)', () => {
    const solicitud = { clienteExternoId: 'cus_onoolldvec', plan: 'inicio' as const, periodicidad: 'mensual' as const, monto: 39990, inicio: null };

    it('pregunta con customer/getSubscriptions y adopta la viva del mismo plan, leída entera', async () => {
      flowResponde(
        json({
          total: 3,
          hasMore: 0,
          data: [
            { ...suscripcionDeFlow, subscriptionId: 'sus_cancelada', status: 4 },
            { ...suscripcionDeFlow, subscriptionId: 'sus_anual', planId: 'higestio-inicio-anual-399900' },
            { ...suscripcionDeFlow, invoices: undefined },
          ],
        }),
        json(suscripcionDeFlow),
      );

      const viva = await adaptador().suscripcionVivaDelCliente(solicitud);

      expect(llamadas.map((l) => `${l.metodo} ${l.url.pathname}`)).toEqual([
        'GET /api/customer/getSubscriptions',
        'GET /api/subscription/get',
      ]);
      expect(llamadas[0].parametros).toMatchObject({ customerId: 'cus_onoolldvec', start: '0', limit: '100' });
      expect(llamadas[1].parametros).toMatchObject({ subscriptionId: 'sus_azcyjj9ycd' });
      llamadas.forEach(expectFirmado);
      expect(viva?.id).toBe('sus_azcyjj9ycd');
      expect(viva?.cobros).toHaveLength(1);
    });

    it('la que se está cancelando no cuenta; sin ninguna viva, devuelve null', async () => {
      flowResponde(
        json({ total: 1, hasMore: 0, data: [{ subscriptionId: 'sus_vieja', status: 1 }] }),
        json({ ...suscripcionDeFlow, subscriptionId: 'sus_vieja', cancel_at_period_end: 1 }),
      );

      expect(await adaptador().suscripcionVivaDelCliente(solicitud)).toBeNull();

      flowResponde(json({ total: 0, hasMore: 0, data: [] }));
      expect(await adaptador().suscripcionVivaDelCliente(solicitud)).toBeNull();
    });

    it('recorre las páginas mientras Flow diga que hay más', async () => {
      flowResponde(
        json({ total: 101, hasMore: 1, data: [{ ...suscripcionDeFlow, subscriptionId: 'sus_otra', planId: 'otro-plan' }] }),
        json({ total: 101, hasMore: 0, data: [suscripcionDeFlow] }),
        json(suscripcionDeFlow),
      );

      expect((await adaptador().suscripcionVivaDelCliente(solicitud))?.id).toBe('sus_azcyjj9ycd');
      expect(llamadas[1].parametros).toMatchObject({ start: '100' });
    });

    it('si Flow no contesta, lanza: no se crea una a ciegas', async () => {
      flowResponde(json({ code: 500, message: 'caído' }, 500));

      await expect(adaptador().suscripcionVivaDelCliente(solicitud)).rejects.toBeInstanceOf(PasarelaNoRespondeException);
    });
  });

  it('un plan que ya existe no se vuelve a crear, y en el mismo proceso ni se vuelve a preguntar', async () => {
    const pasarela = adaptador();
    flowResponde(json({ planId: 'higestio-inicio-34000', status: 1 }), json(suscripcionDeFlow), json(suscripcionDeFlow));

    await pasarela.crearSuscripcion({ clienteExternoId: 'cus_1', plan: 'inicio', periodicidad: 'mensual', monto: 34000, inicio: null });
    await pasarela.crearSuscripcion({ clienteExternoId: 'cus_2', plan: 'inicio', periodicidad: 'mensual', monto: 34000, inicio: null });

    expect(llamadas.map((l) => `${l.metodo} ${l.url.pathname}`)).toEqual([
      'GET /api/plans/get',
      'POST /api/subscription/create',
      'POST /api/subscription/create',
    ]);
  });

  it('con fecha de inicio, la suscripción parte ese día de Chile y no cobra antes', async () => {
    flowResponde(json({ planId: 'higestio-inicio-39990', status: 1 }), json(suscripcionDeFlow), json(suscripcionDeFlow));
    const pasarela = adaptador();

    // Lo pagado hasta el 18-10 a las 00:00 de Chile: el primer cobro es ese día.
    await pasarela.crearSuscripcion({
      clienteExternoId: 'cus_1',
      plan: 'inicio',
      periodicidad: 'mensual', monto: 39990,
      inicio: new Date('2026-10-18T03:00:00.000Z'),
    });
    // Las 23:30 del 17 en Chile ya son el 18 en UTC: manda el día chileno.
    await pasarela.crearSuscripcion({
      clienteExternoId: 'cus_2',
      plan: 'inicio',
      periodicidad: 'mensual', monto: 39990,
      inicio: new Date('2026-10-18T02:30:00.000Z'),
    });

    expect(llamadas[1].parametros).toMatchObject({ customerId: 'cus_1', subscription_start: '2026-10-18' });
    expect(llamadas[2].parametros).toMatchObject({ customerId: 'cus_2', subscription_start: '2026-10-17' });
    llamadas.forEach(expectFirmado);
  });

  it('un precio nuevo es un plan nuevo: el monto va en el id', () => {
    expect(idDelPlanEnFlow('inicio', 'mensual', 39990)).toBe('higestio-inicio-39990');
    expect(idDelPlanEnFlow('inicio', 'mensual', 64990)).not.toBe(idDelPlanEnFlow('inicio', 'mensual', 39990));
  });

  it('el anual es otro plan en Flow, y el mensual conserva el id donde ya hay gente suscrita', () => {
    expect(idDelPlanEnFlow('inicio', 'mensual', 39990)).toBe('higestio-inicio-39990');
    expect(idDelPlanEnFlow('inicio', 'anual', 399900)).toBe('higestio-inicio-anual-399900');
  });

  it('el plan anual se crea con intervalo anual (4), el monto del año, y el primer cobro corrido al fin del mes gratis', async () => {
    flowResponde(
      json({ code: 1000, message: 'plan not found' }, 401),
      json({ planId: 'higestio-inicio-anual-399900', status: 1, urlCallback: 'https://api.higestio.com/api/suscripcion/pasarela/confirmacion' }),
      json(suscripcionDeFlow),
    );

    await adaptador().crearSuscripcion({
      clienteExternoId: 'cus_1',
      plan: 'inicio',
      periodicidad: 'anual',
      monto: 399900,
      // El fin del mes gratis: el 15-11 a mediodía de Chile.
      inicio: new Date('2026-11-15T15:00:00.000Z'),
    });

    expect(llamadas[1].parametros).toMatchObject({
      planId: 'higestio-inicio-anual-399900',
      name: 'HiGestio anual',
      currency: 'CLP',
      amount: '399900',
      interval: '4',
      interval_count: '1',
    });
    expect(llamadas[2].parametros).toMatchObject({
      planId: 'higestio-inicio-anual-399900',
      customerId: 'cus_1',
      subscription_start: '2026-11-15',
    });
    llamadas.forEach(expectFirmado);
  });

  it('traduce un cobro rechazado, la morosidad, la cancelación y el fin', async () => {
    flowResponde(
      json({
        ...suscripcionDeFlow,
        status: 4,
        cancel_at_period_end: 1,
        morose: 1,
        invoices: [{ id: 2001, status: 0, amount: 39990, period_start: '2026-10-15', period_end: '2026-11-14', attemp_count: 1 }],
      }),
    );

    const externa = await adaptador().consultarSuscripcion('sus_azcyjj9ycd');

    expect(llamadas[0].url.pathname).toBe('/api/subscription/get');
    expect(llamadas[0].parametros.subscriptionId).toBe('sus_azcyjj9ycd');
    expect(externa).toMatchObject({ terminada: true, cancelaAlFinDelPeriodo: true, morosa: true });
    expect(externa.cobros[0]).toMatchObject({ referencia: 'importe-2001', estado: 'impago', rechazado: true, ordenDePago: null });
  });

  it('un importe recién generado, sin intentos, no es un rechazo', async () => {
    flowResponde(
      json({
        ...suscripcionDeFlow,
        morose: 2,
        invoices: [{ id: 2002, status: 0, amount: 39990, period_start: '2026-10-15', period_end: '2026-11-14', attemp_count: 0 }],
      }),
    );

    const externa = await adaptador().consultarSuscripcion('sus_azcyjj9ycd');

    expect(externa.morosa).toBe(false);
    expect(externa.cobros[0].rechazado).toBe(false);
  });

  it('consulta el pago avisado con payment/getStatus y traduce sus estados', async () => {
    flowResponde(json({ flowOrder: 3567899, status: 2, amount: 39990 }), json({ flowOrder: 3567900, status: 3 }));

    const pasarela = adaptador();
    expect(await pasarela.consultarPago('tok-pago')).toEqual({ ordenDePago: '3567899', estado: 'pagado' });
    expect(await pasarela.consultarPago('tok-otro')).toEqual({ ordenDePago: '3567900', estado: 'rechazado' });
    expect(llamadas[0].url.pathname).toBe('/api/payment/getStatus');
    expect(llamadas[0].parametros.token).toBe('tok-pago');
    expectFirmado(llamadas[0]);
  });

  it('un token que Flow no reconoce es un pago no encontrado, no una caída', async () => {
    flowResponde(json({ code: 105, message: 'Invalid token' }, 400));

    await expect(adaptador().consultarPago('inventado')).rejects.toBeInstanceOf(PagoNoEncontradoException);
  });

  it('Flow caído es PASARELA_NO_RESPONDE, y el detalle no lleva la firma ni la apiKey', async () => {
    flowResponde(() => {
      throw new TypeError('fetch failed');
    });

    const error = await adaptador()
      .consultarSuscripcion('sus_1')
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(PasarelaNoRespondeException);
    const detalle = (error as PasarelaNoRespondeException).detalleTecnico;
    expect(detalle).toContain('subscription/get');
    expect(detalle).not.toContain(API_KEY);
    expect(detalle).not.toContain(SECRETA);
  });

  it('cancela al final del período con at_period_end=1', async () => {
    flowResponde(json({ ...suscripcionDeFlow, cancel_at_period_end: 1 }));

    const externa = await adaptador().cancelarAlFinDelPeriodo('sus_azcyjj9ycd');

    expect(llamadas[0].metodo).toBe('POST');
    expect(llamadas[0].url.pathname).toBe('/api/subscription/cancel');
    expect(llamadas[0].parametros).toMatchObject({ subscriptionId: 'sus_azcyjj9ycd', at_period_end: '1' });
    expect(externa.cancelaAlFinDelPeriodo).toBe(true);
  });

  /**
   * COMPROBAR LAS LLAVES SIN COBRARLE A NADIE: un solo `plans/get` de un plan
   * que no existe. El 401 con código 501 es la respuesta correcta y quiere
   * decir que la firma llegó bien; cualquier otro rechazo son las llaves.
   */
  describe('comprobar las llaves', () => {
    it('el 401 con código 501 de un plan que no existe dice que la firma quedó bien, y no crea nada', async () => {
      flowResponde(json({ code: 501, message: 'plan not found' }, 401));

      const salida = await adaptador('produccion').comprobarLlaves();

      expect(salida).toEqual({
        llavesFirman: true,
        ambiente: 'produccion',
        detalle: expect.any(String) as unknown,
      });
      expect(llamadas).toHaveLength(1);
      expect(llamadas[0].metodo).toBe('GET');
      expect(llamadas[0].url.pathname).toBe('/api/plans/get');
      expectFirmado(llamadas[0]);
    });

    it('otro rechazo dice que las llaves no firman, sin devolver el texto de Flow ni las llaves', async () => {
      flowResponde(json({ code: 1002, message: `apiKey ${API_KEY} no existe` }, 401));

      const salida = await adaptador().comprobarLlaves();

      expect(salida.llavesFirman).toBe(false);
      expect(salida.ambiente).toBe('sandbox');
      expect(salida.detalle).not.toContain(API_KEY);
      expect(salida.detalle).not.toContain(SECRETA);
      expect(salida.detalle).not.toContain('no existe');
    });

    it('Flow caído no dice que las llaves estén mal: dice que no se pudo comprobar', async () => {
      flowResponde(() => {
        throw new TypeError('fetch failed');
      });

      const salida = await adaptador().comprobarLlaves();

      expect(salida.llavesFirman).toBeNull();
    });
  });

  describe('cargo al instante', () => {
    const cargo = { clienteExternoId: 'cus_1', monto: 13_327, asunto: 'Adicionales de HiGestio', referencia: 'adp-123' };

    it('llama a customer/charge con el monto, la orden del comercio y CLP, y lee status 2 como pagado', async () => {
      flowResponde(json({ flowOrder: 777, status: 2 }));

      await expect(adaptador().cobrarAlInstante(cargo)).resolves.toEqual({ pagado: true, ordenDePago: '777' });

      expect(llamadas[0].url.pathname).toMatch(/customer\/charge$/);
      expect(llamadas[0].parametros).toMatchObject({
        customerId: 'cus_1',
        amount: '13327',
        subject: 'Adicionales de HiGestio',
        commerceOrder: 'adp-123',
        currency: 'CLP',
      });
      expect(llamadas[0].parametros.s).toBeDefined();
    });

    it('cualquier otro status no es pagado', async () => {
      flowResponde(json({ flowOrder: 777, status: 3 }));
      await expect(adaptador().cobrarAlInstante(cargo)).resolves.toEqual({ pagado: false, ordenDePago: '777' });
    });

    it('un 401 es que Flow dijo que no', async () => {
      flowResponde(json({ code: 402, message: 'card rejected' }, 401));
      await expect(adaptador().cobrarAlInstante(cargo)).resolves.toEqual({ pagado: false, ordenDePago: null });
    });

    it('la misma referencia ya pagada cuenta como pagada: reintentar no cobra dos veces', async () => {
      flowResponde(json({ code: 1605, message: 'This commerceOrder adp-123 has been previously paid' }, 400));
      await expect(adaptador().cobrarAlInstante(cargo)).resolves.toEqual({ pagado: true, ordenDePago: null });
    });

    it('un 400 o una caída no dicen nada de la tarjeta: lanza', async () => {
      flowResponde(json({ code: 1, message: 'error' }, 400));
      await expect(adaptador().cobrarAlInstante(cargo)).rejects.toBeInstanceOf(PasarelaNoRespondeException);
    });
  });

  describe('adicionales como ítems de la suscripción', () => {
    const sucursal = (cantidad: number) => ({ tipo: 'sucursal' as const, precio: 19_990, cantidad });
    const usuario = (cantidad: number) => ({ tipo: 'usuario' as const, precio: 2_000, cantidad });
    const pack = (cantidad: number) => ({ tipo: 'pack' as const, precio: 5_000, cantidad });
    const conItems = (items: unknown[]) => json({ subscriptionId: 'sus_1', status: 1, items });
    const servicio = (l: Llamada) => l.url.pathname.split('/').slice(-2).join('/');

    it('el nombre del ítem lleva el monto', () => {
      expect(nombreDelItemEnFlow('sucursal', 19_990)).toBe('Sucursal adicional 19990');
      expect(nombreDelItemEnFlow('pack', 5_000)).toBe('Pack de usuarios 5000');
    });

    it('si el ítem no existe lo crea, y si no estaba en la suscripción lo agrega', async () => {
      flowResponde(
        conItems([]),
        json({ total: 0, hasMore: 0, data: [] }),
        json({ id: 166, name: 'Sucursal adicional 19990', amount: 19_990 }),
        json({}),
      );
      await adaptador().fijarAdicionales('sus_1', [sucursal(2), usuario(0), pack(0)]);

      expect(llamadas.map(servicio)).toEqual([
        'subscription/get',
        'subscription_item/list',
        'subscription_item/create',
        'subscription/addItem',
      ]);
      expect(llamadas[2].parametros).toMatchObject({ name: 'Sucursal adicional 19990', currency: 'CLP', amount: '19990' });
      expect(llamadas[3].parametros).toMatchObject({ subscriptionId: 'sus_1', itemId: '166', quantity: '2' });
    });

    it('si ya existe lo reusa; si estaba con otra cantidad la cambia; con cantidad cero lo saca', async () => {
      flowResponde(
        conItems([
          { item_id: 166, quantity: 1, totalAmount: 19_990 },
          { item_id: 200, quantity: 3, totalAmount: 6_000 },
        ]),
        json({ total: 1, hasMore: 0, data: [{ id: 166, name: 'Sucursal adicional 19990', amount: 19_990, status: 1 }] }),
        json({}),
        json({}),
      );
      await adaptador().fijarAdicionales('sus_1', [sucursal(4), usuario(0), pack(0)]);

      expect(llamadas.map(servicio)).toEqual([
        'subscription/get',
        'subscription_item/list',
        'subscription/deleteItem',
        'subscription/updateItem',
      ]);
      expect(llamadas[2].parametros).toMatchObject({ subscriptionId: 'sus_1', itemId: '200' });
      expect(llamadas[3].parametros).toMatchObject({ subscriptionId: 'sus_1', itemId: '166', quantity: '4' });
    });

    it('repetir con la misma cantidad no llama de más, y el ítem ya ubicado no se vuelve a buscar', async () => {
      const a = adaptador();
      flowResponde(
        conItems([{ item_id: 166, quantity: 2, totalAmount: 39_980 }]),
        json({ total: 1, hasMore: 0, data: [{ id: 166, name: 'Sucursal adicional 19990', amount: 19_990, status: 1 }] }),
        conItems([{ item_id: 166, quantity: 2, totalAmount: 39_980 }]),
      );
      await a.fijarAdicionales('sus_1', [sucursal(2)]);
      await a.fijarAdicionales('sus_1', [sucursal(2)]);

      expect(llamadas.map(servicio)).toEqual(['subscription/get', 'subscription_item/list', 'subscription/get']);
    });

    it('de un ítem que solo se parece por el nombre, no se fía', async () => {
      flowResponde(
        conItems([]),
        json({ total: 1, hasMore: 0, data: [{ id: 9, name: 'Sucursal adicional 199900', amount: 199_900, status: 1 }] }),
        json({ id: 166 }),
        json({}),
      );
      await adaptador().fijarAdicionales('sus_1', [sucursal(1)]);
      expect(llamadas[3].parametros).toMatchObject({ itemId: '166' });
    });
  });
});
