/**
 * B1 · LA CONFIGURACIÓN DE LA CAJA CONTRA LA PLATA EN MOVIMIENTO, contra
 * Postgres real (pruebas 4 y 5 del informe de concurrencia).
 *
 * Lo que acá se ejercita con `Promise.all` no se puede probar en memoria: son
 * dos transacciones de verdad disputándose la misma fila. Antes del arreglo:
 *  - guardar configuración era un `save()` de la fila entera y PISABA el saldo
 *    con la foto vieja (el kardex quedaba mintiendo desde ahí);
 *  - desactivar una caja que era destino de un medio pasaba sin chistar (el
 *    estado que dejó 15 cobros por $53.391 sin entrar a ninguna caja el 23-08).
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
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

describe('Concurrencia B1 · configuración de cajas vs plata en movimiento', () => {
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

  const saldoYKardex = async (cuentaId: string) => {
    const [fila] = await sql(
      `SELECT c.saldo_actual,
              COALESCE((SELECT SUM(m.delta) FROM tesoreria_movimientos_caja m WHERE m.cuenta_id = c.id), 0) AS suma_kardex
         FROM tesoreria_cajas c WHERE c.id = $1`,
      [cuentaId],
    );
    return { saldo: Number(fila.saldo_actual), kardex: Number(fila.suma_kardex) };
  };

  /**
   * PRUEBA 4 DEL INFORME: un cobro y un cambio de tope EN PARALELO terminan
   * con `saldo_actual` igual a la suma del kardex. Antes: el guardado del tope
   * reescribía la fila entera con el saldo con que la había leído, la plata
   * del cobro desaparecía del saldo, y el siguiente movimiento encadenaba su
   * `saldo_resultante` desde el número malo.
   */
  it('cambiar el tope mientras entran cobros nunca deja el saldo distinto del kardex', async () => {
    const cuentaId = await crearCuenta({ saldoInicial: 10000 });
    const RONDAS = 12;
    for (let i = 0; i < RONDAS; i++) {
      const [cobro, tope] = await Promise.all([
        http.post(`/cuentas/${cuentaId}/movimientos`).send({
          delta: 1000,
          concepto: `Cobro mostrador ${i}`,
          medioPago: 'efectivo',
          referenciaId: `b1-carrera:${i}`,
        }),
        http.patch(`/cuentas/${cuentaId}/topes`).send({ topeDeEfectivo: 100000 + i }),
      ]);
      expect(cobro.status).toBe(201);
      expect([200, 201]).toContain(tope.status);
    }

    const { saldo, kardex } = await saldoYKardex(cuentaId);
    expect(saldo).toBe(kardex); // el invariante que el save() de la fila entera rompía
    expect(saldo).toBe(10000 + RONDAS * 1000);
    // Y la configuración también quedó: no se arregló el saldo apagando el tope.
    const consultada = await http.get(`/cuentas/${cuentaId}`);
    expect(consultada.body.topeDeEfectivo).toBe(100000 + RONDAS - 1);
  });

  it('elegir cuenta principal en paralelo con cobros tampoco pisa el saldo (pisaba DOS cuentas de una)', async () => {
    // `elegir principal` reescribía la nueva Y la anterior con saldos de un
    // listado aún más viejo. Acá se alternan la marca y los cobros sobre las
    // dos cuentas a la vez.
    const claveHash = await app.get(BcryptHashService).hashear('clave-b1');
    await sql(`UPDATE identidad_usuarios SET password_hash = $1`, [claveHash]);

    const primera = await crearCuenta({ nombre: 'Caja 1', saldoInicial: 5000 });
    const segunda = await crearCuenta({ nombre: 'Caja 2', saldoInicial: 5000 });

    for (let i = 0; i < 6; i++) {
      const objetivo = i % 2 === 0 ? primera : segunda;
      const [cobro1, cobro2, principal] = await Promise.all([
        http.post(`/cuentas/${primera}/movimientos`).send({
          delta: 700,
          concepto: `Cobro c1 ${i}`,
          medioPago: 'efectivo',
          referenciaId: `b1-ppal-c1:${i}`,
        }),
        http.post(`/cuentas/${segunda}/movimientos`).send({
          delta: 900,
          concepto: `Cobro c2 ${i}`,
          medioPago: 'efectivo',
          referenciaId: `b1-ppal-c2:${i}`,
        }),
        http.patch(`/cuentas/${objetivo}/principal`).send({ clave: 'clave-b1' }),
      ]);
      expect(cobro1.status).toBe(201);
      expect(cobro2.status).toBe(201);
      expect([200, 201]).toContain(principal.status);
    }

    for (const cuentaId of [primera, segunda]) {
      const { saldo, kardex } = await saldoYKardex(cuentaId);
      expect(saldo).toBe(kardex);
    }
    expect((await saldoYKardex(primera)).saldo).toBe(5000 + 6 * 700);
    expect((await saldoYKardex(segunda)).saldo).toBe(5000 + 6 * 900);
  });

  /**
   * El cruce desactivar vs cobro: cualquiera de los dos puede ganar, pero
   * NUNCA puede quedar una cuenta desactivada con plata adentro ni un saldo
   * distinto del kardex. Antes, desactivar escribía literalmente
   * `saldo_actual = 0` (el dominio exige $0, así que la foto vieja era 0) y se
   * llevaba puesto el cobro que entró en la ventana.
   */
  it('desactivar mientras entra un cobro: gana uno solo y la plata nunca desaparece', async () => {
    for (let i = 0; i < 6; i++) {
      const cuentaId = await crearCuenta({ nombre: `Caja cruce ${i}` });
      const [cobro, baja] = await Promise.all([
        http.post(`/cuentas/${cuentaId}/movimientos`).send({
          delta: 8000,
          concepto: 'Cobro en la ventana',
          medioPago: 'efectivo',
          referenciaId: `b1-cruce:${i}`,
        }),
        http.patch(`/cuentas/${cuentaId}/desactivar`).send({ clave: CLAVE_DE_ADMIN_E2E }),
      ]);
      // Los resultados válidos: cobro 201 + baja 409 (CUENTA_CON_SALDO), o
      // baja 200 + cobro 409/422 (cuenta inactiva). Lo inválido es el silencio.
      expect([201, 409, 422]).toContain(cobro.status);
      expect([200, 409]).toContain(baja.status);

      const [fila] = await sql(`SELECT activa FROM tesoreria_cajas WHERE id = $1`, [cuentaId]);
      const { saldo, kardex } = await saldoYKardex(cuentaId);
      expect(saldo).toBe(kardex);
      if (fila.activa === false) {
        expect(saldo).toBe(0); // una cuenta apagada jamás se lleva plata
      }
    }
  });

  /**
   * PRUEBA 5 DEL INFORME: desactivar una caja que es destino de un medio falla
   * con un error de negocio que NOMBRA el medio (y el local). Es la
   * verificación inversa que faltó el 23-08. No necesita carrera.
   */
  it('desactivar una caja que recibe el efectivo rebota nombrando el medio y la sucursal', async () => {
    const cajaDestino = await crearCuenta({ nombre: 'Caja del efectivo' });
    const guardado = await http
      .put('/cuentas/destino-por-medio')
      .send({ destinos: [{ medio: 'efectivo', cuentaId: cajaDestino }] });
    expect(guardado.status).toBe(200);

    const rechazo = await http.patch(`/cuentas/${cajaDestino}/desactivar`).send({ clave: CLAVE_DE_ADMIN_E2E });
    expect(rechazo.status).toBe(409);
    expect(rechazo.body.code).toBe('CUENTA_ES_DESTINO_DE_MEDIO');
    expect(rechazo.body.message).toContain('el efectivo');
    expect(rechazo.body.message).toContain('Casa matriz');
    expect((await http.get(`/cuentas/${cajaDestino}`)).body.activa).toBe(true);

    // Reasignado el destino a otra caja, la baja pasa.
    const otraCaja = await crearCuenta({ nombre: 'Caja nueva' });
    await http.put('/cuentas/destino-por-medio').send({ destinos: [{ medio: 'efectivo', cuentaId: otraCaja }] });
    expect((await http.patch(`/cuentas/${cajaDestino}/desactivar`).send({ clave: CLAVE_DE_ADMIN_E2E })).status).toBe(200);
  });

  it('eliminar con la clave del jefe tampoco se salta la regla del destino', async () => {
    const claveHash = await app.get(BcryptHashService).hashear('clave-b1');
    await sql(`UPDATE identidad_usuarios SET password_hash = $1`, [claveHash]);

    const cajaDestino = await crearCuenta({ nombre: 'Caja del efectivo' });
    await http.put('/cuentas/destino-por-medio').send({ destinos: [{ medio: 'efectivo', cuentaId: cajaDestino }] });

    const rechazo = await http.post(`/cuentas/${cajaDestino}/eliminacion`).send({ clave: 'clave-b1' });
    expect(rechazo.status).toBe(409);
    expect(rechazo.body.code).toBe('CUENTA_ES_DESTINO_DE_MEDIO');
  });

  /**
   * EL ESPEJO: guardar el mapa apuntando a una caja que se está desactivando
   * en ese mismo instante. Los dos toman el lock de la fila de la caja, así
   * que gana uno solo: jamás queda el mapa apuntando a una caja apagada.
   */
  it('guardar destino y desactivar la misma caja a la vez: nunca queda un destino apuntando a una caja apagada', async () => {
    for (let i = 0; i < 6; i++) {
      const caja = await crearCuenta({ nombre: `Caja espejo ${i}` });
      const [guardado, baja] = await Promise.all([
        http.put('/cuentas/destino-por-medio').send({ destinos: [{ medio: 'efectivo', cuentaId: caja }] }),
        http.patch(`/cuentas/${caja}/desactivar`).send({ clave: CLAVE_DE_ADMIN_E2E }),
      ]);
      // El guardado puede entrar (200) o rebotar: 422 si el pre-chequeo o la
      // re-verificación bajo lock lo ven apagado, 404 si ya "no existe".
      expect([200, 404, 422]).toContain(guardado.status);
      expect([200, 409]).toContain(baja.status);

      const [fila] = await sql(`SELECT activa FROM tesoreria_cajas WHERE id = $1`, [caja]);
      const usos = await sql(`SELECT 1 FROM tesoreria_destino_por_medio WHERE cuenta_id = $1`, [caja]);
      if (fila.activa === false) {
        expect(usos).toHaveLength(0); // el estado del 23-08, irrepresentable
      }
      // Limpieza para la vuelta siguiente: el mapa es un reemplazo completo.
      await http.put('/cuentas/destino-por-medio').send({ destinos: [] });
    }
  });

  it('desactivar una caja ya desactivada sigue siendo inofensivo, y el mapa rechaza una caja apagada', async () => {
    const caja = await crearCuenta({ nombre: 'Caja apagada' });
    expect((await http.patch(`/cuentas/${caja}/desactivar`).send({ clave: CLAVE_DE_ADMIN_E2E })).status).toBe(200);
    expect((await http.patch(`/cuentas/${caja}/desactivar`).send({ clave: CLAVE_DE_ADMIN_E2E })).status).toBe(200); // idempotente

    const rechazo = await http
      .put('/cuentas/destino-por-medio')
      .send({ destinos: [{ medio: 'efectivo', cuentaId: caja }] });
    expect(rechazo.status).toBe(422);
    expect(rechazo.body.code).toBe('DESTINO_POR_MEDIO_INVALIDO');
  });
  /**
   * PAGAR DOS GASTOS DEL CAJÓN A LA VEZ. El saldo se revisaba afuera del lock
   * y el descuento lo hacía después el gasto por su cuenta: con $50.000 en el
   * cajón, dos gastos de $30.000 al mismo tiempo pasaban los dos y el cajón
   * quedaba en menos $10.000. Ahora la revisión y el descuento van juntos
   * bajo el lock de la fila: entra uno solo.
   */
  it('dos gastos del cajón a la vez por más de lo que hay: entra uno solo y el cajón nunca queda negativo', async () => {
    const caja = await crearCuenta({ nombre: 'Caja gastos', saldoInicial: 50000 });
    await new Promise((r) => setTimeout(r, 30));
    expect((await http.post('/cierre-caja').send({ cuentaId: caja })).status).toBe(201);
    const categoria = ((await http.post('/categorias-gasto').send({ nombre: 'Mercadería' })).body as { id: string }).id;

    const respuestas = await Promise.all(
      [1, 2, 3].map((i) =>
        http.post(`/cuentas/${caja}/gastos-del-cajon`).send({
          monto: 30000,
          categoriaId: categoria,
          descripcion: `Pan ${i}`,
          claveDeGasto: `b1-gasto:${i}`,
        }),
      ),
    );

    expect(respuestas.filter((r) => r.status === 201)).toHaveLength(1);
    for (const r of respuestas.filter((x) => x.status !== 201)) expect(r.status).toBe(422);
    const { saldo, kardex } = await saldoYKardex(caja);
    expect(saldo).toBe(kardex);
    expect(saldo).toBe(20000);
    const gastos = (await sql(`SELECT 1 FROM compras_gastos WHERE cuenta_id = $1`, [caja])) as unknown[];
    expect(gastos).toHaveLength(1);
  });

  /**
   * UN TRASPASO QUE NO PUEDE ESCRIBIR LA ENTRADA NO ESCRIBE NADA. Si la fila
   * de entrada perdía el reclamo de su referencia, la transacción terminaba
   * igual y se commiteaba la salida sola: el kardex del origen decía que salió
   * plata que el saldo nunca descontó, y el reintento lo daba por hecho.
   */
  it('si la entrada de un traspaso choca, no queda la salida suelta en el kardex', async () => {
    const banco = await crearCuenta({ nombre: 'Banco', tipo: 'banco', saldoInicial: 100000 });
    const chica = await crearCuenta({ nombre: 'Caja chica', saldoInicial: 0 });
    const otra = await crearCuenta({ nombre: 'Otra cuenta', tipo: 'banco', saldoInicial: 0 });
    // La referencia de la entrada ya la tiene otra cuenta.
    expect(
      (await http.post(`/cuentas/${otra}/movimientos`).send({ delta: 1, concepto: 'x', referenciaId: 'levantada:traspaso:b1-t:entra' })).status,
    ).toBe(201);

    await http
      .post('/cuentas/transferencias')
      .send({ origenId: banco, destinoId: chica, monto: 20000, motivo: 'Sencillo', claveDeTransferencia: 'b1-t' });

    const salidas = (await sql(`SELECT 1 FROM tesoreria_movimientos_caja WHERE referencia_id = $1`, ['levantada:traspaso:b1-t:sale'])) as unknown[];
    expect(salidas).toHaveLength(0);
    for (const cuenta of [banco, chica]) {
      const { saldo, kardex } = await saldoYKardex(cuenta);
      expect(saldo).toBe(kardex);
    }
  });
});
