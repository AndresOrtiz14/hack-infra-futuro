/**
 * G · EL ABONO DE TRANSBANK: EL RECLAMO VIVO Y EL FANTASMA DEL LISTADO.
 *
 * Dos hallazgos de la revisión adversaria sobre `feat/regularizar-concurrencia`,
 * los dos contra Postgres real:
 *
 * 1. El claim solo no cubría al duplicado MÁS común. `reclamar()` es un INSERT
 *    autocommit: apenas A reclama, la fila 'en-curso' es visible. B —el segundo
 *    toque del doble clic, 300 ms después, mientras A todavía transfiere y
 *    registra el gasto— la veía y SEGUÍA DE LARGO por el camino de "retomar lo
 *    que quedó a medias", corriendo el flujo entero en paralelo. Y si B rebotaba,
 *    su `liberar()` borraba el reclamo VIVO de A.
 * 2. Un 'en-curso' que se murió antes de mover plata quedaba para siempre y
 *    aparecía en la conciliación como un abono con monto por el que no pasó un
 *    peso.
 *
 * Se corre con base propia:
 *   DATABASE_URL_TEST=postgres://gestio:gestio_dev@localhost:5433/gestio_test_g \
 *     npx jest --config test/jest-e2e.config.js --runInBand test/concurrencia/g-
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

describe('G — el abono de Transbank (reclamo vivo, reclamo muerto y el listado)', () => {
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

  const saldoDe = async (cuentaId: string): Promise<number> => {
    const [fila] = await sql(`SELECT saldo_actual FROM tesoreria_cajas WHERE id = $1`, [cuentaId]);
    return Number(fila.saldo_actual);
  };

  const contarComisiones = async (): Promise<number> => {
    const [fila] = await sql(
      `SELECT count(*) AS comisiones FROM compras_gastos
        WHERE tenant_id = $1::uuid AND descripcion LIKE 'Comisión de la máquina de tarjetas%'`,
      [TENANT_ID_PRUEBA],
    );
    return Number(fila.comisiones);
  };

  const registrarAbono = (origenId: string, destinoId: string, clave: string, montoAbonado = 90000) =>
    http.post('/cuentas/abonos-tarjeta').send({
      montoAbonado,
      montoConciliado: 100000,
      fecha: '2026-08-26',
      origenId,
      destinoId,
      clave,
    });

  /**
   * El reclamo de otro request, escrito a mano tal como lo deja `reclamar()`:
   * fila 'en-curso', recién fechada, sin que se haya movido un peso. Es
   * EXACTAMENTE lo que ve el segundo toque del doble clic.
   */
  async function reclamoAjenoVivo(clave: string, origenId: string, destinoId: string): Promise<string> {
    const [fila] = await sql(
      `INSERT INTO tesoreria_abonos_tarjeta
         (id, tenant_id, clave, fecha, monto_abonado, monto_conciliado, comision,
          origen_id, destino_id, estado, reclamado_en)
       VALUES (gen_random_uuid(), $1, $2, '2026-08-26', 90000, 100000, 10000, $3, $4, 'en-curso', now())
       RETURNING id`,
      [TENANT_ID_PRUEBA, clave, origenId, destinoId],
    );
    return fila.id;
  }

  describe('el reclamo vivo no se retoma (hallazgo 1)', () => {
    it('el segundo request con el claim YA insertado rebota, no corre el flujo en paralelo', async () => {
      const porCobrar = await crearCuenta('Transbank por cobrar', 'billetera_digital', 100000);
      const banco = await crearCuenta('Banco', 'banco', 0);
      await reclamoAjenoVivo('doble-clic', porCobrar, banco);

      // Antes: este request entraba por el camino de "resume", transfería y
      // registraba la comisión mientras el dueño hacía lo mismo.
      const segundo = await registrarAbono(porCobrar, banco, 'doble-clic');

      expect(segundo.status).toBe(409);
      expect(segundo.body.message).toMatch(/ya se está registrando en otra pantalla/);
      // Nada se movió: ni transferencia ni gasto de comisión.
      expect(await saldoDe(porCobrar)).toBe(100000);
      expect(await saldoDe(banco)).toBe(0);
      expect(await contarComisiones()).toBe(0);
    });

    it('un reclamo MUERTO sí se retoma: el intento cortado se completa', async () => {
      const porCobrar = await crearCuenta('Transbank por cobrar', 'billetera_digital', 100000);
      const banco = await crearCuenta('Banco', 'banco', 0);
      await reclamoAjenoVivo('cortada', porCobrar, banco);
      // Pasó el rato sin que nadie lo termine: el proceso se cayó.
      await sql(
        `UPDATE tesoreria_abonos_tarjeta SET reclamado_en = now() - interval '10 minutes' WHERE clave = 'cortada'`,
      );

      const retomado = await registrarAbono(porCobrar, banco, 'cortada');

      expect(retomado.status).toBe(201);
      expect(retomado.body.abono.estado).toBe('registrado');
      expect(await saldoDe(banco)).toBe(90000);
      expect(await contarComisiones()).toBe(1);
      // El abono conserva su id: es la misma fila transicionando, no otra.
      const filas = await sql(`SELECT id, estado FROM tesoreria_abonos_tarjeta WHERE clave = 'cortada'`);
      expect(filas).toHaveLength(1);
      expect(filas[0].id).toBe(retomado.body.abono.id);
    });

    it('retomar completa con los datos del RECLAMO, no con los del reintento', async () => {
      // La clave identifica un acto, no un formulario. Si el reintento llega
      // con otro monto, la transferencia ya está hecha por el original (su
      // referencia es la clave): dejar que el segundo pisara comisión y
      // conciliado dejaba el registro contando una cosa y el kardex otra.
      const porCobrar = await crearCuenta('Transbank por cobrar', 'billetera_digital', 100000);
      const banco = await crearCuenta('Banco', 'banco', 0);
      expect((await registrarAbono(porCobrar, banco, 'monto-corregido')).status).toBe(201);
      await sql(
        `UPDATE tesoreria_abonos_tarjeta
            SET estado = 'en-curso', gasto_id = NULL, reclamado_en = now() - interval '10 minutes'
          WHERE clave = 'monto-corregido'`,
      );

      // El reintento viene con OTRO monto sobre la misma clave.
      const reintento = await registrarAbono(porCobrar, banco, 'monto-corregido', 40000);

      expect(reintento.status).toBe(201);
      // Manda el reclamo: $90.000, como está en el kardex.
      expect(reintento.body.abono.montoAbonado).toBe(90000);
      const [movimiento] = await sql(
        `SELECT delta FROM tesoreria_movimientos_caja WHERE referencia_id = 'abono-tarjeta:monto-corregido:entra'`,
      );
      expect(Number(movimiento.delta)).toBe(90000);
      expect(await saldoDe(banco)).toBe(90000);
    });

    it('el que rebota NO suelta el reclamo del que está trabajando', async () => {
      const porCobrar = await crearCuenta('Transbank por cobrar', 'billetera_digital', 100000);
      const banco = await crearCuenta('Banco', 'banco', 0);
      const idDelDueño = await reclamoAjenoVivo('compartida', porCobrar, banco);

      // El segundo request pide más plata de la que hay: antes, su catch
      // ejecutaba liberar(clave) y borraba el reclamo VIVO del dueño, dejando
      // la clave libre para que un tercero corriera en paralelo con él.
      const rebote = await registrarAbono(porCobrar, banco, 'compartida', 500000);
      expect(rebote.status).toBe(409);

      const filas = await sql(`SELECT id FROM tesoreria_abonos_tarjeta WHERE clave = 'compartida'`);
      expect(filas).toHaveLength(1);
      expect(filas[0].id).toBe(idDelDueño); // el reclamo del dueño sigue en pie
    });
  });

  describe('el fantasma del listado (hallazgo 2)', () => {
    it('un en-curso que nunca movió plata NO aparece en la conciliación', async () => {
      const porCobrar = await crearCuenta('Transbank por cobrar', 'billetera_digital', 100000);
      const banco = await crearCuenta('Banco', 'banco', 0);
      // El huérfano irrecuperable: clave sorteada por el servidor (nadie la
      // conoce) y proceso caído antes de transferir.
      await reclamoAjenoVivo('clave-que-nadie-tiene', porCobrar, banco);

      const conciliacion = await http.get('/cuentas/conciliacion-tarjeta?desde=2026-08-01&hasta=2026-08-31');

      expect(conciliacion.status).toBe(200);
      // Antes: la fila salía acá con sus $90.000, sin que se hubiera movido un peso.
      expect(conciliacion.body.abonos).toHaveLength(0);
      expect(conciliacion.body.abonado).toBe(0);
    });

    it('un en-curso cuya transferencia SÍ entró se sigue viendo, con su clave para reintentarlo', async () => {
      const porCobrar = await crearCuenta('Transbank por cobrar', 'billetera_digital', 100000);
      const banco = await crearCuenta('Banco', 'banco', 0);
      expect((await registrarAbono(porCobrar, banco, 'a-medio-terminar')).status).toBe(201);
      // El "crash" después de mover la plata: la fila vuelve al reclamo.
      await sql(
        `UPDATE tesoreria_abonos_tarjeta SET estado = 'en-curso', gasto_id = NULL WHERE clave = 'a-medio-terminar'`,
      );

      const conciliacion = await http.get('/cuentas/conciliacion-tarjeta?desde=2026-08-01&hasta=2026-08-31');

      expect(conciliacion.status).toBe(200);
      // Acá SÍ hay plata movida: esconderlo sería esconder trabajo pendiente.
      expect(conciliacion.body.abonos).toHaveLength(1);
      expect(conciliacion.body.abonos[0].estado).toBe('en-curso');
      expect(conciliacion.body.abonos[0].clave).toBe('a-medio-terminar');
      // Pero no cuenta como abonado hasta que se termine.
      expect(conciliacion.body.abonado).toBe(0);
    });
  });
});
