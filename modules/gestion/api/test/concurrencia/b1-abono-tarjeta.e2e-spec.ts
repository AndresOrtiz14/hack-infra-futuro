/**
 * B1 · EL ABONO DE TRANSBANK RECLAMA SU CLAVE ANTES DE MOVER PLATA (P5),
 * contra Postgres real.
 *
 * Antes del arreglo, la idempotencia era un `buscarPorClave` y después
 * escribir: dos requests verdaderamente en paralelo pasaban los dos en null y
 * la COMISIÓN se registraba como gasto dos veces (la transferencia la salvaba
 * su propia idempotencia) — "Transbank por cobrar" quedaba con menos plata de
 * la que corresponde y el libro de gastos tenía dos comisiones donde el portal
 * muestra una. Y sin carrera alguna: el proceso caído entre la comisión y el
 * registro del abono duplicaba la comisión al reintentar.
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  AppDePruebas,
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
} from '../utils/app-de-pruebas';
import { TENANT_ID_PRUEBA } from '../utils/variables-de-entorno';

describe('Concurrencia B1 · abono de Transbank (clave reclamada antes de mover plata)', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  let entorno: AppDePruebas;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    http = entorno.http;
  });

  beforeEach(async () => {
    await limpiarTablas(app);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  const sql = (texto: string, params: unknown[] = []) => app.get(DataSource).query(texto, params);

  const crearCuenta = async (nombre: string, tipo: string, saldoInicial = 0): Promise<string> => {
    const respuesta = await http.post('/cuentas').send({ nombre, tipo, saldoInicial });
    expect(respuesta.status).toBe(201);
    return respuesta.body.id;
  };

  const contarComisiones = async (): Promise<number> => {
    const [fila] = await sql(
      `SELECT count(*) AS comisiones FROM compras_gastos
        WHERE tenant_id = $1::uuid AND descripcion LIKE 'Comisión de la máquina de tarjetas%'`,
      [TENANT_ID_PRUEBA],
    );
    return Number(fila.comisiones);
  };

  const saldoDe = async (cuentaId: string): Promise<number> => {
    const [fila] = await sql(`SELECT saldo_actual FROM tesoreria_cajas WHERE id = $1`, [cuentaId]);
    return Number(fila.saldo_actual);
  };

  const registrarAbono = (origenId: string, destinoId: string, clave: string) =>
    http.post('/cuentas/abonos-tarjeta').send({
      montoAbonado: 90000,
      montoConciliado: 100000,
      fecha: '2026-08-26',
      origenId,
      destinoId,
      clave,
    });

  it('dos registros EN PARALELO con la misma clave dejan UNA transferencia y UNA comisión', async () => {
    const porCobrar = await crearCuenta('Transbank por cobrar', 'billetera_digital', 100000);
    const banco = await crearCuenta('Banco', 'banco', 0);

    const [a, b] = await Promise.all([
      registrarAbono(porCobrar, banco, 'abono-paralelo'),
      registrarAbono(porCobrar, banco, 'abono-paralelo'),
    ]);

    // Al menos uno entra; el otro devuelve lo ya registrado (201) o rebota con
    // "se está registrando" (409). Lo que no puede pasar es que entren dos.
    expect([a.status, b.status]).toContain(201);
    for (const r of [a, b]) {
      expect([201, 409]).toContain(r.status);
    }

    // UNA transferencia en el kardex, UNA comisión en compras, UN abono.
    const kardex = await sql(
      `SELECT count(*) AS filas FROM tesoreria_movimientos_caja WHERE referencia_id = 'abono-tarjeta:abono-paralelo:sale'`,
    );
    expect(Number(kardex[0].filas)).toBe(1);
    expect(await contarComisiones()).toBe(1);
    const abonos = await sql(`SELECT estado, gasto_id FROM tesoreria_abonos_tarjeta WHERE clave = 'abono-paralelo'`);
    expect(abonos).toHaveLength(1);
    expect(abonos[0].estado).toBe('registrado');
    expect(abonos[0].gasto_id).not.toBeNull();

    // Los saldos cuentan UNA sola comisión: 100.000 − 90.000 (abono) − 10.000
    // (comisión, descontada por gasto.registrado) = 0. Con la comisión doble,
    // "por cobrar" quedaba en −10.000.
    expect(await saldoDe(porCobrar)).toBe(0);
    expect(await saldoDe(banco)).toBe(90000);
  });

  /**
   * EL CORTE A MITAD DE CAMINO, el caso más probable (sin concurrencia): el
   * proceso murió con la transferencia hecha y la comisión registrada, pero el
   * abono sin completar. Con el reclamo previo la fila queda 'en-curso', y el
   * reintento con la misma clave COMPLETA en vez de duplicar — el gasto deriva
   * su id de la clave, así que la comisión es LA MISMA fila.
   */
  it('reintentar un abono que quedó en-curso completa sin duplicar la comisión', async () => {
    const porCobrar = await crearCuenta('Transbank por cobrar', 'billetera_digital', 100000);
    const banco = await crearCuenta('Banco', 'banco', 0);
    expect((await registrarAbono(porCobrar, banco, 'abono-cortado')).status).toBe(201);

    // El "crash": la fila vuelve al estado del reclamo, como si el proceso
    // hubiera muerto antes de guardar el abono terminado. `reclamado_en` va al
    // pasado porque un reclamo RECIÉN puesto es de alguien que está trabajando
    // y no se retoma (ver `g-abono-tarjeta.e2e-spec.ts`): el proceso muerto se
    // reconoce justamente porque su reclamo dejó de refrescarse.
    await sql(
      `UPDATE tesoreria_abonos_tarjeta
          SET estado = 'en-curso', gasto_id = NULL, reclamado_en = now() - interval '10 minutes'
        WHERE clave = 'abono-cortado'`,
    );

    const reintento = await registrarAbono(porCobrar, banco, 'abono-cortado');

    expect(reintento.status).toBe(201);
    expect(reintento.body.abono.estado).toBe('registrado');
    expect(reintento.body.abono.gastoId).not.toBeNull();
    expect(await contarComisiones()).toBe(1); // la misma fila, no una segunda
    const kardex = await sql(
      `SELECT count(*) AS filas FROM tesoreria_movimientos_caja WHERE referencia_id = 'abono-tarjeta:abono-cortado:sale'`,
    );
    expect(Number(kardex[0].filas)).toBe(1);
    expect(await saldoDe(porCobrar)).toBe(0);
    expect(await saldoDe(banco)).toBe(90000);
  });

  it('un rechazo antes de mover plata suelta el reclamo: la misma clave sirve al reintento corregido', async () => {
    const porCobrar = await crearCuenta('Transbank por cobrar', 'billetera_digital', 50000);
    const banco = await crearCuenta('Banco', 'banco', 0);

    // Más de lo que hay en "por cobrar": rebota ADENTRO del lock, sin mover nada.
    const rechazo = await http.post('/cuentas/abonos-tarjeta').send({
      montoAbonado: 90000,
      fecha: '2026-08-26',
      origenId: porCobrar,
      destinoId: banco,
      clave: 'abono-corregible',
    });
    expect(rechazo.status).toBe(409);
    const pegadas = await sql(`SELECT 1 FROM tesoreria_abonos_tarjeta WHERE clave = 'abono-corregible'`);
    expect(pegadas).toHaveLength(0); // el reclamo no quedó pegado

    // El reintento corregido, con la MISMA clave, entra.
    const corregido = await http.post('/cuentas/abonos-tarjeta').send({
      montoAbonado: 40000,
      fecha: '2026-08-26',
      origenId: porCobrar,
      destinoId: banco,
      clave: 'abono-corregible',
    });
    expect(corregido.status).toBe(201);
    expect(await saldoDe(banco)).toBe(40000);
  });
});
