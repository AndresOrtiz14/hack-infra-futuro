/**
 * COBRAR CON TRANSBANK POR EL CABLE (Y GETNET POR EL WIFI) EN HIGESTIO, de
 * punta a punta (29-10-2026, traído del restaurant).
 *
 * El servidor no le habla a la máquina: la pantalla le pide el cobro al agente
 * del computador de la caja, y el agente firma cómo terminó con su llave. Acá
 * la prueba hace de agente: firma con una llave suya, que el administrador
 * registró al emparejar. Lo que se prueba es lo que el servidor cree: un
 * "aprobado" que no firmó el agente del local no aprueba nada.
 */
import { generateKeyPairSync, KeyObject, randomUUID, sign } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  AppDePruebas,
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
} from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA } from './utils/variables-de-entorno';
import { TenantContext } from '../src/shared/infrastructure/tenant-context';
import { ConexionPos } from '../src/modules/core/pagos/domain/entities/conexion-pos.entity';
import { ProveedorPos } from '../src/modules/core/pagos/domain/value-objects/proveedor-pos.vo';
import { ConexionPosRepository } from '../src/modules/core/pagos/domain/repositories/conexion-pos.repository';

describe('Cobro con la máquina por el agente del local — E2E HTTP', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  let entorno: AppDePruebas;
  let llave: KeyObject;

  function firmar(
    privada: KeyObject,
    constancia: Record<string, unknown>,
  ): { firmado: string; firma: string } {
    const firmado = JSON.stringify({
      v: 1,
      agente: 'agente-del-local',
      estado: 'aprobado',
      monto: 12_990,
      boleta: '123456',
      codigo: 0,
      mensaje: 'Aprobado',
      autorizacion: 'T12345',
      operacion: '881',
      ultimos4: '1234',
      tipoTarjeta: 'DB',
      marca: 'DB',
      cuando: new Date().toISOString(),
      ...constancia,
    });
    return { firmado, firma: sign(null, Buffer.from(firmado), privada).toString('base64') };
  }

  beforeAll(async () => {
    entorno = await crearAppDePruebas(TENANT_ID_PRUEBA);
    app = entorno.app;
    http = entorno.http;
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    await sembrarConfiguracionDePruebas(app.get(DataSource));
    const { privateKey, publicKey } = generateKeyPairSync('ed25519');
    llave = privateKey;
    const llaveCobros = publicKey
      .export({ format: 'der', type: 'spki' })
      .subarray(-32)
      .toString('base64');
    const registrado = await http
      .put('/pagos-pos/agente')
      .send({ llaveCobros, agenteId: 'agente-del-local' });
    expect(registrado.status).toBe(200);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  async function ventaEnBorrador(): Promise<string> {
    const cliente = await http.post('/clientes').send({ nombre: 'Cliente de mostrador' });
    const borrador = await http.post('/ventas').send({
      tipoDocumento: 'boleta',
      clienteId: (cliente.body as { id: string }).id,
      fecha: '2026-10-29T12:00:00.000Z',
      formaPago: 'contado',
    });
    const ventaId = (borrador.body as { id: string }).id;
    const linea = await http.post(`/ventas/${ventaId}/lineas`).send({
      linea: { descripcion: 'Pisco sour', cantidad: 1, precioUnitarioBruto: 12_990, tasaIva: '19' },
    });
    expect(linea.status).toBe(201);
    return ventaId;
  }

  /**
   * GETNET Y TRANSBANK NO SE OFRECEN hasta probarlos con una máquina real
   * (#22 de la lista del 29-11): una conexión nueva no se deja hacer. Las
   * pruebas del agente parten de una que ya estaba, como la de un negocio que
   * la conectó antes.
   */
  async function conexionQueYaEstaba(): Promise<{ status: number; body: { id: string } }> {
    const conexion = ConexionPos.conectarPorElAgente({ proveedor: ProveedorPos.TRANSBANK, ahora: new Date() });
    await TenantContext.run(TENANT_ID_PRUEBA, () => app.get(ConexionPosRepository).guardar(conexion));
    const deNuevo = await http.post('/pagos-pos/conexiones/transbank/por-el-agente');
    return { status: deNuevo.status, body: deNuevo.body as { id: string } };
  }

  it('Getnet y Transbank no se ofrecen: no salen en la lista y una conexión nueva se rechaza', async () => {
    const proveedores = (await http.get('/pagos-pos/proveedores')).body as Array<{ proveedor: string }>;
    expect(proveedores.map((p) => p.proveedor)).not.toContain('getnet');
    expect(proveedores.map((p) => p.proveedor)).not.toContain('transbank');

    for (const proveedor of ['getnet', 'transbank']) {
      const conectar = await http.post(`/pagos-pos/conexiones/${proveedor}/por-el-agente`);
      expect(conectar.status).toBe(409);
      expect((conectar.body as { code: string }).code).toBe('PROVEEDOR_NO_DISPONIBLE');
    }
  });

  it('con Transbank ya conectado, el administrador agrega la máquina con su puerto, no con una IP', async () => {
    const conexion = await conexionQueYaEstaba();
    expect(conexion.status).toBe(201);
    const conexiones = (await http.get('/pagos-pos/conexiones')).body as Array<{
      proveedor: string;
      conectadaPor: string;
    }>;
    expect(conexiones).toContainEqual(
      expect.objectContaining({ proveedor: 'transbank', conectadaPor: 'cable_del_local' }),
    );

    const conexionId = conexion.body.id;
    const conIp = await http
      .post('/pagos-pos/terminales')
      .send({
        conexionId,
        serial: '192.168.1.60',
        nombre: 'Transbank',
        sucursalId: SUCURSAL_ID_PRUEBA,
      });
    expect(conIp.status).toBe(409);
    expect((conIp.body as { code: string }).code).toBe('DIRECCION_DE_LA_MAQUINA_INVALIDA');
    const creada = await http
      .post('/pagos-pos/terminales')
      .send({ conexionId, serial: 'com3', nombre: 'Transbank', sucursalId: SUCURSAL_ID_PRUEBA });
    expect(creada.status).toBe(201);

    const agente = await http.get('/pagos-pos/agente');
    expect((agente.body as { agente: { agenteId: string } }).agente.agenteId).toBe(
      'agente-del-local',
    );
  });

  it('un aprobado que no firmó el agente no aprueba nada; el que firmó, sí', async () => {
    const conexion = await conexionQueYaEstaba();
    const creada = await http
      .post('/pagos-pos/terminales')
      .send({
        conexionId: conexion.body.id,
        serial: 'COM3',
        nombre: 'Transbank',
        sucursalId: SUCURSAL_ID_PRUEBA,
      });
    const terminalId = (creada.body as { id: string }).id;
    const ventaId = await ventaEnBorrador();
    const id = randomUUID();

    const mandado = await http.post('/pagos-pos/cobros').send({ id, ventaId, terminalId });
    expect(mandado.status).toBe(201);
    expect((mandado.body as { estado: string }).estado).toBe('sin_respuesta');

    const inventado = await http
      .post(`/pagos-pos/cobros/${id}/constancia`)
      .send(firmar(generateKeyPairSync('ed25519').privateKey, { idCobro: id }));
    expect((inventado.body as { code: string }).code).toBe('CONSTANCIA_DEL_AGENTE_INVALIDA');
    expect(((await http.get(`/pagos-pos/cobros/${id}`)).body as { estado: string }).estado).toBe(
      'sin_respuesta',
    );

    const firmado = await http
      .post(`/pagos-pos/cobros/${id}/constancia`)
      .send(firmar(llave, { idCobro: id }));
    expect(firmado.status).toBe(200);
    expect(firmado.body).toMatchObject({
      estado: 'aprobado',
      autorizacion: 'T12345',
      tarjeta: { marca: 'Redcompra', ultimos4: '1234', tipo: 'debito' },
    });
  });

  describe('Pagos #3: el cliente paga un cobro que la caja ya canceló', () => {
    async function maquinaTransbank(): Promise<string> {
      // Una conexión nueva de Transbank ya no se deja hacer
      // (`fix/getnet-y-transbank-no-se-ofrecen`): se parte de la que ya estaba.
      const conexion = await conexionQueYaEstaba();
      const creada = await http.post('/pagos-pos/terminales').send({
        conexionId: conexion.body.id,
        serial: 'COM3',
        nombre: 'Transbank',
        sucursalId: SUCURSAL_ID_PRUEBA,
      });
      return (creada.body as { id: string }).id;
    }

    it('con la venta ya anulada por la pantalla, el pago no se bota: queda aprobado y en la bandeja', async () => {
      const terminalId = await maquinaTransbank();
      const ventaId = await ventaEnBorrador();
      const id = randomUUID();
      await http.post('/pagos-pos/cobros').send({ id, ventaId, terminalId });
      // El agente no contestó: la caja canceló y anuló el borrador, como hace la pantalla.
      expect(((await http.patch(`/pagos-pos/cobros/${id}/cancelar`)).body as { estado: string }).estado).toBe('cancelado');
      expect((await http.post(`/ventas/${ventaId}/anular`)).status).toBeLessThan(300);

      const tarde = await http.post(`/pagos-pos/cobros/${id}/constancia`).send(firmar(llave, { idCobro: id }));

      expect(tarde.status).toBe(200);
      expect(tarde.body).toMatchObject({ estado: 'aprobado', autorizacion: 'T12345' });
      const bandeja = (await http.get('/pagos-pos/cobros/sin-venta')).body as Array<{ id: string; motivoSinVenta: string }>;
      expect(bandeja.map((cobro) => cobro.id)).toEqual([id]);
      expect(bandeja[0].motivoSinVenta).toContain('se anuló');
    });

    it('si la venta ya se pagó con otro cobro, el tardío sigue cancelado pero queda en la bandeja para devolverlo', async () => {
      const terminalId = await maquinaTransbank();
      const ventaId = await ventaEnBorrador();
      const primero = randomUUID();
      await http.post('/pagos-pos/cobros').send({ id: primero, ventaId, terminalId });
      await http.patch(`/pagos-pos/cobros/${primero}/cancelar`);
      const segundo = randomUUID();
      await http.post('/pagos-pos/cobros').send({ id: segundo, ventaId, terminalId });
      const pagado = await http.post(`/pagos-pos/cobros/${segundo}/constancia`).send(firmar(llave, { idCobro: segundo }));
      expect((pagado.body as { estado: string }).estado).toBe('aprobado');

      const tarde = await http
        .post(`/pagos-pos/cobros/${primero}/constancia`)
        .send(firmar(llave, { idCobro: primero, autorizacion: 'T99999' }));

      expect(tarde.status).toBe(200);
      expect(tarde.body).toMatchObject({ estado: 'cancelado', autorizacion: 'T99999' });
      const bandeja = (await http.get('/pagos-pos/cobros/sin-venta')).body as Array<{ id: string; motivoSinVenta: string }>;
      expect(bandeja.map((cobro) => cobro.id)).toEqual([primero]);
      expect(bandeja[0].motivoSinVenta).toContain('devuélvele');
    });
  });
});
