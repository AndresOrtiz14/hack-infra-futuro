/**
 * ANULAR LOS FOLIOS QUE UNA CAJA APARTÓ Y NO USÓ (30-10-2026).
 *
 * El computador de una caja instalada se perdió o se reinstaló: sus folios
 * apartados y sin usar no vuelven al lote, y quien administra la boleta
 * electrónica los anula desde Configuración (`POST /fiscal/folios/de-la-caja/anular`,
 * con la clave de un administrador). Lo que se prueba acá, contra Postgres:
 *
 * - que se anulan SOLO los sin usar, en `fiscal_folios_de_la_caja` y en el
 *   registro de folios anulados (el que lee el resumen diario), con su motivo
 *   y el día chileno;
 * - que la venta que sube después con uno de esos folios se rechaza con 409;
 * - que la venta en línea sigue tomando el siguiente folio del lote, y que
 *   apartar otra vez nunca entrega un anulado;
 * - que repetirlo no duplica, que la clave mala no anula nada, y quién puede.
 */
import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request, { Response } from 'supertest';
import { DataSource } from 'typeorm';
import { diaChileno } from '../src/shared/domain/dia-chileno';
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

const cuerpo = <T>(respuesta: Response): T => respuesta.body as T;
const CAJA = randomUUID();
const OTRA_CAJA = randomUUID();
const MOTIVO = 'Apartado por una caja y no usado';

describe('Anular los folios de una caja instalada — E2E HTTP', () => {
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
    await conClaveDeAdminE2E(app);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  /** Folios de boleta en modo simulado; el simulador sigue contando entre pruebas. */
  async function cargarFolios(): Promise<number> {
    const respuesta = await http.post('/fiscal/cafs').send({ tipoDte: 39, cantidad: 100 });
    expect(respuesta.status).toBe(201);
    const [lote] = await sql<{ rango_desde: number }>(`SELECT rango_desde FROM cafs WHERE id = $1`, [
      cuerpo<{ id: string }>(respuesta).id,
    ]);
    return lote.rango_desde;
  }

  async function localConCaja(): Promise<void> {
    const cuenta = await http.post('/cuentas').send({ nombre: 'Caja', tipo: 'caja' });
    expect(cuenta.status).toBe(201);
    const destino = await http
      .put('/cuentas/destino-por-medio')
      .send({ destinos: [{ medio: 'efectivo', cuentaId: cuerpo<{ id: string }>(cuenta).id }] });
    expect(destino.status).toBe(200);
    await sql(
      `INSERT INTO clientes_clientes (id, tenant_id, nombre, razon_social, es_consumidor_final, activo, notas)
       VALUES (gen_random_uuid(), $1, 'Consumidor Final', 'Consumidor Final', true, true, '')`,
      [TENANT_ID_PRUEBA],
    );
  }

  /** La boleta del mostrador web de siempre: borrador, línea y emitir. Devuelve su folio. */
  async function ventaEnLinea(): Promise<number> {
    const cliente = await http.post('/clientes').send({ nombre: 'Cliente de mostrador' });
    const borrador = await http.post('/ventas').send({
      tipoDocumento: 'boleta',
      clienteId: cuerpo<{ id: string }>(cliente).id,
      fecha: new Date().toISOString(),
      formaPago: 'contado',
    });
    const ventaId = cuerpo<{ id: string }>(borrador).id;
    await http.post(`/ventas/${ventaId}/lineas`).send({
      linea: { descripcion: 'Pan', cantidad: 1, precioUnitario: 1000, tasaIva: '19' },
    });
    expect((await http.post(`/ventas/${ventaId}/emitir`)).status).toBe(201);
    const [dte] = await sql<{ folio: number }>(
      `SELECT folio FROM documentos_tributarios WHERE documento_origen_id = $1`,
      [ventaId],
    );
    return dte.folio;
  }

  /** La caja sube una boleta que imprimió sin internet con ese folio. */
  function subirDeLaCaja(folio: number, dispositivoId = CAJA) {
    const ahora = new Date().toISOString();
    return http.post('/ventas/de-la-caja').send({
      claveIdempotencia: `caja-${randomUUID()}`,
      hechaEn: ahora,
      enviadaEn: ahora,
      tipoDocumento: 'boleta',
      lineas: [{ descripcion: 'Pan amasado', cantidad: 1, precioUnitarioBruto: 2000, tasaIva: '19' }],
      pagos: [{ medioPago: 'efectivo', monto: 2000 }],
      folio,
      dispositivoId,
    });
  }

  const anular = (cambios: Record<string, unknown> = {}) =>
    http
      .post('/fiscal/folios/de-la-caja/anular')
      .send({ dispositivoId: CAJA, clave: CLAVE_DE_ADMIN_E2E, ...cambios });

  it('aparta 10, usa 3, anula: los 7 sin usar quedan anulados, la venta con uno de ellos da 409 y la venta en línea sigue con el lote', async () => {
    const p = await cargarFolios();
    await localConCaja();

    const apartados = await http
      .post('/fiscal/folios/de-la-caja')
      .send({ dispositivoId: CAJA, tipoDte: 39, cantidad: 10 });
    expect(cuerpo(apartados)).toMatchObject({ desde: p, hasta: p + 9 });

    // La caja vendió tres sin internet y alcanzó a subirlas.
    for (const folio of [p, p + 3, p + 6]) {
      expect((await subirDeLaCaja(folio)).status).toBe(201);
    }

    // Configuración la ve con 3 usados y 7 sin usar.
    const antes = await http.get('/fiscal/folios/de-la-caja/cajas');
    expect(antes.status).toBe(200);
    expect(cuerpo(antes)).toEqual([
      expect.objectContaining({
        dispositivoId: CAJA,
        sucursalId: SUCURSAL_ID_PRUEBA,
        local: 'Casa matriz',
        apartados: 10,
        usados: 3,
        sinUsar: 7,
        anulados: 0,
        rangosSinUsar: [
          { tipoDte: 39, desde: p + 1, hasta: p + 2 },
          { tipoDte: 39, desde: p + 4, hasta: p + 5 },
          { tipoDte: 39, desde: p + 7, hasta: p + 9 },
        ],
      }),
    ]);

    // El computador se perdió: se anula lo que no usó.
    const hoy = diaChileno(new Date());
    const anulacion = await anular();
    expect(anulacion.status).toBe(200);
    expect(cuerpo(anulacion)).toMatchObject({
      dispositivoId: CAJA,
      anulados: 7,
      dia: hoy,
      motivo: MOTIVO,
      rangos: [
        { tipoDte: 39, desde: p + 1, hasta: p + 2 },
        { tipoDte: 39, desde: p + 4, hasta: p + 5 },
        { tipoDte: 39, desde: p + 7, hasta: p + 9 },
      ],
    });

    // Quedan en el registro de folios anulados, con su motivo y el día chileno.
    const registro = await sql<{ tipo_dte: number; folio: number; dia: string; motivo: string; dte_id: string | null }>(
      `SELECT tipo_dte, folio, to_char(dia, 'YYYY-MM-DD') AS dia, motivo, dte_id
         FROM fiscal_folios_anulados WHERE tenant_id = $1 ORDER BY folio`,
      [TENANT_ID_PRUEBA],
    );
    expect(registro.map((r) => r.folio)).toEqual([p + 1, p + 2, p + 4, p + 5, p + 7, p + 8, p + 9]);
    expect(registro.every((r) => r.tipo_dte === 39 && r.dia === hoy && r.motivo === MOTIVO && r.dte_id === null)).toBe(
      true,
    );
    const marcados = await sql<{ folio: number }>(
      `SELECT folio FROM fiscal_folios_de_la_caja WHERE anulado_en IS NOT NULL ORDER BY folio`,
    );
    expect(marcados.map((m) => m.folio)).toEqual(registro.map((r) => r.folio));

    // La caja no sabía y sube una venta con uno de los anulados: 409, sin documento.
    const documentosAntes = await sql(`SELECT 1 FROM documentos_tributarios`);
    const tarde = await subirDeLaCaja(p + 4);
    expect(tarde.status).toBe(409);
    expect(cuerpo(tarde)).toMatchObject({ code: 'FOLIO_DE_LA_CAJA_NO_VALE' });
    expect(cuerpo<{ message: string }>(tarde).message).toMatch(/se anuló porque la caja se dio por perdida/);
    expect(await sql(`SELECT 1 FROM documentos_tributarios`)).toHaveLength(documentosAntes.length);

    // El mostrador web sigue con el siguiente del lote.
    expect(await ventaEnLinea()).toBe(p + 10);

    // La caja los ve como anulados, y no le queda ninguno.
    const deLaCaja = await http.get(`/fiscal/folios/de-la-caja?dispositivoId=${CAJA}`);
    expect(cuerpo(deLaCaja)).toEqual([
      expect.objectContaining({
        desde: p,
        hasta: p + 9,
        usados: [p, p + 3, p + 6],
        anulados: [p + 1, p + 2, p + 4, p + 5, p + 7, p + 8, p + 9],
        quedan: 0,
      }),
    ]);

    // Anular otra vez no duplica nada.
    const otraVez = await anular();
    expect(otraVez.status).toBe(200);
    expect(cuerpo(otraVez)).toMatchObject({ anulados: 0, rangos: [] });
    expect(await sql(`SELECT 1 FROM fiscal_folios_anulados`)).toHaveLength(7);

    // Y apartar de nuevo (la caja reinstalada) nunca entrega un anulado.
    const nuevo = await http
      .post('/fiscal/folios/de-la-caja')
      .send({ dispositivoId: OTRA_CAJA, tipoDte: 39, cantidad: 3 });
    expect(cuerpo(nuevo)).toMatchObject({ desde: p + 11, hasta: p + 13 });
  });

  it('con una clave que no es de un administrador contesta 409 y no anula nada', async () => {
    await cargarFolios();
    await http.post('/fiscal/folios/de-la-caja').send({ dispositivoId: CAJA, cantidad: 5 });

    const respuesta = await anular({ clave: 'no-es-la-clave' });

    expect(respuesta.status).toBe(409);
    expect(cuerpo(respuesta)).toMatchObject({ code: 'CLAVE_INCORRECTA' });
    expect(await sql(`SELECT 1 FROM fiscal_folios_anulados`)).toEqual([]);
    expect(await sql(`SELECT 1 FROM fiscal_folios_de_la_caja WHERE anulado_en IS NOT NULL`)).toEqual([]);
  });

  it('sin clave no llega al caso de uso, y una caja que no apartó nada no existe', async () => {
    await cargarFolios();
    await http.post('/fiscal/folios/de-la-caja').send({ dispositivoId: CAJA, cantidad: 2 });

    expect((await http.post('/fiscal/folios/de-la-caja/anular').send({ dispositivoId: CAJA })).status).toBe(400);
    const inventada = await anular({ dispositivoId: randomUUID() });
    expect(inventada.status).toBe(404);
    expect(cuerpo(inventada)).toMatchObject({ code: 'CAJA_INSTALADA_NO_ENCONTRADA' });
  });

  it('el cajero (solo ventas) no ve ni anula; con Configuración y la clave de un administrador, sí', async () => {
    await cargarFolios();
    await http.post('/fiscal/folios/de-la-caja').send({ dispositivoId: CAJA, cantidad: 4 });
    const servidor = app.getHttpServer() as Parameters<typeof request>[0];
    const con = (token: string, req: request.Test) =>
      req.set('X-Tenant', TENANT_ID_PRUEBA).set('X-Sucursal', SUCURSAL_ID_PRUEBA).set('Authorization', `Bearer ${token}`);

    const cajero = await tokenDeUsuarioCon(app, TENANT_ID_PRUEBA, { esAdmin: false, modulos: ['ventas'] });
    expect((await con(cajero, request(servidor).get('/fiscal/folios/de-la-caja/cajas'))).status).toBe(403);
    expect(
      (
        await con(cajero, request(servidor).post('/fiscal/folios/de-la-caja/anular')).send({
          dispositivoId: CAJA,
          clave: CLAVE_DE_ADMIN_E2E,
        })
      ).status,
    ).toBe(403);

    // No es administrador: lo autoriza la clave del jefe, no el rol de la sesión.
    const encargado = await tokenDeUsuarioCon(app, TENANT_ID_PRUEBA, { esAdmin: false, modulos: ['config'] });
    expect((await con(encargado, request(servidor).get('/fiscal/folios/de-la-caja/cajas'))).status).toBe(200);
    const anulada = await con(encargado, request(servidor).post('/fiscal/folios/de-la-caja/anular')).send({
      dispositivoId: CAJA,
      clave: CLAVE_DE_ADMIN_E2E,
    });
    expect(anulada.status).toBe(200);
    expect(cuerpo(anulada)).toMatchObject({ anulados: 4 });
  });
});
