/**
 * PAQUETE H · LOS HALLAZGOS DE TENANCY DE LA REVISIÓN ADVERSARIA DEL 25-08,
 * contra Postgres real.
 *
 * Los tres tienen la misma raíz: la idempotencia de la siembra se había
 * verificado contra un negocio RECIÉN NACIDO, donde todo está como salió de
 * fábrica. Contra un negocio que alguien usó —renombró su usuario, apagó una
 * caja, configuró a dónde va su plata— re-emitir los eventos de siembra no era
 * inocuo:
 *
 *  4. identidad: preguntaba "¿existe un usuario llamado admin?". El dueño que
 *     renombró el suyo recibía un SEGUNDO administrador con la clave por
 *     defecto de la plataforma, sin pedirlo.
 *  5. tesorería: preguntaba "¿hay una caja ACTIVA?". El local cuya caja el
 *     dueño había apagado recibía una nueva, marcada principal, y su ruteo de
 *     medios revertido a los valores de fábrica.
 *  6. tesorería: `tenant.creado` de un alta que murió a medias se consumía en
 *     un `warn` y el poller lo marcaba como publicado. Un éxito mentiroso.
 *
 * Se corre con base propia:
 *   DATABASE_URL_TEST=postgres://gestio:gestio_dev@localhost:5433/gestio_test_h \
 *     npx jest --config test/jest-e2e.config.js --runInBand test/concurrencia/h-
 */
import { DataSource } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { AppDePruebas, cerrarApp, crearAppDePruebas, limpiarTablas } from '../utils/app-de-pruebas';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { OutboxEventOrmEntity } from '@shared/infrastructure/outbox/outbox-event.orm-entity';
import { ProcesarOutboxPendienteUseCase } from '@shared/infrastructure/outbox/procesar-outbox-pendiente.use-case';
import { RepararNegocioUseCase } from '@modules/tenancy/application/tenant/reparar-negocio.use-case';
import { CorregirUsuarioUseCase } from '@modules/identidad/application/usuario/corregir-usuario.use-case';
import { CrearCuentaUseCase } from '@modules/tesoreria/application/cuenta/crear-cuenta.use-case';
import { DesactivacionDeCuentaPort } from '@modules/tesoreria/application/ports/desactivacion-de-cuenta.port';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { GuardarDestinoPorMedioUseCase } from '@modules/tesoreria/application/cuenta/destino-por-medio.use-cases';

describe('Concurrencia H · reparar un negocio no puede revertir lo que el dueño decidió', () => {
  let app: AppDePruebas;
  let ds: DataSource;

  beforeAll(async () => {
    app = await crearAppDePruebas();
    ds = app.app.get(DataSource);
  });

  beforeEach(async () => {
    await limpiarTablas(app.app);
  });

  afterAll(async () => {
    await cerrarApp(app.app);
  });

  /** Alta real por HTTP; devuelve el id del negocio nuevo, ya sembrado. */
  async function registrarNegocio(subdominio: string): Promise<string> {
    const { body } = await app.http
      .post('/tenants')
      .send({ nombre: `Negocio ${subdominio}`, subdominio, rubro: 'generico', plan: 'pyme' })
      .expect(201);
    return body.id as string;
  }

  const enElNegocio = <T>(tenantId: string, fn: () => Promise<T>): Promise<T> =>
    TenantContext.run(tenantId, fn);

  const casaMatrizDe = async (tenantId: string): Promise<string> => {
    const [fila] = await ds.query(
      `SELECT id FROM tenancy_sucursales WHERE tenant_id = $1 AND es_casa_matriz`,
      [tenantId],
    );
    return fila.id as string;
  };

  const reparar = (tenantId: string) =>
    enElNegocio(tenantId, () => app.app.get(RepararNegocioUseCase).execute({ tenantId }));

  describe('H4 · la siembra del admin no le fabrica un segundo dueño al negocio', () => {
    it('el dueño renombró su usuario: reparar NO crea un `admin` nuevo con la clave por defecto', async () => {
      const tenantId = await registrarNegocio('la-renombrada');
      const [admin] = await ds.query(
        `SELECT id, username FROM identidad_usuarios WHERE tenant_id = $1 AND es_admin`,
        [tenantId],
      );
      expect(admin.username).toBe('admin');

      // El dueño se pone su nombre. Es lo que la pantalla de usuarios permite,
      // y de paso libera el nombre `admin`.
      await enElNegocio(tenantId, () =>
        app.app.get(CorregirUsuarioUseCase).execute({ id: admin.id, username: 'danilo' }),
      );

      // Meses después, alguien aprieta reparar sobre este negocio SANO.
      await reparar(tenantId);

      const usuarios = await ds.query(
        `SELECT username, es_admin FROM identidad_usuarios WHERE tenant_id = $1 ORDER BY username`,
        [tenantId],
      );
      // Antes acá aparecía un segundo administrador, activo, con
      // ADMIN_INICIAL_PASSWORD: la misma clave para todos los negocios si viene
      // del entorno.
      expect(usuarios).toEqual([{ username: 'danilo', es_admin: true }]);
    });

    it('un negocio de verdad a medias SÍ recibe su admin: reparar sigue reparando', async () => {
      const tenantId = await registrarNegocio('sin-nadie-adentro');
      // Se simula el alta que murió antes de crear al primer usuario.
      await ds.query(`DELETE FROM identidad_usuarios WHERE tenant_id = $1`, [tenantId]);

      await reparar(tenantId);

      const usuarios = await ds.query(
        `SELECT username FROM identidad_usuarios WHERE tenant_id = $1`,
        [tenantId],
      );
      expect(usuarios).toEqual([{ username: 'admin' }]);
    });
  });

  describe('H5 · la caja que el dueño apagó no vuelve sola, ni se lleva puesto el ruteo', () => {
    it('reparar sobre un local con la caja desactivada no crea una nueva ni revierte los destinos', async () => {
      const tenantId = await registrarNegocio('sin-efectivo');
      const local = await casaMatrizDe(tenantId);
      const enElLocal = <T>(fn: () => Promise<T>): Promise<T> =>
        enElNegocio(tenantId, () => SucursalContext.runEn(local, fn));

      const cuentas = await ds.query(
        `SELECT id, nombre, tipo FROM tesoreria_cajas WHERE tenant_id = $1 ORDER BY nombre`,
        [tenantId],
      );
      const caja = cuentas.find((c: { tipo: string }) => c.tipo === 'caja');
      const banco = cuentas.find((c: { tipo: string }) => c.tipo === 'banco');
      const transbank = cuentas.find((c: { tipo: string }) => c.tipo === 'billetera_digital');
      expect(caja).toBeDefined();

      // La configuración del dueño: este local no maneja efectivo (cobra todo
      // con tarjeta y transferencia), así que saca `efectivo` del mapa y manda
      // el débito a su banco en vez de a Transbank.
      await enElLocal(() =>
        app.app.get(GuardarDestinoPorMedioUseCase).execute({
          destinos: [
            { medio: 'debito', cuentaId: banco.id },
            { medio: 'credito', cuentaId: transbank.id },
            { medio: 'transferencia', cuentaId: banco.id },
            { medio: 'cheque', cuentaId: banco.id },
          ],
        }),
      );
      // Y recién ahora puede apagar la caja: ningún medio le apunta (frente B1).
      await enElLocal(() =>
        app.app.get(DesactivacionDeCuentaPort).desactivar(UniqueEntityId.desde(caja.id)),
      );

      await reparar(tenantId);

      // Ni una caja nueva ni la vieja resucitada.
      const cajas = await ds.query(
        `SELECT nombre, activa FROM tesoreria_cajas WHERE tenant_id = $1 AND tipo = 'caja'`,
        [tenantId],
      );
      expect(cajas).toEqual([{ nombre: 'Caja', activa: false }]);

      // Y el ruteo que el dueño configuró sigue en pie: el débito no volvió a
      // Transbank, y el efectivo no reapareció apuntando a una caja recién
      // fabricada. Antes, la plata del sábado entraba a una caja que el dueño
      // había decidido que no existiera.
      const mapa = await ds.query(
        `SELECT medio_pago, cuenta_id FROM tesoreria_destino_por_medio
          WHERE tenant_id = $1 ORDER BY medio_pago`,
        [tenantId],
      );
      const por = Object.fromEntries(
        mapa.map((d: { medio_pago: string; cuenta_id: string }) => [d.medio_pago, d.cuenta_id]),
      );
      expect(por.debito).toBe(banco.id);
      expect(por.efectivo).toBeUndefined();
    });

    it('un local que NUNCA tuvo caja sí la recibe: reparar sigue reparando', async () => {
      const tenantId = await registrarNegocio('sin-caja-nunca');
      const local = await casaMatrizDe(tenantId);
      // Se simula la siembra que nunca llegó: se borran las cuentas del negocio.
      await ds.query(`DELETE FROM tesoreria_destino_por_medio WHERE tenant_id = $1`, [tenantId]);
      await ds.query(`DELETE FROM tesoreria_cajas WHERE tenant_id = $1`, [tenantId]);

      await reparar(tenantId);

      const cajas = await ds.query(
        `SELECT nombre FROM tesoreria_cajas WHERE tenant_id = $1 AND tipo = 'caja' AND activa`,
        [tenantId],
      );
      expect(cajas).toEqual([{ nombre: 'Caja' }]);
      const [efectivo] = await ds.query(
        `SELECT cuenta_id FROM tesoreria_destino_por_medio
          WHERE tenant_id = $1 AND medio_pago = 'efectivo' AND sucursal_id = $2`,
        [tenantId, local],
      );
      expect(efectivo).toBeDefined();
    });
  });

  describe('H6 · el alta que murió a medias no se da por entregada', () => {
    /**
     * La fila que el buzón dejaría de un alta trunca: el tenant y su
     * `tenant.creado` commitean juntos (commit A), la configuración y la casa
     * matriz vienen después. Si el proceso muere en ese hueco, queda esto.
     *
     * `created_at` viejo a propósito: el poller no levanta filas más frescas
     * que el margen del camino rápido.
     */
    async function altaTruncaEnElBuzon(): Promise<{ tenantId: string; filaId: string }> {
      const tenantId = randomUUID();
      await ds.query(
        `INSERT INTO tenancy_tenants (id, nombre, subdominio, rubro, plan, estado, trial_hasta)
         VALUES ($1, 'El Trunco', 'el-trunco', 'generico', 'pyme', 'trial', now() + interval '30 days')`,
        [tenantId],
      );
      const repo = ds.getRepository(OutboxEventOrmEntity);
      const fila = repo.create({
        id: randomUUID(),
        tenantId,
        sucursalId: null,
        aggregateId: tenantId,
        eventName: 'tenant.creado',
        payload: {
          eventName: 'tenant.creado',
          aggregateId: tenantId,
          nombre: 'El Trunco',
          subdominio: 'el-trunco',
          rubro: 'generico',
          occurredOn: new Date(),
        },
        occurredOn: new Date(),
        createdAt: new Date(Date.now() - 5 * 60_000),
        attempts: 0,
        nextAttemptAt: null,
      });
      await repo.save(fila);
      return { tenantId, filaId: fila.id };
    }

    it('sin ningún local, el evento NO se marca como publicado: queda para reintentar y avisar', async () => {
      const { filaId } = await altaTruncaEnElBuzon();

      const resultado = await app.app.get(ProcesarOutboxPendienteUseCase).execute();

      expect(resultado.fallidos).toBe(1);
      expect(resultado.publicados).toBe(0);
      const guardada = await ds
        .getRepository(OutboxEventOrmEntity)
        .findOneByOrFail({ id: filaId });
      // Antes esto salía por un `logger.warn` + return, o sea un retorno NORMAL:
      // el poller estampaba published_at y la siembra que nunca ocurrió quedaba
      // dada por hecha. Sin reintento, sin fracaso y sin campana.
      expect(guardada.publishedAt).toBeNull();
      expect(guardada.attempts).toBe(1);
      expect(guardada.lastError).toContain('no tiene ningún local');
      // Y vuelve a la cola con su espera, que es el contrato P6: si el alta de
      // verdad quedó trunca, al agotar el tope fracasa y suena la campana.
      expect(guardada.nextAttemptAt).not.toBeNull();
      expect(guardada.fracasadoEn).toBeNull();
    });

    it('con la casa matriz ya guardada, el mismo evento se despacha y siembra', async () => {
      const { tenantId, filaId } = await altaTruncaEnElBuzon();
      // Lo que faltaba: el commit que no alcanzó a ocurrir.
      await ds.query(
        `INSERT INTO tenancy_sucursales (id, tenant_id, nombre, es_casa_matriz, activa)
         VALUES ($1, $2, 'Casa matriz', true, true)`,
        [randomUUID(), tenantId],
      );

      const resultado = await app.app.get(ProcesarOutboxPendienteUseCase).execute();

      expect(resultado.publicados).toBe(1);
      const guardada = await ds
        .getRepository(OutboxEventOrmEntity)
        .findOneByOrFail({ id: filaId });
      expect(guardada.publishedAt).not.toBeNull();
      const cajas = await ds.query(
        `SELECT count(*)::int AS n FROM tesoreria_cajas WHERE tenant_id = $1`,
        [tenantId],
      );
      expect(cajas[0].n).toBeGreaterThan(0);
    });
  });
});
