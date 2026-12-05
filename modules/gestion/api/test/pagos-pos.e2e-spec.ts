/**
 * EL COBRO CON MÁQUINA NO DUPLICA NI PIERDE PLATA (PRD del cobro integrado, M0).
 *
 * Corre contra la app Nest real y Postgres real. Lo único reemplazado es el
 * proveedor simulado, por uno al que cada prueba le dicta qué responder: así se
 * arma lo que con una máquina de verdad no se puede repetir a voluntad (el
 * envío que se corta con el pago aprobado igual, dos consultas que llegan
 * juntas). Todo lo demás —las rutas, el índice único, la versión, el buzón—
 * es el de producción.
 */
import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { SimuladorPosAdapter } from '@modules/pagos/infrastructure/simulado/simulador-pos.adapter';
import { ProveedorGuionado } from '@modules/pagos/infrastructure/simulado/proveedor-guionado';
import { BarrerCobrosPosUseCase } from '@modules/pagos/application/cobros/barrer-cobros-pos.use-case';
import { ResultadoProveedor } from '@modules/pagos/domain/ports/proveedor-terminal.port';
import {
  AppDePruebas,
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
} from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA, USUARIO_ID_PRUEBA } from './utils/variables-de-entorno';

// El barrido revisa la venta de un aprobado apenas se aprueba, sin esperar los
// diez minutos de producción. El módulo lo lee al armarse la app.
process.env.PAGOS_POS_MINUTOS_PARA_COMPLETAR_VENTA = '0';

const APROBADO: ResultadoProveedor = {
  estado: 'aprobado',
  autorizacion: '654321',
  tarjeta: { marca: 'Visa', ultimos4: '4242', tipo: 'credito' },
  respuesta: { status: 'processed' },
};

interface CuerpoDeCobro {
  id: string;
  estado: string;
  monto: number;
  terminal: { id: string; nombre: string };
  motivo: string | null;
  dondeCancelar: string | null;
  tarjeta: { marca: string | null; ultimos4: string | null; tipo: string | null } | null;
  autorizacion: string | null;
  venta: { id: string; estado: string; tipoDocumento: string; folio: number | null } | null;
  code?: string;
  intentoId?: string;
}

describe('Cobro con máquina (M0) — E2E HTTP', () => {
  const proveedor = new ProveedorGuionado();
  let app: INestApplication;
  let http: ClienteDePruebas;
  let entorno: AppDePruebas;

  beforeAll(async () => {
    entorno = await crearAppDePruebas(TENANT_ID_PRUEBA, (constructor) =>
      constructor.overrideProvider(SimuladorPosAdapter).useValue(proveedor),
    );
    app = entorno.app;
    http = entorno.http;
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    await sembrarConfiguracionDePruebas(app.get(DataSource));
    proveedor.reiniciar();
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  /**
   * La cuenta simulada del negocio, conectada como el dueño conecta Mercado Pago
   * (con el botón, ida y vuelta) pero sin salir a la red. Desde que las máquinas
   * cuelgan de una conexión (M2), no hay máquina sin ella.
   */
  async function conexionSimulada(): Promise<string> {
    const buscar = async () =>
      ((await http.get('/pagos-pos/conexiones')).body as Array<{ id: string; proveedor: string }>).find(
        (conexion) => conexion.proveedor === 'simulado',
      );
    const existente = await buscar();
    if (existente !== undefined) {
      return existente.id;
    }
    const ida = await http.post('/pagos-pos/conexiones/simulado/autorizar').set('Origin', 'http://localhost:5173');
    expect(ida.status).toBe(200);
    const { search } = new URL((ida.body as { url: string }).url);
    expect((await http.get(`/pagos-pos/conexiones/simulado/vuelta${search}`)).status).toBe(303);
    const conectada = await buscar();
    expect(conectada).toBeDefined();
    return conectada!.id;
  }

  async function crearMaquina(nombre = 'Caja 1'): Promise<string> {
    const respuesta = await http.post('/pagos-pos/terminales').send({
      conexionId: await conexionSimulada(),
      serial: `SIM-${nombre}`,
      nombre,
      sucursalId: SUCURSAL_ID_PRUEBA,
    });
    expect(respuesta.status).toBe(201);
    return (respuesta.body as { id: string }).id;
  }

  async function ventaEnBorrador(precioBruto = 12_990): Promise<string> {
    const cliente = await http.post('/clientes').send({ nombre: 'Cliente de mostrador' });
    expect(cliente.status).toBe(201);
    const borrador = await http.post('/ventas').send({
      tipoDocumento: 'boleta',
      clienteId: (cliente.body as { id: string }).id,
      fecha: '2026-09-16T12:00:00.000Z',
      formaPago: 'contado',
    });
    expect(borrador.status).toBe(201);
    const ventaId = (borrador.body as { id: string }).id;
    const linea = await http.post(`/ventas/${ventaId}/lineas`).send({
      linea: { descripcion: 'Pisco sour', cantidad: 1, precioUnitarioBruto: precioBruto, tasaIva: '19' },
    });
    expect(linea.status).toBe(201);
    return ventaId;
  }

  const cobrar = (ventaId: string, terminalId: string, id: string = randomUUID()) =>
    http.post('/pagos-pos/cobros').send({ id, ventaId, terminalId });

  const cuerpo = (respuesta: { body: unknown }) => respuesta.body as CuerpoDeCobro;

  async function eventos(intentoId: string, nombre: string): Promise<number> {
    const [fila] = await app
      .get(DataSource)
      .query<Array<{ cuenta: number }>>(
        'SELECT COUNT(*)::int AS cuenta FROM outbox_events WHERE tenant_id = $1 AND aggregate_id = $2 AND event_name = $3',
        [entorno.tenantId, intentoId, nombre],
      );
    return fila.cuenta;
  }

  it('manda a la máquina el total de la venta: la pantalla no dice cuánto cobrar', async () => {
    const terminalId = await crearMaquina();
    const ventaId = await ventaEnBorrador(12_990);

    const respuesta = await http
      .post('/pagos-pos/cobros')
      .send({ id: randomUUID(), ventaId, terminalId, montoPesos: 1 });

    expect(respuesta.status).toBe(201);
    expect(cuerpo(respuesta)).toMatchObject({
      estado: 'en_terminal',
      monto: 12_990,
      terminal: { id: terminalId, nombre: 'Caja 1' },
      dondeCancelar: 'en_la_maquina',
      venta: { id: ventaId, estado: 'borrador', tipoDocumento: 'boleta' },
    });
    expect(proveedor.envios.map((envio) => envio.montoPesos)).toEqual([12_990]);
  });

  it('M0-CA1: doble clic con el mismo id deja un solo cobro y un solo envío a la máquina', async () => {
    const terminalId = await crearMaquina();
    const ventaId = await ventaEnBorrador();
    const id = randomUUID();

    const [una, otra] = await Promise.all([cobrar(ventaId, terminalId, id), cobrar(ventaId, terminalId, id)]);

    expect([una.status, otra.status]).toEqual([201, 201]);
    expect(cuerpo(una).id).toBe(id);
    expect(cuerpo(otra).id).toBe(id);
    expect(proveedor.envios).toHaveLength(1);
    const [{ cuenta }] = await app
      .get(DataSource)
      .query<Array<{ cuenta: number }>>('SELECT COUNT(*)::int AS cuenta FROM pagos_intentos_pos WHERE venta_id = $1', [ventaId]);
    expect(cuenta).toBe(1);
  });

  it('M0-RF3: doble clic con dos ids para la misma venta: el segundo recibe 409 con el id del que está andando', async () => {
    const terminalId = await crearMaquina();
    const ventaId = await ventaEnBorrador();

    const respuestas = await Promise.all([cobrar(ventaId, terminalId), cobrar(ventaId, terminalId)]);

    const creado = respuestas.find((respuesta) => respuesta.status === 201);
    const rebotado = respuestas.find((respuesta) => respuesta.status === 409);
    expect(creado).toBeDefined();
    expect(rebotado).toBeDefined();
    expect(cuerpo(rebotado!)).toMatchObject({ code: 'YA_HAY_UN_COBRO_EN_CURSO', intentoId: cuerpo(creado!).id });
    expect(proveedor.envios).toHaveLength(1);
  });

  it('M0-RF5: el cobro guarda el local, la caja del turno abierto y quién lo mandó', async () => {
    const terminalId = await crearMaquina();
    const cuenta = await http.post('/cuentas').send({ nombre: 'Caja mostrador', tipo: 'caja' });
    expect(cuenta.status).toBe(201);
    const cajaId = (cuenta.body as { id: string }).id;
    const turno = await http.post('/cierre-caja').send({ cuentaId: cajaId, fecha: new Date().toISOString() });
    expect(turno.status).toBe(201);
    const ventaId = await ventaEnBorrador();

    const { id } = cuerpo(await cobrar(ventaId, terminalId));

    const [fila] = await app
      .get(DataSource)
      .query<Array<{ sucursal_id: string; caja_id: string | null; usuario_id: string | null }>>(
        'SELECT sucursal_id, caja_id, usuario_id FROM pagos_intentos_pos WHERE id = $1',
        [id],
      );
    expect(fila).toEqual({ sucursal_id: SUCURSAL_ID_PRUEBA, caja_id: cajaId, usuario_id: USUARIO_ID_PRUEBA });
  });

  it('un reintento con los ids en mayúsculas es el mismo cobro, no "un id de otro cobro"', async () => {
    const terminalId = await crearMaquina();
    const ventaId = await ventaEnBorrador();
    const id = randomUUID();
    expect((await cobrar(ventaId, terminalId, id)).status).toBe(201);

    const reintento = await cobrar(ventaId.toUpperCase(), terminalId.toUpperCase(), id.toUpperCase());

    expect(reintento.status).toBe(201);
    expect(cuerpo(reintento).id).toBe(id);
    expect(proveedor.envios).toHaveLength(1);
  });

  it('M0-CA2: se corta la red al enviar y el cliente paga igual: termina aprobado sin volver a cobrar', async () => {
    const terminalId = await crearMaquina();
    const ventaId = await ventaEnBorrador();
    const id = randomUUID();
    proveedor.alEnviar(new Error('se cortó la red'));

    const enviado = await cobrar(ventaId, terminalId, id);
    expect(enviado.status).toBe(201);
    expect(cuerpo(enviado).estado).toBe('sin_respuesta');

    proveedor.alConsultar(APROBADO);
    const consultado = await http.get(`/pagos-pos/cobros/${id}`);
    expect(consultado.status).toBe(200);
    expect(cuerpo(consultado)).toMatchObject({
      estado: 'aprobado',
      tarjeta: { marca: 'Visa', ultimos4: '4242', tipo: 'credito' },
      autorizacion: '654321',
      dondeCancelar: null,
    });

    // El reintento con el mismo id es el mismo cobro, y otro cobro para esa venta rebota:
    // al aprobarse, la venta se completó sola (P2) y ya no es un borrador que cobrar.
    const reintento = await cobrar(ventaId, terminalId, id);
    expect(cuerpo(reintento).estado).toBe('aprobado');
    const otro = await cobrar(ventaId, terminalId);
    expect(otro.status).toBe(409);
    expect(cuerpo(otro).code).toBe('VENTA_NO_ESTA_EN_BORRADOR');

    expect(proveedor.envios).toHaveLength(1);
    expect(await eventos(id, 'pago-pos.aprobado')).toBe(1);
  });

  it('M0-CA3: dos consultas a la vez sobre el mismo cobro publican UN solo aprobado', async () => {
    const terminalId = await crearMaquina();
    const ventaId = await ventaEnBorrador();
    const { id } = cuerpo(await cobrar(ventaId, terminalId));
    let soltar: () => void = () => undefined;
    const lasDosPreguntaron = new Promise<void>((resolver) => {
      soltar = resolver;
      // Red de seguridad: si una sola llega, la prueba falla por la cuenta y no se cuelga.
      setTimeout(resolver, 10_000);
    });
    proveedor.alConsultar(async () => {
      if (proveedor.consultas.length >= 2) {
        soltar();
      }
      await lasDosPreguntaron;
      return APROBADO;
    });

    const [una, otra] = await Promise.all([http.get(`/pagos-pos/cobros/${id}`), http.get(`/pagos-pos/cobros/${id}`)]);

    expect(proveedor.consultas).toHaveLength(2);
    expect([una.status, otra.status]).toEqual([200, 200]);
    expect([cuerpo(una).estado, cuerpo(otra).estado]).toEqual(['aprobado', 'aprobado']);
    expect(await eventos(id, 'pago-pos.aprobado')).toBe(1);
  });

  it('cancelar antes de que llegue a la máquina: queda cancelado y la venta se puede volver a cobrar', async () => {
    const terminalId = await crearMaquina();
    const ventaId = await ventaEnBorrador();
    proveedor.alEnviar(new Error('se cortó la red')).alConsultar(new Error('sin respuesta'));
    const { id } = cuerpo(await cobrar(ventaId, terminalId));

    const cancelado = await http.patch(`/pagos-pos/cobros/${id}/cancelar`);

    expect(cancelado.status).toBe(200);
    expect(cuerpo(cancelado)).toMatchObject({ estado: 'cancelado', dondeCancelar: null });
    expect(proveedor.cancelaciones.map((cancelacion) => cancelacion.idempotencyKey)).toEqual([id]);

    proveedor.alEnviar({ estado: 'en_terminal' });
    expect((await cobrar(ventaId, terminalId)).status).toBe(201);
  });

  it('cancelar cuando ya llegó a la máquina: 409 CANCELAR_EN_LA_MAQUINA y el cobro sigue vivo', async () => {
    const terminalId = await crearMaquina();
    const ventaId = await ventaEnBorrador();
    const { id } = cuerpo(await cobrar(ventaId, terminalId));

    const respuesta = await http.patch(`/pagos-pos/cobros/${id}/cancelar`);

    expect(respuesta.status).toBe(409);
    expect(cuerpo(respuesta).code).toBe('CANCELAR_EN_LA_MAQUINA');
    expect(proveedor.cancelaciones).toHaveLength(0);
    const despues = await http.get(`/pagos-pos/cobros/${id}`);
    expect(cuerpo(despues)).toMatchObject({ estado: 'en_terminal', dondeCancelar: 'en_la_maquina' });
  });

  it('M1-RF7: al recargar, la máquina retoma su cobro vivo', async () => {
    const terminalId = await crearMaquina();
    const otraMaquina = await crearMaquina('Caja 2');
    const ventaId = await ventaEnBorrador();
    const { id } = cuerpo(await cobrar(ventaId, terminalId));

    const abiertos = await http.get(`/pagos-pos/cobros/abiertos?terminalId=${terminalId}`);
    const deLaOtra = await http.get(`/pagos-pos/cobros/abiertos?terminalId=${otraMaquina}`);

    expect(abiertos.status).toBe(200);
    expect(abiertos.body as CuerpoDeCobro[]).toMatchObject([{ id, estado: 'en_terminal', venta: { id: ventaId } }]);
    expect(deLaOtra.body).toEqual([]);
  });

  it('revisar le vuelve a preguntar al proveedor y responde lo real', async () => {
    const terminalId = await crearMaquina();
    const ventaId = await ventaEnBorrador();
    const { id } = cuerpo(await cobrar(ventaId, terminalId));
    proveedor.alConsultar({ estado: 'rechazado', motivoRechazo: 'Fondos insuficientes' });

    const revisado = await http.post(`/pagos-pos/cobros/${id}/revisar`);

    expect(revisado.status).toBe(200);
    expect(cuerpo(revisado)).toMatchObject({ estado: 'rechazado', motivo: 'Fondos insuficientes' });
    expect(await eventos(id, 'pago-pos.rechazado')).toBe(1);
  });

  it('solo se cobra una venta en borrador, y los ids tienen que ser uuid', async () => {
    const terminalId = await crearMaquina();
    const ventaId = await ventaEnBorrador();
    expect((await http.post(`/ventas/${ventaId}/emitir`)).status).toBe(201);

    const emitida = await cobrar(ventaId, terminalId);
    expect(emitida.status).toBe(409);
    expect(cuerpo(emitida).code).toBe('VENTA_NO_ESTA_EN_BORRADOR');

    const idMalo = await http.get('/pagos-pos/cobros/no-es-un-uuid');
    expect(idMalo.status).toBe(400);
    expect(cuerpo(idMalo).code).toBe('ID_INVALIDO');
    expect((await http.post('/pagos-pos/cobros').send({ id: randomUUID(), ventaId: 'x', terminalId })).status).toBe(400);
    expect(proveedor.envios).toHaveLength(0);
  });

  it('M0-RF6: el barrido termina el cobro aunque la pantalla se haya cerrado, y un aprobado sin venta va a la bandeja con aviso', async () => {
    const terminalId = await crearMaquina();
    const ventaId = await ventaEnBorrador(4_500);
    proveedor.alEnviar(new Error('se cortó la red'));
    const { id } = cuerpo(await cobrar(ventaId, terminalId));
    proveedor.alConsultar(APROBADO);
    // La venta se anula mientras el cliente paga: cuando el cobro se apruebe no
    // va a haber boleta que emitir (la venta que se completa sola, P2, la manda
    // a la bandeja con ese motivo).
    expect((await http.post(`/ventas/${ventaId}/anular`)).status).toBe(201);

    // Nadie consulta: la pantalla se cerró. El barrido lo resuelve solo.
    await app.get(BarrerCobrosPosUseCase).execute();

    const cobro = await http.get(`/pagos-pos/cobros/${id}`);
    expect(cuerpo(cobro).estado).toBe('aprobado');
    // La venta no quedó hecha: a la bandeja.
    const bandeja = await http.get('/pagos-pos/cobros/sin-venta');
    expect(bandeja.status).toBe(200);
    expect(bandeja.body as CuerpoDeCobro[]).toMatchObject([{ id, estado: 'aprobado', monto: 4_500 }]);
    const avisos = await app
      .get(DataSource)
      .query<Array<{ titulo: string }>>(
        "SELECT titulo FROM notificaciones_notificaciones WHERE tenant_id = $1 AND tipo = 'cobro_sin_venta'",
        [entorno.tenantId],
      );
    expect(avisos.map((aviso) => aviso.titulo)).toEqual(['Se cobraron $4.500 con tarjeta y la venta no quedó hecha']);

    // Otra vuelta del barrido no vuelve a avisar.
    await app.get(BarrerCobrosPosUseCase).execute();
    expect(await eventos(id, 'pago-pos.cobro-sin-venta')).toBe(1);
  });

  describe('la máquina de otro negocio', () => {
    it('no se pisa mandando su id al crear una: responde 404 y la fila sigue siendo de su dueño', async () => {
      const otroNegocio = randomUUID();
      const maquinaAjena = randomUUID();
      const db = app.get(DataSource);
      await db.query(
        `INSERT INTO pagos_terminales (id, tenant_id, nombre, proveedor, serial, activa)
         VALUES ($1, $2, 'Caja del vecino', 'simulado', 'SIM-VECINO', true)`,
        [maquinaAjena, otroNegocio],
      );

      const respuesta = await http.post('/pagos-pos/terminales').send({
        id: maquinaAjena,
        conexionId: await conexionSimulada(),
        serial: 'SIM-Mia',
        nombre: 'Ahora es mía',
        sucursalId: SUCURSAL_ID_PRUEBA,
      });

      expect(respuesta.status).toBe(404);
      expect(respuesta.body).toMatchObject({ code: 'TERMINAL_POS_NO_ENCONTRADA' });
      const [fila] = await db.query<Array<{ tenant_id: string; nombre: string }>>(
        `SELECT tenant_id, nombre FROM pagos_terminales WHERE id = $1`,
        [maquinaAjena],
      );
      expect(fila).toEqual({ tenant_id: otroNegocio, nombre: 'Caja del vecino' });
      expect((await http.get('/pagos-pos/terminales')).body).toEqual([]);
    });

    it('con un id propio que todavía no existe, la máquina se crea con ese id', async () => {
      const id = randomUUID();
      const respuesta = await http.post('/pagos-pos/terminales').send({
        id,
        conexionId: await conexionSimulada(),
        serial: 'SIM-Propia',
        nombre: 'Caja 2',
        sucursalId: SUCURSAL_ID_PRUEBA,
      });
      expect(respuesta.status).toBe(201);
      expect(respuesta.body).toEqual({ id });
    });
  });
});
