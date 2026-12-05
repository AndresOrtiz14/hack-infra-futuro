/**
 * LA VENTA DE LA CAJA INSTALADA (30-10-2026).
 *
 * La caja instalada vende con y sin internet y sube cada venta después, entera
 * y en una sola llamada (`POST /ventas/de-la-caja`). Lo que se prueba acá,
 * contra Postgres: que una venta hecha hace dos horas quede hace dos horas en
 * las TRES columnas con que el arqueo decide de qué turno es cada cosa
 * (`comprobantes_venta.fecha`, `tesoreria_cobros.fecha_pago` y la fecha del
 * movimiento de la caja), y que repetir la llamada no duplique nada.
 */
import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import request, { Response } from 'supertest';
import {
  CLAVE_DE_ADMIN_E2E,
  ClienteDePruebas,
  cerrarApp,
  conClaveDeAdminE2E,
  crearAppDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
  tokenDeUsuarioCon,
} from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA } from './utils/variables-de-entorno';
import { VigenciaDelPlanCache } from '@modules/tenancy/infrastructure/nest/vigencia-del-plan.cache';

const cuerpo = <T>(respuesta: Response): T => respuesta.body as T;

/** Las columnas de hora se comparan con holgura: la del servidor corre unos milisegundos después. */
const HOLGURA_MS = 5000;

describe('La venta de la caja instalada — E2E HTTP', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;

  const sql = <T = Record<string, unknown>>(texto: string, params: unknown[] = []): Promise<T[]> =>
    app.get(DataSource).query(texto, params);

  beforeAll(async () => {
    ({ app, http } = await crearAppDePruebas(TENANT_ID_PRUEBA));
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    await sembrarConfiguracionDePruebas(app.get(DataSource));
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  /** El local con su caja para el efectivo y su cuenta para las tarjetas, como lo deja el dueño. */
  async function localConCuentas(): Promise<{ caja: string; tarjeta: string }> {
    const crear = async (nombre: string, tipo: string) => {
      const respuesta = await http.post('/cuentas').send({ nombre, tipo });
      expect(respuesta.status).toBe(201);
      return cuerpo<{ id: string }>(respuesta).id;
    };
    const caja = await crear('Caja', 'caja');
    const tarjeta = await crear('Tarjetas por cobrar', 'billetera_digital');
    const configurado = await http.put('/cuentas/destino-por-medio').send({
      destinos: [
        { medio: 'efectivo', cuentaId: caja },
        { medio: 'debito', cuentaId: tarjeta },
        { medio: 'credito', cuentaId: tarjeta },
      ],
    });
    expect(configurado.status).toBe(200);
    return { caja, tarjeta };
  }

  /** El Consumidor Final que se siembra al crear la empresa (el TRUNCATE se lo lleva). */
  async function sembrarConsumidorFinal(): Promise<string> {
    const [fila] = await sql<{ id: string }>(
      `INSERT INTO clientes_clientes
         (id, tenant_id, nombre, razon_social, es_consumidor_final, activo, notas)
       VALUES (gen_random_uuid(), $1, 'Consumidor Final', 'Consumidor Final', true, true, '')
       RETURNING id`,
      [TENANT_ID_PRUEBA],
    );
    return fila.id;
  }

  function cercaDe(valor: Date | string, esperado: Date): void {
    expect(Math.abs(new Date(valor).getTime() - esperado.getTime())).toBeLessThan(HOLGURA_MS);
  }

  it('una venta de hace 2 horas queda hace 2 horas en la venta, el cobro y la caja; y repetirla no duplica nada', async () => {
    const { caja } = await localConCuentas();
    const consumidorFinal = await sembrarConsumidorFinal();
    const ahora = new Date();
    const haceDosHoras = new Date(ahora.getTime() - 2 * 60 * 60 * 1000);
    const venta = {
      claveIdempotencia: `caja-${randomUUID()}`,
      hechaEn: haceDosHoras.toISOString(),
      enviadaEn: ahora.toISOString(),
      tipoDocumento: 'boleta',
      lineas: [
        { descripcion: 'Pan amasado', cantidad: 1, precioUnitarioBruto: 1994, tasaIva: '19' },
      ],
      pagos: [{ medioPago: 'efectivo', monto: 1994 }],
      redondeoEfectivo: -4,
    };

    const primera = await http.post('/ventas/de-la-caja').send(venta);
    expect(primera.status).toBe(201);
    const { ventaId, correlativo, yaExistia } = cuerpo<{
      ventaId: string;
      correlativo: number;
      yaExistia: boolean;
    }>(primera);
    expect(yaExistia).toBe(false);
    expect(correlativo).toBeGreaterThan(0);

    // La venta, a su hora y a nombre del Consumidor Final.
    const [enBase] = await sql<{
      fecha: Date;
      estado: string;
      cliente_id: string;
      forma_pago: string;
    }>(`SELECT fecha, estado, cliente_id, forma_pago FROM comprobantes_venta WHERE id = $1`, [
      ventaId,
    ]);
    expect(enBase).toEqual(
      expect.objectContaining({
        estado: 'emitida',
        cliente_id: consumidorFinal,
        forma_pago: 'contado',
      }),
    );
    cercaDe(enBase.fecha, haceDosHoras);

    // El cobro, con la hora en que entró la plata: la columna del arqueo.
    const cobros = await sql<{
      id: string;
      fecha: Date;
      fecha_pago: Date;
      clave_idempotencia: string;
    }>(
      `SELECT c.id, c.fecha, c.fecha_pago, c.clave_idempotencia
         FROM tesoreria_cobros c
         JOIN tesoreria_imputaciones_cobro i ON i.cobro_id = c.id
        WHERE i.venta_id = $1`,
      [ventaId],
    );
    expect(cobros).toHaveLength(1);
    expect(cobros[0].clave_idempotencia).toBe(`${venta.claveIdempotencia}:cobro:1`);
    cercaDe(cobros[0].fecha_pago, haceDosHoras);
    cercaDe(cobros[0].fecha, haceDosHoras);

    // La caja: el cobro y el redondeo, los dos a la hora de la venta.
    const movimientos = await sql<{
      referencia_id: string;
      delta: number;
      fecha: Date;
      cuenta_id: string;
    }>(
      `SELECT referencia_id, delta, fecha, cuenta_id FROM tesoreria_movimientos_caja
        WHERE referencia_id IN ($1, $2) ORDER BY delta DESC`,
      [`cobro:${cobros[0].id}`, `redondeo:${ventaId}`],
    );
    expect(movimientos).toEqual([
      expect.objectContaining({
        referencia_id: `cobro:${cobros[0].id}`,
        delta: 1994,
        cuenta_id: caja,
      }),
      expect.objectContaining({ referencia_id: `redondeo:${ventaId}`, delta: -4, cuenta_id: caja }),
    ]);
    for (const movimiento of movimientos) cercaDe(movimiento.fecha, haceDosHoras);

    // La caja no supo si llegó y la manda de nuevo, tal cual.
    const segunda = await http.post('/ventas/de-la-caja').send(venta);
    expect(segunda.status).toBe(201);
    expect(cuerpo(segunda)).toEqual({ ventaId, correlativo, yaExistia: true });

    expect(await sql(`SELECT id FROM comprobantes_venta`)).toHaveLength(1);
    expect(await sql(`SELECT id FROM tesoreria_cobros`)).toHaveLength(1);
    expect(
      await sql(
        `SELECT id FROM tesoreria_movimientos_caja WHERE referencia_id LIKE 'cobro:%' OR referencia_id LIKE 'redondeo:%'`,
      ),
    ).toHaveLength(2);
    const saldo = await http.get(`/cuentas/${caja}`);
    expect(cuerpo<{ saldo: number }>(saldo).saldo).toBe(1990);
  });

  it('dos medios: un cobro por medio, cada uno en su cuenta', async () => {
    const { caja, tarjeta } = await localConCuentas();
    await sembrarConsumidorFinal();
    const ahora = new Date().toISOString();

    const respuesta = await http.post('/ventas/de-la-caja').send({
      claveIdempotencia: `caja-${randomUUID()}`,
      hechaEn: ahora,
      enviadaEn: ahora,
      tipoDocumento: 'boleta',
      lineas: [{ descripcion: 'Vino', cantidad: 1, precioUnitarioBruto: 5000, tasaIva: '19' }],
      pagos: [
        { medioPago: 'efectivo', monto: 2000 },
        { medioPago: 'debito', monto: 3000 },
      ],
    });

    expect(respuesta.status).toBe(201);
    expect(cuerpo<{ saldo: number }>(await http.get(`/cuentas/${caja}`)).saldo).toBe(2000);
    expect(cuerpo<{ saldo: number }>(await http.get(`/cuentas/${tarjeta}`)).saldo).toBe(3000);
  });

  it('si los pagos no dan el total, responde con el motivo y no emite', async () => {
    await localConCuentas();
    await sembrarConsumidorFinal();
    const ahora = new Date().toISOString();

    const respuesta = await http.post('/ventas/de-la-caja').send({
      claveIdempotencia: `caja-${randomUUID()}`,
      hechaEn: ahora,
      enviadaEn: ahora,
      tipoDocumento: 'boleta',
      lineas: [{ descripcion: 'Vino', cantidad: 1, precioUnitarioBruto: 5000, tasaIva: '19' }],
      pagos: [{ medioPago: 'efectivo', monto: 4000 }],
    });

    expect(respuesta.status).toBe(409);
    expect(cuerpo<{ code: string }>(respuesta).code).toBe('PAGOS_NO_CUADRAN_CON_LA_VENTA');
    expect(await sql(`SELECT id FROM comprobantes_venta WHERE correlativo IS NOT NULL`)).toEqual(
      [],
    );
    expect(await sql(`SELECT id FROM tesoreria_cobros`)).toEqual([]);
  });

  it('la ya cobrada con una promo que el dueño apagó sube con lo cobrado, queda en la bitácora y avisa (28-11-2026)', async () => {
    const { caja } = await localConCuentas();
    await sembrarConsumidorFinal();
    const producto = await http.post('/productos').send({ nombre: 'Bebida', precio: 400, tasaIva: '19' });
    expect(producto.status).toBe(201);
    const productoId = cuerpo<{ id: string }>(producto).id;
    const promo = await http
      .post('/promociones')
      .send({ productoId, nombre: 'Llevando 3, $1.000', tipo: 'llevando', cantidad: 3, precio: 1000 });
    expect(promo.status).toBe(201);
    // La caja bajó la promo, vendió sin internet a $1.000 y, antes de que la venta subiera, el dueño la apagó.
    const apagada = await http.patch(`/promociones/${cuerpo<{ id: string }>(promo).id}/estado`).send({ activa: false });
    expect(apagada.status).toBeLessThan(300);
    const ahora = new Date().toISOString();

    const respuesta = await http.post('/ventas/de-la-caja').send({
      claveIdempotencia: `caja-${randomUUID()}`,
      hechaEn: ahora,
      enviadaEn: ahora,
      tipoDocumento: 'boleta',
      lineas: [{ productoId, descripcion: 'Bebida', cantidad: 3, precioUnitarioBruto: 400, tasaIva: '19' }],
      pagos: [{ medioPago: 'efectivo', monto: 1000 }],
    });

    expect(respuesta.status).toBe(201);
    const { ventaId } = cuerpo<{ ventaId: string }>(respuesta);
    expect(cuerpo<{ totales: { total: number } }>(await http.get(`/ventas/${ventaId}`)).totales.total).toBe(1000);
    expect(cuerpo<{ saldo: number }>(await http.get(`/cuentas/${caja}`)).saldo).toBe(1000);
    const bitacora = await sql<{ que: string; detalle: string }>(
      `SELECT que, detalle FROM identidad_auditoria WHERE objeto_id = $1`,
      [ventaId],
    );
    expect(bitacora).toEqual([
      {
        que: 'venta.con-el-total-de-la-caja',
        detalle: 'La caja instalada subió una venta cobrada en $1.000; con las promociones de ahora eran $1.200',
      },
    ]);
    const avisos = await sql<{ tipo: string; solo_administradores: boolean }>(
      `SELECT tipo, solo_administradores FROM notificaciones_notificaciones WHERE referencia_id = $1`,
      [`venta-por-revisar:${ventaId}`],
    );
    expect(avisos).toEqual([{ tipo: 'venta_por_revisar', solo_administradores: true }]);
  });

  it('fiado: la venta sale a crédito sin cobro, y POST /cobros no deja fijar la hora del pago', async () => {
    await localConCuentas();
    await sembrarConsumidorFinal();
    // Al Consumidor final no se le fía (#4 de la lista del 29-11): el fiado va a un cliente.
    const [{ id: vecino }] = await sql<{ id: string }>(
      `INSERT INTO clientes_clientes (id, tenant_id, nombre, razon_social, es_consumidor_final, activo, notas)
       VALUES (gen_random_uuid(), $1, 'Rosa del pasaje', 'Rosa del pasaje', false, true, '')
       RETURNING id`,
      [TENANT_ID_PRUEBA],
    );
    const ahora = new Date().toISOString();
    const fiado = (clienteId?: string) =>
      http.post('/ventas/de-la-caja').send({
        claveIdempotencia: `caja-${randomUUID()}`,
        hechaEn: ahora,
        enviadaEn: ahora,
        tipoDocumento: 'boleta',
        ...(clienteId !== undefined ? { clienteId } : {}),
        lineas: [{ descripcion: 'Pan', cantidad: 1, precioUnitarioBruto: 3000, tasaIva: '19' }],
        pagos: [],
      });

    const sinCliente = await fiado();
    expect([sinCliente.status, (sinCliente.body as { code: string }).code]).toEqual([409, 'FIADO_SIN_CLIENTE']);

    const respuesta = await fiado(vecino);
    expect(respuesta.status).toBe(201);
    const { ventaId } = cuerpo<{ ventaId: string }>(respuesta);
    const [venta] = await sql<{ forma_pago: string }>(
      `SELECT forma_pago FROM comprobantes_venta WHERE id = $1`,
      [ventaId],
    );
    expect(venta.forma_pago).toBe('credito');
    expect(await sql(`SELECT id FROM tesoreria_cobros`)).toEqual([]);

    // La hora del pago solo la pone la venta de la caja: por HTTP se ignora.
    const cobro = await http.post('/cobros').send({
      clienteId: vecino,
      fecha: ahora,
      medioPago: 'efectivo',
      pagadoEn: '2020-01-01T00:00:00.000Z',
      imputaciones: [{ ventaId, monto: 3000, saldoPendiente: 3000 }],
    });
    expect(cobro.status).toBe(201);
    const [pagado] = await sql<{ fecha_pago: Date }>(`SELECT fecha_pago FROM tesoreria_cobros`);
    cercaDe(pagado.fecha_pago, new Date());
  });

  /**
   * DESCARTAR UNA VENTA QUE NO SUBIÓ PIDE LA CLAVE DE UN ADMINISTRADOR (M18,
   * 28-11-2026). La caja pregunta acá antes de borrarla del computador: con la
   * clave, queda en la bitácora; si la boleta ya salió con su folio, el dueño
   * recibe el aviso de que ese folio no llegó al SII.
   */
  it('descartar una venta de la caja pide la clave de un administrador, queda en la bitácora y avisa el folio', async () => {
    await conClaveDeAdminE2E(app);
    const clave = `caja-${randomUUID()}`;
    const descarte = {
      claveIdempotencia: clave,
      total: 12500,
      hechaEn: '2026-11-28T13:05:00.000Z',
      folio: 1203,
      dispositivoId: randomUUID(),
      problema: 'Los pagos no cuadran con la venta',
    };

    const conOtraClave = await http.post('/mostrador/venta-descartada').send({ ...descarte, clave: 'la-del-cajero' });
    expect(conOtraClave.status).toBe(409);
    expect(cuerpo<{ code: string }>(conOtraClave).code).toBe('CLAVE_INCORRECTA');
    expect(await sql(`SELECT id FROM identidad_auditoria WHERE objeto_id = $1`, [clave])).toEqual([]);

    const conLaDelJefe = await http.post('/mostrador/venta-descartada').send({ ...descarte, clave: CLAVE_DE_ADMIN_E2E });
    expect(conLaDelJefe.status).toBe(200);
    expect(cuerpo(conLaDelJefe)).toEqual({ descartada: true, folio: 1203 });

    const bitacora = await sql<{ que: string; detalle: string; datos: Record<string, unknown> }>(
      `SELECT que, detalle, datos FROM identidad_auditoria WHERE objeto_id = $1`,
      [clave],
    );
    expect(bitacora).toEqual([
      {
        que: 'caja.venta-descartada',
        detalle:
          'Descartó una venta de la caja instalada por $12.500, con la boleta N° 1203 ya impresa, que no llegó al SII (clave de administrador)',
        datos: expect.objectContaining({ total: 12500, folio: 1203, problema: 'Los pagos no cuadran con la venta' }) as unknown,
      },
    ]);
    // La clave del administrador no queda escrita en ningún lado.
    expect(JSON.stringify(bitacora)).not.toContain(CLAVE_DE_ADMIN_E2E);
    const avisos = await sql<{ tipo: string; titulo: string; solo_administradores: boolean }>(
      `SELECT tipo, titulo, solo_administradores FROM notificaciones_notificaciones WHERE referencia_id = $1`,
      [`boleta-descartada:${clave}`],
    );
    expect(avisos).toEqual([
      { tipo: 'folio_sin_enviar', titulo: 'La boleta N° 1.203 de la caja no llegó al SII', solo_administradores: true },
    ]);
  });

  // Hallazgo L de la revisión del 30-11: la caja manda una venta de $0 sin
  // pagos (no hay nada que cobrar). No es fiado: al Consumidor final no se le
  // fía, y como el borrador quedaba a crédito, cada reintento chocaba igual.
  it('una venta de $0 sin pagos entra al contado y sin cobro, aunque sea del Consumidor final', async () => {
    await localConCuentas();
    await sembrarConsumidorFinal();
    const ahora = new Date().toISOString();
    const venta = {
      claveIdempotencia: `caja-${randomUUID()}`,
      hechaEn: ahora,
      enviadaEn: ahora,
      tipoDocumento: 'boleta',
      lineas: [{ descripcion: 'Bolsa', cantidad: 1, precioUnitarioBruto: 0, tasaIva: '19' }],
      pagos: [],
    };

    const respuesta = await http.post('/ventas/de-la-caja').send(venta);
    expect(respuesta.status).toBe(201);
    const { ventaId } = cuerpo<{ ventaId: string }>(respuesta);
    const [fila] = await sql<{ forma_pago: string; estado: string }>(
      `SELECT forma_pago, estado FROM comprobantes_venta WHERE id = $1`,
      [ventaId],
    );
    expect(fila).toEqual({ forma_pago: 'contado', estado: 'emitida' });
    expect(await sql(`SELECT 1 FROM tesoreria_imputaciones_cobro WHERE venta_id = $1`, [ventaId])).toEqual([]);

    // El reintento devuelve la misma venta.
    const otraVez = await http.post('/ventas/de-la-caja').send({ ...venta, enviadaEn: new Date().toISOString() });
    expect([otraVez.status, cuerpo<{ ventaId: string }>(otraVez).ventaId]).toEqual([201, ventaId]);
  });

  it('una venta de hace más de 30 días no sube', async () => {
    await localConCuentas();
    await sembrarConsumidorFinal();
    const ahora = new Date();

    const respuesta = await http.post('/ventas/de-la-caja').send({
      claveIdempotencia: `caja-${randomUUID()}`,
      hechaEn: new Date(ahora.getTime() - 31 * 24 * 60 * 60 * 1000).toISOString(),
      enviadaEn: ahora.toISOString(),
      tipoDocumento: 'boleta',
      lineas: [{ descripcion: 'Pan', cantidad: 1, precioUnitarioBruto: 3000, tasaIva: '19' }],
      pagos: [{ medioPago: 'efectivo', monto: 3000 }],
    });

    expect(respuesta.status).toBe(409);
    expect(cuerpo<{ code: string }>(respuesta).code).toBe('VENTA_DE_LA_CAJA_MUY_ANTIGUA');
    expect(await sql(`SELECT id FROM comprobantes_venta`)).toEqual([]);
  });

  /**
   * LA VENTA SIN BOLETA DE LA CAJA (hallazgo H4 de la revisión del hallazgo D,
   * 03-12-2026). En un negocio que emite con el SII, por Vender un cajero sin
   * la clave de un administrador recibe 409 INTERNO_SIN_AUTORIZAR; por la caja
   * instalada subía el mismo comprobante interno con 201 y sin rastro. Sigue
   * entrando, porque la caja ya lo vendió sin internet, pero queda en la
   * bitácora y avisa a los administradores una vez por caja y por día.
   */
  describe('la venta sin boleta de la caja', () => {
    const CAJA = randomUUID();

    async function comoCajero(): Promise<(ruta: string, enviar: object) => Promise<Response>> {
      const token = await tokenDeUsuarioCon(app, TENANT_ID_PRUEBA, { esAdmin: false, modulos: ['ventas'] });
      await sql(`UPDATE identidad_usuarios SET nombre = 'Pedro de la caja' WHERE nombre = 'Usuario de pruebas' AND NOT es_admin`);
      return (ruta, enviar) =>
        request(app.getHttpServer() as Parameters<typeof request>[0])
          .post(ruta)
          .set('X-Tenant', TENANT_ID_PRUEBA)
          .set('X-Sucursal', SUCURSAL_ID_PRUEBA)
          .set('Authorization', `Bearer ${token}`)
          .send(enviar);
    }

    const ticket = (monto: number, extra: Record<string, unknown> = {}) => {
      const ahora = new Date();
      return {
        claveIdempotencia: `caja-${randomUUID()}`,
        hechaEn: new Date(ahora.getTime() - 60 * 60 * 1000).toISOString(),
        enviadaEn: ahora.toISOString(),
        tipoDocumento: 'ticket',
        dispositivoId: CAJA,
        lineas: [{ descripcion: 'Vino reserva', cantidad: 1, precioUnitarioBruto: monto, tasaIva: '19' }],
        pagos: [{ medioPago: 'efectivo', monto }],
        ...extra,
      };
    };

    const avisos = () =>
      sql<{ titulo: string; mensaje: string; solo_administradores: boolean; datos_contexto: Record<string, unknown> }>(
        `SELECT titulo, mensaje, solo_administradores, datos_contexto FROM notificaciones_notificaciones
          WHERE tipo = 'venta_sin_boleta_de_la_caja'`,
      );
    const enLaBitacora = () =>
      sql<{ usuario_nombre: string; detalle: string; objeto_id: string; datos: Record<string, unknown> }>(
        `SELECT usuario_nombre, detalle, objeto_id, datos FROM identidad_auditoria
          WHERE que = 'venta.sin-boleta-de-la-caja' ORDER BY occurred_on`,
      );

    it('con SII, el ticket de $50.000 del cajero entra, queda en la bitácora y avisa una vez, sumando las del día', async () => {
      await localConCuentas();
      await sembrarConsumidorFinal();
      const post = await comoCajero();

      // Por Vender, el mismo cajero no puede.
      const porVender = await post('/ventas', {
        tipoDocumento: 'ticket',
        clienteId: (await sql<{ id: string }>(`SELECT id FROM clientes_clientes LIMIT 1`))[0].id,
        fecha: new Date().toISOString(),
        formaPago: 'contado',
        lineas: [{ descripcion: 'Vino reserva', cantidad: 1, precioUnitarioBruto: 50000, tasaIva: '19' }],
      });
      expect([porVender.status, cuerpo<{ code: string }>(porVender).code]).toEqual([409, 'INTERNO_SIN_AUTORIZAR']);

      const primera = ticket(50000);
      const subida = await post('/ventas/de-la-caja', primera);
      expect(subida.status).toBe(201);
      const { ventaId } = cuerpo<{ ventaId: string }>(subida);
      // El reintento de la misma subida no suma otra.
      expect((await post('/ventas/de-la-caja', { ...primera, enviadaEn: new Date().toISOString() })).status).toBe(201);
      expect((await post('/ventas/de-la-caja', ticket(12500))).status).toBe(201);

      const [aviso, ...otros] = await avisos();
      expect(otros).toEqual([]);
      expect(aviso.solo_administradores).toBe(true);
      expect(aviso.titulo).toMatch(new RegExp(`^La caja instalada ${CAJA.slice(0, 8)} vendió sin boleta el \\d{2}-\\d{2}-\\d{4}$`));
      expect(aviso.mensaje).toContain('2 ventas sin boleta por $62.500 en total');
      expect(aviso.datos_contexto).toMatchObject({ cantidad: 2, total: 62500, dispositivoId: CAJA });

      const filas = await enLaBitacora();
      expect(filas).toHaveLength(2);
      expect(filas[0]).toMatchObject({ usuario_nombre: 'Pedro de la caja', objeto_id: ventaId });
      expect(filas[0].detalle).toMatch(
        new RegExp(
          `^Subió desde la caja instalada ${CAJA.slice(0, 8)} la venta sin boleta N° \\d+ por \\$50\\.000, ` +
            'vendida el \\d{2}-\\d{2}-\\d{4} a las \\d{2}:\\d{2}\\. El negocio emite con el SII y nadie la autorizó',
        ),
      );
      expect(filas[0].datos).toMatchObject({ dispositivoId: CAJA, total: 50000 });
    });

    it('con la autorización de un administrador, pedida con internet, la gasta y no avisa', async () => {
      await localConCuentas();
      await sembrarConsumidorFinal();
      await conClaveDeAdminE2E(app);
      const post = await comoCajero();
      const autorizada = await post('/mostrador/autorizar-interno', { clave: CLAVE_DE_ADMIN_E2E });
      expect(autorizada.status).toBe(200);
      const autorizacionInternoId = cuerpo<{ autorizacionId: string }>(autorizada).autorizacionId;

      expect((await post('/ventas/de-la-caja', ticket(50000, { autorizacionInternoId }))).status).toBe(201);
      expect(await avisos()).toEqual([]);
      expect(await enLaBitacora()).toEqual([]);

      // Gastada: otra venta con la misma autorización ya no la tiene, y avisa.
      expect((await post('/ventas/de-la-caja', ticket(3000, { autorizacionInternoId }))).status).toBe(201);
      expect(await avisos()).toHaveLength(1);
    });

    it('sin SII el ticket es lo normal: entra y no avisa', async () => {
      await localConCuentas();
      await sembrarConsumidorFinal();
      await sql(`DELETE FROM tenancy_configuraciones WHERE tenant_id = $1`, [TENANT_ID_PRUEBA]);
      app.get(VigenciaDelPlanCache, { strict: false }).olvidarTodo();
      const post = await comoCajero();

      expect((await post('/ventas/de-la-caja', ticket(50000))).status).toBe(201);
      expect(await avisos()).toEqual([]);
      expect(await enLaBitacora()).toEqual([]);
    });
  });
});
