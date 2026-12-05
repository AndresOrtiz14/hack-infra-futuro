/**
 * I · LA FACTURA DEL PROVEEDOR CON SU FILA TOMADA, contra Postgres real.
 *
 * Re-auditoría del 19-10: abonar, pagar, anular y rebajar con nota de crédito
 * leían la factura sin candado, la cambiaban en memoria y la guardaban entera.
 * Dos abonos a la vez leían el mismo saldo y el segundo pisaba al primero: la
 * plata salía dos veces de la caja y la factura mostraba uno solo. La nota de
 * crédito guardaba en otra transacción la copia leída al principio. Y el abono
 * no miraba de qué local era la cuenta.
 *
 * Se corre con base propia:
 *   DATABASE_URL_TEST=postgres://gestio:gestio_dev@localhost:5433/gestio_test_<nombre> \
 *     npx jest --config test/jest-e2e.config.js --runInBand test/concurrencia/i-
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import {
  AppDePruebas,
  CLAVE_DE_ADMIN_E2E,
  ClienteDePruebas,
  cerrarApp,
  conClaveDeAdminE2E,
  crearAppDePruebas,
  firmarTokenDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
} from '../utils/app-de-pruebas';
import { TENANT_ID_PRUEBA } from '../utils/variables-de-entorno';

describe('I · la factura de compra con candado', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  let entorno: AppDePruebas;
  let dataSource: DataSource;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    http = entorno.http;
    dataSource = app.get(DataSource);
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    await conClaveDeAdminE2E(app);
    await sembrarConfiguracionDePruebas(dataSource);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  type Cuerpo = Record<string, unknown> & { code?: string };
  const cuerpo = (r: { body: unknown }) => r.body as Cuerpo;
  const saldoDeCuenta = async (cuentaId: string) => Number(cuerpo(await http.get(`/cuentas/${cuentaId}`)).saldo);

  async function crearProveedor(): Promise<string> {
    const r = await http.post('/proveedores').send({ nombre: 'Distribuidora Los Andes' });
    expect(r.status).toBe(201);
    return (r.body as { id: string }).id;
  }

  async function crearCuenta(saldoInicial = 500000): Promise<string> {
    const r = await http.post('/cuentas').send({ nombre: 'Caja principal', tipo: 'caja', saldoInicial });
    expect(r.status).toBe(201);
    return (r.body as { id: string }).id;
  }

  /** Una factura de $119.000 (10 x $10.000 + IVA). */
  async function factura(proveedorId: string, folio: string): Promise<{ id: string; productoId: string }> {
    const p = await http.post('/productos').send({ nombre: `Tomates ${folio}`, precio: 15000, tasaIva: '19' });
    expect(p.status).toBe(201);
    const productoId = (p.body as { id: string }).id;
    const r = await http.post('/facturas-compra').send({
      proveedorId,
      fecha: '2026-07-10T00:00:00.000Z',
      numeroDocumento: folio,
      items: [{ productoId, descripcion: 'Tomates', cantidad: 10, precioUnitario: 10000, tasaIva: '19' }],
    });
    expect(r.status).toBe(201);
    return { id: (r.body as { id: string }).id, productoId };
  }

  const filaDe = async (facturaId: string) => {
    const [fila] = await dataSource.query<Array<{ estado: string; abonos: Array<{ monto: number; medioPago: string }> }>>(
      `SELECT estado, abonos FROM compras_facturas WHERE id = $1`,
      [facturaId],
    );
    return fila;
  };

  it('cinco abonos A LA VEZ quedan los cinco en la factura, y la caja baja una vez por cada uno', async () => {
    const proveedorId = await crearProveedor();
    const cuentaId = await crearCuenta();
    const { id } = await factura(proveedorId, 'F-CONC-1');

    const respuestas = await Promise.all(
      [1, 2, 3, 4, 5].map((n) =>
        http
          .post(`/facturas-compra/${id}/abonos`)
          .send({ cuentaId, medioPago: 'transferencia', monto: 10000, claveIdempotencia: `abono-conc-000${n}` }),
      ),
    );

    expect(respuestas.map((r) => r.status)).toEqual([201, 201, 201, 201, 201]);
    const fila = await filaDe(id);
    // Antes quedaban uno o dos: cada uno pisaba al anterior con su copia vieja.
    expect(fila.abonos).toHaveLength(5);
    const lista = (await http.get(`/facturas-compra?proveedorId=${proveedorId}`)).body as Array<{
      id: string;
      abonado: number;
      saldo: number;
    }>;
    expect(lista.find((f) => f.id === id)).toMatchObject({ abonado: 50000, saldo: 69000 });
    expect(await saldoDeCuenta(cuentaId)).toBe(500000 - 50000);
  });

  it('la nota de crédito y un abono A LA VEZ: la factura rebaja la nota Y guarda el abono', async () => {
    const proveedorId = await crearProveedor();
    const cuentaId = await crearCuenta();
    const { id, productoId } = await factura(proveedorId, 'F-CONC-2');

    const [abono, nota] = await Promise.all([
      http
        .post(`/facturas-compra/${id}/abonos`)
        .send({ cuentaId, medioPago: 'efectivo', monto: 20000, claveIdempotencia: 'abono-con-nota-01' }),
      http.post('/facturas-compra').send({
        proveedorId,
        fecha: '2026-07-12T00:00:00.000Z',
        numeroDocumento: 'NC-CONC-2',
        tipoDocumento: 'nota_credito',
        facturaReferenciaId: id,
        devuelveMercaderia: false,
        items: [{ productoId, descripcion: 'Rebaja de precio', cantidad: 1, precioUnitario: 10000, tasaIva: '19' }],
      }),
    ]);

    expect(abono.status).toBe(201);
    expect(nota.status).toBe(201);
    const fila = await filaDe(id);
    // Antes, la rebaja guardaba la copia de la factura leída al principio y el
    // abono que entró en el medio desaparecía (o al revés).
    expect(fila.abonos.map((a) => a.medioPago).sort()).toEqual(['efectivo', 'nota_credito']);
    const lista = (await http.get(`/facturas-compra?proveedorId=${proveedorId}`)).body as Array<{
      id: string;
      saldo: number;
    }>;
    expect(lista.find((f) => f.id === id)?.saldo).toBe(119000 - 20000 - 11900);
  });

  it('anular y abonar A LA VEZ: gana uno solo, y la caja queda de acuerdo con la factura', async () => {
    const proveedorId = await crearProveedor();
    const cuentaId = await crearCuenta();
    const { id } = await factura(proveedorId, 'F-CONC-3');

    const [anular, abono] = await Promise.all([
      http.patch(`/facturas-compra/${id}/anular`).send({ clave: CLAVE_DE_ADMIN_E2E }),
      http
        .post(`/facturas-compra/${id}/abonos`)
        .send({ cuentaId, medioPago: 'efectivo', monto: 5000, claveIdempotencia: 'abono-vs-anular-1' }),
    ]);

    const fila = await filaDe(id);
    const ganoElAbono = abono.status === 201;
    // Exactamente uno de los dos: la factura anulada con el abono adentro
    // (plata fuera de la caja por una deuda que ya no existe) no puede quedar.
    expect([anular.status >= 200 && anular.status < 300, ganoElAbono].filter(Boolean)).toHaveLength(1);
    if (ganoElAbono) {
      expect(fila.estado).toBe('pendiente');
      expect(fila.abonos).toHaveLength(1);
      expect(await saldoDeCuenta(cuentaId)).toBe(495000);
    } else {
      expect(fila.estado).toBe('anulada');
      expect(fila.abonos).toHaveLength(0);
      expect(await saldoDeCuenta(cuentaId)).toBe(500000);
    }
  });

  it('pagar y abonar A LA VEZ: no sale de la caja más de lo que se debía', async () => {
    const proveedorId = await crearProveedor();
    const cuentaId = await crearCuenta();
    const { id } = await factura(proveedorId, 'F-CONC-4');

    await Promise.all([
      http.patch(`/facturas-compra/${id}/pagar`).send({ cuentaId, medioPago: 'transferencia' }),
      http
        .post(`/facturas-compra/${id}/abonos`)
        .send({ cuentaId, medioPago: 'efectivo', monto: 30000, claveIdempotencia: 'abono-vs-pagar-01' }),
    ]);

    const fila = await filaDe(id);
    expect(fila.estado).toBe('pagada');
    // Pase lo que pase primero, por esta factura salen $119.000 y ni un peso más.
    expect(await saldoDeCuenta(cuentaId)).toBe(500000 - 119000);
  });

  describe('la cuenta del abono es de este local', () => {
    async function abrirNorte(): Promise<string> {
      await dataSource.query(
        `INSERT INTO tenancy_tenants (id, nombre, subdominio, rubro, plan, estado, sucursales_adicionales)
         VALUES ($1, 'Almacén de pruebas', 'pruebas-abono-por-local', 'botilleria', 'inicio', 'activo', 9)
         ON CONFLICT (id) DO UPDATE SET plan = 'inicio', sucursales_adicionales = 9`,
        [TENANT_ID_PRUEBA],
      );
      const r = await http.post('/sucursales').send({ nombre: 'Sucursal Norte' });
      expect(r.status).toBe(201);
      return (r.body as { id: string }).id;
    }

    function parado(sucursalId: string) {
      const agente = request(app.getHttpServer() as Parameters<typeof request>[0]);
      const token = firmarTokenDePruebas(TENANT_ID_PRUEBA);
      const con = (req: request.Test) =>
        req.set('X-Tenant', TENANT_ID_PRUEBA).set('Authorization', `Bearer ${token}`).set('X-Sucursal', sucursalId);
      return {
        post: (url: string) => con(agente.post(url)),
        patch: (url: string) => con(agente.patch(url)),
      };
    }

    it('desde Norte no se abona ni se paga con la caja de la casa matriz, y no queda nada anotado', async () => {
      const norte = await abrirNorte();
      const proveedorId = await crearProveedor();
      const cajaMatriz = await crearCuenta();
      const { id } = await factura(proveedorId, 'F-LOCAL-1');

      const abono = await parado(norte)
        .post(`/facturas-compra/${id}/abonos`)
        .send({ cuentaId: cajaMatriz, medioPago: 'efectivo', monto: 1000, claveIdempotencia: 'abono-otro-local' });
      const pago = await parado(norte)
        .patch(`/facturas-compra/${id}/pagar`)
        .send({ cuentaId: cajaMatriz, medioPago: 'efectivo' });

      expect(abono.status).toBe(409);
      expect(cuerpo(abono).code).toBe('CUENTA_NO_DISPONIBLE_EN_ESTE_LOCAL');
      expect(pago.status).toBe(409);
      expect(cuerpo(pago).code).toBe('CUENTA_NO_DISPONIBLE_EN_ESTE_LOCAL');
      const fila = await filaDe(id);
      expect(fila.estado).toBe('pendiente');
      expect(fila.abonos).toHaveLength(0);
      expect(await saldoDeCuenta(cajaMatriz)).toBe(500000);
    });
  });
});
