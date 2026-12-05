/**
 * O2 · LA PRUEBA SE CUMPLE, contra Postgres real.
 *
 * Lo que un test unitario no puede probar de esta épica: que el pago y el
 * "pagado hasta" se escriben juntos y una sola vez aunque lleguen dos avisos
 * a la vez, que el barrido diario no toca a un negocio activo sin fecha de
 * pago (don Claudio), y que `GET /tenants/mi-plan` responde el contrato que
 * usa el front.
 *
 * El negocio de las pruebas (`TENANT_ID_PRUEBA`) se siembra directo en
 * `tenancy_tenants` con el estado y las fechas de cada caso: es lo que la
 * suite necesita controlar, y registrarlo por la API lo dejaría siempre recién
 * nacido.
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { TENANT_ID_PRUEBA } from './utils/variables-de-entorno';
import {
  AppDePruebas,
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
  tokenDeUsuarioCon,
} from './utils/app-de-pruebas';
import { RegistrarPagoDelPlanUseCase } from '@modules/tenancy/application/plan/registrar-pago-del-plan.use-case';
import { VencerTrialsUseCase } from '@modules/tenancy/application/tenant/vencer-trials.use-case';
import { TenantRepository } from '@modules/tenancy/domain/repositories/tenant.repository';
import { VigenciaDelPlanCache } from '@modules/tenancy/infrastructure/nest/vigencia-del-plan.cache';
import { AvisarVencimientoDelPlanUseCase } from '@modules/tenancy/application/plan/avisar-vencimiento-del-plan.use-case';
import { CorreoASalir, CorreoPort } from '@shared/application/correo.port';
import { USUARIO_ID_PRUEBA } from './utils/variables-de-entorno';

const MS_POR_DIA = 24 * 60 * 60 * 1000;

/** El cuerpo de la respuesta con la forma que se espera (supertest lo da como `any`). */
const cuerpo = <T,>(respuesta: { body: unknown }): T => respuesta.body as T;
/** Los comodines de Jest, sin un `any` suelto en cada objeto esperado. */
const unTexto: unknown = expect.any(String);
const unNumero: unknown = expect.any(Number);

/** Los correos que la app quiso mandar: en las pruebas no sale nada a la red. */
const correosEnviados: CorreoASalir[] = [];

/**
 * Una clase y no un objeto suelto: así cumple el puerto entero, también
 * `estaConfigurado`, que el puerto de `main` agregó para la pantalla de ingreso.
 */
class CorreoDePrueba extends CorreoPort {
  enviar(correo: CorreoASalir): Promise<void> {
    correosEnviados.push(correo);
    return Promise.resolve();
  }

  estaConfigurado(): boolean {
    return true;
  }
}

describe('O2 · la prueba se cumple — E2E', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  let entorno: AppDePruebas;
  let ds: DataSource;

  beforeAll(async () => {
    entorno = await crearAppDePruebas(undefined, (modulo) =>
      modulo.overrideProvider(CorreoPort).useValue(new CorreoDePrueba()),
    );
    app = entorno.app;
    http = entorno.http;
    ds = app.get(DataSource);
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    await sembrarConfiguracionDePruebas(ds);
    // El guard recuerda el estado medio minuto, y acá el estado se cambia por
    // SQL entre un test y otro: sin esto, un test hereda lo que vio el anterior.
    app.get(VigenciaDelPlanCache).olvidarTodo();
    correosEnviados.length = 0;
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  /** El negocio de las pruebas, con el estado y las fechas del caso. */
  async function sembrarNegocio(datos: {
    estado: 'trial' | 'activo' | 'solo_lectura' | 'suspendido';
    trialHasta?: Date | null;
    pagadoHasta?: Date | null;
    plan?: 'inicio' | 'pro';
    id?: string;
    subdominio?: string;
  }): Promise<string> {
    const id = datos.id ?? TENANT_ID_PRUEBA;
    await ds.query(
      `INSERT INTO tenancy_tenants (id, nombre, subdominio, rubro, plan, estado, trial_hasta, pagado_hasta)
       VALUES ($1, 'Botillería de Pruebas', $2, 'botilleria', $3, $4, $5, $6)`,
      [
        id,
        datos.subdominio ?? `pruebas-${id.slice(-6)}`,
        datos.plan ?? 'inicio',
        datos.estado,
        datos.trialHasta ?? null,
        datos.pagadoHasta ?? null,
      ],
    );
    app.get(VigenciaDelPlanCache).olvidar(id);
    return id;
  }

  async function estadoDe(id: string = TENANT_ID_PRUEBA) {
    const [fila] = await ds.query<Array<{
      estado: string;
      plan: string;
      pagado_hasta: Date | null;
      trial_hasta: Date | null;
      ultimo_umbral_avisado: number | null;
    }>>(
      `SELECT estado, plan, pagado_hasta, trial_hasta, ultimo_umbral_avisado FROM tenancy_tenants WHERE id = $1`,
      [id],
    );
    return fila;
  }

  describe('GET /tenants/mi-plan', () => {
    // La pasarela es la del entorno: sin `PASARELA_MODO`, fuera de producción
    // es la simulada (O3-RF1). Con la apagada lo prueba `suscripciones.e2e-spec.ts`.
    it('responde el contrato de O2-RF6, con la pasarela del entorno y sin suscripción', async () => {
      const trialHasta = new Date(Date.now() + 5 * MS_POR_DIA);
      await sembrarNegocio({ estado: 'trial', trialHasta, plan: 'inicio' });

      const respuesta = await http.get('/tenants/mi-plan');

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toEqual({
        plan: 'inicio',
        estado: 'trial',
        pruebaHasta: unTexto,
        pagadoHasta: null,
        graciaHasta: unTexto,
        // La prueba no se pausa: vence (02-11-2026).
        pausaDesde: null,
        diasRestantes: unNumero,
        puedeOperar: true,
        soloVender: false,
        aviso: 'por_vencer',
        precios: { inicio: 39990 },
        preciosAnuales: { inicio: 399900 },
        mesGratisDelAnualHasta: unTexto,
        pasarela: 'simulada',
        suscripcion: null,
      });
    });

    it('UN NEGOCIO QUE QUEDÓ EN PRO sigue operando: su mi-plan responde y vende', async () => {
      // Pro se retiró el 15-09-2026, pero el que ya estaba ahí no se rompe.
      await sembrarNegocio({ estado: 'activo', plan: 'pro' });

      const miPlan = await http.get('/tenants/mi-plan');
      const venta = await http.post('/clientes').send({ nombre: 'Cliente de mostrador' });

      expect(miPlan.status).toBe(200);
      expect(miPlan.body).toMatchObject({
        plan: 'pro',
        estado: 'activo',
        puedeOperar: true,
        aviso: null,
        precios: { inicio: 39990 },
      });
      expect(venta.status).toBe(201);
    });

    it('y no puede elegir Pro de nuevo: en su prueba se pasa al plan único, pero no vuelve a Pro', async () => {
      await sembrarNegocio({ estado: 'trial', plan: 'pro', trialHasta: new Date(Date.now() + 5 * MS_POR_DIA) });

      const aPro = await http.patch('/tenants/plan-de-prueba').send({ plan: 'pro' });
      const aUnico = await http.patch('/tenants/plan-de-prueba').send({ plan: 'inicio' });

      expect(aPro.status).toBe(400);
      expect(aPro.body).toMatchObject({
        code: 'DATOS_INVALIDOS',
        message: 'Ese plan ya no se ofrece: elige el plan HiGestio',
      });
      expect(aUnico.status).toBe(200);
      expect((await estadoDe()).plan).toBe('inicio');
      expect((await http.patch('/tenants/plan-de-prueba').send({ plan: 'pro' })).status).toBe(400);
    });

    it('lo puede pedir un usuario sin ningún módulo: el aviso lo ve todo el que entra', async () => {
      await sembrarNegocio({ estado: 'activo' });
      const token = await tokenDeUsuarioCon(app, TENANT_ID_PRUEBA, { esAdmin: false, modulos: [] });

      const respuesta = await http.get('/tenants/mi-plan').set('Authorization', `Bearer ${token}`);

      expect(respuesta.status).toBe(200);
      expect(cuerpo<{ puedeOperar: boolean }>(respuesta).puedeOperar).toBe(true);
    });
  });

  describe('registrar un pago', () => {
    const pagoDeFlow = (referencia: string) => ({
      tenantId: TENANT_ID_PRUEBA,
      proveedor: 'flow' as const,
      referenciaExterna: referencia,
      plan: 'inicio',
      monto: 39990,
      periodo: { desde: new Date('2026-09-15T00:00:00Z'), hasta: new Date('2026-10-15T00:00:00Z') },
      registradoPor: null,
    });

    it('O3-CA2 · el mismo pago avisado dos veces A LA VEZ deja un registro y un solo mes', async () => {
      await sembrarNegocio({ estado: 'solo_lectura', trialHasta: new Date('2026-08-01T00:00:00Z') });
      const registrar = app.get(RegistrarPagoDelPlanUseCase);

      const resultados = await Promise.all([
        registrar.execute(pagoDeFlow('flow-order-777')),
        registrar.execute(pagoDeFlow('flow-order-777')),
      ]);

      expect(resultados.map((r) => r.resultado).sort()).toEqual(['registrado', 'ya_estaba']);
      const pagos = await ds.query<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM tenancy_pagos_del_plan`);
      expect(pagos[0].n).toBe(1);
      const negocio = await estadoDe();
      expect(negocio.estado).toBe('activo');
      expect(negocio.pagado_hasta?.toISOString()).toBe('2026-10-15T00:00:00.000Z');
    });

    it('dos pagos a mano de un mes cada uno, a la vez, suman dos meses', async () => {
      await sembrarNegocio({ estado: 'trial', trialHasta: new Date(Date.now() + MS_POR_DIA) });
      const registrar = app.get(RegistrarPagoDelPlanUseCase);
      const aMano = (referencia: string) => ({
        tenantId: TENANT_ID_PRUEBA,
        proveedor: 'transferencia' as const,
        referenciaExterna: referencia,
        plan: 'inicio',
        monto: 39990,
        periodo: { meses: 1 },
        registradoPor: null,
        ahora: new Date('2026-09-15T00:00:00Z'),
      });

      await Promise.all([registrar.execute(aMano('tr-1')), registrar.execute(aMano('tr-2'))]);

      const negocio = await estadoDe();
      expect(negocio.pagado_hasta?.toISOString()).toBe('2026-11-15T00:00:00.000Z');
    });
  });

  describe('el barrido diario (O2-RF2)', () => {
    it('O2-CA3 · DON CLAUDIO: activo, sin pagado hasta y con la prueba vieja, el barrido no lo toca', async () => {
      await sembrarNegocio({ estado: 'activo', trialHasta: new Date('2026-07-20T00:00:00Z'), pagadoHasta: null });

      const { vencidos } = await app.get(VencerTrialsUseCase).execute();

      expect(vencidos).toBe(0);
      expect((await estadoDe()).estado).toBe('activo');
    });

    it('la prueba vencida hace 4 días queda en modo consulta; la vencida hace 2, no', async () => {
      const otro = '00000000-0000-4000-8000-0000000000d2';
      await sembrarNegocio({ estado: 'trial', trialHasta: new Date(Date.now() - 4 * MS_POR_DIA) });
      await sembrarNegocio({ id: otro, estado: 'trial', trialHasta: new Date(Date.now() - 2 * MS_POR_DIA) });

      const { vencidos } = await app.get(VencerTrialsUseCase).execute();

      expect(vencidos).toBe(1);
      expect((await estadoDe()).estado).toBe('solo_lectura');
      expect((await estadoDe(otro)).estado).toBe('trial');
    });

    it('QUIEN PAGA MIENTRAS CORRE EL BARRIDO no vuelve a modo consulta', async () => {
      // El barrido lee la lista al principio. Si el pago entra antes de que le
      // toque a ese negocio, lo leído ya es viejo: guardarlo lo devolvía a modo
      // consulta con lo pagado borrado.
      await sembrarNegocio({ estado: 'trial', trialHasta: new Date(Date.now() - 5 * MS_POR_DIA) });
      const tenants = app.get(TenantRepository);
      const listaVieja = await tenants.buscarConVencimientoAntesDe(new Date());
      await app.get(RegistrarPagoDelPlanUseCase).execute({
        tenantId: TENANT_ID_PRUEBA,
        proveedor: 'flow',
        referenciaExterna: 'flow-order-en-carrera',
        plan: 'inicio',
        monto: 39990,
        periodo: { meses: 1 },
        registradoPor: null,
      });
      const buscar = jest.spyOn(tenants, 'buscarConVencimientoAntesDe').mockResolvedValue(listaVieja);

      const { vencidos } = await app.get(VencerTrialsUseCase).execute();
      buscar.mockRestore();

      expect(vencidos).toBe(0);
      const negocio = await estadoDe();
      expect(negocio.estado).toBe('activo');
      expect(negocio.pagado_hasta).not.toBeNull();
    });

    it('activo con lo pagado vencido hace 4 días SIGUE activo: lo pagado tiene 30 días (02-11-2026)', async () => {
      await sembrarNegocio({ estado: 'activo', pagadoHasta: new Date(Date.now() - 4 * MS_POR_DIA) });

      await app.get(VencerTrialsUseCase).execute();

      expect((await estadoDe()).estado).toBe('activo');
    });

    it('activo con lo pagado vencido hace 31 días queda en modo consulta', async () => {
      await sembrarNegocio({ estado: 'activo', pagadoHasta: new Date(Date.now() - 31 * MS_POR_DIA) });

      await app.get(VencerTrialsUseCase).execute();

      expect((await estadoDe()).estado).toBe('solo_lectura');
    });
  });

  describe('el negocio sin plan vigente mira pero no escribe (O2-RF3)', () => {
    async function crearCliente(): Promise<string> {
      const respuesta = await http.post('/clientes').send({ nombre: 'Cliente de mostrador' });
      expect(respuesta.status).toBe(201);
      return cuerpo<{ id: string }>(respuesta).id;
    }

    const borradorDeVenta = (clienteId: string) => ({
      tipoDocumento: 'boleta',
      clienteId,
      fecha: new Date().toISOString(),
      formaPago: 'contado',
    });

    it('O2-CA1 · prueba vencida hace 4 días, corre el cron: POST /ventas 402 y GET /ventas 200', async () => {
      await sembrarNegocio({ estado: 'trial', trialHasta: new Date(Date.now() - 4 * MS_POR_DIA) });
      const clienteId = await crearCliente();

      await app.get(VencerTrialsUseCase).execute();

      const venta = await http.post('/ventas').send(borradorDeVenta(clienteId));
      expect(venta.status).toBe(402);
      expect(venta.body).toEqual({
        statusCode: 402,
        code: 'NEGOCIO_SIN_PLAN_VIGENTE',
        message: expect.stringContaining('modo consulta') as unknown,
      });
      expect((await http.get('/ventas')).status).toBe(200);
      expect((await http.get('/tenants/mi-plan')).body).toMatchObject({
        estado: 'solo_lectura',
        puedeOperar: false,
        aviso: 'vencido',
      });
    });

    it('EN PAUSA (lo pagado vencido hace 20 días): vende y emite, pero crear un producto responde 402 NEGOCIO_EN_PAUSA', async () => {
      await sembrarNegocio({ estado: 'activo', pagadoHasta: new Date(Date.now() - 20 * MS_POR_DIA) });
      // Crear al cliente al que se le vende también es vender.
      const clienteId = await crearCliente();

      await app.get(VencerTrialsUseCase).execute();

      const venta = await http.post('/ventas').send(borradorDeVenta(clienteId));
      expect(venta.status).toBe(201);
      const producto = await http.post('/productos').send({ nombre: 'Pisco 35°', precio: 5990 });
      expect(producto.status).toBe(402);
      expect(producto.body).toEqual({
        statusCode: 402,
        code: 'NEGOCIO_EN_PAUSA',
        message: expect.stringContaining('pendiente de pago') as unknown,
      });
      expect((await http.get('/tenants/mi-plan')).body).toMatchObject({
        estado: 'activo',
        puedeOperar: true,
        soloVender: true,
        aviso: 'en_pausa',
      });
    });

    it('O2-CA2 · el mismo negocio puede cerrar el turno de caja que quedó abierto', async () => {
      await sembrarNegocio({ estado: 'trial', trialHasta: new Date(Date.now() - 4 * MS_POR_DIA) });
      const cuenta = await http.post('/cuentas').send({ nombre: 'Caja', tipo: 'caja', saldoInicial: 20000 });
      expect(cuenta.status).toBe(201);
      await new Promise((r) => setTimeout(r, 30));
      const cuentaId = cuerpo<{ id: string }>(cuenta).id;
      const turno = await http.post('/cierre-caja').send({ cuentaId });
      expect(turno.status).toBe(201);

      await app.get(VencerTrialsUseCase).execute();

      const cerrado = await http.patch(`/cierre-caja/${cuerpo<{ id: string }>(turno).id}/cerrar`).send({ contado: 20000 });
      expect(cerrado.status).toBe(200);
      // Abrir uno nuevo, en cambio, ya es operar.
      await new Promise((r) => setTimeout(r, 30));
      expect((await http.post('/cierre-caja').send({ cuentaId })).status).toBe(402);
    });

    it('marcar las notificaciones como leídas se puede', async () => {
      await sembrarNegocio({ estado: 'solo_lectura', trialHasta: new Date(Date.now() - 10 * MS_POR_DIA) });

      const leidas = await http
        .post('/notificaciones/leer-todas')
        .send({ usuarioId: '00000000-0000-4000-8000-0000000000a1' });

      expect(leidas.status).toBeLessThan(300);
    });

    it('O2-CA5 · con PLAN_EXIGIR_VIGENCIA=false el negocio vencido vende', async () => {
      await sembrarNegocio({ estado: 'trial', trialHasta: new Date(Date.now() - 1 * MS_POR_DIA) });
      const clienteId = await crearCliente();
      await ds.query(`UPDATE tenancy_tenants SET estado = 'solo_lectura' WHERE id = $1`, [TENANT_ID_PRUEBA]);
      app.get(VigenciaDelPlanCache).olvidarTodo();
      const antes = process.env.PLAN_EXIGIR_VIGENCIA;
      process.env.PLAN_EXIGIR_VIGENCIA = 'false';

      try {
        expect((await http.post('/ventas').send(borradorDeVenta(clienteId))).status).toBe(201);
      } finally {
        if (antes === undefined) delete process.env.PLAN_EXIGIR_VIGENCIA;
        else process.env.PLAN_EXIGIR_VIGENCIA = antes;
      }
      expect((await http.post('/ventas').send(borradorDeVenta(clienteId))).status).toBe(402);
    });

    it('suspendido: 402 NEGOCIO_SUSPENDIDO', async () => {
      await sembrarNegocio({ estado: 'suspendido', pagadoHasta: new Date(Date.now() + 20 * MS_POR_DIA) });

      const respuesta = await http.post('/clientes').send({ nombre: 'Cliente' });

      expect(respuesta.status).toBe(402);
      expect(cuerpo<{ code: string }>(respuesta).code).toBe('NEGOCIO_SUSPENDIDO');
    });

    it('al pagar vuelve a vender al tiro, sin esperar el caché', async () => {
      await sembrarNegocio({ estado: 'trial', trialHasta: new Date(Date.now() - 1 * MS_POR_DIA) });
      const clienteId = await crearCliente();
      await ds.query(`UPDATE tenancy_tenants SET estado = 'solo_lectura' WHERE id = $1`, [TENANT_ID_PRUEBA]);
      app.get(VigenciaDelPlanCache).olvidarTodo();
      expect((await http.post('/ventas').send(borradorDeVenta(clienteId))).status).toBe(402);

      await app.get(RegistrarPagoDelPlanUseCase).execute({
        tenantId: TENANT_ID_PRUEBA,
        proveedor: 'transferencia',
        referenciaExterna: 'tr-reactiva',
        plan: 'inicio',
        monto: 39990,
        periodo: { meses: 1 },
        registradoPor: null,
      });

      expect((await http.post('/ventas').send(borradorDeVenta(clienteId))).status).toBe(201);
    });

    it('el registro público de un negocio nuevo no pasa por la regla, aunque venga con la sesión de uno vencido', async () => {
      await sembrarNegocio({ estado: 'solo_lectura', trialHasta: new Date(Date.now() - 10 * MS_POR_DIA) });

      const alta = await http.post('/tenants').send({
        nombre: 'Almacén Nuevo',
        subdominio: `nuevo${Math.random().toString(36).slice(2, 8)}`,
        rubro: 'almacen',
      });

      expect(alta.status).toBe(201);
    });

    it('NF-1 · DON CLAUDIO: activo, sin pagado hasta, con fiscal encendido, después del barrido vende y emite', async () => {
      await sembrarNegocio({ estado: 'activo', trialHasta: new Date('2026-07-20T00:00:00Z'), pagadoHasta: null });
      await app.get(VencerTrialsUseCase).execute();

      const clienteId = await crearCliente();
      const borrador = await http.post('/ventas').send(borradorDeVenta(clienteId));
      expect(borrador.status).toBe(201);
      const ventaId = cuerpo<{ id: string }>(borrador).id;
      const linea = await http.post(`/ventas/${ventaId}/lineas`).send({
        linea: { descripcion: 'Pisco 35 grados', cantidad: 1, precioUnitario: 8990, tasaIva: '19' },
      });
      expect(linea.status).toBe(201);
      expect((await http.post('/fiscal/cafs').send({ tipoDte: 39, cantidad: 100 })).status).toBe(201);
      expect(
        (
          await http.post('/fiscal/certificados').send({
            rutContribuyente: '76.123.456-0',
            serie: 'SERIE-TEST-001',
            notValidAfter: '2030-01-01T00:00:00.000Z',
          })
        ).status,
      ).toBe(201);

      const emitida = await http.post(`/ventas/${ventaId}/emitir`);

      expect(emitida.status).toBe(201);
      expect((await estadoDe()).estado).toBe('activo');
    });
  });

  describe('los avisos antes de vencer (O2-RF8)', () => {
    it('O2-CA4 · prueba que vence en 3 días: una notificación al admin y un correo al dueño; otra corrida no los repite', async () => {
      await sembrarNegocio({ estado: 'trial', trialHasta: new Date(Date.now() + 3 * MS_POR_DIA) });
      await ds.query(
        `UPDATE tenancy_configuraciones SET jsonb_negocio = '{"email":"dueno@pruebas.cl"}'::jsonb WHERE tenant_id = $1`,
        [TENANT_ID_PRUEBA],
      );
      const avisar = app.get(AvisarVencimientoDelPlanUseCase);

      const primera = await avisar.execute();
      const segunda = await avisar.execute();

      expect(primera.avisados).toBe(1);
      expect(segunda.avisados).toBe(0);
      const avisos = await ds.query<unknown[]>(
        `SELECT tipo, titulo, destinatario_id FROM notificaciones_notificaciones WHERE tenant_id = $1`,
        [TENANT_ID_PRUEBA],
      );
      expect(avisos).toEqual([
        { tipo: 'trial_por_vencer', titulo: 'Te quedan 3 días de prueba', destinatario_id: USUARIO_ID_PRUEBA },
      ]);
      expect(correosEnviados.map((c) => [c.para, c.asunto])).toEqual([
        ['dueno@pruebas.cl', 'Te quedan 3 días de prueba en HiGestio'],
      ]);
      expect((await estadoDe()).ultimo_umbral_avisado).toBe(3);
    });

    // #159 de la lista del 29-11: al que pagó y no renueva no le llegaba nada
    // el día 15 ni el día 30.
    it('el que pagó y no renueva: aviso y correo el día 15 y el día 30, una vez cada uno', async () => {
      await sembrarNegocio({ estado: 'activo', pagadoHasta: new Date(Date.now() - 15 * MS_POR_DIA - 3_600_000) });
      await ds.query(`UPDATE tenancy_tenants SET ultimo_umbral_avisado = 0 WHERE id = $1`, [TENANT_ID_PRUEBA]);
      await ds.query(
        `UPDATE tenancy_configuraciones SET jsonb_negocio = '{"email":"dueno@pruebas.cl"}'::jsonb WHERE tenant_id = $1`,
        [TENANT_ID_PRUEBA],
      );
      const avisar = app.get(AvisarVencimientoDelPlanUseCase);

      expect((await avisar.execute()).avisados).toBe(1);
      expect((await avisar.execute()).avisados).toBe(0);
      expect((await estadoDe()).ultimo_umbral_avisado).toBe(-15);

      // El día 30: el barrido lo pasa a modo consulta y después avisa.
      await ds.query(`UPDATE tenancy_tenants SET pagado_hasta = $2 WHERE id = $1`, [
        TENANT_ID_PRUEBA,
        new Date(Date.now() - 30 * MS_POR_DIA - 3_600_000),
      ]);
      await app.get(VencerTrialsUseCase).execute();
      expect((await estadoDe()).estado).toBe('solo_lectura');
      expect((await avisar.execute()).avisados).toBe(1);
      expect((await avisar.execute()).avisados).toBe(0);

      const avisos = await ds.query<Array<{ titulo: string }>>(
        `SELECT titulo FROM notificaciones_notificaciones WHERE tenant_id = $1 ORDER BY occurred_on`,
        [TENANT_ID_PRUEBA],
      );
      expect(avisos.map((a) => a.titulo)).toEqual([
        'Tu plan venció: ahora solo puedes vender',
        'Tu negocio pasó a modo consulta',
      ]);
      expect(correosEnviados.map((c) => c.asunto)).toEqual([
        'Tu plan venció: ahora solo puedes vender en HiGestio',
        'Tu negocio pasó a modo consulta en HiGestio',
      ]);
    });

    it('al pagar, los avisos vuelven a empezar para la fecha nueva', async () => {
      await sembrarNegocio({ estado: 'trial', trialHasta: new Date(Date.now() + 1 * MS_POR_DIA) });
      await app.get(AvisarVencimientoDelPlanUseCase).execute();
      expect((await estadoDe()).ultimo_umbral_avisado).toBe(1);

      await app.get(RegistrarPagoDelPlanUseCase).execute({
        tenantId: TENANT_ID_PRUEBA,
        proveedor: 'transferencia',
        referenciaExterna: 'tr-renueva',
        plan: 'inicio',
        monto: 39990,
        periodo: { meses: 1 },
        registradoPor: null,
      });

      expect((await estadoDe()).ultimo_umbral_avisado).toBeNull();
    });
  });
});
