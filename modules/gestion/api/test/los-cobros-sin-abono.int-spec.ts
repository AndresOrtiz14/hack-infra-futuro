/**
 * LOS COBROS PAGADOS QUE NUNCA DEJARON SU ABONO (#168 de la lista del 29-11).
 *
 * Del 23 al 26 de agosto, 18 cobros en efectivo quedaron pagados sin escribir
 * el abono en la cuenta de Consumidor final, que desde entonces "debe" esa
 * plata. La migración escribe los abonos que faltan, baja el saldo guardado de
 * la cuenta y no toca la caja. Acá se arma eso a mano contra Postgres real,
 * junto a los cobros que NO tiene que tocar, y se recorre ida y vuelta.
 */
import { INestApplication } from '@nestjs/common';
import { DataSource, QueryRunner } from 'typeorm';
import { AppDePruebas, cerrarApp, crearAppDePruebas, limpiarTablas } from './utils/app-de-pruebas';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { LosCobrosSinAbonoDejanSuAbono1788141680000 } from '@shared/infrastructure/nest/migrations/1788141680000-LosCobrosSinAbonoDejanSuAbono';

const AGOSTO = new Date('2026-08-23T15:10:00.000Z');
const nuevo = (): string => UniqueEntityId.crear().toString();

describe('La migración de los cobros sin abono (Postgres real)', () => {
  let app: INestApplication;
  let entorno: AppDePruebas;
  let dataSource: DataSource;
  const migracion = new LosCobrosSinAbonoDejanSuAbono1788141680000();

  const conRunner = async (accion: (runner: QueryRunner) => Promise<void>): Promise<void> => {
    const runner = dataSource.createQueryRunner();
    try {
      await accion(runner);
    } finally {
      await runner.release();
    }
  };

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    dataSource = app.get(DataSource);
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    // La migración ya corrió al levantar la app, sobre una base vacía: se
    // deshace para volver a correrla sobre los datos de cada prueba.
    await conRunner((runner) => migracion.down(runner));
  });

  afterEach(async () => {
    // La base queda migrada, como la encontró la suite que venga.
    const [{ existe }] = await dataSource.query<Array<{ existe: boolean }>>(
      `SELECT to_regclass('respaldo_abonos_de_cobro_repuestos') IS NOT NULL AS existe`,
    );
    if (!existe) await conRunner((runner) => migracion.up(runner));
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  /** La cuenta de Consumidor final, con su saldo guardado como lo deja el código. */
  async function cuenta(saldo: number): Promise<{ clienteId: string; cuentaId: string }> {
    const clienteId = nuevo();
    const cuentaId = nuevo();
    await dataSource.query(
      `INSERT INTO tesoreria_cuentas_corrientes (id, tenant_id, cliente_id, saldo_deudor) VALUES ($1, $2, $3, $4)`,
      [cuentaId, entorno.tenantId, clienteId, saldo],
    );
    return { clienteId, cuentaId };
  }

  async function movimiento(
    cuentaId: string,
    tipo: 'cargo' | 'abono',
    origen: string,
    referenciaId: string,
    monto: number,
    sucursalId: string | null = null,
  ): Promise<void> {
    await dataSource.query(
      `INSERT INTO tesoreria_movimientos_cta_cte (id, tenant_id, cuenta_corriente_id, tipo, monto, origen, referencia_id, fecha, sucursal_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [nuevo(), entorno.tenantId, cuentaId, tipo, monto, origen, referenciaId, AGOSTO, sucursalId],
    );
  }

  /** Una venta al contado que dejó su cargo en la cuenta, y su cobro con una imputación. */
  async function ventaCobrada(
    c: { clienteId: string; cuentaId: string },
    monto: number,
    cobro: { estado?: string; fechaPago?: Date; conAbono?: boolean; sucursalId?: string | null } = {},
  ): Promise<string> {
    const ventaId = nuevo();
    const cobroId = nuevo();
    await movimiento(c.cuentaId, 'cargo', 'venta', ventaId, monto, cobro.sucursalId ?? null);
    const fecha = cobro.fechaPago ?? AGOSTO;
    await dataSource.query(
      `INSERT INTO tesoreria_cobros (id, tenant_id, cliente_id, cuenta_destino_id, medio_pago, fecha, estado, fecha_pago)
       VALUES ($1, $2, $3, $4, 'efectivo', $5, $6, $5)`,
      [cobroId, entorno.tenantId, c.clienteId, nuevo(), fecha, cobro.estado ?? 'pagado'],
    );
    await dataSource.query(
      `INSERT INTO tesoreria_imputaciones_cobro (id, cobro_id, venta_id, monto) VALUES ($1, $2, $3, $4)`,
      [nuevo(), cobroId, ventaId, monto],
    );
    if (cobro.conAbono === true) await movimiento(c.cuentaId, 'abono', 'cobro', cobroId, monto);
    return cobroId;
  }

  /** El `cobro.registrado` del cobro en el buzón: fracasado o todavía esperando. */
  async function enElBuzon(cobroId: string, como: 'fracasado' | 'esperando', sucursalId: string | null = null): Promise<void> {
    await dataSource.query(
      `INSERT INTO outbox_events (tenant_id, aggregate_id, event_name, payload, occurred_on, attempts, fracasado_en, sucursal_id)
       VALUES ($1, $2, 'cobro.registrado', '{}'::jsonb, $3, 34, $4, $5)`,
      [entorno.tenantId, cobroId, AGOSTO, como === 'fracasado' ? AGOSTO : null, sucursalId],
    );
  }

  const saldo = async (cuentaId: string): Promise<number> =>
    Number(
      (await dataSource.query<Array<{ saldo_deudor: number }>>(`SELECT saldo_deudor FROM tesoreria_cuentas_corrientes WHERE id = $1`, [cuentaId]))[0]
        .saldo_deudor,
    );

  const abonosDe = (cobroId: string) =>
    dataSource.query<Array<{ tipo: string; origen: string; monto: number; fecha: Date; sucursal_id: string | null }>>(
      `SELECT tipo, origen, monto, fecha, sucursal_id FROM tesoreria_movimientos_cta_cte WHERE referencia_id = $1`,
      [cobroId],
    );

  const filasDeCaja = async (): Promise<number> =>
    Number((await dataSource.query<Array<{ n: string }>>(`SELECT count(*) AS n FROM tesoreria_movimientos_caja`))[0].n);

  it('al cobro pagado sin abono le escribe el que faltó y baja el saldo; el que ya lo tenía no cambia, y la caja no se toca', async () => {
    const local = nuevo();
    // Lo que debe hoy: los dos cargos, menos el abono del cobro que sí salió bien.
    const cf = await cuenta(4900 + 3000 - 3000);
    const sinAbono = await ventaCobrada(cf, 4900, { sucursalId: local });
    await enElBuzon(sinAbono, 'fracasado', local);
    const conAbono = await ventaCobrada(cf, 3000, { conAbono: true });

    await conRunner((runner) => migracion.up(runner));

    expect(await abonosDe(sinAbono)).toEqual([
      { tipo: 'abono', origen: 'cobro', monto: 4900, fecha: AGOSTO, sucursal_id: local },
    ]);
    expect(await abonosDe(conAbono)).toHaveLength(1);
    expect(await saldo(cf.cuentaId)).toBe(0);
    expect(await filasDeCaja()).toBe(0);
    expect(
      await dataSource.query(`SELECT cobro_id, monto FROM respaldo_abonos_de_cobro_repuestos`),
    ).toEqual([{ cobro_id: sinAbono, monto: 4900 }]);
  });

  it('no toca el cobro anulado, el de hace menos de un día ni el que el buzón todavía va a aplicar', async () => {
    const cf = await cuenta(2000 + 1000 + 1500);
    const anulado = await ventaCobrada(cf, 2000, { estado: 'anulado' });
    const deRecien = await ventaCobrada(cf, 1000, { fechaPago: new Date(Date.now() - 60 * 60 * 1000) });
    const esperando = await ventaCobrada(cf, 1500);
    await enElBuzon(esperando, 'esperando');

    await conRunner((runner) => migracion.up(runner));

    expect(await abonosDe(anulado)).toEqual([]);
    expect(await abonosDe(deRecien)).toEqual([]);
    expect(await abonosDe(esperando)).toEqual([]);
    expect(await saldo(cf.cuentaId)).toBe(4500);
  });

  it('la vuelta atrás borra solo los abonos que agregó y devuelve el saldo', async () => {
    const cf = await cuenta(4900 + 2300 + 3000 - 3000);
    const uno = await ventaCobrada(cf, 4900);
    const otro = await ventaCobrada(cf, 2300);
    const conAbono = await ventaCobrada(cf, 3000, { conAbono: true });
    await conRunner((runner) => migracion.up(runner));
    expect(await saldo(cf.cuentaId)).toBe(0);

    await conRunner((runner) => migracion.down(runner));

    expect(await abonosDe(uno)).toEqual([]);
    expect(await abonosDe(otro)).toEqual([]);
    expect(await abonosDe(conAbono)).toHaveLength(1);
    expect(await saldo(cf.cuentaId)).toBe(7200);
  });
});
