/**
 * SIN EL PERMISO DE FIADO NO SE FÍA (recorrido del día completo, 02-12-2026).
 *
 * El servidor miraba si el NEGOCIO tenía Fiado (#79), no si lo tenía la
 * PERSONA: la pantalla le escondía el botón a la cajera, pero por la API fiaba
 * igual, y después no podía cobrar esa deuda. Ahora vender a crédito pide el
 * módulo de Fiado (`cuenta_corriente`) o ser administrador.
 *
 * La caja instalada es otra cosa: su venta ya se hizo, a veces sin internet.
 * Se acepta, queda en la bitácora y le avisa al administrador, como la boleta
 * bajo la lista (R2.4) y la venta sin boleta (H4).
 */
import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import {
  AppDePruebas,
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
  tokenDeUsuarioCon,
} from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA } from './utils/variables-de-entorno';

const SIN_FIADO = ['ventas', 'clientes', 'tesoreria'];
const CON_FIADO = [...SIN_FIADO, 'cuenta_corriente'];

describe('Fiar pide el permiso de Fiado — E2E HTTP', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  let entorno: AppDePruebas;
  let ds: DataSource;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    http = entorno.http;
    ds = app.get(DataSource);
  });

  beforeEach(async () => {
    await limpiarTablas(app);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  /** Una persona REAL con esos módulos y nada más. */
  async function como(modulos: string[]): Promise<ClienteDePruebas> {
    const token = await tokenDeUsuarioCon(app, entorno.tenantId, { esAdmin: false, modulos });
    const agente = request(app.getHttpServer() as Parameters<typeof request>[0]);
    const con = (r: request.Test) =>
      r.set('X-Tenant', entorno.tenantId).set('X-Sucursal', SUCURSAL_ID_PRUEBA).set('Authorization', `Bearer ${token}`);
    return {
      get: (url) => con(agente.get(url)),
      post: (url) => con(agente.post(url)),
      patch: (url) => con(agente.patch(url)),
      put: (url) => con(agente.put(url)),
      delete: (url) => con(agente.delete(url)),
    };
  }

  async function vecina(): Promise<string> {
    const cliente = await http.post('/clientes').send({ nombre: 'Vecina del 3' });
    expect(cliente.status).toBe(201);
    return (cliente.body as { id: string }).id;
  }

  /** Borrador y emisión, los dos con la sesión de `quien`. */
  async function vender(quien: ClienteDePruebas, clienteId: string, formaPago: string) {
    const borrador = await quien.post('/ventas').send({
      tipoDocumento: 'ticket',
      clienteId,
      fecha: new Date().toISOString(),
      formaPago,
      lineas: [{ descripcion: 'Mercadería', cantidad: 1, precioUnitarioBruto: 12000, tasaIva: '0' }],
    });
    expect(borrador.status).toBe(201);
    const ventaId = (borrador.body as { id: string }).id;
    return { ventaId, emision: await quien.post(`/ventas/${ventaId}/emitir`) };
  }

  async function filas<T>(sql: string, parametros: unknown[] = []): Promise<T[]> {
    return ds.query(sql, parametros);
  }

  /** Lo que escriben los suscriptores de eventos puede llegar un instante después. */
  async function esperar<T>(leer: () => Promise<T[]>, cuantas: number): Promise<T[]> {
    for (let intento = 0; intento < 40; intento++) {
      const leidas = await leer();
      if (leidas.length >= cuantas) return leidas;
      await new Promise((r) => setTimeout(r, 100));
    }
    return leer();
  }

  it('la cajera sin Fiado no fía: 409 FIADO_NO_OTORGADO, sin correlativo ni deuda; al contado vende igual', async () => {
    const clienteId = await vecina();
    const cajera = await como(SIN_FIADO);

    const { ventaId, emision } = await vender(cajera, clienteId, 'credito');
    expect([emision.status, (emision.body as { code: string }).code]).toEqual([409, 'FIADO_NO_OTORGADO']);
    const [venta] = await filas<{ estado: string; correlativo: number | null }>(
      `SELECT estado, correlativo FROM comprobantes_venta WHERE id = $1`,
      [ventaId],
    );
    expect(venta).toEqual({ estado: 'borrador', correlativo: null });
    expect(
      await filas(`SELECT id FROM tesoreria_movimientos_cta_cte WHERE referencia_id = $1`, [ventaId]),
    ).toHaveLength(0);

    expect((await vender(cajera, clienteId, 'contado')).emision.status).toBe(201);
  });

  it('con el permiso de Fiado, o siendo administrador, se fía como siempre', async () => {
    const clienteId = await vecina();
    expect((await vender(await como(CON_FIADO), clienteId, 'credito')).emision.status).toBe(201);
    expect((await vender(http, clienteId, 'credito')).emision.status).toBe(201);
  });

  it('la caja instalada de la cajera sin Fiado: la venta fiada se acepta, queda en la bitácora y avisa una sola vez', async () => {
    const clienteId = await vecina();
    const cajera = await como(SIN_FIADO);
    const ahora = new Date().toISOString();
    const venta = {
      claveIdempotencia: `caja-${randomUUID()}`,
      hechaEn: ahora,
      enviadaEn: ahora,
      tipoDocumento: 'ticket',
      clienteId,
      lineas: [{ descripcion: 'Mercadería', cantidad: 1, precioUnitarioBruto: 12000, tasaIva: '0' }],
      pagos: [],
    };

    const subida = await cajera.post('/ventas/de-la-caja').send(venta);
    expect(subida.status).toBe(201);
    const { ventaId } = subida.body as { ventaId: string };
    const [enBase] = await filas<{ estado: string; forma_pago: string }>(
      `SELECT estado, forma_pago FROM comprobantes_venta WHERE id = $1`,
      [ventaId],
    );
    expect(enBase).toEqual({ estado: 'emitida', forma_pago: 'credito' });

    const bitacora = () =>
      filas<{ objeto_id: string; detalle: string }>(
        `SELECT objeto_id, detalle FROM identidad_auditoria WHERE que = 'venta.fiada-sin-permiso'`,
      );
    const avisos = () =>
      filas<{ referencia_id: string }>(
        `SELECT referencia_id FROM notificaciones_notificaciones WHERE tipo = 'fiado_sin_permiso'`,
      );
    const anotadas = await esperar(bitacora, 1);
    expect(anotadas).toHaveLength(1);
    expect(anotadas[0].objeto_id).toBe(ventaId);
    expect(anotadas[0].detalle).toContain('fiada por $12.000, sin el permiso de Fiado');
    const avisadas = await esperar(avisos, 1);
    expect(avisadas.length).toBeGreaterThan(0);
    expect(avisadas.every((a) => a.referencia_id === `fiado-sin-permiso:${ventaId}`)).toBe(true);

    // La caja no supo si llegó y la manda de nuevo: no se anota ni se avisa otra vez.
    const otraVez = await cajera.post('/ventas/de-la-caja').send(venta);
    expect([otraVez.status, (otraVez.body as { yaExistia: boolean }).yaExistia]).toEqual([201, true]);
    await new Promise((r) => setTimeout(r, 300));
    expect(await bitacora()).toHaveLength(1);
    expect(await avisos()).toHaveLength(avisadas.length);
  });

  it('la caja instalada de quien tiene Fiado no deja nada en la bitácora', async () => {
    const ahora = new Date().toISOString();
    const subida = await (await como(CON_FIADO)).post('/ventas/de-la-caja').send({
      claveIdempotencia: `caja-${randomUUID()}`,
      hechaEn: ahora,
      enviadaEn: ahora,
      tipoDocumento: 'ticket',
      clienteId: await vecina(),
      lineas: [{ descripcion: 'Mercadería', cantidad: 1, precioUnitarioBruto: 5000, tasaIva: '0' }],
      pagos: [],
    });
    expect(subida.status).toBe(201);
    await new Promise((r) => setTimeout(r, 300));
    expect(await filas(`SELECT id FROM identidad_auditoria WHERE que = 'venta.fiada-sin-permiso'`)).toHaveLength(0);
  });
});
