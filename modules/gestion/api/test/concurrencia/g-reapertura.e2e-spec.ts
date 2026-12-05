/**
 * G · LA REAPERTURA Y EL LOCAL DEL TURNO.
 *
 * Hallazgo de la revisión adversaria: `ReabrirCierreUseCase` solo pre-verifica
 * "turno abierto" por CUENTA, y delegaba el "uno por LOCAL" al índice único
 * parcial `UQ_tesoreria_cierre_abierto_por_local`, que es `WHERE sucursal_id IS
 * NOT NULL`. Un cierre LEGADO —anterior a que la apertura estampara el local;
 * los 28 de producción lo son— reabierto desde la vista consolidada nacía con
 * `sucursal_id` NULL: invisible para ese índice, podía convivir con otro turno
 * abierto del mismo local. Dos cajas abiertas donde solo cabe una.
 *
 * Y cuando el choque SÍ ocurría contra el índice por local, el traductor
 * buscaba al ganador solo por `cuenta_id`, no lo encontraba, y respondía "otra
 * caja de este local" con la fecha de ahora: mensaje degradado justo en el caso
 * que el índice existe para frenar.
 *
 * Se corre con base propia:
 *   DATABASE_URL_TEST=postgres://gestio:gestio_dev@localhost:5433/gestio_test_g \
 *     npx jest --config test/jest-e2e.config.js --runInBand test/concurrencia/g-
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { BcryptHashService } from '@modules/identidad/infrastructure/nest/bcrypt-hash.service';
import {
  AppDePruebas,
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  firmarTokenDePruebas,
  limpiarTablas,
} from '../utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA } from '../utils/variables-de-entorno';

describe('G — reabrir un turno sabe en qué local nace', () => {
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
    // La reapertura exige la clave de un admin; se le pone una conocida al
    // usuario de pruebas (`limpiarTablas` lo resiembra en cada test).
    const claveHash = await app.get(BcryptHashService).hashear('clave-g');
    await sql(`UPDATE identidad_usuarios SET password_hash = $1`, [claveHash]);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  const sql = (texto: string, params: unknown[] = []) => app.get(DataSource).query(texto, params);

  /**
   * Una sesión CONSOLIDADA: mismo token, sin `X-Sucursal`. Es el admin mirando
   * el negocio entero — desde donde `SucursalContext.filtro()` es null y el
   * turno reabierto nacía sin local.
   */
  const consolidado = () => {
    const agente = request(app.getHttpServer());
    const token = firmarTokenDePruebas(entorno.tenantId);
    return (url: string) =>
      agente.post(url).set('X-Tenant', entorno.tenantId).set('Authorization', `Bearer ${token}`);
  };

  const crearCuenta = async (nombre: string, tipo = 'caja'): Promise<string> => {
    const respuesta = await http.post('/cuentas').send({ nombre, tipo, saldoInicial: 0 });
    expect(respuesta.status).toBe(201);
    return respuesta.body.id;
  };

  /** Un turno abierto y cerrado por el camino normal (queda con su local estampado). */
  const turnoCerrado = async (cuentaId: string): Promise<string> => {
    const abierta = await http.post('/cierre-caja').send({ cuentaId, fecha: new Date().toISOString() });
    expect(abierta.status).toBe(201);
    expect((await http.patch(`/cierre-caja/${abierta.body.id}/cerrar`).send({ contado: 0 })).status).toBe(200);
    return abierta.body.id;
  };

  /** El cierre legado: como los que existían antes de que la apertura estampara el local. */
  const volverLegado = (cierreId: string) =>
    sql(`UPDATE tesoreria_cierres_caja SET sucursal_id = NULL WHERE id = $1`, [cierreId]);

  const turnosAbiertos = async (): Promise<number> => {
    const [fila] = await sql(
      `SELECT count(*) AS abiertos FROM tesoreria_cierres_caja WHERE tenant_id = $1 AND estado = 'abierto'`,
      [TENANT_ID_PRUEBA],
    );
    return Number(fila.abiertos);
  };

  it('un cierre LEGADO reabierto desde el consolidado hereda el local de su CAJA', async () => {
    const cuentaId = await crearCuenta('Caja mostrador');
    const cierreId = await turnoCerrado(cuentaId);
    await volverLegado(cierreId);

    const reabierto = await consolidado()(`/cierre-caja/${cierreId}/reabrir`).send({
      clave: 'clave-g',
      motivo: 'recontar',
    });

    expect(reabierto.status).toBe(201);
    const [nuevo] = await sql(`SELECT sucursal_id, estado FROM tesoreria_cierres_caja WHERE id = $1`, [
      reabierto.body.nuevoCierreId,
    ]);
    expect(nuevo.estado).toBe('abierto');
    // Antes: NULL — el turno quedaba fuera del índice único por local.
    expect(nuevo.sucursal_id).toBe(SUCURSAL_ID_PRUEBA);
  });

  it('reabrir un cierre LEGADO con otra caja del local ya abierta rebota, y nombra la caja que hay que cerrar', async () => {
    const caja1 = await crearCuenta('Caja 1');
    const caja2 = await crearCuenta('Caja 2');
    const cierreDeCaja1 = await turnoCerrado(caja1);
    await volverLegado(cierreDeCaja1);
    // El turno vivo del local, en la OTRA caja.
    expect((await http.post('/cierre-caja').send({ cuentaId: caja2, fecha: new Date().toISOString() })).status).toBe(
      201,
    );

    const reabierto = await consolidado()(`/cierre-caja/${cierreDeCaja1}/reabrir`).send({
      clave: 'clave-g',
      motivo: 'recontar',
    });

    // Antes: 201, y nacía un SEGUNDO turno abierto con sucursal_id NULL que el
    // índice por local no podía ver.
    expect(reabierto.status).toBe(409);
    expect(reabierto.body.code).toBe('CAJA_YA_ABIERTA');
    // El mensaje degradado ("otra caja de este local") era el otro síntoma.
    expect(reabierto.body.message).toContain('Caja 2');
    expect(await turnosAbiertos()).toBe(1);
    // Y el original NO quedó reemplazado: la transacción entera se fue.
    const [original] = await sql(`SELECT estado FROM tesoreria_cierres_caja WHERE id = $1`, [cierreDeCaja1]);
    expect(original.estado).toBe('cerrado');
  });

  it('un cierre sin local resoluble no se reabre: se pide entrar al local', async () => {
    // El caso extremo del legado: ni el cierre ni su cuenta tienen local (una
    // cuenta de banco, que es del negocio y no de un local), y la sesión mira
    // el consolidado. Dejar nacer ese turno es dejar entrar el fantasma.
    const banco = await crearCuenta('Banco', 'banco');
    const cierreId = randomUUID();
    await sql(
      `INSERT INTO tesoreria_cierres_caja
         (id, tenant_id, cuenta_id, sucursal_id, fecha, estado, saldo_al_abrir, cerrado_en,
          resumen_cobros, resumen_egresos, resumen_ventas_del_dia, resumen_saldo_inicial, resumen_saldo_final,
          lineas, sin_voucher, version)
       VALUES ($1, $2, $3, NULL, now() - interval '1 day', 'cerrado', 0, now() - interval '1 day',
               0, 0, 0, 0, 0, '[]'::jsonb, false, 1)`,
      [cierreId, TENANT_ID_PRUEBA, banco],
    );

    const reabierto = await consolidado()(`/cierre-caja/${cierreId}/reabrir`).send({
      clave: 'clave-g',
      motivo: 'recontar',
    });

    expect(reabierto.status).toBe(409);
    expect(reabierto.body.code).toBe('CIERRE_SIN_LOCAL');
    expect(await turnosAbiertos()).toBe(0);
  });
});
