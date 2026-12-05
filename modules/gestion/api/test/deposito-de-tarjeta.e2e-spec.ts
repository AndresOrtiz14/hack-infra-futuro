/**
 * EL DEPÓSITO DE LA MÁQUINA DE TARJETAS, CONTRA LA BASE DE VERDAD.
 *
 * Lo que se cuida acá (el resto del C4 vive en `tesoreria.e2e-spec.ts`):
 * - el depósito dice de qué medio es, y con período se concilia solo contra
 *   lo vendido con ese medio;
 * - dos depósitos no cubren los mismos días con el mismo medio (la comisión
 *   de esos días se contaba dos veces);
 * - la tarjeta día por día: qué llegó, qué se espera y qué se atrasó.
 */
import request from 'supertest';
import { DataSource } from 'typeorm';
import {
  AppDePruebas,
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
  conClaveDeAdminE2E,
  firmarTokenDePruebas,
  CLAVE_DE_ADMIN_E2E,
} from './utils/app-de-pruebas';
import { TENANT_ID_PRUEBA } from './utils/variables-de-entorno';
import { ventaParaCobrar } from './utils/venta-para-cobrar';
import { diaChileno } from '@shared/domain/dia-chileno';
import type { TarjetaPorDia } from '@modules/tesoreria/application/cuenta/consultar-tarjeta-por-dia.use-case';

const cuerpo = <T>(r: request.Response): T => r.body as T;
const abonoDe = (r: request.Response) => cuerpo<{ abono: Record<string, unknown> }>(r).abono;

describe('El depósito de la máquina de tarjetas — E2E HTTP', () => {
  let entorno: AppDePruebas;
  let http: ClienteDePruebas;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    http = entorno.http;
  });

  beforeEach(async () => {
    await limpiarTablas(entorno.app);
    await conClaveDeAdminE2E(entorno.app);
  });

  afterAll(async () => {
    await cerrarApp(entorno.app);
  });

  async function crearCuenta(nombre: string, tipo: string): Promise<string> {
    const r = await http.post('/cuentas').send({ nombre, tipo });
    expect(r.status).toBe(201);
    return cuerpo<{ id: string }>(r).id;
  }

  async function cuentasDeTarjeta() {
    const caja = await crearCuenta('Caja', 'caja');
    const transbank = await crearCuenta('Transbank por cobrar', 'billetera_digital');
    const banco = await crearCuenta('Banco', 'banco');
    const r = await http.put('/cuentas/destino-por-medio').send({
      destinos: [
        { medio: 'efectivo', cuentaId: caja },
        { medio: 'debito', cuentaId: transbank },
        { medio: 'credito', cuentaId: transbank },
      ],
    });
    expect(r.status).toBe(200);
    const cliente = await http.post('/clientes').send({ nombre: 'Cliente de mostrador' });
    expect(cliente.status).toBe(201);
    return { caja, transbank, banco, clienteId: cuerpo<{ id: string }>(cliente).id };
  }

  let correlativo = 0;
  async function cobrarConTarjeta(clienteId: string, medioPago: 'debito' | 'credito', monto: number, fecha = new Date()) {
    correlativo += 1;
    const ventaId = await ventaParaCobrar(entorno.app.get(DataSource), clienteId, `00000000-0000-4000-8000-${String(correlativo).padStart(12, '0')}`);
    const r = await http.post('/cobros').send({
      clienteId,
      fecha: fecha.toISOString(),
      medioPago,
      imputaciones: [{ ventaId, monto, saldoPendiente: monto }],
    });
    expect(r.status).toBe(201);
  }

  const hoy = () => diaChileno(new Date());
  const saldo = async (id: string) => cuerpo<{ saldo: number }>(await http.get(`/cuentas/${id}`)).saldo;
  const conciliacion = async () =>
    cuerpo<{ abonos: Array<Record<string, unknown>>; comision: number }>(
      await http.get(`/cuentas/conciliacion-tarjeta?desde=${hoy()}&hasta=${hoy()}`),
    );
  const depositar = (cuerpo: Record<string, unknown>): request.Test => http.post('/cuentas/abonos-tarjeta').send(cuerpo);

  describe('débito, crédito o los dos', () => {
    it('un depósito solo de débito se concilia contra el débito del día: la comisión no se come el crédito que llega después', async () => {
      const { banco, clienteId } = await cuentasDeTarjeta();
      await cobrarConTarjeta(clienteId, 'debito', 60000);
      await cobrarConTarjeta(clienteId, 'credito', 40000);

      const r = await depositar({ montoAbonado: 58860, fecha: hoy(), desde: hoy(), hasta: hoy(), medio: 'debito', destinoId: banco, clave: 'd1' });

      expect(r.status).toBe(201);
      expect(abonoDe(r)).toMatchObject({ medio: 'debito', montoConciliado: 60000, comision: 1140, estado: 'registrado' });
      const reporte = await conciliacion();
      expect(reporte.abonos[0]).toMatchObject({ medio: 'debito', comision: 1140 });
      expect(reporte.comision).toBe(1140);
    });

    it('sin decir el medio es "los dos", como siempre; y un medio que no existe es un 400 en palabras', async () => {
      const { banco, clienteId } = await cuentasDeTarjeta();
      await cobrarConTarjeta(clienteId, 'debito', 60000);
      await cobrarConTarjeta(clienteId, 'credito', 40000);

      const malo = await depositar({ montoAbonado: 1000, fecha: hoy(), medio: 'cheque', destinoId: banco });
      expect(malo.status).toBe(400);
      expect(JSON.stringify(cuerpo<{ message: unknown }>(malo).message)).toContain('débito, de crédito o de los dos');

      const r = await depositar({ montoAbonado: 98100, fecha: hoy(), desde: hoy(), hasta: hoy(), destinoId: banco, clave: 'j1' });
      expect(r.status).toBe(201);
      expect(abonoDe(r)).toMatchObject({ medio: 'ambos', montoConciliado: 100000, comision: 1900 });
    });
  });

  describe('dos depósitos sobre los mismos días', () => {
    it('el segundo depósito de los mismos días se rechaza con 409 y no mueve plata ni anota otra comisión', async () => {
      const { banco, transbank, clienteId } = await cuentasDeTarjeta();
      await cobrarConTarjeta(clienteId, 'debito', 100000);
      expect((await depositar({ montoAbonado: 49000, fecha: hoy(), desde: hoy(), hasta: hoy(), montoConciliado: 50000, destinoId: banco })).status).toBe(201);

      const segundo = await depositar({ montoAbonado: 49000, fecha: hoy(), desde: hoy(), hasta: hoy(), destinoId: banco, clave: 'otra' });

      expect(segundo.status).toBe(409);
      expect(cuerpo<{ code: string }>(segundo).code).toBe('DEPOSITO_DE_TARJETA_SE_PISA');
      expect(cuerpo<{ message: string }>(segundo).message).toContain('Esos días ya los cubre el depósito');
      expect(await saldo(banco)).toBe(49000);
      expect(await saldo(transbank)).toBe(50000);
      const reporte = await conciliacion();
      expect(reporte.abonos).toHaveLength(1);
      expect(reporte.comision).toBe(1000);
    });

    it('el de débito y el de crédito del mismo día conviven, cada uno con su comisión', async () => {
      const { banco, transbank, clienteId } = await cuentasDeTarjeta();
      await cobrarConTarjeta(clienteId, 'debito', 60000);
      await cobrarConTarjeta(clienteId, 'credito', 40000);

      const debito = await depositar({ montoAbonado: 58860, fecha: hoy(), desde: hoy(), hasta: hoy(), medio: 'debito', destinoId: banco });
      const credito = await depositar({ montoAbonado: 39000, fecha: hoy(), desde: hoy(), hasta: hoy(), medio: 'credito', destinoId: banco });

      expect([debito.status, credito.status]).toEqual([201, 201]);
      expect(abonoDe(credito)).toMatchObject({ medio: 'credito', comision: 1000 });
      expect(await saldo(transbank)).toBe(0);
      // Y un tercero "de los dos" sobre ese día ya no entra.
      const tercero = await depositar({ montoAbonado: 1, fecha: hoy(), desde: hoy(), hasta: hoy(), destinoId: banco });
      expect(tercero.status).toBe(409);
    });
  });

  /** Un segundo local del negocio (plan Pyme) y un cliente HTTP parado en él. */
  async function otroLocal(nombre: string) {
    await entorno.app.get(DataSource).query(
      `INSERT INTO tenancy_tenants (id, nombre, subdominio, rubro, plan, estado, sucursales_adicionales)
       VALUES ($1, 'Almacén de pruebas', 'pruebas-deposito-multilocal', 'botilleria', 'inicio', 'activo', 9)
       ON CONFLICT (id) DO UPDATE SET plan = 'inicio', sucursales_adicionales = 9`,
      [TENANT_ID_PRUEBA],
    );
    const r = await http.post('/sucursales').send({ nombre });
    expect(r.status).toBe(201);
    const sucursalId = cuerpo<{ id: string }>(r).id;
    const agente = request(entorno.app.getHttpServer() as Parameters<typeof request>[0]);
    const token = firmarTokenDePruebas(TENANT_ID_PRUEBA);
    const con = (req: request.Test) =>
      req.set('X-Tenant', TENANT_ID_PRUEBA).set('X-Sucursal', sucursalId).set('Authorization', `Bearer ${token}`);
    return {
      id: sucursalId,
      get: (url: string) => con(agente.get(url)),
      post: (url: string) => con(agente.post(url)),
      put: (url: string) => con(agente.put(url)),
    };
  }

  /**
   * EL CRUCE DE DÍAS ES POR MÁQUINA Y POR LOCAL: miraba el negocio entero, y el
   * depósito de un local (o de la otra máquina) bloqueaba el de los mismos días
   * en otro.
   */
  describe('dos depósitos de los mismos días que no se pisan', () => {
    it('el de otra máquina (otra cuenta por cobrar) de los mismos días entra', async () => {
      const { banco, transbank, clienteId } = await cuentasDeTarjeta();
      const mercadoPago = await crearCuenta('Mercado Pago por cobrar', 'billetera_digital');
      await cobrarConTarjeta(clienteId, 'debito', 50000);
      // Lo que se cobró con la otra máquina entra a su propia cuenta.
      expect(
        (await http.put('/cuentas/destino-por-medio').send({ destinos: [{ medio: 'debito', cuentaId: mercadoPago }] })).status,
      ).toBe(200);
      await cobrarConTarjeta(clienteId, 'debito', 30000);

      const deTransbank = await depositar({ montoAbonado: 49000, fecha: hoy(), desde: hoy(), hasta: hoy(), medio: 'debito', origenId: transbank, destinoId: banco });
      const deMercadoPago = await depositar({ montoAbonado: 29000, fecha: hoy(), desde: hoy(), hasta: hoy(), medio: 'debito', origenId: mercadoPago, destinoId: banco });

      expect([deTransbank.status, deMercadoPago.status]).toEqual([201, 201]);
      // Y cada uno se concilió contra lo cobrado con SU máquina.
      expect(abonoDe(deTransbank)).toMatchObject({ montoConciliado: 50000, comision: 1000 });
      expect(abonoDe(deMercadoPago)).toMatchObject({ montoConciliado: 30000, comision: 1000 });
    });

    it('el de otro local con la misma cuenta de tarjeta, de los mismos días, entra; en el mismo local no', async () => {
      const { banco, transbank, clienteId } = await cuentasDeTarjeta();
      const norte = await otroLocal('Sucursal Norte');
      // Plata en la cuenta de la tarjeta, que es del negocio y la usan los dos locales.
      await cobrarConTarjeta(clienteId, 'debito', 10000);

      const enCasaMatriz = await depositar({ montoAbonado: 1000, fecha: hoy(), desde: hoy(), hasta: hoy(), montoConciliado: 1000, origenId: transbank, destinoId: banco, clave: 'cm' });
      const desdeNorte = await norte
        .post('/cuentas/abonos-tarjeta')
        .send({ montoAbonado: 2000, fecha: hoy(), desde: hoy(), hasta: hoy(), montoConciliado: 2000, origenId: transbank, destinoId: banco, clave: 'n' });
      const otraVezEnCasaMatriz = await depositar({ montoAbonado: 500, fecha: hoy(), desde: hoy(), hasta: hoy(), montoConciliado: 500, origenId: transbank, destinoId: banco, clave: 'cm-2' });

      expect(enCasaMatriz.status).toBe(201);
      expect(desdeNorte.status).toBe(201);
      expect(otraVezEnCasaMatriz.status).toBe(409);
    });
  });

  /**
   * UN DEPÓSITO MAL ANOTADO SE ANULA: quedaba para siempre, bloqueando sus días
   * y con su comisión en Gastos.
   */
  describe('anular un depósito', () => {
    it('con la clave de un administrador la plata vuelve a "por cobrar", la comisión sale de Gastos y los días quedan libres', async () => {
      const { banco, transbank, clienteId } = await cuentasDeTarjeta();
      await cobrarConTarjeta(clienteId, 'debito', 50000);
      const r = await depositar({ montoAbonado: 49000, fecha: hoy(), desde: hoy(), hasta: hoy(), medio: 'debito', destinoId: banco, clave: 'malo' });
      expect(r.status).toBe(201);
      const abonoId = String(abonoDe(r).id);
      expect([await saldo(banco), await saldo(transbank), (await conciliacion()).comision]).toEqual([49000, 0, 1000]);

      const sinClave = await http.post(`/cuentas/abonos-tarjeta/${abonoId}/anulacion`).send({ clave: 'no-es', motivo: 'Monto equivocado' });
      expect(sinClave.status).toBe(409);
      expect(cuerpo<{ code: string }>(sinClave).code).toBe('CLAVE_INCORRECTA');
      expect(await saldo(banco)).toBe(49000);

      const anulado = await http
        .post(`/cuentas/abonos-tarjeta/${abonoId}/anulacion`)
        .send({ clave: CLAVE_DE_ADMIN_E2E, motivo: 'Monto equivocado' });

      expect(anulado.status).toBe(201);
      expect(await saldo(banco)).toBe(0);
      expect(await saldo(transbank)).toBe(50000);
      const reporte = await conciliacion();
      expect(reporte.comision).toBe(0);
      expect(reporte.abonos[0]).toMatchObject({ id: abonoId, estado: 'anulado' });
      // La segunda vez no deshace nada de nuevo.
      expect(
        (await http.post(`/cuentas/abonos-tarjeta/${abonoId}/anulacion`).send({ clave: CLAVE_DE_ADMIN_E2E, motivo: 'Otra vez' })).status,
      ).toBe(201);
      expect([await saldo(banco), await saldo(transbank)]).toEqual([0, 50000]);
      // Y el depósito bueno de esos días entra.
      const bueno = await depositar({ montoAbonado: 49500, fecha: hoy(), desde: hoy(), hasta: hoy(), medio: 'debito', destinoId: banco, clave: 'bueno' });
      expect(bueno.status).toBe(201);
      expect(abonoDe(bueno)).toMatchObject({ comision: 500 });
      // Queda en la bitácora, sin la clave.
      const [fila]: Array<{ detalle: string; datos: unknown }> = await entorno.app
        .get(DataSource)
        .query(`SELECT detalle, datos FROM identidad_auditoria WHERE que = 'caja.deposito-anulado'`);
      expect(fila.detalle).toContain('Monto equivocado');
      expect(JSON.stringify(fila)).not.toContain(CLAVE_DE_ADMIN_E2E);
    });
  });

  describe('la tarjeta día por día', () => {
    /** Corre los cobros de tarjeta a otro día: el cobro por la API siempre queda pagado hoy. */
    async function moverCobrosAl(dia: string, medio: 'debito' | 'credito') {
      await entorno.app
        .get(DataSource)
        .query(
          `UPDATE tesoreria_cobros SET fecha = ($1::date + time '15:00') AT TIME ZONE 'America/Santiago',
                                       fecha_pago = ($1::date + time '15:00') AT TIME ZONE 'America/Santiago'
            WHERE medio_pago = $2 AND fecha_pago >= now() - interval '1 hour'`,
          [dia, medio],
        );
    }
    const correr = (dia: string, n: number) => new Date(Date.parse(`${dia}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

    it('lo vendido hace dos semanas sin depósito sale atrasado; lo que cubre un depósito, llegado; hoy, esperando', async () => {
      const { banco, clienteId } = await cuentasDeTarjeta();
      const hace14 = correr(hoy(), -14);
      await cobrarConTarjeta(clienteId, 'debito', 30000);
      await moverCobrosAl(hace14, 'debito');
      await cobrarConTarjeta(clienteId, 'credito', 20000);
      await moverCobrosAl(hace14, 'credito');
      await cobrarConTarjeta(clienteId, 'debito', 5000);

      // Llegó el débito de ese día, no el crédito.
      expect(
        (await depositar({ montoAbonado: 29400, fecha: correr(hace14, 1), desde: hace14, hasta: hace14, medio: 'debito', destinoId: banco })).status,
      ).toBe(201);

      const r = await http.get('/cuentas/tarjeta-por-dia');

      expect(r.status).toBe(200);
      const vista = cuerpo<TarjetaPorDia>(r);
      expect(vista.diasHabilesDeEspera).toBe(2);
      const viejo = vista.dias.find((d) => d.dia === hace14);
      expect(viejo?.debito).toMatchObject({ vendido: 30000, estado: 'llego' });
      expect(viejo?.credito).toMatchObject({ vendido: 20000, estado: 'atrasado' });
      const deHoy = vista.dias.find((d) => d.dia === hoy());
      expect(deHoy?.debito).toMatchObject({ vendido: 5000, estado: 'esperando' });
      expect(vista.atrasados).toBe(1);
      expect(vista.porLlegar).toBe(25000);
      expect(vista.pendienteDeAbono).toBe(25000);

      // Con veinte días hábiles de espera, nada está atrasado todavía.
      const holgado = cuerpo<TarjetaPorDia>(await http.get('/cuentas/tarjeta-por-dia?diasHabiles=20'));
      expect(holgado.atrasados).toBe(0);
    });

    /**
     * CADA LOCAL VE LO SUYO: lo vendido se filtraba por local pero los
     * depósitos no, y con la cuenta de la tarjeta compartida (es del negocio)
     * Norte veía las ventas del Centro y el depósito del Centro las daba por
     * llegadas.
     */
    it('parado en un local se ven sus ventas con tarjeta y sus depósitos, no los del otro', async () => {
      const { banco, transbank, clienteId } = await cuentasDeTarjeta();
      const norte = await otroLocal('Sucursal Norte');
      expect(
        (await norte.put('/cuentas/destino-por-medio').send({ destinos: [{ medio: 'debito', cuentaId: transbank }] })).status,
      ).toBe(200);
      const hace14 = correr(hoy(), -14);
      await cobrarConTarjeta(clienteId, 'debito', 30000);
      const enNorte = await norte.post('/cobros').send({
        clienteId,
        fecha: new Date().toISOString(),
        medioPago: 'debito',
        imputaciones: [
          { ventaId: await ventaParaCobrar(entorno.app.get(DataSource), clienteId), monto: 20000, saldoPendiente: 20000 },
        ],
      });
      expect(enNorte.status).toBe(201);
      await moverCobrosAl(hace14, 'debito');
      // Llegó lo de la casa matriz; lo de Norte no.
      expect(
        (await depositar({ montoAbonado: 29400, fecha: correr(hace14, 1), desde: hace14, hasta: hace14, medio: 'debito', destinoId: banco })).status,
      ).toBe(201);

      const casaMatriz = cuerpo<TarjetaPorDia>(await http.get('/cuentas/tarjeta-por-dia'));
      const deNorte = cuerpo<TarjetaPorDia>(await norte.get('/cuentas/tarjeta-por-dia'));

      expect(casaMatriz.dias.find((d) => d.dia === hace14)?.debito).toMatchObject({ vendido: 30000, estado: 'llego' });
      expect(deNorte.dias.find((d) => d.dia === hace14)?.debito).toMatchObject({ vendido: 20000, estado: 'atrasado' });
    });

    it('el depósito de una máquina no da por llegado lo que se cobró con la otra el mismo día', async () => {
      const { banco, transbank, clienteId } = await cuentasDeTarjeta();
      const mercadoPago = await crearCuenta('Mercado Pago por cobrar', 'billetera_digital');
      const hace14 = correr(hoy(), -14);
      await cobrarConTarjeta(clienteId, 'debito', 30000);
      expect(
        (await http.put('/cuentas/destino-por-medio').send({ destinos: [{ medio: 'debito', cuentaId: mercadoPago }] })).status,
      ).toBe(200);
      await cobrarConTarjeta(clienteId, 'debito', 10000);
      await moverCobrosAl(hace14, 'debito');
      expect(
        (await depositar({ montoAbonado: 29400, fecha: correr(hace14, 1), desde: hace14, hasta: hace14, medio: 'debito', origenId: transbank, destinoId: banco })).status,
      ).toBe(201);

      const vista = cuerpo<TarjetaPorDia>(await http.get('/cuentas/tarjeta-por-dia'));

      // Junta las dos máquinas, y lo de Mercado Pago sigue sin llegar.
      expect(vista.dias.find((d) => d.dia === hace14)?.debito).toMatchObject({ vendido: 40000, estado: 'atrasado' });
    });
  });
});
