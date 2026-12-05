/**
 * PAQUETE E DE LA AUDITORÍA 24-08: el nacimiento de negocios y locales, el
 * canje de invitaciones y los avisos, contra Postgres REAL.
 *
 * Las tres pruebas que fijan este trabajo (informe, sección 6, prueba 3 y
 * compañía):
 *  1. Guardar un negocio nuevo (y un local nuevo) deja la fila del evento de
 *     siembra en la MISMA transacción: si la transacción se revierte, no queda
 *     ni el negocio ni el evento. Antes: el evento no se escribía nunca.
 *  2. Dos canjes concurrentes del último uso de un código: uno entra, el otro
 *     recibe "código agotado". Antes: entraban los dos.
 *  3. El mismo aviso creado dos veces en paralelo deja UNA fila. Antes: dos.
 *
 * Se corre con base propia:
 *   DATABASE_URL_TEST=postgres://gestio:gestio_dev@localhost:5433/gestio_test_e \
 *     npx jest --config test/jest-e2e.config.js --runInBand test/concurrencia/e-
 */
import { DataSource } from 'typeorm';
import { SIN_TENANT, TenantContext } from '@shared/infrastructure/tenant-context';
import { Tenant } from '@modules/tenancy/domain/entities/tenant.entity';
import { Sucursal } from '@modules/tenancy/domain/entities/sucursal.entity';
import { Subdominio } from '@modules/tenancy/domain/value-objects/subdominio.vo';
import { Rubro } from '@modules/tenancy/domain/value-objects/rubro.vo';
import { TenantRepository } from '@modules/tenancy/domain/repositories/tenant.repository';
import { SucursalRepository } from '@modules/tenancy/domain/repositories/sucursal.repository';
import { AbrirSucursalUseCase } from '@modules/tenancy/application/sucursal/abrir-sucursal.use-case';
import { RepararNegocioUseCase } from '@modules/tenancy/application/tenant/reparar-negocio.use-case';
import { CrearCodigoInvitacionUseCase } from '@modules/tenancy/application/invitacion/crear-codigo-invitacion.use-case';
import { CanjearCodigoInvitacionUseCase } from '@modules/tenancy/application/invitacion/canjear-codigo-invitacion.use-case';
import { VencerTrialsUseCase } from '@modules/tenancy/application/tenant/vencer-trials.use-case';
import { CodigoInvitacionAgotadoException } from '@modules/tenancy/tenancy.exceptions';
import { CrearNotificacionUseCase } from '@modules/notificaciones/application/crear-notificacion.use-case';
import { AppDePruebas, cerrarApp, crearAppDePruebas, limpiarTablas } from '../utils/app-de-pruebas';

describe('Concurrencia · tenancy, identidad y avisos (paquete E)', () => {
  let app: AppDePruebas;
  let ds: DataSource;

  beforeAll(async () => {
    app = await crearAppDePruebas();
    ds = app.app.get(DataSource);
  });

  afterAll(async () => {
    await cerrarApp(app.app);
  });

  beforeEach(async () => {
    await limpiarTablas(app.app);
  });

  /** Alta real por HTTP; devuelve el id del negocio nuevo. */
  async function registrarNegocio(subdominio: string, plan = 'pyme'): Promise<string> {
    const { body } = await app.http
      .post('/tenants')
      .send({ nombre: `Negocio ${subdominio}`, subdominio, rubro: 'generico', plan })
      .expect(201);
    return body.id as string;
  }

  function outboxDe(aggregateId: string) {
    return ds.query(
      `SELECT event_name, tenant_id FROM outbox_events WHERE aggregate_id = $1`,
      [aggregateId],
    );
  }

  describe('el negocio nace entero o no nace (P6)', () => {
    it('crear un negocio deja tenant.creado en outbox_events en el MISMO commit, con el tenant del negocio nuevo', async () => {
      const tenantId = await registrarNegocio('la-esquina');

      const filas = await outboxDe(tenantId);
      expect(filas.map((f: { event_name: string }) => f.event_name)).toContain('tenant.creado');
      // El tenant de la fila es el negocio NUEVO, no el de la sesión que hizo
      // el alta (el alta es pública: el contexto de la request no sirve).
      expect(filas.every((f: { tenant_id: string }) => f.tenant_id === tenantId)).toBe(true);
    });

    it('si la transacción del negocio se revierte, no queda ni el negocio ni el evento', async () => {
      await registrarNegocio('subdominio-tomado');

      // Mismo subdominio directo contra el repositorio (el caso de uso lo
      // habría frenado antes con su chequeo previo): el INSERT viola el unique
      // de subdominio y la transacción entera se revierte. El evento se encola
      // ANTES del INSERT justamente para que esta prueba demuestre que caen
      // los dos juntos.
      const fantasma = Tenant.crear(
        {
          nombre: 'El Fantasma',
          subdominio: Subdominio.crear('subdominio-tomado'),
          rubro: Rubro.desdeCodigo('generico'),
          hostnamePrincipal: 'subdominio-tomado.higestio.com',
        },
        new Date(),
      );
      const tenants = app.app.get(TenantRepository);
      await expect(tenants.guardar(fantasma)).rejects.toThrow();

      expect(await outboxDe(fantasma.id.toString())).toHaveLength(0);
      expect(
        await ds.query(`SELECT 1 FROM tenancy_tenants WHERE id = $1`, [fantasma.id.toString()]),
      ).toHaveLength(0);
    });

    it('abrir un local deja sucursal.abierta en outbox_events en el MISMO commit', async () => {
      const tenantId = await registrarNegocio('dos-locales', 'inicio');
      await ds.query(`UPDATE tenancy_tenants SET sucursales_adicionales = 1 WHERE id = $1`, [tenantId]);

      const abrir = app.app.get(AbrirSucursalUseCase);
      const { id: localId } = await TenantContext.run(tenantId, () =>
        abrir.execute({ tenantId, nombre: 'Sucursal Centro' }),
      );

      const filas = await outboxDe(localId);
      expect(filas).toEqual([{ event_name: 'sucursal.abierta', tenant_id: tenantId }]);
      expect(
        await ds.query(`SELECT 1 FROM tenancy_sucursales WHERE id = $1`, [localId]),
      ).toHaveLength(1);
    });

    it('si la transacción del local se revierte, no queda ni el local ni el evento', async () => {
      const tenantId = await registrarNegocio('casa-matriz-unica');

      // Una SEGUNDA casa matriz viola el índice único parcial
      // UQ_tenancy_sucursales_casa_matriz: el INSERT revienta y el rollback
      // tiene que llevarse el evento encolado en la misma transacción.
      const intrusa = Sucursal.crear({ nombre: 'Matriz intrusa', esCasaMatriz: true });
      intrusa.registrarApertura();
      const sucursales = app.app.get(SucursalRepository);
      await expect(
        TenantContext.run(tenantId, () => sucursales.guardar(intrusa, tenantId)),
      ).rejects.toThrow();

      expect(await outboxDe(intrusa.id.toString())).toHaveLength(0);
      expect(
        await ds.query(`SELECT 1 FROM tenancy_sucursales WHERE id = $1`, [intrusa.id.toString()]),
      ).toHaveLength(0);
    });
  });

  describe('reparar un negocio nacido a medias', () => {
    it('re-emite la siembra completa, deja los eventos en el buzón y repetirlo no duplica nada', async () => {
      const tenantId = await registrarNegocio('nacido-a-medias');
      const reparar = app.app.get(RepararNegocioUseCase);

      const resultado = await TenantContext.run(tenantId, () => reparar.execute({ tenantId }));
      expect(resultado.eventos).toContain('tenant.creado');
      expect(resultado.eventos).toContain('sucursal.abierta');
      expect(resultado.locales).toBe(1); // la casa matriz

      // La siembra quedó agendada en el buzón (durable), con su tenant.
      const enBuzon = await ds.query(
        `SELECT event_name FROM outbox_events WHERE tenant_id = $1 ORDER BY created_at`,
        [tenantId],
      );
      const nombres = enBuzon.map((f: { event_name: string }) => f.event_name);
      expect(nombres.filter((n: string) => n === 'tenant.creado').length).toBeGreaterThanOrEqual(2);
      expect(nombres).toContain('sucursal.abierta');

      // Idempotencia de verdad: reparar DOS veces deja la misma siembra que
      // una — las cuentas del local no se duplican (el resto de los handlers
      // sigue el mismo contrato, documentado en el caso de uso).
      const cuentasAntes = await ds.query(
        `SELECT count(*)::int AS n FROM tesoreria_cajas WHERE tenant_id = $1`,
        [tenantId],
      );
      await TenantContext.run(tenantId, () => reparar.execute({ tenantId }));
      const cuentasDespues = await ds.query(
        `SELECT count(*)::int AS n FROM tesoreria_cajas WHERE tenant_id = $1`,
        [tenantId],
      );
      expect(cuentasDespues[0].n).toBe(cuentasAntes[0].n);
      expect(cuentasDespues[0].n).toBeGreaterThan(0);
    });
  });

  describe('el código de invitación se consume atómico (P5)', () => {
    it('dos canjes concurrentes del último uso: uno entra, el otro recibe "código agotado"', async () => {
      await app.app.get(CrearCodigoInvitacionUseCase).execute({
        codigo: 'ULTIMO-CUPO',
        usosMaximos: 1,
      });
      const canjear = app.app.get(CanjearCodigoInvitacionUseCase);

      const resultados = await Promise.allSettled([
        canjear.execute({ codigo: 'ULTIMO-CUPO' }),
        canjear.execute({ codigo: 'ULTIMO-CUPO' }),
      ]);

      const exitos = resultados.filter((r) => r.status === 'fulfilled');
      const fracasos = resultados.filter((r) => r.status === 'rejected');
      expect(exitos).toHaveLength(1);
      expect(fracasos).toHaveLength(1);
      expect((fracasos[0]).reason).toBeInstanceOf(
        CodigoInvitacionAgotadoException,
      );
      expect(
        (exitos[0] as PromiseFulfilledResult<{ usosRestantes: number }>).value.usosRestantes,
      ).toBe(0);

      // El contador no miente: un acceso entregado, un uso consumido.
      const [fila] = await ds.query(
        `SELECT usos, usos_maximos FROM tenancy_codigos_invitacion WHERE codigo = 'ULTIMO-CUPO'`,
      );
      expect(fila).toEqual({ usos: 1, usos_maximos: 1 });
    });
  });

  describe('los avisos no se duplican por lectura previa (P7)', () => {
    it('el mismo aviso creado dos veces EN PARALELO deja una sola fila, y el duplicado responde creada=false', async () => {
      const crear = app.app.get(CrearNotificacionUseCase);
      const aviso = {
        tenantId: app.tenantId,
        tipo: 'stock_bajo',
        titulo: 'Queda poca Coca 1,5L',
        referenciaId: 'ficha-coca:2026-08-26T03:00:00.000Z',
      };

      const [r1, r2] = await Promise.all([crear.execute(aviso), crear.execute(aviso)]);

      expect([r1.creada, r2.creada].sort()).toEqual([false, true]);
      const filas = await ds.query(
        `SELECT count(*)::int AS avisos FROM notificaciones_notificaciones
          WHERE tenant_id = $1 AND tipo = 'stock_bajo' AND referencia_id = $2`,
        [app.tenantId, aviso.referenciaId],
      );
      expect(filas[0].avisos).toBe(1);
    });

    it('el aviso de fin de prueba queda en el negocio correcto, nunca en el tenant fantasma', async () => {
      const tenantId = await registrarNegocio('prueba-vencida');
      // Cuatro días y no uno: desde O2 la prueba vence cuando pasan también
      // los días de gracia (3 por defecto).
      await ds.query(
        `UPDATE tenancy_tenants SET trial_hasta = now() - interval '4 days' WHERE id = $1`,
        [tenantId],
      );

      const { vencidos } = await app.app.get(VencerTrialsUseCase).execute();
      expect(vencidos).toBe(1);

      // El aviso "se terminó tu prueba gratis" está bajo SU negocio...
      const avisos = await ds.query(
        `SELECT tenant_id FROM notificaciones_notificaciones WHERE tipo = 'trial_por_vencer'`,
      );
      expect(avisos).toEqual([{ tenant_id: tenantId }]);
      // ...no hay nada bajo el centinela del contexto sin scope. Sale de la
      // constante y no escrito a mano: cuando el centinela cambió al uuid
      // nulo, un literal viejo acá habría pasado sin comprobar nada.
      expect(
        await ds.query(`SELECT 1 FROM notificaciones_notificaciones WHERE tenant_id = $1`, [
          SIN_TENANT,
        ]),
      ).toHaveLength(0);
      // ...y el trial-vencido quedó también en el buzón, con su tenant, en el
      // mismo commit que el cambio de estado (P6).
      expect(
        await ds.query(
          `SELECT 1 FROM outbox_events WHERE event_name = 'tenant.trial-vencido' AND tenant_id = $1`,
          [tenantId],
        ),
      ).toHaveLength(1);
    });
  });
});
