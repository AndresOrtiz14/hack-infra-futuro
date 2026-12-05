/**
 * O3 · COBRAR CON TARJETA TODOS LOS MESES, de punta a punta y en modo simulado.
 *
 * El recorrido que hace el comerciante, por HTTP y contra Postgres real:
 * pagar con tarjeta, apretar un botón en la página de la pasarela, volver, y
 * que el aviso del pago corra el `pagadoHasta` una sola vez. La pasarela es la
 * simulada (`PASARELA_MODO` sin poner fuera de producción), así que nada sale a
 * la red; lo que se ejercita es el mismo camino que con Flow.
 *
 * Cada caso da de alta su propio negocio por la API, con correo y clave, que
 * es como llega un negocio de verdad: el correo es a donde la pasarela manda
 * los comprobantes.
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { cerrarApp, crearAppDePruebas, limpiarTablas, tokenDeAdminDe, tokenDeUsuarioCon } from './utils/app-de-pruebas';
import { PasarelaSimuladaAdapter } from '@modules/suscripciones/infrastructure/simulada/pasarela-simulada.adapter';
import { PasarelaDeCobroPort } from '@modules/suscripciones/application/ports/pasarela-de-cobro.port';
import { PasarelaApagadaAdapter } from '@modules/suscripciones/infrastructure/apagada/pasarela-apagada.adapter';
import { VigenciaDelPlanCache } from '@modules/tenancy/infrastructure/nest/vigencia-del-plan.cache';
import { NegociosDeLaPlataformaPort } from '@modules/tenancy/application/ports/negocios-de-la-plataforma.port';
import { CobrarAdicionalesDeAnualesUseCase } from '@modules/suscripciones/application/cobrar-adicionales-de-anuales.use-case';

const MS_POR_DIA = 24 * 60 * 60 * 1000;

type Servidor = Parameters<typeof request>[0];

/** Lo que responde `GET /tenants/mi-plan`, con lo que estos tests miran. */
interface MiPlan {
  plan: string;
  estado: string;
  pruebaHasta: string | null;
  pagadoHasta: string | null;
  graciaHasta: string | null;
  puedeOperar: boolean;
  aviso: string | null;
  pasarela: string;
  preciosAnuales: Record<string, number>;
  mesGratisDelAnualHasta: string | null;
  suscripcion: null | {
    estado: string;
    periodicidad: string;
    tarjeta: { marca: string; ultimos4: string } | null;
    proximoCobro: string | null;
    mesGratisHasta: string | null;
  };
}

interface ErrorDeLaApi {
  code: string;
  message: string;
}

const cuerpo = <T>(respuesta: request.Response): T => respuesta.body as T;

/** El mismo día del mes siguiente, como corre un período mensual. */
function unMesDespuesDe(fecha: Date): Date {
  const resultado = new Date(fecha.getTime());
  resultado.setUTCMonth(resultado.getUTCMonth() + 1);
  return resultado;
}

interface NegocioDePrueba {
  id: string;
  subdominio: string;
  token: string;
}

function sinSesion(app: INestApplication) {
  return request(app.getHttpServer() as Servidor);
}

async function darDeAlta(app: INestApplication, subdominio: string): Promise<NegocioDePrueba> {
  const alta = await sinSesion(app)
    .post('/tenants')
    .send({
      nombre: 'Los Aromos',
      subdominio,
      rubro: 'almacen',
      email: `dueno@${subdominio}.cl`,
      admin: { password: 'unaClaveLarga1' },
    });
  expect(alta.status).toBe(201);
  const { id } = cuerpo<{ id: string }>(alta);
  return { id, subdominio, token: await tokenDeAdminDe(app, id) };
}

function comoAdmin(app: INestApplication, negocio: NegocioDePrueba) {
  const conSesion = (req: request.Test) =>
    req.set('X-Tenant', negocio.id).set('Authorization', `Bearer ${negocio.token}`);
  return {
    get: (url: string) => conSesion(sinSesion(app).get(url)),
    post: (url: string) => conSesion(sinSesion(app).post(url)),
    put: (url: string) => conSesion(sinSesion(app).put(url)),
  };
}

async function miPlanDe(app: INestApplication, negocio: NegocioDePrueba): Promise<MiPlan> {
  const respuesta = await comoAdmin(app, negocio).get('/tenants/mi-plan');
  expect(respuesta.status).toBe(200);
  return cuerpo<MiPlan>(respuesta);
}

describe('O3 · cobrar con tarjeta todos los meses (modo simulado) — E2E', () => {
  let app: INestApplication;
  let ds: DataSource;
  let simulada: PasarelaSimuladaAdapter;

  jest.setTimeout(120_000);

  beforeAll(async () => {
    app = (await crearAppDePruebas()).app;
    ds = app.get(DataSource);
    simulada = app.get(PasarelaSimuladaAdapter, { strict: false });
  });

  beforeEach(async () => {
    await limpiarTablas(app);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  /** Pagar con tarjeta hasta la página de la pasarela: devuelve el token de la página. */
  async function pedirPagar(negocio: NegocioDePrueba, plan = 'inicio', periodicidad?: 'mensual' | 'anual'): Promise<string> {
    const respuesta = await comoAdmin(app, negocio).post('/suscripcion/tarjeta').send({ plan, periodicidad });
    expect(respuesta.status).toBe(200);
    const url = new URL(cuerpo<{ url: string }>(respuesta).url);
    expect(`${url.origin}${url.pathname}`).toBe(`https://${negocio.subdominio}.higestio.com/pago-simulado`);
    return url.searchParams.get('token') ?? '';
  }

  /** Un botón de la página simulada. Devuelve a dónde manda el front al navegador. */
  async function apretar(boton: 'aprobar' | 'rechazar', token: string): Promise<string> {
    const respuesta = await sinSesion(app).post(`/suscripcion/simulada/${boton}`).send({ token });
    expect(respuesta.status).toBe(200);
    return cuerpo<{ url: string }>(respuesta).url;
  }

  function pagos(negocioId: string): Promise<Array<{ monto: number; periodo_hasta: Date }>> {
    return ds.query<Array<{ monto: number; periodo_hasta: Date }>>(
      `SELECT monto, periodo_hasta FROM tenancy_pagos_del_plan WHERE tenant_id = $1 ORDER BY periodo_hasta`,
      [negocioId],
    );
  }

  async function suscripcionExternaDe(negocioId: string): Promise<string> {
    const [fila] = await ds.query<Array<{ suscripcion_externa_id: string }>>(
      `SELECT suscripcion_externa_id FROM suscripciones_suscripciones WHERE tenant_id = $1`,
      [negocioId],
    );
    return fila.suscripcion_externa_id;
  }

  /**
   * Deja el negocio como lo necesita el caso. El guard del plan recuerda el
   * estado unos segundos: se le avisa, igual que hacen los repositorios que lo
   * cambian, para que lo que se prueba sea el estado nuevo y no uno recordado.
   */
  async function dejarNegocio(negocioId: string, cambios: { estado?: string; plan?: string }): Promise<void> {
    await ds.query(
      `UPDATE tenancy_tenants SET estado = COALESCE($2, estado), plan = COALESCE($3, plan) WHERE id = $1`,
      [negocioId, cambios.estado ?? null, cambios.plan ?? null],
    );
    app.get(VigenciaDelPlanCache, { strict: false }).olvidar(negocioId);
  }

  /**
   * SIN DÍAS DE PRUEBA POR DELANTE, para los casos que prueban el cobro. Desde
   * el 28-11-2026 el que paga mensual en plena prueba empieza a pagar cuando
   * termina (RN-09b); con la prueba recién vencida, se cobra al suscribir.
   */
  async function sinDiasDePrueba(negocioId: string): Promise<void> {
    await ds.query(`UPDATE tenancy_tenants SET trial_hasta = now() - interval '1 day' WHERE id = $1`, [negocioId]);
    app.get(VigenciaDelPlanCache, { strict: false }).olvidar(negocioId);
  }

  /** El aviso de un pago, como lo manda la pasarela: formulario, sin sesión. */
  function avisar(token: string): request.Test {
    return sinSesion(app).post('/suscripcion/pasarela/confirmacion').type('form').send({ token });
  }

  it('O3-CA1 · pagar el plan, aprobar y volver: activo, plan inicio, pagado a un mes y suscripción activa', async () => {
    const negocio = await darDeAlta(app, 'aromosca1');
    await sinDiasDePrueba(negocio.id);
    const antes = new Date();
    const token = await pedirPagar(negocio, 'inicio');

    expect(await apretar('aprobar', token)).toBe(
      'https://aromosca1.higestio.com/configuracion?pestana=plan&suscripcion=ok',
    );

    const miPlan = await miPlanDe(app, negocio);
    expect(miPlan).toMatchObject({
      plan: 'inicio',
      estado: 'activo',
      puedeOperar: true,
      aviso: null,
      pasarela: 'simulada',
      suscripcion: { estado: 'activa', tarjeta: { marca: 'Visa', ultimos4: '4242' } },
    });
    expect(typeof miPlan.suscripcion?.proximoCobro).toBe('string');
    const pagadoHasta = new Date(miPlan.pagadoHasta ?? 0).getTime();
    expect(pagadoHasta).toBeGreaterThanOrEqual(unMesDespuesDe(antes).getTime() - 1000);
    expect(pagadoHasta).toBeLessThanOrEqual(unMesDespuesDe(new Date()).getTime());
    expect(await pagos(negocio.id)).toHaveLength(1);
  });

  it('RN-09b · pagar mensual en plena prueba no la borra: sigue en prueba, sin cobro, y el primer cobro es el fin de la prueba', async () => {
    const negocio = await darDeAlta(app, 'aromosprueba');
    const antes = await miPlanDe(app, negocio);
    expect(antes.estado).toBe('trial');

    await apretar('aprobar', await pedirPagar(negocio, 'inicio'));

    const miPlan = await miPlanDe(app, negocio);
    expect(miPlan).toMatchObject({ estado: 'trial', pruebaHasta: antes.pruebaHasta, puedeOperar: true });
    expect(miPlan.suscripcion?.estado).toBe('activa');
    expect(await pagos(negocio.id)).toHaveLength(0);
    const [fila] = await ds.query<Array<{ proximo_cobro: Date | null }>>(
      `SELECT proximo_cobro FROM suscripciones_suscripciones WHERE tenant_id = $1`,
      [negocio.id],
    );
    // La pasarela recibe el día (en hora de Chile): el primer cobro cae el día que termina la prueba.
    expect(Math.abs((fila.proximo_cobro?.getTime() ?? 0) - new Date(antes.pruebaHasta ?? 0).getTime())).toBeLessThan(MS_POR_DIA);
  });

  it('el cobro queda a la vista del negocio: fecha, monto, plan y con qué se pagó', async () => {
    const negocio = await darDeAlta(app, 'aromoscobros');
    await sinDiasDePrueba(negocio.id);
    await apretar('aprobar', await pedirPagar(negocio, 'inicio'));

    const respuesta = await comoAdmin(app, negocio).get('/tenants/mis-pagos');

    expect(respuesta.status).toBe(200);
    const { pagos: cobros } = cuerpo<{ pagos: Array<{ fecha: string; monto: number; plan: string; medio: string }> }>(
      respuesta,
    );
    expect(cobros).toHaveLength(1);
    expect(cobros[0]).toMatchObject({ monto: 39_990, plan: 'inicio', medio: 'simulada' });
    expect(Number.isFinite(new Date(cobros[0].fecha).getTime())).toBe(true);

    // Los cobros del dueño no son cosa del cajero.
    const cajero = await tokenDeUsuarioCon(app, negocio.id, { esAdmin: false, modulos: ['ventas'] });
    const delCajero = await sinSesion(app)
      .get('/tenants/mis-pagos')
      .set('X-Tenant', negocio.id)
      .set('Authorization', `Bearer ${cajero}`);
    expect(delCajero.status).toBe(403);
  });

  it('la vuelta de la pasarela es un formulario que se contesta con 303 a la pestaña Plan', async () => {
    const negocio = await darDeAlta(app, 'aromosvuelta');
    await sinDiasDePrueba(negocio.id);
    const token = await pedirPagar(negocio);
    const { suscripcionId } = simulada.resolverInscripcion(token, 'aprobar') ?? { suscripcionId: '' };

    const vuelta = await sinSesion(app)
      .post(`/suscripcion/pasarela/retorno/${suscripcionId}`)
      .type('form')
      .send({ token });

    expect(vuelta.status).toBe(303);
    expect(vuelta.headers.location).toBe('https://aromosvuelta.higestio.com/configuracion?pestana=plan&suscripcion=ok');
    expect(await pagos(negocio.id)).toHaveLength(1);
  });

  describe('la vuelta llega al origen desde donde entró el dueño, y a ningún otro', () => {
    it('entró por higestio.com: la página de pago y la vuelta van a higestio.com, donde está su sesión', async () => {
      const negocio = await darDeAlta(app, 'aromoslanding');

      const pedido = await comoAdmin(app, negocio)
        .post('/suscripcion/tarjeta')
        .set('Origin', 'https://higestio.com')
        .send({ plan: 'inicio' });
      const pagina = new URL(cuerpo<{ url: string }>(pedido).url);
      const token = pagina.searchParams.get('token') ?? '';
      const { suscripcionId } = simulada.resolverInscripcion(token, 'aprobar') ?? { suscripcionId: '' };
      const vuelta = await sinSesion(app)
        .post(`/suscripcion/pasarela/retorno/${suscripcionId}`)
        .type('form')
        .send({ token });

      expect(`${pagina.origin}${pagina.pathname}`).toBe('https://higestio.com/pago-simulado');
      expect(vuelta.status).toBe(303);
      expect(vuelta.headers.location).toBe('https://higestio.com/configuracion?pestana=plan&suscripcion=ok');
    });

    it('sin Origin, sirve el origen del Referer', async () => {
      const negocio = await darDeAlta(app, 'aromosreferer');

      const pedido = await comoAdmin(app, negocio)
        .post('/suscripcion/tarjeta')
        .set('Referer', 'https://higestio.com/configuracion?pestana=plan')
        .send({ plan: 'inicio' });
      const token = new URL(cuerpo<{ url: string }>(pedido).url).searchParams.get('token') ?? '';

      expect(await apretar('aprobar', token)).toBe('https://higestio.com/configuracion?pestana=plan&suscripcion=ok');
    });

    it('un origen fuera de la lista no se usa nunca: se vuelve al subdominio del negocio', async () => {
      const negocio = await darDeAlta(app, 'aromosatacado');

      const pedido = await comoAdmin(app, negocio)
        .post('/suscripcion/tarjeta')
        .set('Origin', 'https://higestio.com.atacante.cl')
        .send({ plan: 'inicio' });
      const pagina = new URL(cuerpo<{ url: string }>(pedido).url);
      const destino = await apretar('aprobar', pagina.searchParams.get('token') ?? '');

      expect(pagina.origin).toBe('https://aromosatacado.higestio.com');
      expect(destino).toBe('https://aromosatacado.higestio.com/configuracion?pestana=plan&suscripcion=ok');
      const [fila] = await ds.query<Array<{ origen_de_vuelta: string | null }>>(
        `SELECT origen_de_vuelta FROM suscripciones_suscripciones WHERE tenant_id = $1`,
        [negocio.id],
      );
      expect(fila.origen_de_vuelta).toBeNull();
    });
  });

  describe('pagar por año (11-10-2026)', () => {
    it('la primera vez parte con un mes gratis: sigue en prueba hasta el primer cobro, y ese día paga el año entero', async () => {
      const negocio = await darDeAlta(app, 'aromosanual');
      const antes = await miPlanDe(app, negocio);
      expect(antes.preciosAnuales).toEqual({ inicio: 399900 });
      // Recién dado de alta: 30 días de prueba, y el mes gratis empieza cuando terminan.
      const primerCobroOfrecido = new Date(antes.pruebaHasta ?? 0).getTime() + 30 * MS_POR_DIA;
      expect(new Date(antes.mesGratisDelAnualHasta ?? 0).getTime()).toBe(primerCobroOfrecido);

      await apretar('aprobar', await pedirPagar(negocio, 'inicio', 'anual'));

      const enElMesGratis = await miPlanDe(app, negocio);
      expect(enElMesGratis).toMatchObject({
        estado: 'trial',
        puedeOperar: true,
        // Ni "tu prueba vence": el fin de la prueba es el primer cobro, y lo hace la pasarela.
        aviso: null,
        mesGratisDelAnualHasta: null,
        suscripcion: { estado: 'activa', periodicidad: 'anual', tarjeta: { marca: 'Visa', ultimos4: '4242' } },
      });
      expect(new Date(enElMesGratis.pruebaHasta ?? 0).getTime()).toBe(primerCobroOfrecido);
      expect(new Date(enElMesGratis.suscripcion?.proximoCobro ?? 0).getTime()).toBe(primerCobroOfrecido);
      expect(new Date(enElMesGratis.suscripcion?.mesGratisHasta ?? 0).getTime()).toBe(primerCobroOfrecido);
      expect(await pagos(negocio.id)).toHaveLength(0);

      const cobro = simulada.cobrarElMesSiguiente(
        await suscripcionExternaDe(negocio.id),
        'aprobado',
        new Date(primerCobroOfrecido),
      );
      expect((await avisar(cobro)).status).toBe(200);

      const pagado = await miPlanDe(app, negocio);
      expect(pagado).toMatchObject({ estado: 'activo', plan: 'inicio', suscripcion: { estado: 'activa', periodicidad: 'anual' } });
      const unAnioDespues = new Date(primerCobroOfrecido);
      unAnioDespues.setUTCFullYear(unAnioDespues.getUTCFullYear() + 1);
      expect(new Date(pagado.pagadoHasta ?? 0).getTime()).toBe(unAnioDespues.getTime());
      const filas = await pagos(negocio.id);
      expect(filas).toHaveLength(1);
      expect(Number(filas[0].monto)).toBe(399_900);
    });

    it('sin decir cada cuánto es mensual, como pedía el front de antes', async () => {
      const negocio = await darDeAlta(app, 'aromossindecir');
      await sinDiasDePrueba(negocio.id);
      await apretar('aprobar', await pedirPagar(negocio, 'inicio'));

      expect((await miPlanDe(app, negocio)).suscripcion?.periodicidad).toBe('mensual');
      const filas = await pagos(negocio.id);
      expect(filas.map((fila) => Number(fila.monto))).toEqual([39_990]);
    });

    it('cada cuánto que no existe es 400 y no deja nada anotado', async () => {
      const negocio = await darDeAlta(app, 'aromossemestral');

      const respuesta = await comoAdmin(app, negocio).post('/suscripcion/tarjeta').send({ plan: 'inicio', periodicidad: 'semestral' });

      expect(respuesta.status).toBe(400);
      expect((await miPlanDe(app, negocio)).suscripcion).toBeNull();
    });
  });

  describe('los adicionales, comprados por el dueño (08-11-2026)', () => {
    const UNA_SUCURSAL = { sucursales: 1, usuarios: 0, packs: 0 };

    interface Consumo {
      locales: { tope: number | null };
      adicionales: typeof UNA_SUCURSAL;
      adicionalesProximos: typeof UNA_SUCURSAL | null;
      adicionalesBajanEl: string | null;
    }

    const consumo = async (negocio: NegocioDePrueba): Promise<Consumo> =>
      cuerpo<Consumo>(await comoAdmin(app, negocio).get('/tenants/consumo'));

    afterEach(() => simulada.rechazarCargosAlInstante(false));

    it('en prueba se suma sin cobrar y el tope sube; al pagar mensual queda en la suscripción', async () => {
      const negocio = await darDeAlta(app, 'adicprueba');
      const cargosAntes = simulada.cargosCobrados().length;
      const compra = await comoAdmin(app, negocio).put('/suscripcion/adicionales').send(UNA_SUCURSAL);

      expect(compra.status).toBe(200);
      expect(compra.body).toEqual({
        adicionales: UNA_SUCURSAL,
        adicionalesProximos: null,
        adicionalesBajanEl: null,
        montoMensualDeAdicionales: 19_990,
        cobradoAhora: 0,
      });
      expect((await consumo(negocio)).locales.tope).toBe(2);
      expect(simulada.cargosCobrados()).toHaveLength(cargosAntes);

      await sinDiasDePrueba(negocio.id);
      await apretar('aprobar', await pedirPagar(negocio));
      expect(simulada.adicionalesDe(await suscripcionExternaDe(negocio.id))).toEqual([
        { tipo: 'sucursal', precio: 19_990, cantidad: 1 },
      ]);

      // El primer mes se paga al activar, aparte y una sola vez.
      expect(simulada.cargosCobrados()).toHaveLength(cargosAntes + 1);
      const lista = cuerpo<{ pagos: Array<{ concepto: string; monto: number }> }>(
        await comoAdmin(app, negocio).get('/tenants/mis-pagos'),
      ).pagos;
      expect(lista.map((p) => [p.concepto, p.monto]).sort()).toEqual([
        ['Adicionales', 19_990],
        ['Plan', 39_990],
      ]);
    });

    it('un cargo de adicionales sale en Mis pagos sin mover lo pagado, el plan ni el estado', async () => {
      const negocio = await darDeAlta(app, 'adicnomueve');
      await sinDiasDePrueba(negocio.id);
      await apretar('aprobar', await pedirPagar(negocio));
      const antes = await ds.query<Array<Record<string, unknown>>>(
        `SELECT pagado_hasta, plan, estado, ultimo_umbral_avisado FROM tenancy_tenants WHERE id = $1`,
        [negocio.id],
      );

      expect((await comoAdmin(app, negocio).put('/suscripcion/adicionales').send(UNA_SUCURSAL)).status).toBe(200);

      expect(
        await ds.query(`SELECT pagado_hasta, plan, estado, ultimo_umbral_avisado FROM tenancy_tenants WHERE id = $1`, [negocio.id]),
      ).toEqual(antes);
      const lista = cuerpo<{ pagos: Array<{ concepto: string; monto: number }> }>(
        await comoAdmin(app, negocio).get('/tenants/mis-pagos'),
      ).pagos;
      expect(lista.map((p) => p.concepto).sort()).toEqual(['Adicionales', 'Plan']);

      // La consola sigue mostrando como último cobro el del plan.
      const negocios = await app.get(NegociosDeLaPlataformaPort, { strict: false }).listarCruzandoNegocios();
      expect(negocios.find((n) => n.id === negocio.id)?.ultimoCobro?.monto).toBe(39_990);
    });

    it('con el plan mensual: sumar cobra altiro, y sacar queda programado hasta el fin del período', async () => {
      const negocio = await darDeAlta(app, 'adicmensual');
      await sinDiasDePrueba(negocio.id);
      await apretar('aprobar', await pedirPagar(negocio));
      const externa = await suscripcionExternaDe(negocio.id);
      const cargosAntes = simulada.cargosCobrados().length;

      const compra = await comoAdmin(app, negocio).put('/suscripcion/adicionales').send(UNA_SUCURSAL);
      expect(compra.status).toBe(200);
      expect(cuerpo<{ cobradoAhora: number }>(compra).cobradoAhora).toBe(19_990);
      expect(simulada.cargosCobrados()).toHaveLength(cargosAntes + 1);

      const baja = await comoAdmin(app, negocio).put('/suscripcion/adicionales').send({ sucursales: 0, usuarios: 0, packs: 0 });
      expect(baja.status).toBe(200);
      const despues = await consumo(negocio);
      expect(despues.adicionales).toEqual(UNA_SUCURSAL);
      expect(despues.locales.tope).toBe(2);
      expect(despues.adicionalesProximos).toEqual({ sucursales: 0, usuarios: 0, packs: 0 });
      expect(despues.adicionalesBajanEl).not.toBeNull();
      expect(simulada.adicionalesDe(externa)).toEqual([]);
      expect(simulada.cargosCobrados()).toHaveLength(cargosAntes + 1);
    });

    it('la tarjeta que rechaza responde 409 y no cambia nada', async () => {
      const negocio = await darDeAlta(app, 'adicrechazo');
      await sinDiasDePrueba(negocio.id);
      await apretar('aprobar', await pedirPagar(negocio));
      simulada.rechazarCargosAlInstante(true);

      const compra = await comoAdmin(app, negocio).put('/suscripcion/adicionales').send(UNA_SUCURSAL);

      expect(compra.status).toBe(409);
      expect(cuerpo<ErrorDeLaApi>(compra).code).toBe('COBRO_DE_ADICIONALES_RECHAZADO');
      expect((await consumo(negocio)).adicionales).toEqual({ sucursales: 0, usuarios: 0, packs: 0 });
    });

    it('una cantidad que no sirve es 400 y no cobra', async () => {
      const negocio = await darDeAlta(app, 'adicmala');
      const compra = await comoAdmin(app, negocio).put('/suscripcion/adicionales').send({ sucursales: -1, usuarios: 0, packs: 0 });
      expect(compra.status).toBe(400);
    });

    it('solo un administrador compra', async () => {
      const negocio = await darDeAlta(app, 'adicnoadmin');
      const token = await tokenDeUsuarioCon(app, negocio.id, { esAdmin: false });
      const compra = await sinSesion(app)
        .put('/suscripcion/adicionales')
        .set('X-Tenant', negocio.id)
        .set('Authorization', `Bearer ${token}`)
        .send(UNA_SUCURSAL);
      expect(compra.status).toBe(403);
    });

    it('con el plan anual el cron cobra el mes una sola vez, contra la tabla de verdad', async () => {
      const negocio = await darDeAlta(app, 'adicanual');
      await apretar('aprobar', await pedirPagar(negocio, 'inicio', 'anual'));
      await comoAdmin(app, negocio).put('/suscripcion/adicionales').send(UNA_SUCURSAL);
      const primerCobro = new Date(Date.now() + 90 * MS_POR_DIA);
      simulada.cobrarElMesSiguiente(await suscripcionExternaDe(negocio.id), 'aprobado', primerCobro);
      const cron = app.get(CobrarAdicionalesDeAnualesUseCase, { strict: false });
      const cargosAntes = simulada.cargosCobrados().length;

      expect((await cron.execute({ ahora: primerCobro })).cobrados).toBe(1);
      expect((await cron.execute({ ahora: primerCobro })).cobrados).toBe(0);

      expect(simulada.cargosCobrados()).toHaveLength(cargosAntes + 1);
      const filas = await ds.query<Array<{ estado: string; monto: number; intentos: number }>>(
        `SELECT estado, monto, intentos FROM suscripciones_cobros_de_adicionales WHERE tenant_id = $1`,
        [negocio.id],
      );
      expect(filas).toEqual([{ estado: 'pagada', monto: 19_990, intentos: 1 }]);
      const lista = cuerpo<{ pagos: Array<{ concepto: string }> }>(await comoAdmin(app, negocio).get('/tenants/mis-pagos')).pagos;
      expect(lista.filter((p) => p.concepto === 'Adicionales')).toHaveLength(1);
    });
  });

  it('O3-CA2 · el mismo pago notificado dos veces deja un solo registro y un solo mes', async () => {
    const negocio = await darDeAlta(app, 'aromosca2');
    await sinDiasDePrueba(negocio.id);
    await apretar('aprobar', await pedirPagar(negocio));
    const [primerPago] = await pagos(negocio.id);

    const aviso = simulada.cobrarElMesSiguiente(await suscripcionExternaDe(negocio.id), 'aprobado', new Date());
    const primera = await avisar(aviso);
    const segunda = await avisar(aviso);

    expect(primera.status).toBe(200);
    expect(segunda.status).toBe(200);
    expect(await pagos(negocio.id)).toHaveLength(2);
    const [fila] = await ds.query<Array<{ pagado_hasta: Date }>>(
      `SELECT pagado_hasta FROM tenancy_tenants WHERE id = $1`,
      [negocio.id],
    );
    expect(fila.pagado_hasta.toISOString()).toBe(unMesDespuesDe(primerPago.periodo_hasta).toISOString());
  });

  it('O3-CA3 · pago rechazado: suscripción con problemas, aviso cobro_fallido, y el negocio sigue vendiendo', async () => {
    const negocio = await darDeAlta(app, 'aromosca3');
    await sinDiasDePrueba(negocio.id);

    expect(await apretar('rechazar', await pedirPagar(negocio))).toBe(
      'https://aromosca3.higestio.com/configuracion?pestana=plan&suscripcion=error',
    );

    expect(await miPlanDe(app, negocio)).toMatchObject({
      estado: 'trial',
      puedeOperar: true,
      aviso: 'cobro_fallido',
      suscripcion: { estado: 'con_problemas' },
    });
    expect(await pagos(negocio.id)).toHaveLength(0);
  });

  it('O3-CA3 · al que ya pagaba y le rebota la renovación: con problemas, y vende hasta pagadoHasta más los 30 días de lo pagado', async () => {
    const negocio = await darDeAlta(app, 'aromosrenueva');
    await sinDiasDePrueba(negocio.id);
    await apretar('aprobar', await pedirPagar(negocio));

    const aviso = simulada.cobrarElMesSiguiente(await suscripcionExternaDe(negocio.id), 'rechazado', new Date());
    expect((await avisar(aviso)).status).toBe(200);

    const miPlan = await miPlanDe(app, negocio);
    expect(miPlan).toMatchObject({
      estado: 'activo',
      puedeOperar: true,
      aviso: 'cobro_fallido',
      suscripcion: { estado: 'con_problemas' },
    });
    const gracia = new Date(miPlan.graciaHasta ?? 0).getTime() - new Date(miPlan.pagadoHasta ?? 0).getTime();
    // Lo pagado tiene 30 días de gracia (02-11-2026), que ya cubren los
    // reintentos de la pasarela: no se le suman los 7 de la prueba.
    expect(gracia).toBe(30 * MS_POR_DIA);
  });

  it('O3-RN4 · un pago tardío reactiva solo al negocio que ya estaba en modo consulta', async () => {
    const negocio = await darDeAlta(app, 'aromostarde');
    await apretar('rechazar', await pedirPagar(negocio));
    await dejarNegocio(negocio.id, { estado: 'solo_lectura' });

    const reintento = simulada.cobrarElMesSiguiente(await suscripcionExternaDe(negocio.id), 'aprobado', new Date());
    expect((await avisar(reintento)).status).toBe(200);

    expect(await miPlanDe(app, negocio)).toMatchObject({
      estado: 'activo',
      plan: 'inicio',
      suscripcion: { estado: 'activa' },
    });
  });

  it('cancelar: la suscripción queda cancelada y lo pagado sigue valiendo', async () => {
    const negocio = await darDeAlta(app, 'aromoscancela');
    await sinDiasDePrueba(negocio.id);
    await apretar('aprobar', await pedirPagar(negocio));

    const cancelada = await comoAdmin(app, negocio).post('/suscripcion/cancelar');

    expect(cancelada.status).toBe(200);
    expect(cuerpo<unknown>(cancelada)).toEqual({
      estado: 'cancelada',
      periodicidad: 'mensual',
      tarjeta: { marca: 'Visa', ultimos4: '4242' },
      proximoCobro: null,
      mesGratisHasta: null,
    });
    const miPlan = await miPlanDe(app, negocio);
    expect(miPlan).toMatchObject({ estado: 'activo', suscripcion: { estado: 'cancelada' } });
    expect(miPlan.pagadoHasta).not.toBeNull();
  });

  it('cambiar la tarjeta devuelve la página de la pasarela sobre la misma suscripción', async () => {
    const negocio = await darDeAlta(app, 'aromostarjeta');
    await apretar('rechazar', await pedirPagar(negocio));
    const externaAntes = await suscripcionExternaDe(negocio.id);

    const cambio = await comoAdmin(app, negocio).post('/suscripcion/cambiar-tarjeta');
    expect(cambio.status).toBe(200);
    const tokenNuevo = new URL(cuerpo<{ url: string }>(cambio).url).searchParams.get('token') ?? '';

    expect(await apretar('aprobar', tokenNuevo)).toContain('suscripcion=ok');
    expect(await suscripcionExternaDe(negocio.id)).toBe(externaAntes);
  });

  it('con una suscripción cobrando, pagar otra vez es 409 SUSCRIPCION_YA_VIGENTE', async () => {
    const negocio = await darDeAlta(app, 'aromosdoble');
    await apretar('aprobar', await pedirPagar(negocio));

    const otra = await comoAdmin(app, negocio).post('/suscripcion/tarjeta').send({ plan: 'inicio' });

    expect(otra.status).toBe(409);
    expect(cuerpo<ErrorDeLaApi>(otra).code).toBe('SUSCRIPCION_YA_VIGENTE');
  });

  it('solo un administrador puede pagar, cambiar la tarjeta o cancelar', async () => {
    const negocio = await darDeAlta(app, 'aromoscajero');
    const cajero = await tokenDeUsuarioCon(app, negocio.id, { esAdmin: false, modulos: ['ventas', 'tesoreria'] });

    for (const ruta of ['/suscripcion/tarjeta', '/suscripcion/cambiar-tarjeta', '/suscripcion/cancelar']) {
      const respuesta = await sinSesion(app)
        .post(ruta)
        .set('X-Tenant', negocio.id)
        .set('Authorization', `Bearer ${cajero}`)
        .send({ plan: 'inicio' });
      expect(`${ruta} ${respuesta.status}`).toBe(`${ruta} 403`);
    }
  });

  it('el negocio que quedó en modo consulta puede pagar, cambiar la tarjeta y cancelar (O2-RF4)', async () => {
    const negocio = await darDeAlta(app, 'aromosconsulta');
    await apretar('rechazar', await pedirPagar(negocio));
    await dejarNegocio(negocio.id, { estado: 'solo_lectura' });

    const cambio = await comoAdmin(app, negocio).post('/suscripcion/cambiar-tarjeta');
    const cancelada = await comoAdmin(app, negocio).post('/suscripcion/cancelar');
    const pagoNuevo = await comoAdmin(app, negocio).post('/suscripcion/tarjeta').send({ plan: 'inicio' });

    expect([cambio.status, cancelada.status, pagoNuevo.status]).toEqual([200, 200, 200]);
  });

  describe('Pro ya no se vende (15-09-2026)', () => {
    it('pedir pagar Pro responde 400 con el mensaje claro y no deja nada anotado', async () => {
      const negocio = await darDeAlta(app, 'aromospedirpro');

      const pedido = await comoAdmin(app, negocio).post('/suscripcion/tarjeta').send({ plan: 'pro' });

      expect(pedido.status).toBe(400);
      expect(cuerpo<ErrorDeLaApi>(pedido)).toMatchObject({
        code: 'DATOS_INVALIDOS',
        message: 'Ese plan ya no se ofrece: elige el plan HiGestio',
      });
      const [fila] = await ds.query<Array<{ n: number }>>(
        `SELECT count(*)::int AS n FROM suscripciones_suscripciones WHERE tenant_id = $1`,
        [negocio.id],
      );
      expect(fila.n).toBe(0);
    });

    it('el negocio que quedó en Pro ve el error claro al pedir Pro, y paga el plan único sin problemas', async () => {
      const negocio = await darDeAlta(app, 'aromosquedoenpro');
      await dejarNegocio(negocio.id, { estado: 'activo', plan: 'pro' });

      const pedirPro = await comoAdmin(app, negocio).post('/suscripcion/tarjeta').send({ plan: 'pro' });
      expect(pedirPro.status).toBe(400);
      expect(cuerpo<ErrorDeLaApi>(pedirPro).message).toBe('Ese plan ya no se ofrece: elige el plan HiGestio');
      expect(await miPlanDe(app, negocio)).toMatchObject({ plan: 'pro', estado: 'activo', suscripcion: null });

      expect(await apretar('aprobar', await pedirPagar(negocio, 'inicio'))).toContain('suscripcion=ok');

      expect(await miPlanDe(app, negocio)).toMatchObject({
        plan: 'inicio',
        estado: 'activo',
        suscripcion: { estado: 'activa' },
      });
    });
  });

  it('el monto no se puede mandar desde el front: solo se elige el plan (O3-RN3)', async () => {
    const negocio = await darDeAlta(app, 'aromosmonto');
    await sinDiasDePrueba(negocio.id);
    const respuesta = await comoAdmin(app, negocio).post('/suscripcion/tarjeta').send({ plan: 'inicio', monto: 1 });
    const token = new URL(cuerpo<{ url: string }>(respuesta).url).searchParams.get('token') ?? '';

    await apretar('aprobar', token);

    const [pago] = await pagos(negocio.id);
    expect(Number(pago.monto)).toBe(39990);
  });

  it('un aviso con un token que la pasarela no reconoce es 404 y no toca nada', async () => {
    const respuesta = await avisar('inventado');

    expect(respuesta.status).toBe(404);
    expect(cuerpo<ErrorDeLaApi>(respuesta).code).toBe('PAGO_NO_ENCONTRADO');
  });

  it('la vuelta a una suscripción que no existe es 404', async () => {
    const respuesta = await sinSesion(app)
      .post('/suscripcion/pasarela/retorno/00000000-0000-4000-8000-00000000dead')
      .type('form')
      .send({ token: 'x' });

    expect(respuesta.status).toBe(404);
  });
});

describe('O3-CA5 · con la pasarela apagada — E2E', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const entorno = await crearAppDePruebas(undefined, (constructor) =>
      constructor.overrideProvider(PasarelaDeCobroPort).useValue(new PasarelaApagadaAdapter()),
    );
    app = entorno.app;
  }, 120_000);

  beforeEach(async () => {
    await limpiarTablas(app);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  it('pagar con tarjeta responde 409 PASARELA_APAGADA con el correo de contacto, y mi-plan dice apagada', async () => {
    const negocio = await darDeAlta(app, 'aromosapagada');

    const respuesta = await comoAdmin(app, negocio).post('/suscripcion/tarjeta').send({ plan: 'inicio' });

    expect(respuesta.status).toBe(409);
    const error = cuerpo<ErrorDeLaApi>(respuesta);
    expect(error.code).toBe('PASARELA_APAGADA');
    expect(error.message).toContain('contacto@higestio.com');
    expect(await miPlanDe(app, negocio)).toMatchObject({ pasarela: 'apagada', suscripcion: null });
  });
});
