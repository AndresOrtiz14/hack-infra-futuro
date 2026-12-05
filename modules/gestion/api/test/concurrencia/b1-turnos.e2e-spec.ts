/**
 * B1 · LOS TURNOS DE CAJA CONTRA POSTGRES REAL (prueba 6 del informe y el
 * nudo de defectos de abrir/cerrar/reabrir).
 *
 * Antes del arreglo: dos aperturas simultáneas creaban DOS turnos (el día se
 * contabilizaba dos veces); abrir sobre una caja apagada pasaba; la hora la
 * mandaba el navegador; el cierre era un upsert sin versión (dos cierres del
 * mismo turno se pisaban); y la reapertura eran dos transacciones sueltas.
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { BcryptHashService } from '@modules/identidad/infrastructure/nest/bcrypt-hash.service';
import {
  AppDePruebas,
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
  CLAVE_DE_ADMIN_E2E,
  conClaveDeAdminE2E,
} from '../utils/app-de-pruebas';
import { TENANT_ID_PRUEBA } from '../utils/variables-de-entorno';

describe('Concurrencia B1 · turnos de caja (abrir, cerrar, reabrir)', () => {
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
    await conClaveDeAdminE2E(app);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  const sql = (texto: string, params: unknown[] = []) => app.get(DataSource).query(texto, params);

  const crearCuenta = async (overrides: Partial<Record<string, unknown>> = {}): Promise<string> => {
    const respuesta = await http.post('/cuentas').send({ nombre: 'Caja mostrador', tipo: 'caja', ...overrides });
    expect(respuesta.status).toBe(201);
    return respuesta.body.id;
  };

  /** Como el front: manda `fecha` (que el servidor ahora ignora a propósito). */
  const abrir = (cuentaId: string, fecha = new Date().toISOString()) =>
    http.post('/cierre-caja').send({ cuentaId, fecha });

  const turnosAbiertos = async (): Promise<number> => {
    const [fila] = await sql(
      `SELECT count(*) AS abiertos FROM tesoreria_cierres_caja WHERE tenant_id = $1 AND estado = 'abierto'`,
      [TENANT_ID_PRUEBA],
    );
    return Number(fila.abiertos);
  };

  /**
   * PRUEBA 6 DEL INFORME: dos aperturas simultáneas sobre la misma caja — una
   * gana y la otra recibe el error de negocio. Antes quedaban DOS turnos
   * abiertos, cada uno con su foto, y los dos cierres contaban los mismos
   * cobros del día.
   */
  it('dos aperturas simultáneas sobre la misma caja: una gana, la otra recibe CAJA_YA_ABIERTA', async () => {
    const cuentaId = await crearCuenta({ saldoInicial: 5000 });

    const [a, b] = await Promise.all([abrir(cuentaId), abrir(cuentaId)]);

    expect([a.status, b.status].sort()).toEqual([201, 409]);
    const perdedor = a.status === 409 ? a : b;
    expect(perdedor.body.code).toBe('CAJA_YA_ABIERTA');
    expect(perdedor.body.message).toContain('Caja mostrador');
    expect(await turnosAbiertos()).toBe(1);
  });

  it('dos aperturas simultáneas sobre DOS cajas del mismo local: el local admite un solo turno', async () => {
    const caja1 = await crearCuenta({ nombre: 'Caja 1' });
    const caja2 = await crearCuenta({ nombre: 'Caja 2' });

    const [a, b] = await Promise.all([abrir(caja1), abrir(caja2)]);

    expect([a.status, b.status].sort()).toEqual([201, 409]);
    expect((a.status === 409 ? a : b).body.code).toBe('CAJA_YA_ABIERTA');
    expect(await turnosAbiertos()).toBe(1);
  });

  it('abrir sobre una caja apagada rebota, sin necesidad de ninguna carrera', async () => {
    const cuentaId = await crearCuenta();
    expect((await http.patch(`/cuentas/${cuentaId}/desactivar`).send({ clave: CLAVE_DE_ADMIN_E2E })).status).toBe(200);

    const respuesta = await abrir(cuentaId);

    // Antes esto abría el turno igual (nadie miraba `activa`): quedaba un
    // turno vivo sobre una caja que no salía en ninguna lista.
    expect(respuesta.status).toBe(409);
    expect(respuesta.body.code).toBe('CUENTA_INACTIVA');
    expect(await turnosAbiertos()).toBe(0);
  });

  it('la hora de apertura la pone el SERVIDOR: el reloj atrasado de la tablet ya no infla el arqueo', async () => {
    const cuentaId = await crearCuenta({ saldoInicial: 50000 });

    // La tablet con el reloj en 2020: antes esa fecha quedaba como apertura y
    // el arqueo volvía a sumar TODO lo anterior (el saldo inicial incluido),
    // que ya estaba adentro de la foto — sobrante fantasma de $50.000.
    const abierta = await abrir(cuentaId, '2020-01-01T00:00:00.000Z');
    expect(abierta.status).toBe(201);
    expect(abierta.body.saldoAlAbrir).toBe(50000);

    const [fila] = await sql(`SELECT fecha, sucursal_id, saldo_al_abrir FROM tesoreria_cierres_caja WHERE id = $1`, [
      abierta.body.id,
    ]);
    expect(Math.abs(Date.now() - new Date(fila.fecha).getTime())).toBeLessThan(15000);
    expect(fila.sucursal_id).not.toBeNull(); // el turno queda anclado a su local
    expect(Number(fila.saldo_al_abrir)).toBe(50000);

    // Y el arqueo en vivo parte limpio: nada anterior a la apertura se cuenta.
    const arqueo = await http.get(`/cierre-caja/${abierta.body.id}/arqueo`);
    expect(arqueo.body.entradasEfectivo).toBe(0);
    expect(arqueo.body.saldoInicial).toBe(50000);
  });

  it('desactivar la caja mientras se le abre el turno: el cruce lo gana uno solo', async () => {
    for (let i = 0; i < 6; i++) {
      const cuentaId = await crearCuenta({ nombre: `Caja cruce ${i}` });
      const [apertura, baja] = await Promise.all([abrir(cuentaId), http.patch(`/cuentas/${cuentaId}/desactivar`).send({ clave: CLAVE_DE_ADMIN_E2E })]);
      expect([201, 409]).toContain(apertura.status);
      expect([200, 409]).toContain(baja.status);

      // El estado imposible (el de los once días sin poder abrir ni cerrar
      // caja): caja apagada CON turno abierto. No puede quedar nunca.
      const [fila] = await sql(
        `SELECT c.activa,
                (SELECT count(*) FROM tesoreria_cierres_caja t WHERE t.cuenta_id = c.id AND t.estado = 'abierto') AS abiertos
           FROM tesoreria_cajas c WHERE c.id = $1`,
        [cuentaId],
      );
      if (fila.activa === false) {
        expect(Number(fila.abiertos)).toBe(0);
      }
      // Se cierra el turno si quedó abierto, para no bloquear la vuelta siguiente.
      if (Number(fila.abiertos) > 0) {
        const turno = await http.get('/cierre-caja/abierta');
        expect((await http.patch(`/cierre-caja/${turno.body.id}/cerrar`).send({ contado: 0 })).status).toBe(200);
      }
    }
  });

  /**
   * EL CIERRE CON VERSIÓN (P4): cerrar dos veces el mismo turno — el segundo
   * recibe "este turno ya se cerró" y NO pisa el arqueo del primero. Antes los
   * dos grababan (upsert de la fila entera), quedaba el conteo del último y
   * salían dos avisos de caja cerrada.
   */
  it('dos cierres simultáneos del mismo turno: uno graba, el otro recibe que ya se cerró, y hay UN solo aviso', async () => {
    const cuentaId = await crearCuenta({ saldoInicial: 5000 });
    const abierta = await abrir(cuentaId);
    expect(abierta.status).toBe(201);

    const [a, b] = await Promise.all([
      http.patch(`/cierre-caja/${abierta.body.id}/cerrar`).send({ contado: 5000 }),
      http.patch(`/cierre-caja/${abierta.body.id}/cerrar`).send({ contado: 7777 }),
    ]);

    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const ganador = a.status === 200 ? a : b;
    const perdedor = a.status === 200 ? b : a;
    expect(['CIERRE_YA_CERRADO', 'CIERRE_MODIFICADO']).toContain(perdedor.body.code);

    // El arqueo grabado es EL DEL GANADOR, no el del que commiteó último.
    const [fila] = await sql(
      `SELECT estado, resumen_saldo_final FROM tesoreria_cierres_caja WHERE id = $1`,
      [abierta.body.id],
    );
    expect(fila.estado).toBe('cerrado');
    expect(Number(fila.resumen_saldo_final)).toBe(ganador.body.contado);

    // Y caja.cerrada salió UNA vez: el dueño recibe un aviso, no dos.
    const eventos = await sql(
      `SELECT count(*) AS avisos FROM outbox_events WHERE aggregate_id = $1 AND event_name = 'caja.cerrada'`,
      [abierta.body.id],
    );
    expect(Number(eventos[0].avisos)).toBe(1);
  });

  it('cerrar un turno que otro acaba de cerrar (sin carrera) dice que ya se cerró', async () => {
    const cuentaId = await crearCuenta({ saldoInicial: 5000 });
    const abierta = await abrir(cuentaId);
    expect((await http.patch(`/cierre-caja/${abierta.body.id}/cerrar`).send({ contado: 5000 })).status).toBe(200);

    const repetido = await http.patch(`/cierre-caja/${abierta.body.id}/cerrar`).send({ contado: 4000 });
    expect(repetido.status).toBe(409);
    expect(repetido.body.code).toBe('CIERRE_YA_CERRADO');
  });

  /**
   * LA REAPERTURA EN UNA TRANSACCIÓN (P4): dos reaperturas simultáneas del
   * mismo cierre — una gana, la otra rebota, y queda UN solo turno nuevo.
   * Antes las dos pasaban la validación (leída sin lock) y nacían DOS turnos
   * abiertos, uno de ellos huérfano y bloqueando el local.
   */
  it('dos reaperturas simultáneas del mismo cierre dejan UN solo turno nuevo', async () => {
    const claveHash = await app.get(BcryptHashService).hashear('clave-b1');
    await sql(`UPDATE identidad_usuarios SET password_hash = $1`, [claveHash]);

    const cuentaId = await crearCuenta({ saldoInicial: 5000 });
    const abierta = await abrir(cuentaId);
    expect((await http.patch(`/cierre-caja/${abierta.body.id}/cerrar`).send({ contado: 5000 })).status).toBe(200);

    const reabrirTurno = () =>
      http.post(`/cierre-caja/${abierta.body.id}/reabrir`).send({ clave: 'clave-b1', motivo: 'volver a contar' });
    const [a, b] = await Promise.all([reabrirTurno(), reabrirTurno()]);

    // El perdedor recibe 422 CIERRE_NO_REABRIBLE ("ya fue reabierto") si llegó
    // después del commit del ganador, o 409 CAJA_YA_ABIERTA si chocó contra el
    // índice de turno único. Ganar los dos es lo único imposible.
    const statuses = [a.status, b.status].sort();
    expect(statuses[0]).toBe(201);
    expect([409, 422]).toContain(statuses[1]);
    const perdedor = a.status === 201 ? b : a;
    expect(['CIERRE_NO_REABRIBLE', 'CAJA_YA_ABIERTA', 'CIERRE_MODIFICADO']).toContain(perdedor.body.code);
    expect(await turnosAbiertos()).toBe(1);

    // El original quedó reemplazado apuntando al turno del GANADOR.
    const ganador = a.status === 201 ? a : b;
    const [original] = await sql(`SELECT estado, reemplazado_por FROM tesoreria_cierres_caja WHERE id = $1`, [
      abierta.body.id,
    ]);
    expect(original.estado).toBe('reemplazado');
    expect(original.reemplazado_por).toBe(ganador.body.nuevoCierreId);

    // Y reabrirlo por tercera vez, ya sin carrera, rebota con el error de siempre.
    const tercero = await reabrirTurno();
    expect([409, 422]).toContain(tercero.status);
    expect(['CIERRE_NO_REABRIBLE', 'CAJA_YA_ABIERTA']).toContain(tercero.body.code);
  });

  /**
   * EL ARQUEO CON CORTE (P2): lo que entra DESPUÉS de la hora del cierre cae
   * entero del lado del turno siguiente. Antes la consulta no tenía tope de
   * arriba y un cobro que entraba mientras se guardaba el cierre quedaba
   * dentro del rango pero fuera del conteo: sobrante fantasma anotado al
   * cajero.
   */
  it('el cierre no cuenta un movimiento posterior a su hora de corte', async () => {
    const cuentaId = await crearCuenta({ saldoInicial: 5000 });
    const abierta = await abrir(cuentaId);
    await http.post(`/cuentas/${cuentaId}/movimientos`).send({
      delta: 5000,
      concepto: 'Cobro del turno',
      medioPago: 'efectivo',
      referenciaId: 'b1-corte:dentro',
    });
    // Un movimiento fechado DESPUÉS del corte (un minuto en el futuro), como
    // el cobro que se commitea mientras el cierre se está guardando.
    await sql(
      `INSERT INTO tesoreria_movimientos_caja
         (id, tenant_id, cuenta_id, sucursal_id, delta, concepto, saldo_resultante, fecha, medio_pago, referencia_id)
       VALUES ($1, $2, $3, NULL, 7777, 'Cobro que entra durante el cierre', 17777, now() + interval '1 minute', 'efectivo', 'b1-corte:despues')`,
      [randomUUID(), TENANT_ID_PRUEBA, cuentaId],
    );

    const cerrada = await http.patch(`/cierre-caja/${abierta.body.id}/cerrar`).send({ contado: 10000 });

    expect(cerrada.status).toBe(200);
    // El cajero contó exactamente lo del turno: sin corte, el 7777 futuro se
    // colaba en el esperado y esto daba descuadre -7777.
    expect(cerrada.body.descuadre).toBe(0);
    const [fila] = await sql(`SELECT resumen_cobros FROM tesoreria_cierres_caja WHERE id = $1`, [abierta.body.id]);
    expect(Number(fila.resumen_cobros)).toBe(5000);
  });

  it('el turno que nace de una reapertura hereda el LOCAL del original (el índice por local lo sigue cubriendo)', async () => {
    const claveHash = await app.get(BcryptHashService).hashear('clave-b1');
    await sql(`UPDATE identidad_usuarios SET password_hash = $1`, [claveHash]);
    const cuentaId = await crearCuenta({ saldoInicial: 0 });
    const abierta = await abrir(cuentaId);
    await http.patch(`/cierre-caja/${abierta.body.id}/cerrar`).send({ contado: 0 });
    const reabierto = await http
      .post(`/cierre-caja/${abierta.body.id}/reabrir`)
      .send({ clave: 'clave-b1', motivo: 'recontar' });
    expect(reabierto.status).toBe(201);

    const [original] = await sql(`SELECT sucursal_id FROM tesoreria_cierres_caja WHERE id = $1`, [abierta.body.id]);
    const [nuevo] = await sql(`SELECT sucursal_id, estado FROM tesoreria_cierres_caja WHERE id = $1`, [
      reabierto.body.nuevoCierreId,
    ]);
    expect(nuevo.estado).toBe('abierto');
    expect(nuevo.sucursal_id).toBe(original.sucursal_id);
    expect(nuevo.sucursal_id).not.toBeNull();
  });
});
