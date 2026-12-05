/**
 * Suite de integración HTTP del módulo `ventas` (core): comprobantes
 * (boleta/factura), notas de crédito y notas de débito. Ver
 * `src/modules/core/ventas/infrastructure/http/comprobante-venta.controller.ts`,
 * `nota-credito.controller.ts` y `nota-debito.controller.ts` para las rutas y
 * DTOs exactos que ejercitan estos tests.
 *
 * Los flujos cruzados venta→inventario (RN-02, stock puede quedar negativo) y
 * venta→tesorería (cargo en la cuenta corriente del cliente) se verifican acá
 * (no en los suites de esos módulos) porque el origen del evento
 * `comprobante.emitido` es este módulo — igual que hace `compras.e2e-spec.ts`
 * con sus propios eventos. Esos dos handlers reaccionan al camino rápido del
 * bus (awaited antes de que `POST /ventas/:id/emitir` responda), así que no
 * hace falta sleep/poll.
 *
 * Emitir una nota de crédito/débito exige que la VENTA esté "congelada"
 * (DTE aceptado por el SII), no solo "emitida" (ver
 * `EmitirNotaCreditoUseCase`/`EmitirNotaDebitoUseCase`, guard
 * `ComprobanteNoEmitidoException`). Como los crons de fiscal están apagados
 * en tests (`FISCAL_ENVIAR_SOBRES_ENABLED`/`FISCAL_CONSULTAR_VEREDICTOS_ENABLED`,
 * ver `test/utils/variables-de-entorno.ts`), este suite empuja el DTE de
 * "timbrado" a "aceptado" a mano vía los endpoints de
 * `POST /fiscal/procesos/enviar-sobres` y `POST /fiscal/procesos/consultar-veredictos`
 * (helper `congelarVentaViaFiscal`, más abajo) — el mismo ciclo que ejercita
 * a fondo `test/fiscal.e2e-spec.ts`.
 */
import { randomUUID } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { VigenciaDelPlanCache } from '@modules/tenancy/infrastructure/nest/vigencia-del-plan.cache';
import { modulosDesdeFlagsLegado } from '@modules/tenancy/infrastructure/persistence/typeorm/modulos-desde-flags-legado';
import { DataSource } from 'typeorm';
import {
  AppDePruebas,
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  firmarTokenDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
  tokenDeAdminDe,
  CLAVE_DE_ADMIN_E2E,
  conClaveDeAdminE2E,
} from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA, USUARIO_ID_PRUEBA } from './utils/variables-de-entorno';
import { ProcesarOutboxPendienteUseCase } from '@shared/infrastructure/outbox/procesar-outbox-pendiente.use-case';

// Las últimas 3 describes de este archivo (invariantes de concurrencia y round-trip de
// persistencia) migran la lógica de los antiguos scripts manuales `scripts/verificar-p2-*.ts` y
// `scripts/verificar-f5-*.ts`/`scripts/verificar-f3-postgres.ts` (ya borrados) a tests E2E reales.
// Los dos primeros ejercitan las cosas por HTTP (crear N borradores + `Promise.all` de emitir);
// el tercero necesita acceso directo al repositorio TypeORM real porque no hay endpoint HTTP que
// exponga un "releer desde una conexión limpia" — ver comentario de cada describe.
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { EventPublisher } from '@shared/application/event-publisher';
import { EncargosDeMananaPort } from '@modules/ventas/application/ports/encargos-de-manana.port';
import { AvisarEncargosDeMananaUseCase } from '@modules/ventas/application/encargo/avisar-encargos-de-manana.use-case';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { TasaIva } from '@shared/domain/value-objects/tasa-iva.vo';
import { ComprobanteVenta } from '@modules/ventas/domain/entities/comprobante-venta.entity';
import { LineaVenta } from '@modules/ventas/domain/entities/linea-venta.entity';
import { TipoDocumentoVenta } from '@modules/ventas/domain/value-objects/tipo-documento-venta.vo';
import { ReceptorFiscal } from '@modules/ventas/domain/value-objects/receptor-fiscal.vo';
import { ComprobanteVentaRepository } from '@modules/ventas/domain/repositories/comprobante-venta.repository';

// Por defecto un sobre recién enviado agenda su primera consulta de veredicto
// ~10 min en el futuro (`POLITICA_SOBRES_POR_DEFECTO.primeraConsultaMin`,
// `enviar-sobres-pendientes.use-case.ts`) — `ConsultarVeredictosPendientesUseCase`
// solo mira sobres cuya `proximaConsultaEn` YA venció, así que sin esto el
// veredicto nunca resolvería dentro de un test. Esto es seguro pese al warning
// de orden de imports en `variables-de-entorno.ts`: `politicaSobresDesdeEnv()`
// (ver `fiscal.module.ts`) se lee dentro de un `useFactory` de Nest, que recién
// corre cuando `crearAppDePruebas()` compila el `AppModule` DENTRO de
// `beforeAll` — momento en el que este archivo ya terminó de cargar (imports
// incluidos), a diferencia de un valor leído en el top-level de un módulo al
// importarlo.
process.env.FISCAL_CONSULTA_PRIMERA_MIN = '0';

// Mismo mecanismo: una boleta timbrada NO se manda de inmediato — se acumula
// hasta 30 min (`POLITICA_SOBRES_POR_DEFECTO.ventanaBoletasMin`,
// `enviar-sobres-pendientes.use-case.ts`, RN-22 de fiscal) antes de que
// `EnviarSobresPendientesUseCase.tocaFlush()` decida mandarla, salvo que el
// sobre ya esté lleno (100 boletas). Sin este override, `POST
// /fiscal/procesos/enviar-sobres` no encuentra nada que enviar segundos
// después de emitir la venta (`procesados: 0`) y el DTE se queda "timbrado"
// para siempre dentro de un test.
process.env.FISCAL_VENTANA_BOLETAS_MIN = '0';

describe('Ventas (comprobantes, notas de crédito y notas de débito) — E2E HTTP', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  let entorno: AppDePruebas;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    http = entorno.http;
  });

  /**
   * La configuración del negocio, en CADA test.
   *
   * `limpiarTablas` la borra, y sin ella el negocio no tiene el módulo fiscal
   * encendido: desde que la emisión es por negocio y no de toda la instalación,
   * eso significa no emitir nada. Un negocio de verdad siempre tiene su
   * configuración (se crea en el alta); el de las pruebas también tiene que
   * tenerla, o esta suite estaría probando el camino del que todavía no
   * contrató la emisión.
   */
  beforeEach(async () => {
    await limpiarTablas(app);
    await conClaveDeAdminE2E(app);
    await sembrarConfiguracionDePruebas(app.get(DataSource));
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  // ---------------------------------------------------------------------
  // Helpers de precondición (todo vía API real).
  // ---------------------------------------------------------------------

  /** Registra un cliente SIN rut: la venta lo tratará como consumidor final. */
  async function crearClienteConsumidorFinal(overrides: Partial<Record<string, unknown>> = {}): Promise<string> {
    const respuesta = await http.post('/clientes').send({ nombre: 'Cliente de mostrador', ...overrides });
    expect(respuesta.status).toBe(201);
    return respuesta.body.id;
  }

  /** Registra un cliente CON rut + datos fiscales completos: sirve como receptor de factura
   * (`ReceptorFiscal.sirveParaFactura()` exige razonSocial/giro/direccion/comuna, no solo el RUT). */
  async function crearClienteFactura(overrides: Partial<Record<string, unknown>> = {}): Promise<string> {
    const registrado = await http.post('/clientes').send({
      nombre: 'Comercial Los Andes SpA',
      rut: '76.123.456-0',
      ...overrides,
    });
    expect(registrado.status).toBe(201);
    const clienteId = registrado.body.id;

    const datosFiscales = await http.patch(`/clientes/${clienteId}/datos-fiscales`).send({
      razonSocial: 'Comercial Los Andes SpA',
      giro: 'Venta al por mayor',
      direccion: 'Av. Las Condes 1234',
      comuna: 'Las Condes',
      ciudad: 'Santiago',
    });
    expect(datosFiscales.status).toBe(200);
    return clienteId;
  }

  /** Crea un producto vía la API (módulo `catalogo`) y devuelve su id: nace con stock en 0
   * (`OnProductoCreadoHandler`), precondición de las líneas de venta que sí mueven stock. */
  async function crearProducto(overrides: Partial<Record<string, unknown>> = {}): Promise<string> {
    const respuesta = await http.post('/productos').send({
      nombre: 'Tomate perita',
      precio: 1290,
      tasaIva: '19',
      ...overrides,
    });
    expect(respuesta.status).toBe(201);
    return respuesta.body.id;
  }

  /** Abre un borrador de venta vía la API y devuelve su id. */
  /**
   * El negocio de pruebas emite con el SII, así que vender sin boleta pide la
   * clave de un administrador (28-11-2026): esta es la autorización que da.
   */
  async function autorizacionParaVenderSinBoleta(): Promise<string> {
    const respuesta = await http.post('/mostrador/autorizar-interno').send({ clave: CLAVE_DE_ADMIN_E2E });
    expect(respuesta.status).toBe(200);
    return (respuesta.body as { autorizacionId: string }).autorizacionId;
  }

  async function crearBorrador(overrides: Partial<Record<string, unknown>> = {}): Promise<string> {
    const respuesta = await http.post('/ventas').send({
      tipoDocumento: 'boleta',
      clienteId: await crearClienteConsumidorFinal(),
      fecha: '2026-07-10T12:00:00.000Z',
      formaPago: 'contado',
      ...(overrides.tipoDocumento === 'ticket' ? { autorizacionInternoId: await autorizacionParaVenderSinBoleta() } : {}),
      ...overrides,
    });
    expect(respuesta.status).toBe(201);
    return respuesta.body.id;
  }

  /** Agrega una línea de renglón libre (sin producto) al borrador. */
  async function agregarLinea(ventaId: string, overrides: Partial<Record<string, unknown>> = {}) {
    const linea = {
      descripcion: 'Servicio genérico',
      cantidad: 1,
      precioUnitario: 10000,
      tasaIva: '19',
      ...overrides,
    };
    const respuesta = await http.post(`/ventas/${ventaId}/lineas`).send({ linea });
    expect(respuesta.status).toBe(201);
    return respuesta;
  }

  async function consultarVenta(ventaId: string) {
    const respuesta = await http.get(`/ventas/${ventaId}`);
    expect(respuesta.status).toBe(200);
    return respuesta.body;
  }

  // -- Precondiciones del ciclo fiscal (CAF + certificado + envío + veredicto) --

  async function solicitarCaf(tipoDte: number, cantidad = 100): Promise<void> {
    const respuesta = await http.post('/fiscal/cafs').send({ tipoDte, cantidad });
    expect(respuesta.status).toBe(201);
  }

  async function registrarCertificadoVigente(): Promise<void> {
    const respuesta = await http.post('/fiscal/certificados').send({
      rutContribuyente: '76.123.456-0',
      serie: 'SERIE-TEST-001',
      notValidAfter: '2030-01-01T00:00:00.000Z',
    });
    expect(respuesta.status).toBe(201);
  }

  /**
   * Empuja el DTE de la venta de "timbrado" a "aceptado" a mano (sin crons,
   * ver comentario de cabecera) y confirma que la venta quedó "congelada":
   * precondición de emitir una NC/ND contra ella.
   */
  async function congelarVentaViaFiscal(ventaId: string): Promise<void> {
    const enviados = await http.post('/fiscal/procesos/enviar-sobres');
    expect(enviados.status).toBe(201);
    expect(enviados.body).toMatchObject({ enviados: 1, fallidos: 0 });

    const veredictos = await http.post('/fiscal/procesos/consultar-veredictos');
    expect(veredictos.status).toBe(201);
    expect(veredictos.body).toMatchObject({ veredictosResueltos: 1 });

    const venta = await consultarVenta(ventaId);
    expect(venta.estado).toBe('congelada');
  }

  /** Crea, emite y congela una boleta consumidor final ($59.500, 1 línea IVA 19%): precondición
   * compartida de los tests de notas de crédito/débito que exigen una venta congelada. */
  async function ventaBoletaCongelada(): Promise<{ ventaId: string; clienteId: string; total: number }> {
    await solicitarCaf(39);
    // Sin folios de nota de crédito la nota no se emite: el negocio que
    // devuelve tiene los dos.
    await solicitarCaf(61);
    await registrarCertificadoVigente();

    const clienteId = await crearClienteConsumidorFinal();
    const borrador = await http.post('/ventas').send({
      tipoDocumento: 'boleta',
      clienteId,
      fecha: '2026-07-10T12:00:00.000Z',
      formaPago: 'contado',
    });
    const ventaId = borrador.body.id;
    await agregarLinea(ventaId, { descripcion: 'Notebook', cantidad: 1, precioUnitario: 50000, tasaIva: '19' });

    const emitida = await http.post(`/ventas/${ventaId}/emitir`);
    expect(emitida.status).toBe(201);

    await congelarVentaViaFiscal(ventaId);

    return { ventaId, clienteId, total: 59500 };
  }

  // ---------------------------------------------------------------------
  // Ciclo del comprobante (boleta/factura).
  // ---------------------------------------------------------------------

  describe('ciclo del comprobante: borrador → líneas → emitir → consultar/listar → anular', () => {
    // POST /ventas — abre un borrador de boleta y devuelve su id.
    it('crea un borrador de boleta', async () => {
      const clienteId = await crearClienteConsumidorFinal();

      const respuesta = await http.post('/ventas').send({
        tipoDocumento: 'boleta',
        clienteId,
        fecha: '2026-07-10T12:00:00.000Z',
        formaPago: 'contado',
      });

      expect(respuesta.status).toBe(201);
      expect(respuesta.body).toEqual({ id: expect.any(String) });
      const venta = await consultarVenta(respuesta.body.id);
      expect(venta).toMatchObject({ tipoDocumento: 'boleta', estado: 'borrador', correlativo: null });
    });

    // POST /ventas — abre un borrador de factura (exige receptor real al emitir, no al crear).
    it('crea un borrador de factura', async () => {
      const clienteId = await crearClienteFactura();

      const respuesta = await http.post('/ventas').send({
        tipoDocumento: 'factura',
        clienteId,
        fecha: '2026-07-10T12:00:00.000Z',
        formaPago: 'credito',
      });

      expect(respuesta.status).toBe(201);
      const venta = await consultarVenta(respuesta.body.id);
      expect(venta).toMatchObject({ tipoDocumento: 'factura', estado: 'borrador' });
    });

    // POST /ventas/:id/lineas + PATCH .../lineas/:lineaId + DELETE .../lineas/:lineaId — agrega,
    // actualiza y quita renglones del borrador (RN-06: solo editable en borrador).
    it('agrega, actualiza y quita líneas del borrador', async () => {
      const ventaId = await crearBorrador();

      await agregarLinea(ventaId, { descripcion: 'Tomate perita', cantidad: 2, precioUnitario: 1290, tasaIva: '19' });
      const conLinea = await consultarVenta(ventaId);
      expect(conLinea.lineas).toHaveLength(1);
      const lineaId = conLinea.lineas[0].id;
      expect(conLinea.lineas[0]).toMatchObject({ descripcion: 'Tomate perita', cantidad: 2, precioUnitario: 1290 });

      const actualizada = await http.patch(`/ventas/${ventaId}/lineas/${lineaId}`).send({ cantidad: 5 });
      expect(actualizada.status).toBe(200);
      const conCantidadNueva = await consultarVenta(ventaId);
      expect(conCantidadNueva.lineas[0]).toMatchObject({ cantidad: 5 });

      const quitada = await http.delete(`/ventas/${ventaId}/lineas/${lineaId}`);
      expect(quitada.status).toBe(200);
      const sinLineas = await consultarVenta(ventaId);
      expect(sinLineas.lineas).toHaveLength(0);
    });

    // POST /ventas/:id/emitir — asigna correlativo (RN-08) y pasa el estado a "emitida".
    it('emite una boleta y le asigna correlativo', async () => {
      const ventaId = await crearBorrador();
      await agregarLinea(ventaId);

      const respuesta = await http.post(`/ventas/${ventaId}/emitir`);

      expect(respuesta.status).toBe(201);
      expect(respuesta.body).toMatchObject({ correlativo: expect.any(Number) });
      expect(respuesta.body.correlativo).toBeGreaterThan(0);
      const venta = await consultarVenta(ventaId);
      expect(venta).toMatchObject({ estado: 'emitida', correlativo: respuesta.body.correlativo });
    });

    // POST /ventas/:id/emitir — una factura exige receptor real (RUT + razón social + giro +
    // dirección + comuna); un cliente sin esos datos NO sirve (ReceptorInvalidoParaFacturaException).
    it('emite una factura con receptor completo', async () => {
      const clienteId = await crearClienteFactura();
      const borrador = await http.post('/ventas').send({
        tipoDocumento: 'factura',
        clienteId,
        fecha: '2026-07-10T12:00:00.000Z',
        formaPago: 'credito',
      });
      await agregarLinea(borrador.body.id, { descripcion: 'Servicio de consultoría', cantidad: 1, precioUnitario: 100000, tasaIva: '19' });

      const respuesta = await http.post(`/ventas/${borrador.body.id}/emitir`);

      expect(respuesta.status).toBe(201);
      const venta = await consultarVenta(borrador.body.id);
      expect(venta.estado).toBe('emitida');
    });

    // GET /ventas/:id — consulta con totales derivados (neto/iva/total).
    it('consulta una venta con sus totales derivados', async () => {
      const ventaId = await crearBorrador();
      await agregarLinea(ventaId, { cantidad: 2, precioUnitario: 1000, tasaIva: '19' });

      const venta = await consultarVenta(ventaId);

      expect(venta.totales).toMatchObject({ netoGravado: 2000, iva: Math.round(2000 * 0.19), total: 2000 + Math.round(2000 * 0.19) });
    });

    // GET /ventas/:id — id inexistente responde 404.
    it('responde 404 al consultar una venta inexistente', async () => {
      const respuesta = await http.get('/ventas/00000000-0000-4000-8000-000000000099');

      expect(respuesta.status).toBe(404);
    });

    // GET /ventas — una PÁGINA de las ventas del tenant, nunca el historial entero.
    it('lista las ventas del tenant como página, con el total', async () => {
      await crearBorrador();
      await crearBorrador();

      const respuesta = await http.get('/ventas');

      expect(respuesta.status).toBe(200);
      expect(respuesta.body.items).toHaveLength(2);
      expect(respuesta.body.total).toBe(2);
      expect(respuesta.body.limite).toBe(100);
    });

    // GET /ventas?limite&offset — paginar no puede repetir ni perder ventas.
    it('pagina sin repetir ni saltear', async () => {
      for (let i = 0; i < 3; i++) await crearBorrador();

      const p1 = await http.get('/ventas?limite=2&offset=0');
      const p2 = await http.get('/ventas?limite=2&offset=2');

      expect(p1.body.items).toHaveLength(2);
      expect(p2.body.items).toHaveLength(1);
      expect(p1.body.total).toBe(3);
      const ids = [...p1.body.items, ...p2.body.items].map((v: { id: string }) => v.id);
      expect(new Set(ids).size).toBe(3);
    });

    // GET /ventas?limite=999999 — el tope lo pone el servidor, no el cliente.
    it('acota el límite aunque se pida uno enorme', async () => {
      await crearBorrador();

      const respuesta = await http.get('/ventas?limite=999999');

      expect(respuesta.status).toBe(200);
      expect(respuesta.body.limite).toBe(500);
    });

    // GET /ventas?estado= — filtra en la base, no en el cliente.
    it('filtra por estado', async () => {
      const emitida = await crearBorrador();
      await agregarLinea(emitida);
      await http.post(`/ventas/${emitida}/emitir`);
      await crearBorrador();

      const soloEmitidas = await http.get('/ventas?estado=emitida');
      const soloBorradores = await http.get('/ventas?estado=borrador');

      expect(soloEmitidas.body.total).toBe(1);
      expect(soloEmitidas.body.items[0].id).toBe(emitida);
      expect(soloBorradores.body.total).toBe(1);
    });

    // GET /ventas?estado=cualquiera — un filtro inválido se rechaza, no se ignora.
    it('rechaza un estado que no existe', async () => {
      const respuesta = await http.get('/ventas?estado=inventado');

      expect(respuesta.status).toBe(400);
    });

    // GET /ventas/resumen — LA CIFRA "VENDIDO" DEL FILTRO ENTERO.
    //
    // La pantalla "Mis ventas" sumaba lo que tenía cargado, o sea la página: con
    // el filtro Mes, don Claudio veía 100 documentos y $294.601 cuando eran 109 y
    // $324.251. El resumen tiene que dar los mismos números que daría sumar la
    // tabla completa con el criterio de la pantalla, sin importar el límite con
    // el que se esté paginando: los documentos VIGENTES (emitida y congelada),
    // cada uno menos lo que se le devolvió con notas de crédito.
    describe('GET /ventas/resumen', () => {
      /** Una venta con una sola línea, ya lista para sumar. */
      async function ventaCon(linea: Record<string, unknown>): Promise<string> {
        const ventaId = await crearBorrador();
        await agregarLinea(ventaId, linea);
        return ventaId;
      }

      /** Una venta emitida: lo único que cuenta como vendido. */
      async function ventaEmitidaCon(...lineas: Array<Record<string, unknown>>): Promise<string> {
        const ventaId = await crearBorrador();
        for (const linea of lineas) await agregarLinea(ventaId, linea);
        const emitida = await http.post(`/ventas/${ventaId}/emitir`);
        expect(emitida.status).toBe(201);
        return ventaId;
      }

      /** La cuenta de la pantalla, fila por fila: vigentes, menos lo devuelto. */
      function loQueMuestraLaTabla(cuerpoDelListado: unknown) {
        const { items } = cuerpoDelListado as {
          items: Array<{ estado: string; acreditado?: number; totales: { total: number } }>;
        };
        const vigentes = items.filter((v) => v.estado === 'emitida' || v.estado === 'congelada');
        return {
          cantidad: vigentes.length,
          monto: vigentes.reduce((suma, v) => suma + v.totales.total - (v.acreditado ?? 0), 0),
        };
      }

      it('suma las 3 ventas del filtro aunque la página traiga 2', async () => {
        // Dos a precio de góndola (lo que usa el mostrador) y una en modo neto.
        await ventaEmitidaCon({ precioUnitarioBruto: 1190, cantidad: 2, precioUnitario: undefined });
        await ventaEmitidaCon({ precioUnitarioBruto: 990, cantidad: 3, descuento: 70, precioUnitario: undefined });
        await ventaEmitidaCon({ precioUnitario: 10000, cantidad: 1 });

        const pagina = await http.get('/ventas?limite=2');
        const resumen = await http.get('/ventas/resumen?limite=2');

        expect(pagina.body.items).toHaveLength(2);
        expect(resumen.status).toBe(200);
        // 2.380 + 2.900 + 11.900: los 3 documentos, no los 2 de la página.
        expect(resumen.body).toEqual({ cantidad: 3, monto: 17180, busca: null });
      });

      // El caso que hacía mentir al resumen por un peso: el redondeo del dominio
      // (Math.round sobre doubles) no es el de `numeric`. Tomate a $1.290 el kilo,
      // 0,35 kg: en decimal exacto son $451,50 y `numeric` da $452, pero el
      // producto en double es 451,49999999999994 y la fila de la tabla dice $451.
      it('cuadra peso a peso con la suma de la tabla completa, también por kilo', async () => {
        const porKilo = await ventaEmitidaCon(
          { precioUnitarioBruto: 1290, cantidad: 0.35, precioUnitario: undefined },
          { precioUnitarioBruto: 1490, cantidad: 1.15, precioUnitario: undefined },
        );
        await ventaEmitidaCon({ precioUnitarioBruto: 2490, cantidad: 1.5, precioUnitario: undefined });
        await ventaEmitidaCon({ precioUnitarioBruto: 3490, cantidad: 1, tasaIva: '0', precioUnitario: undefined });
        await ventaEmitidaCon({ precioUnitario: 7350, cantidad: 2 });

        const todas = await http.get('/ventas?limite=500');
        const resumen = await http.get('/ventas/resumen?limite=2');

        // $451 + $1.713, no $452 + $1.714.
        const conKilos = (await consultarVenta(porKilo)) as { totales: { total: number } };
        expect(conKilos.totales.total).toBe(2164);
        expect(resumen.body).toEqual({ ...loQueMuestraLaTabla(todas.body), busca: null });
      });

      // Lo que la pantalla llama "Vendido" no es la suma de la tabla: el borrador
      // todavía no le vendió nada a nadie, la anulada dejó de existir, y la boleta
      // devuelta con nota de crédito no dejó la plata que dice su total.
      it('no cuenta borradores ni anuladas, y descuenta lo devuelto con notas de crédito', async () => {
        const { ventaId } = await ventaBoletaCongelada(); // $59.500, congelada
        const nc = await http.post('/notas-credito').send({
          comprobanteId: ventaId,
          CodigoReferenciaSii: 'anula',
          motivo: 'Anulación total',
          fecha: '2026-07-10T12:00:00.000Z',
          lineas: [{ descripcion: 'Notebook', cantidad: 1, precioUnitario: 50000, tasaIva: '19' }],
        });
        const notaId = (nc.body as { id: string }).id;
        expect((await http.post(`/notas-credito/${notaId}/emitir`)).status).toBe(201);
        await ventaCon({ precioUnitario: 20000, cantidad: 1 }); // borrador
        const aAnular = await ventaCon({ precioUnitario: 7000, cantidad: 1 });
        expect((await http.post(`/ventas/${aAnular}/anular`)).status).toBe(201);

        const resumen = await http.get('/ventas/resumen');

        // Los $59.500 de la boleta menos los $50.000 que la nota de crédito le
        // devolvió: lo mismo que muestra la tarjeta de la pantalla.
        const todas = await http.get('/ventas?limite=500');
        expect(loQueMuestraLaTabla(todas.body)).toEqual({ cantidad: 1, monto: 9500 });
        expect(resumen.body).toEqual({ cantidad: 1, monto: 9500, busca: null });
      });

      it('mira los mismos documentos que el listado al filtrar por estado', async () => {
        const emitida = await ventaCon({ precioUnitarioBruto: 5000, cantidad: 1, precioUnitario: undefined });
        await http.post(`/ventas/${emitida}/emitir`);
        await ventaCon({ precioUnitarioBruto: 99000, cantidad: 1, precioUnitario: undefined });

        const resumen = await http.get('/ventas/resumen?estado=emitida');

        // El borrador de $99.000 no entra: el listado con ese filtro tampoco lo trae.
        expect(resumen.body).toEqual({ cantidad: 1, monto: 5000, busca: null });
      });

      it('responde en cero cuando el filtro no encuentra nada', async () => {
        const resumen = await http.get('/ventas/resumen?desde=2020-01-01T00:00:00.000Z&hasta=2020-01-31T23:59:59.000Z');

        expect(resumen.status).toBe(200);
        expect(resumen.body).toEqual({ cantidad: 0, monto: 0, busca: null });
      });

      // Zona prohibida: un endpoint que suma plata de todo el negocio tiene que
      // respetar el local y el negocio igual que el listado, y eso se prueba, no
      // se lee.
      it('el negocio de al lado no ve un peso de este', async () => {
        const otroNegocio = '00000000-0000-4000-8000-0000000000ff';
        await ventaEmitidaCon({ precioUnitarioBruto: 12000, cantidad: 1, precioUnitario: undefined });

        const desdeElOtro = await request(app.getHttpServer())
          .get('/ventas/resumen')
          .set('X-Tenant', otroNegocio)
          .set('Authorization', `Bearer ${await tokenDeAdminDe(app, otroNegocio)}`);

        expect(desdeElOtro.status).toBe(200);
        expect(desdeElOtro.body).toEqual({ cantidad: 0, monto: 0, busca: null });
      });
    });


    // GET /ventas?busca= — EL BUSCADOR DE LA PANTALLA, RESUELTO EN LA BASE.
    //
    // "Mis ventas" filtraba el texto sobre lo que tenía cargado, y lo cargado es
    // una tanda de 100. Con 209 ventas en el mes, buscar la boleta 17 o "Jamón"
    // contestaba "No hay ventas en este período" aunque estuvieran ahí: no
    // estaban en las 100. Y lo contestaba con cara de certeza, así que el que lo
    // leía se quedaba con que esa venta no existía.
    describe('GET /ventas?busca=', () => {
      /** Una venta emitida en una fecha propia, para que el orden sea el mismo siempre. */
      async function ventaEmitida(
        clienteId: string,
        minuto: number,
        linea: Record<string, unknown>,
      ): Promise<string> {
        const creada = await http.post('/ventas').send({
          tipoDocumento: 'boleta',
          clienteId,
          fecha: new Date(Date.UTC(2026, 6, 10, 8, minuto)).toISOString(),
          formaPago: 'contado',
          lineas: [{ cantidad: 1, tasaIva: '19', ...linea }],
        });
        expect(creada.status).toBe(201);
        const emitida = await http.post(`/ventas/${creada.body.id}/emitir`);
        expect(emitida.status).toBe(201);
        return creada.body.id;
      }

      /** El cuerpo del listado, tipado: `body` es `any` y leerlo suelto no avisa de nada. */
      function listadoDe(cuerpo: unknown) {
        return cuerpo as {
          total: number;
          items: Array<{ correlativo: number; lineas: Array<{ descripcion: string }> }>;
        };
      }

      /**
       * EL CASO DE DON CLAUDIO, CON LOS NÚMEROS QUE LO ROMPÍAN: 120 ventas y la
       * que se busca fuera de la primera tanda. Filtrando en el navegador, esta
       * búsqueda contesta "no hay ventas" sobre una boleta que está en la base.
       */
      it('encuentra la venta 7 entre 120, aunque no esté en la tanda cargada', async () => {
        const clienteId = await crearClienteConsumidorFinal();
        // De a una. Son 240 llamadas y tarda, pero en paralelo el servidor de
        // pruebas cortaba conexiones (ECONNRESET) y el test fallaba por eso y
        // no por lo que mide.
        for (let n = 0; n < 120; n++) {
          await ventaEmitida(clienteId, n, { descripcion: `Venta ${n}`, precioUnitario: 1000 + n });
        }

        // La pantalla baja 100 de 120, y la 7 es de las más viejas: no está.
        const tanda = listadoDe((await http.get('/ventas?limite=100')).body);
        expect(tanda.total).toBe(120);
        expect(tanda.items).toHaveLength(100);
        expect(tanda.items.some((v) => v.correlativo === 7)).toBe(false);

        const respuesta = await http.get('/ventas?busca=7');
        expect(respuesta.status).toBe(200);
        const buscada = listadoDe(respuesta.body);

        const correlativos = buscada.items.map((v) => v.correlativo);
        expect(correlativos).toContain(7);
        // Y no devuelve el mes entero: solo los números que contienen un 7.
        expect(buscada.total).toBeLessThan(120);
        expect(correlativos).not.toContain(4);
      });

      // "ÚLTIMAS COMPRAS" DE LA FICHA (29-11-2026): por el id del cliente, no
      // por su nombre. Dos "María" son dos clientes.
      it('las ventas de un cliente se piden por su id, y no traen las de otra con el mismo nombre', async () => {
        const maria = await crearClienteConsumidorFinal({ nombre: 'María' });
        const otraMaria = await crearClienteConsumidorFinal({ nombre: 'María' });
        const suya = await ventaEmitida(maria, 1, { descripcion: 'Pan amasado', precioUnitario: 1000 });
        await ventaEmitida(otraMaria, 2, { descripcion: 'Queso mantecoso', precioUnitario: 5000 });

        const respuesta = await http.get(`/ventas?clienteId=${maria}`);

        expect(respuesta.status).toBe(200);
        const listado = respuesta.body as { total: number; items: Array<{ id: string }> };
        expect(listado.total).toBe(1);
        expect(listado.items.map((v) => v.id)).toEqual([suya]);
      });

      it('encuentra por nombre de producto, y el resumen suma solo esas', async () => {
        const clienteId = await crearClienteConsumidorFinal();
        await ventaEmitida(clienteId, 1, { descripcion: 'Jamón de pierna', precioUnitario: 3000 });
        await ventaEmitida(clienteId, 2, { descripcion: 'Pan amasado', precioUnitario: 1000 });
        await ventaEmitida(clienteId, 3, { descripcion: 'Queso mantecoso', precioUnitario: 5000 });

        const listado = listadoDe((await http.get('/ventas?busca=Jam')).body);
        const resumen = await http.get('/ventas/resumen?busca=Jam');

        expect(listado.total).toBe(1);
        expect(listado.items[0].lineas[0].descripcion).toBe('Jamón de pierna');
        // Los tres números de arriba miran las MISMAS ventas que la tabla: sin
        // esto, la tabla mostraba una boleta de $3.570 y arriba decía $10.710.
        expect(resumen.body).toEqual({ cantidad: 1, monto: 3570, busca: 'Jam' });
      });

      it('encuentra por nombre y por RUT del cliente, con puntos o sin ellos', async () => {
        const conRut = await crearClienteFactura({ nombre: 'Panadería Pérez', rut: '76.543.210-3' });
        const otro = await crearClienteConsumidorFinal();
        await ventaEmitida(conRut, 1, { descripcion: 'Harina', precioUnitario: 8000 });
        await ventaEmitida(otro, 2, { descripcion: 'Harina', precioUnitario: 9000 });

        const porNombre = listadoDe((await http.get('/ventas?busca=Pérez')).body);
        const conPuntos = listadoDe((await http.get('/ventas?busca=76.543.210')).body);
        const sinPuntos = listadoDe((await http.get('/ventas?busca=76543210')).body);

        expect(porNombre.total).toBe(1);
        expect(conPuntos.total).toBe(1);
        expect(sinPuntos.total).toBe(1);
      });

      // El `%` es el comodín de LIKE: sin escaparlo, escribirlo en el buscador
      // devolvía TODAS las ventas del período como si coincidieran.
      it('trata el % del buscador como una letra más', async () => {
        const clienteId = await crearClienteConsumidorFinal();
        await ventaEmitida(clienteId, 1, { descripcion: 'Pan amasado', precioUnitario: 1000 });
        await ventaEmitida(clienteId, 2, { descripcion: 'Descuento 20% socios', precioUnitario: 2000 });

        const comodin = listadoDe((await http.get('/ventas?busca=%25')).body);

        expect(comodin.total).toBe(1);
        expect(comodin.items[0].lineas[0].descripcion).toBe('Descuento 20% socios');
      });

      it('sin coincidencias contesta vacío, no el período entero', async () => {
        const clienteId = await crearClienteConsumidorFinal();
        await ventaEmitida(clienteId, 1, { descripcion: 'Pan amasado', precioUnitario: 1000 });

        const listado = listadoDe((await http.get('/ventas?busca=bicicleta')).body);
        const resumen = await http.get('/ventas/resumen?busca=bicicleta');

        expect(listado.total).toBe(0);
        expect(listado.items).toEqual([]);
        expect(resumen.body).toEqual({ cantidad: 0, monto: 0, busca: 'bicicleta' });
      });

      // Un buscador de espacios es un buscador vacío: si se aplicara, no
      // encontraría nada y la pantalla se vaciaría sola.
      it('un buscador con espacios y nada más no filtra', async () => {
        const clienteId = await crearClienteConsumidorFinal();
        await ventaEmitida(clienteId, 1, { descripcion: 'Pan amasado', precioUnitario: 1000 });

        const listado = listadoDe((await http.get('/ventas?busca=%20%20')).body);

        expect(listado.total).toBe(1);
      });
    });

    // POST /ventas con clave de idempotencia — el reintento no duplica la venta.
    describe('clave de idempotencia', () => {
      /** Un solo cliente para toda esta sección: el que cambia es el intento, no el cliente. */
      let clienteId: string;
      beforeEach(async () => {
        clienteId = await crearClienteConsumidorFinal();
      });

      const cobrar = (clave?: string, porHeader = false) => {
        const cuerpo: Record<string, unknown> = {
          tipoDocumento: 'boleta',
          clienteId,
          fecha: new Date().toISOString(),
          formaPago: 'contado',
          lineas: [{ descripcion: 'Pan', cantidad: 2, precioUnitarioBruto: 1190, tasaIva: '19' }],
        };
        if (clave !== undefined && !porHeader) {
          cuerpo.claveIdempotencia = clave;
        }
        const peticion = http.post('/ventas');
        if (clave !== undefined && porHeader) {
          peticion.set('Idempotency-Key', clave);
        }
        return peticion.send(cuerpo);
      };

      it('el reintento con la misma clave devuelve la misma venta', async () => {
        const primera = await cobrar('intento-abc');
        const reintento = await cobrar('intento-abc');

        expect(primera.status).toBe(201);
        expect(reintento.body.id).toBe(primera.body.id);
        const listado = await http.get('/ventas');
        expect(listado.body.total).toBe(1);
      });

      it('la venta recuperada conserva sus líneas y su total', async () => {
        const primera = await cobrar('intento-abc');
        await cobrar('intento-abc');

        const venta = await consultarVenta(primera.body.id);
        expect(venta.lineas).toHaveLength(1);
        expect(venta.totales.total).toBe(2380);
      });

      it('la clave también se acepta por el header Idempotency-Key', async () => {
        const primera = await cobrar('intento-por-header', true);
        const reintento = await cobrar('intento-por-header', true);

        expect(reintento.body.id).toBe(primera.body.id);
        expect((await http.get('/ventas')).body.total).toBe(1);
      });

      it('dos cobros distintos son dos ventas distintas', async () => {
        await cobrar('intento-abc');
        await cobrar('intento-def');

        expect((await http.get('/ventas')).body.total).toBe(2);
      });

      it('sin clave, cada llamada crea su venta', async () => {
        await cobrar();
        await cobrar();

        expect((await http.get('/ventas')).body.total).toBe(2);
      });

      // La garantía de verdad es el índice único: dos requests a la vez.
      it('dos reintentos SIMULTÁNEOS terminan en una sola venta', async () => {
        const [a, b] = await Promise.all([cobrar('intento-simultaneo'), cobrar('intento-simultaneo')]);

        expect(a.status).toBe(201);
        expect(b.status).toBe(201);
        expect(a.body.id).toBe(b.body.id);
        expect((await http.get('/ventas')).body.total).toBe(1);
      });
    });

    // POST /ventas/:id/anular — RN: un borrador se puede anular directo (sin pasar por el SII).
    it('anula un borrador', async () => {
      const ventaId = await crearBorrador();

      const respuesta = await http.post(`/ventas/${ventaId}/anular`);

      expect(respuesta.status).toBe(201);
      const venta = await consultarVenta(ventaId);
      expect(venta.estado).toBe('anulada');
    });

    // POST /ventas/:id/anular — una venta YA EMITIDA no se anula directo (ComprobanteNoAnulableException,
    // hay que pasar por NC). El código de dominio viaja en el body (`code`), no solo el status.
    it('rechaza anular una venta ya emitida', async () => {
      const ventaId = await crearBorrador();
      await agregarLinea(ventaId);
      await http.post(`/ventas/${ventaId}/emitir`);

      const respuesta = await http.post(`/ventas/${ventaId}/anular`);

      expect(respuesta.status).toBeGreaterThanOrEqual(400);
      expect(respuesta.status).toBeLessThan(500);
      expect(respuesta.body.code).toBe('COMPROBANTE_NO_ANULABLE');
    });
  });

  // ---------------------------------------------------------------------
  // Boleta de alto monto (Resolución Ex. SII N°44/2025).
  // ---------------------------------------------------------------------

  describe('boleta de alto monto exige receptor identificado', () => {
    // POST /ventas/:id/emitir — boleta a consumidor final sobre el umbral ($5.100.000 por defecto,
    // `UMBRAL_BOLETA_NOMINATIVA_CLP_POR_DEFECTO`) es rechazada: BoletaAltoMontoRequiereReceptorException.
    it('rechaza emitir una boleta de alto monto a consumidor final', async () => {
      const ventaId = await crearBorrador();
      await agregarLinea(ventaId, { descripcion: 'Notebook gamer', cantidad: 1, precioUnitario: 6_000_000, tasaIva: '0' });

      const respuesta = await http.post(`/ventas/${ventaId}/emitir`);

      expect(respuesta.status).toBeGreaterThanOrEqual(400);
      expect(respuesta.status).toBeLessThan(500);
      expect(respuesta.body.code).toBe('BOLETA_ALTO_MONTO_REQUIERE_RECEPTOR');
    });

    // POST /ventas/:id/emitir — la MISMA boleta, bajo el umbral, sí emite (contraste con el test
    // anterior: no es que las boletas a consumidor final estén prohibidas, es el MONTO).
    it('emite una boleta bajo el umbral a consumidor final', async () => {
      const ventaId = await crearBorrador();
      await agregarLinea(ventaId, { descripcion: 'Notebook', cantidad: 1, precioUnitario: 1_000_000, tasaIva: '0' });

      const respuesta = await http.post(`/ventas/${ventaId}/emitir`);

      expect(respuesta.status).toBe(201);
    });
  });

  // ---------------------------------------------------------------------
  // Notas de crédito.
  // ---------------------------------------------------------------------

  describe('notas de crédito', () => {
    // POST /notas-credito — contra una venta inexistente responde 404 (ComprobanteNoEncontradoException).
    it('responde 404 al crear una NC contra una venta inexistente', async () => {
      const respuesta = await http.post('/notas-credito').send({
        comprobanteId: '00000000-0000-4000-8000-000000000099',
        CodigoReferenciaSii: 'anula',
        motivo: 'Devolución',
        fecha: '2026-07-10T12:00:00.000Z',
      });

      expect(respuesta.status).toBe(404);
    });

    // POST /notas-credito — contra una venta TODAVÍA en borrador (nunca emitida) es rechazada
    // (ComprobanteNoEmitidoException): una NC solo corrige un documento que ya existe tributariamente.
    it('rechaza crear una NC contra una venta en borrador', async () => {
      const ventaId = await crearBorrador();
      await agregarLinea(ventaId);

      const respuesta = await http.post('/notas-credito').send({
        comprobanteId: ventaId,
        CodigoReferenciaSii: 'anula',
        motivo: 'Devolución',
        fecha: '2026-07-10T12:00:00.000Z',
      });

      expect(respuesta.status).toBeGreaterThanOrEqual(400);
      expect(respuesta.status).toBeLessThan(500);
      expect(respuesta.body.code).toBe('COMPROBANTE_NO_EMITIDO');
    });

    // POST /notas-credito — el ValidationPipe (@IsIn) rechaza un CodigoReferenciaSii fuera del
    // catálogo ('anula'|'corrige_texto'|'corrige_montos') ANTES de tocar el dominio (por eso no
    // hace falta una venta real de precondición acá); los tres valores válidos SÍ crean el
    // borrador (codRefDesdeApi los mapea a 1/2/3, ver codigo-referencia-sii.mapper.ts).
    it('rechaza un CodigoReferenciaSii desconocido con 400', async () => {
      const respuesta = await http.post('/notas-credito').send({
        comprobanteId: '00000000-0000-4000-8000-000000000099',
        CodigoReferenciaSii: 'motivo_inventado',
        motivo: 'Devolución',
        fecha: '2026-07-10T12:00:00.000Z',
      });

      expect(respuesta.status).toBe(400);
    });

    it.each(['anula', 'corrige_texto', 'corrige_montos'] as const)(
      // POST /notas-credito — cada CodigoReferenciaSii válido del catálogo abre el borrador.
      'acepta CodigoReferenciaSii "%s"',
      async (codigo) => {
        const { ventaId } = await ventaBoletaCongelada();

        const respuesta = await http.post('/notas-credito').send({
          comprobanteId: ventaId,
          CodigoReferenciaSii: codigo,
          motivo: 'Devolución de mercadería',
          fecha: '2026-07-10T12:00:00.000Z',
        });

        expect(respuesta.status).toBe(201);
      },
    );

    // POST /notas-credito/:id/lineas — agrega un renglón al borrador de la NC.
    it('agrega una línea al borrador de la NC', async () => {
      const { ventaId } = await ventaBoletaCongelada();
      const nc = await http.post('/notas-credito').send({
        comprobanteId: ventaId,
        CodigoReferenciaSii: 'corrige_montos',
        motivo: 'Descuento comercial',
        fecha: '2026-07-10T12:00:00.000Z',
      });

      const respuesta = await http
        .post(`/notas-credito/${nc.body.id}/lineas`)
        .send({ linea: { descripcion: 'Descuento', cantidad: 1, precioUnitario: 5000, tasaIva: '19' } });

      expect(respuesta.status).toBe(201);
      const consultada = await http.get(`/notas-credito/${nc.body.id}`);
      expect(consultada.body.lineas).toHaveLength(1);
    });

    // Sin folios de nota de crédito (61) la nota no se emite: la plata y el
    // stock se movían en el acto y el documento no llegaba nunca al SII.
    it('sin folios de nota de crédito no emite la nota, y la pantalla lo puede saber antes', async () => {
      await solicitarCaf(39);
      await registrarCertificadoVigente();
      const clienteId = await crearClienteConsumidorFinal();
      const borrador = await http.post('/ventas').send({
        tipoDocumento: 'boleta',
        clienteId,
        fecha: '2026-07-10T12:00:00.000Z',
        formaPago: 'contado',
      });
      const ventaId = (borrador.body as { id: string }).id;
      await agregarLinea(ventaId, { descripcion: 'Notebook', cantidad: 1, precioUnitario: 50000, tasaIva: '19' });
      expect((await http.post(`/ventas/${ventaId}/emitir`)).status).toBe(201);
      await congelarVentaViaFiscal(ventaId);

      expect((await http.get('/notas-credito/folios')).body).toEqual({ hayFolios: false });
      const nc = await http.post('/notas-credito').send({
        comprobanteId: ventaId,
        CodigoReferenciaSii: 'anula',
        motivo: 'Devolución',
        formaDevolucion: 'efectivo',
        fecha: '2026-07-10T12:00:00.000Z',
        lineas: [{ descripcion: 'Notebook', cantidad: 1, precioUnitario: 50000, tasaIva: '19' }],
      });
      expect(nc.status).toBe(201);
      const notaId = (nc.body as { id: string }).id;

      const emitida = await http.post(`/notas-credito/${notaId}/emitir`);
      expect([emitida.status, (emitida.body as { code: string }).code]).toEqual([409, 'NOTA_CREDITO_SIN_FOLIOS']);
      expect(((await http.get(`/notas-credito/${notaId}`)).body as { estado: string }).estado).toBe('borrador');
      expect(((await consultarVenta(ventaId)) as { acreditado: number }).acreditado).toBe(0);

      // Con los folios cargados, la misma nota sale.
      await solicitarCaf(61);
      expect((await http.get('/notas-credito/folios')).body).toEqual({ hayFolios: true });
      expect((await http.post(`/notas-credito/${notaId}/emitir`)).status).toBe(201);
    });

    // POST /notas-credito/:id/emitir — RN-12: no se puede acreditar más que el total de la venta
    // original ($59.500). Una NC por $150.000 neto excede el tope (NotaCreditoExcedeComprobanteException).
    // El renglón va a 19 %, como la venta: uno exento lo rechaza antes la regla del IVA (S43).
    it('rechaza emitir una NC que excede el total de la venta (RN-12)', async () => {
      const { ventaId } = await ventaBoletaCongelada();
      const nc = await http.post('/notas-credito').send({
        comprobanteId: ventaId,
        CodigoReferenciaSii: 'corrige_montos',
        motivo: 'Ajuste de precio',
        fecha: '2026-07-10T12:00:00.000Z',
        lineas: [{ descripcion: 'Ajuste', cantidad: 1, precioUnitario: 150000, tasaIva: '19' }],
      });

      const respuesta = await http.post(`/notas-credito/${nc.body.id}/emitir`);

      expect(respuesta.status).toBeGreaterThanOrEqual(400);
      expect(respuesta.status).toBeLessThan(500);
      expect(respuesta.body.code).toBe('NOTA_CREDITO_EXCEDE_COMPROBANTE');
    });

    it('no emite una NC exenta sobre una venta que cobró IVA: no baja el IVA del libro (S43)', async () => {
      const { ventaId } = await ventaBoletaCongelada();
      const nc = await http.post('/notas-credito').send({
        comprobanteId: ventaId,
        CodigoReferenciaSii: 'corrige_montos',
        motivo: 'Ajuste de precio',
        fecha: '2026-07-10T12:00:00.000Z',
        lineas: [{ descripcion: 'Ajuste', cantidad: 1, precioUnitario: 1000, tasaIva: '0' }],
      });

      const respuesta = await http.post(`/notas-credito/${nc.body.id}/emitir`);

      expect(respuesta.status).toBe(409);
      expect(respuesta.body.code).toBe('NOTA_CREDITO_CON_OTRO_IVA');
    });

    // POST /notas-credito/:id/emitir — dentro del tope, la NC emite y recibe correlativo propio.
    it('emite una NC dentro del tope de la venta', async () => {
      const { ventaId } = await ventaBoletaCongelada();
      const nc = await http.post('/notas-credito').send({
        comprobanteId: ventaId,
        CodigoReferenciaSii: 'anula',
        motivo: 'Anulación total',
        fecha: '2026-07-10T12:00:00.000Z',
        lineas: [{ descripcion: 'Notebook', cantidad: 1, precioUnitario: 50000, tasaIva: '19' }],
      });

      const respuesta = await http.post(`/notas-credito/${nc.body.id}/emitir`);

      expect(respuesta.status).toBe(201);
      expect(respuesta.body.correlativo).toBeGreaterThan(0);
      const consultada = await http.get(`/notas-credito/${nc.body.id}`);
      expect(consultada.body.estado).toBe('emitida');
    });

    // POST /notas-credito/:id/anular — un borrador de NC se anula directo.
    it('anula un borrador de NC', async () => {
      const { ventaId } = await ventaBoletaCongelada();
      const nc = await http.post('/notas-credito').send({
        comprobanteId: ventaId,
        CodigoReferenciaSii: 'anula',
        motivo: 'Se arrepintió',
        fecha: '2026-07-10T12:00:00.000Z',
      });

      const respuesta = await http.post(`/notas-credito/${nc.body.id}/anular`);

      expect(respuesta.status).toBe(201);
      const consultada = await http.get(`/notas-credito/${nc.body.id}`);
      expect(consultada.body.estado).toBe('anulada');
    });

    // GET /notas-credito?ventaId=... — filtra las NC de UNA venta puntual, no todas las del tenant.
    it('lista las NC filtradas por ?ventaId=', async () => {
      const ventaA = await ventaBoletaCongelada();
      const ventaB = await ventaBoletaCongelada();
      const ncA = await http.post('/notas-credito').send({
        comprobanteId: ventaA.ventaId,
        CodigoReferenciaSii: 'anula',
        motivo: 'De la venta A',
        fecha: '2026-07-10T12:00:00.000Z',
      });
      await http.post('/notas-credito').send({
        comprobanteId: ventaB.ventaId,
        CodigoReferenciaSii: 'anula',
        motivo: 'De la venta B',
        fecha: '2026-07-10T12:00:00.000Z',
      });

      const respuesta = await http.get('/notas-credito').query({ ventaId: ventaA.ventaId });

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toEqual([expect.objectContaining({ id: ncA.body.id, comprobanteId: ventaA.ventaId })]);
    });
  });

  // ---------------------------------------------------------------------
  // Notas de débito (ciclo mínimo, RN-13: sin tope contra la venta).
  // ---------------------------------------------------------------------

  describe('notas de débito: ciclo mínimo', () => {
    // POST /notas-debito + POST .../lineas + POST .../emitir — a diferencia de la NC, la ND NO
    // valida tope contra la venta (RN-13: sirve para recargos/intereses que no estaban en la venta
    // original). Acá el recargo ($200.000) supera el total de la venta ($59.500) y aun así emite.
    it('crea, agrega línea y emite una ND sin tope', async () => {
      const { ventaId } = await ventaBoletaCongelada();
      const nd = await http.post('/notas-debito').send({
        comprobanteId: ventaId,
        CodigoReferenciaSii: 'corrige_montos',
        motivo: 'Interés por mora',
        fecha: '2026-07-10T12:00:00.000Z',
      });
      expect(nd.status).toBe(201);

      const lineaAgregada = await http
        .post(`/notas-debito/${nd.body.id}/lineas`)
        .send({ linea: { descripcion: 'Interés por mora', cantidad: 1, precioUnitario: 200000, tasaIva: '19' } });
      expect(lineaAgregada.status).toBe(201);

      const emitida = await http.post(`/notas-debito/${nd.body.id}/emitir`);

      expect(emitida.status).toBe(201);
      expect(emitida.body.correlativo).toBeGreaterThan(0);
      const consultada = await http.get(`/notas-debito/${nd.body.id}`);
      expect(consultada.body.estado).toBe('emitida');
    });

    /**
     * LA NOTA DE DÉBITO SOBRE UNA VENTA AL CONTADO SE COBRA AL EMITIRLA
     * (24-10-2026). Salía sin anotar nada y tampoco se podía cobrar: el SII
     * recibía el IVA y la plata no entraba. Ahora queda cargada como una venta
     * y se cobra contra la propia nota, con el pendiente que conoce el servidor.
     */
    it('la ND de una venta al contado se cobra contra ella misma: entra a la caja y no deja deuda', async () => {
      const { ventaId, clienteId } = await ventaBoletaCongelada();
      const nd = await http.post('/notas-debito').send({
        comprobanteId: ventaId,
        CodigoReferenciaSii: 'corrige_montos',
        motivo: 'Flete no cobrado',
        fecha: '2026-07-10T12:00:00.000Z',
        lineas: [{ descripcion: 'Flete', cantidad: 1, precioUnitarioBruto: 1190, tasaIva: '19' }],
      });
      expect(nd.status).toBe(201);
      expect((await http.post(`/notas-debito/${nd.body.id}/emitir`)).status).toBe(201);
      const deudaAntes = (await http.get(`/cuentas-corrientes/${clienteId}`)).body.saldoDeudor as number;

      const caja = await http.post('/cuentas').send({ nombre: 'Caja', tipo: 'caja' });
      const cobrar = (monto: number) =>
        http.post('/cobros').send({
          clienteId,
          cuentaDestinoId: caja.body.id,
          medioPago: 'efectivo',
          fecha: '2026-07-10T12:00:00.000Z',
          // Lo declarado no manda: manda el pendiente de la nota en el servidor.
          imputaciones: [{ ventaId: nd.body.id, monto, saldoPendiente: 99999 }],
        });
      expect((await cobrar(5000)).status).toBe(409);
      expect((await cobrar(1190)).status).toBe(201);
      expect((await cobrar(1)).status).toBe(409);

      expect((await http.get(`/cuentas/${caja.body.id}`)).body.saldo).toBe(1190);
      expect((await http.get(`/cuentas-corrientes/${clienteId}`)).body.saldoDeudor).toBe(deudaAntes - 1190);
    });

    // POST /notas-debito/:id/anular — un borrador de ND se anula directo.
    it('anula un borrador de ND', async () => {
      const { ventaId } = await ventaBoletaCongelada();
      const nd = await http.post('/notas-debito').send({
        comprobanteId: ventaId,
        CodigoReferenciaSii: 'corrige_montos',
        motivo: 'Se corrigió por otra vía',
        fecha: '2026-07-10T12:00:00.000Z',
      });

      const respuesta = await http.post(`/notas-debito/${nd.body.id}/anular`);

      expect(respuesta.status).toBe(201);
      const consultada = await http.get(`/notas-debito/${nd.body.id}`);
      expect(consultada.body.estado).toBe('anulada');
    });

    // GET /notas-debito?ventaId=... — filtra las ND de UNA venta puntual.
    it('lista las ND filtradas por ?ventaId=', async () => {
      const ventaA = await ventaBoletaCongelada();
      const ventaB = await ventaBoletaCongelada();
      const ndA = await http.post('/notas-debito').send({
        comprobanteId: ventaA.ventaId,
        CodigoReferenciaSii: 'corrige_montos',
        motivo: 'De la venta A',
        fecha: '2026-07-10T12:00:00.000Z',
      });
      await http.post('/notas-debito').send({
        comprobanteId: ventaB.ventaId,
        CodigoReferenciaSii: 'corrige_montos',
        motivo: 'De la venta B',
        fecha: '2026-07-10T12:00:00.000Z',
      });

      const respuesta = await http.get('/notas-debito').query({ ventaId: ventaA.ventaId });

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toEqual([expect.objectContaining({ id: ndA.body.id, comprobanteId: ventaA.ventaId })]);
    });
  });

  // ---------------------------------------------------------------------
  // Flujo cruzado: venta emitida → inventario (RN-02) y tesorería (cta cte).
  // ---------------------------------------------------------------------

  describe('flujo cruzado: una venta emitida descuenta stock y carga la cuenta corriente del cliente', () => {
    // POST /ventas/:id/emitir — vende MÁS cantidad de la que hay en stock (el producto nace en 0,
    // `OnProductoCreadoHandler`); GET /inventario/stock/:productoId (módulo `inventario`) confirma
    // que el stock queda NEGATIVO (RN-02 "Stock Negativo Permitido": la venta ya es un hecho fiscal
        // consumado y nunca se bloquea por falta de stock físico) en vez de fallar o ignorarse.
    it('descuenta stock del producto hasta dejarlo negativo (RN-02) y registra el movimiento', async () => {
      const productoId = await crearProducto();
      expect((await http.get(`/inventario/stock/${productoId}`)).body).toMatchObject({ cantidad: 0 });

      const ventaId = await crearBorrador();
      await agregarLinea(ventaId, { productoId, descripcion: 'Tomate perita', cantidad: 5, precioUnitario: 1290, tasaIva: '19' });
      const emitida = await http.post(`/ventas/${ventaId}/emitir`);
      expect(emitida.status).toBe(201);

      const stock = await http.get(`/inventario/stock/${productoId}`);
      expect(stock.body).toMatchObject({ cantidad: -5 });

      const movimientos = await http.get(`/inventario/movimientos/${productoId}`);
      expect(movimientos.body).toHaveLength(1);
      expect(movimientos.body[0]).toMatchObject({ tipo: 'salida', motivo: 'venta', cantidad: 5 });
    });

    // POST /ventas/:id/emitir — GET /cuentas-corrientes/:clienteId (módulo `tesoreria`) confirma
    // que el cliente quedó con un CARGO (+) por el total de la venta (evento `comprobante.emitido`
    // -> OnComprobanteEmitidoHandler de tesorería -> CargarCuentaCorrienteUseCase).
    it('carga la cuenta corriente del cliente por el total de la venta', async () => {
      const clienteId = await crearClienteConsumidorFinal();
      const borrador = await http.post('/ventas').send({
        tipoDocumento: 'boleta',
        clienteId,
        fecha: '2026-07-10T12:00:00.000Z',
        formaPago: 'credito',
      });
      await agregarLinea(borrador.body.id, { descripcion: 'Servicio', cantidad: 1, precioUnitario: 50000, tasaIva: '19' });

      const emitida = await http.post(`/ventas/${borrador.body.id}/emitir`);
      expect(emitida.status).toBe(201);

      const ctaCte = await http.get(`/cuentas-corrientes/${clienteId}`);
      expect(ctaCte.body).toMatchObject({ clienteId, saldoDeudor: 59500 });
      expect(ctaCte.body.movimientos).toEqual(
        expect.arrayContaining([expect.objectContaining({ tipo: 'cargo', monto: 59500, origen: 'venta' })]),
      );
    });
  });

  // ---------------------------------------------------------------------
  // Invariantes de concurrencia: correlativo atómico (antes scripts/verificar-p2-correlativo-concurrente.ts).
  // ---------------------------------------------------------------------

  describe('invariantes de concurrencia (correlativo atómico)', () => {
    // POST /ventas/:id/emitir × 5 EN PARALELO (Promise.all) — el correlativo de un comprobante se
    // asigna dentro de una transacción con `pg_advisory_xact_lock` (ver
    // `TypeOrmComprobanteVentaRepository.emitirConCorrelativo`), que serializa "leer el máximo
    // actual + emitir + guardar" para el mismo tenant+tipoDocumento. Sin ese lock, dos emisiones
    // concurrentes podrían leer el mismo máximo y terminar con el mismo número. Emitiendo 5 boletas
    // a la vez contra una base recién truncada, el resultado debe ser exactamente {1,2,3,4,5}: sin
    // huecos (todas las emisiones tuvieron éxito) y sin repetidos (el lock hizo su trabajo).
    it('emite 5 boletas en paralelo y cada una recibe un correlativo distinto, sin huecos', async () => {
      const N = 5;
      // Los borradores se crean uno a uno (no es la parte que se quiere probar concurrente);
      // solo la emisión final se dispara con Promise.all.
      const ventaIds: string[] = [];
      for (let i = 0; i < N; i++) {
        const ventaId = await crearBorrador();
        await agregarLinea(ventaId, { descripcion: `Concurrencia P2 #${i}`, cantidad: 1, precioUnitario: 1000, tasaIva: '19' });
        ventaIds.push(ventaId);
      }

      const emisiones = await Promise.all(ventaIds.map((id) => http.post(`/ventas/${id}/emitir`)));

      emisiones.forEach((respuesta) => expect(respuesta.status).toBe(201));
      const correlativos = emisiones.map((respuesta) => respuesta.body.correlativo as number);
      expect(new Set(correlativos)).toEqual(new Set([1, 2, 3, 4, 5]));
    });

    // POST /notas-debito/:id/emitir × 5 EN PARALELO contra la MISMA venta congelada — el correlativo
    // de ND es tenant-wide (advisory lock por `tenantId` en
    // `TypeOrmNotaDebitoRepository.emitirContraComprobante`, sin split por tipo de documento, a
    // diferencia del comprobante). Igual que arriba: 5 emisiones concurrentes deben repartirse
    // {1,2,3,4,5} sin huecos ni repetidos.
    it('emite 5 notas de débito en paralelo contra la misma venta y cada una recibe un correlativo distinto, sin huecos', async () => {
      const { ventaId } = await ventaBoletaCongelada();
      const N = 5;

      const ndIds: string[] = [];
      for (let i = 0; i < N; i++) {
        const nd = await http.post('/notas-debito').send({
          comprobanteId: ventaId,
          CodigoReferenciaSii: 'corrige_montos',
          motivo: `Concurrencia P2 ND #${i}`,
          fecha: '2026-07-10T12:00:00.000Z',
          lineas: [{ descripcion: 'ND concurrente', cantidad: 1, precioUnitario: 500, tasaIva: '19' }],
        });
        expect(nd.status).toBe(201);
        ndIds.push(nd.body.id);
      }

      const emisiones = await Promise.all(ndIds.map((id) => http.post(`/notas-debito/${id}/emitir`)));

      emisiones.forEach((respuesta) => expect(respuesta.status).toBe(201));
      const correlativos = emisiones.map((respuesta) => respuesta.body.correlativo as number);
      expect(new Set(correlativos)).toEqual(new Set([1, 2, 3, 4, 5]));
    });
  });

  // ---------------------------------------------------------------------
  // Invariantes de concurrencia: tope de NC (antes scripts/verificar-f5-tope-nc-concurrente.ts).
  // ---------------------------------------------------------------------

  describe('invariantes de concurrencia (tope de NC)', () => {
    // POST /notas-credito/:id/emitir × 5 EN PARALELO contra la MISMA venta — el tope (RN-12: lo
    // acreditado por las NC de un comprobante nunca puede superar su total) se aplica dentro de una
    // transacción con DOS advisory locks (`TypeOrmNotaCreditoRepository.emitirConTope`: uno por
    // `comprobanteId` para el tope, otro por `tenantId` para el correlativo), así que las 5
    // emisiones se serializan de verdad contra Postgres, no solo en memoria de un único proceso.
    // La venta vale $10.000 (línea neta $8.403 + IVA 19% redondeado = $10.000) y cada NC acredita
    // $4.760 (neta $4.000 + IVA 19%): 2 × $4.760 = $9.520 ≤ $10.000, pero una 3ª excedería a
    // $14.280. Con el lock funcionando, el resultado debe ser SIEMPRE exactamente 2 éxitos (201) y
    // 3 rechazos (409, `NOTA_CREDITO_EXCEDE_COMPROBANTE`) — nunca 3 o más éxitos (eso significaría
    // que dos NC leyeron "lo ya acreditado" antes de que la otra escribiera, y el tope se rompió).
    it('emite 5 NC de $4.760 en paralelo contra una venta de $10.000: exactamente 2 tienen éxito y 3 se rechazan por el tope', async () => {
      await solicitarCaf(39);
      await solicitarCaf(61);
      await registrarCertificadoVigente();
      const clienteId = await crearClienteConsumidorFinal();
      const borrador = await http.post('/ventas').send({
        tipoDocumento: 'boleta',
        clienteId,
        fecha: '2026-07-10T12:00:00.000Z',
        formaPago: 'contado',
        lineas: [{ descripcion: 'Total 10000', cantidad: 1, precioUnitario: 8403, tasaIva: '19' }],
      });
      const ventaId = borrador.body.id;
      const emitida = await http.post(`/ventas/${ventaId}/emitir`);
      expect(emitida.status).toBe(201);
      await congelarVentaViaFiscal(ventaId);

      const N = 5;
      const ncIds: string[] = [];
      for (let i = 0; i < N; i++) {
        const nc = await http.post('/notas-credito').send({
          comprobanteId: ventaId,
          CodigoReferenciaSii: 'corrige_montos',
          motivo: `Concurrencia F5 tope #${i}`,
          fecha: '2026-07-10T12:00:00.000Z',
          lineas: [{ descripcion: `Acreditación ${i}`, cantidad: 1, precioUnitario: 4000, tasaIva: '19' }],
        });
        expect(nc.status).toBe(201);
        ncIds.push(nc.body.id);
      }

      const emisiones = await Promise.all(ncIds.map((id) => http.post(`/notas-credito/${id}/emitir`)));

      const exitosas = emisiones.filter((respuesta) => respuesta.status === 201);
      const rechazadas = emisiones.filter((respuesta) => respuesta.status === 409);
      expect(exitosas).toHaveLength(2);
      expect(rechazadas).toHaveLength(3);
      rechazadas.forEach((respuesta) => expect(respuesta.body.code).toBe('NOTA_CREDITO_EXCEDE_COMPROBANTE'));
    });
  });

  // ---------------------------------------------------------------------
  // Persistencia real del comprobante: round-trip Postgres (antes scripts/verificar-f3-postgres.ts).
  // ---------------------------------------------------------------------

  describe('persistencia real del comprobante (round-trip Postgres)', () => {
    // No hay endpoint HTTP que exponga "releer desde una conexión/instancia de repo nueva" — por
    // eso este test, a diferencia de todos los anteriores, usa `app.get(ComprobanteVentaRepository)`
    // directo en vez de supertest. El objetivo es confirmar que `TypeOrmComprobanteVentaRepository`
    // (Track F3) de verdad viaja ida y vuelta por Postgres real (no un mock ni un repo in-memory):
    // se guarda un comprobante emitido con su línea y su receptor, se relee con OTRA llamada al
    // repo (una consulta SQL nueva, sin caché de identidad de TypeORM de por medio) y se compara
    // que sobrevivió intacto. `TenantContext.run(...)` es necesario porque el repo TypeORM real lee
        // el tenant activo de `TenantContext.currentTenantId()` (fuera de una request HTTP no hay
    // `TenantMiddleware` que lo abra por nosotros).
    it('guarda un comprobante vía el repo TypeORM real y lo relee con su línea, receptor y totales intactos', async () => {
      const repo = app.get(ComprobanteVentaRepository);

      const comprobante = ComprobanteVenta.crear({
        tipoDocumento: TipoDocumentoVenta.BOLETA,
        clienteId: UniqueEntityId.crear(),
        fecha: new Date('2026-07-10T12:00:00.000Z'),
        lineas: [
          LineaVenta.crear({
            descripcion: 'Round-trip Postgres',
            cantidad: 1,
            precioUnitario: Money.desdePesos(1000),
            tasaIva: TasaIva.IVA_19,
          }),
        ],
      });
      comprobante.emitir(999999, ReceptorFiscal.consumidorFinal());

      // El local va explícito igual que el tenant: llamar al repo sin pasar por
      // HTTP no abre ningún scope, y una venta se guarda en un local concreto.
      const releido = await TenantContext.run(entorno.tenantId, async () =>
        SucursalContext.runEn(SUCURSAL_ID_PRUEBA, async () => {
          await repo.guardar(comprobante);
          return repo.buscarPorId(comprobante.id);
        }),
      );

      expect(releido).not.toBeNull();
      expect(releido!.lineas).toHaveLength(1);
      expect(releido!.totales().total.pesos).toBe(comprobante.totales().total.pesos);
      expect(releido!.receptor?.esConsumidorFinal()).toBe(true);
    });
  });

  /**
   * El comercio que emite sus documentos tributarios en OTRO sistema igual
   * quiere registrar la venta acá: que descuente stock, que mueva la caja y que
   * aparezca en los reportes. Para eso está el COMPROBANTE INTERNO
   * (`tipoDocumento: 'ticket'`), que hace todo eso y NO genera ningún DTE ni
   * consume folios.
   *
   * La decisión es POR VENTA y queda grabada en el documento, no en una
   * configuración del negocio que se lee después: el mismo tipo viaja congelado
   * en el payload del outbox, así que un redespacho semanas más tarde toma la
   * misma decisión que el día de la venta. Si dependiera de la config vigente,
   * cambiar el flag tributaría ventas viejas de forma retroactiva.
   */
  describe('comprobante interno: registra la venta sin emitir al SII', () => {
    async function emitirComprobanteInterno() {
      const productoId = await crearProducto({ nombre: 'Cerveza', precio: 2000 });
      const ventaId = await crearBorrador({ tipoDocumento: 'ticket' });
      await agregarLinea(ventaId, { productoId, descripcion: 'Cerveza', cantidad: 3, precioUnitario: 2000 });
      const emitida = await http.post(`/ventas/${ventaId}/emitir`);
      expect(emitida.status).toBe(201);
      return { ventaId, productoId };
    }

    it('se emite y queda registrado como cualquier otra venta', async () => {
      const { ventaId } = await emitirComprobanteInterno();

      const venta = await consultarVenta(ventaId);
      expect(venta).toMatchObject({ tipoDocumento: 'ticket', estado: 'emitida' });
      expect(venta.correlativo).toBeGreaterThan(0);
    });

    it('descuenta el stock igual que una boleta', async () => {
      const { productoId } = await emitirComprobanteInterno();

      const stock = await http.get(`/inventario/stock/${productoId}`);
      expect(stock.status).toBe(200);
      expect(stock.body.cantidad).toBe(-3);
    });

    it('NO genera ningún DTE ni consume folios', async () => {
      // Con un CAF cargado, para que la ausencia de DTE sea del tipo de
      // documento y no de la falta de folios.
      const caf = await http.post('/fiscal/cafs').send({ tipoDte: 39, cantidad: 50 });
      expect(caf.status).toBe(201);

      const { ventaId } = await emitirComprobanteInterno();

      const dte = await http.get(`/dte/por-origen/${ventaId}`);
      expect(dte.status).toBe(404);

      const folios = await http.get('/fiscal/folios');
      const boletas = folios.body.find((f: { tipoDte: number }) => f.tipoDte === 39);
      expect(boletas.foliosDisponibles).toBe(50);
    });

    /**
     * Sin esto el comprobante interno era IRREVERSIBLE: `anular()` solo acepta
     * borrador o rechazada, y la nota de crédito exigía que la venta estuviera
     * congelada por el SII con folio, cosa que un comprobante interno nunca va
     * a tener. Un negocio que cargaba mal una venta no podía darla vuelta nunca.
     */
    it('se puede devolver con una nota de crédito, aunque nunca tenga folio', async () => {
      const { ventaId } = await emitirComprobanteInterno();

      const borrador = await http.post('/notas-credito').send({
        comprobanteId: ventaId,
        CodigoReferenciaSii: 'anula',
        motivo: 'Devolución del cliente',
        fecha: '2026-07-10T12:00:00.000Z',
        lineas: [{ descripcion: 'Cerveza', cantidad: 3, precioUnitario: 2000, tasaIva: '19' }],
      });
      expect(borrador.status).toBe(201);

      const emitida = await http.post(`/notas-credito/${borrador.body.id}/emitir`);
      expect(emitida.status).toBe(201);
    });
  });

  /**
   * LO DEVUELTO CON NOTA DE CRÉDITO, AL STOCK CON TOPE (29-11-2026). La nota
   * metía al stock lo que dijeran sus renglones: 100 latas sobre una venta de 6
   * pasaban el tope de plata (las latas son baratas) y subían 100. Y lo que
   * volvía roto entraba como bueno.
   */
  describe('la nota de crédito y el stock', () => {
    async function ventaDeLatasYVino(lata: string, vino: string): Promise<string> {
      const ventaId = await crearBorrador({ tipoDocumento: 'ticket' });
      await agregarLinea(ventaId, { productoId: lata, descripcion: 'Lata', cantidad: 6, precioUnitario: 100 });
      await agregarLinea(ventaId, { productoId: vino, descripcion: 'Vino', cantidad: 1, precioUnitario: 50000 });
      expect((await http.post(`/ventas/${ventaId}/emitir`)).status).toBe(201);
      return ventaId;
    }

    async function devolver(ventaId: string, lata: string, cantidad: number, cuerpo?: Record<string, unknown>) {
      const borrador = await http.post('/notas-credito').send({
        comprobanteId: ventaId,
        CodigoReferenciaSii: 'corrige_montos',
        motivo: 'Devolución',
        fecha: '2026-07-10T12:00:00.000Z',
        lineas: [{ productoId: lata, descripcion: 'Lata', cantidad, precioUnitario: 100, tasaIva: '19' }],
      });
      expect(borrador.status).toBe(201);
      const { id } = borrador.body as { id: string };
      expect((await http.post(`/notas-credito/${id}/emitir`).send(cuerpo ?? {})).status).toBe(201);
    }

    const stockDe = async (productoId: string) => Number(((await http.get(`/inventario/stock/${productoId}`)).body as { cantidad: number }).cantidad);

    it('no vuelve al stock más de lo que se vendió', async () => {
      // Al precio de lista (con IVA), para que el renglón no cuente como descuento.
      const lata = await crearProducto({ nombre: 'Lata', precio: 119 });
      const vino = await crearProducto({ nombre: 'Vino', precio: 59500 });
      const ventaId = await ventaDeLatasYVino(lata, vino);
      expect(await stockDe(lata)).toBe(-6);

      await devolver(ventaId, lata, 100);

      expect(await stockDe(lata)).toBe(0);
    });

    it('si no vuelve al estante, el stock no sube y queda anotado como merma', async () => {
      // Al precio de lista (con IVA), para que el renglón no cuente como descuento.
      const lata = await crearProducto({ nombre: 'Lata', precio: 119 });
      const vino = await crearProducto({ nombre: 'Vino', precio: 59500 });
      const ventaId = await ventaDeLatasYVino(lata, vino);

      await devolver(ventaId, lata, 2, { vuelveAlEstante: false });

      expect(await stockDe(lata)).toBe(-6);
      const [fila] = await app
        .get(DataSource)
        .query<Array<{ cantidad: string }>>(
          `SELECT cantidad FROM inventario_movimientos WHERE producto_id = $1 AND motivo = 'merma'`,
          [lata],
        );
      expect(Number(fila.cantidad)).toBe(2);
    });
  });

  /**
   * EL NÚMERO DEL PAPEL. La boleta sale impresa con el folio que fiscal asigna
   * al emitir, pero la venta recién guarda `folio` cuando el SII acepta el
   * documento, media hora después o más. En ese rato Mis ventas mostraba el
   * número interno, y el cliente que volvía con su boleta traía otro.
   */
  describe('folioAsignado: el número que lleva la boleta impresa', () => {
    it('la boleta lo trae en el detalle y en la lista antes de que el SII la acepte', async () => {
      await solicitarCaf(39);
      const ventaId = await crearBorrador();
      await agregarLinea(ventaId);
      const emitida = await http.post(`/ventas/${ventaId}/emitir`);
      expect(emitida.status).toBe(201);

      const dte = await http.get(`/dte/por-origen/${ventaId}`);
      expect(dte.status).toBe(200);
      const { folio } = dte.body as { folio: number };
      expect(folio).toBeGreaterThan(0);

      expect(await consultarVenta(ventaId)).toMatchObject({ folio: null, folioAsignado: folio });

      const lista = await http.get('/ventas');
      expect(lista.status).toBe(200);
      const { items } = lista.body as { items: Array<{ id: string }> };
      expect(items.find((v) => v.id === ventaId)).toMatchObject({ folio: null, folioAsignado: folio });
    });

    it('el comprobante interno no trae ninguno: no tiene documento', async () => {
      await solicitarCaf(39);
      const ventaId = await crearBorrador({ tipoDocumento: 'ticket' });
      await agregarLinea(ventaId);
      const emitida = await http.post(`/ventas/${ventaId}/emitir`);
      expect(emitida.status).toBe(201);

      expect(await consultarVenta(ventaId)).toMatchObject({ folioAsignado: null });
      const { items } = (await http.get('/ventas')).body as { items: Array<{ id: string }> };
      expect(items.find((v) => v.id === ventaId)).toMatchObject({ folioAsignado: null });
    });
  });

  /**
   * El PDF se lee por su TEXTO: pdfkit comprime los streams de contenido con
   * FlateDecode, así que hay que inflarlos antes de ver los operadores de texto.
   * Cada renglón es un array `TJ` con el texto en hexadecimal.
   */
  function textoDelPdf(pdf: Buffer): string {
    const trozos: string[] = [];
    let desde = 0;
    for (;;) {
      const inicio = pdf.indexOf('stream', desde);
      if (inicio === -1) break;
      const fin = pdf.indexOf('endstream', inicio);
      if (fin === -1) break;
      let datos = inicio + 'stream'.length;
      if (pdf[datos] === 0x0d) datos++;
      if (pdf[datos] === 0x0a) datos++;
      try {
        trozos.push(inflateSync(pdf.subarray(datos, fin)).toString('latin1'));
      } catch {
        // Los streams que no son texto comprimido (las fuentes) no se leen.
      }
      desde = fin + 'endstream'.length;
    }
    return [...trozos.join('\n').matchAll(/\[([^\]]*)\]\s*TJ/g)]
      .map((renglon) =>
        [...renglon[1].matchAll(/<([0-9a-fA-F]*)>/g)]
          .map((hex) => Buffer.from(hex[1], 'hex').toString('latin1'))
          .join(''),
      )
      .join('\n');
  }

  /**
   * El comprobante en papel que Gestio genera por su cuenta. No es el PDF del
   * DTE (ese lo produce el proveedor y exige un DTE enviado o aceptado): existe
   * justamente para los dos casos donde el otro nunca va a estar, o sea el
   * comprobante interno y el modo simulado.
   */
  describe('GET /ventas/:id/comprobante.pdf', () => {
    it('devuelve un PDF del comprobante emitido', async () => {
      const ventaId = await crearBorrador();
      await agregarLinea(ventaId);
      const emitida = await http.post(`/ventas/${ventaId}/emitir`);
      expect(emitida.status).toBe(201);

      const respuesta = await http.get(`/ventas/${ventaId}/comprobante.pdf`);

      expect(respuesta.status).toBe(200);
      expect(respuesta.headers['content-type']).toContain('application/pdf');
      expect(respuesta.body.subarray(0, 5).toString()).toBe('%PDF-');
    });

    /**
     * EL PAPEL DE LOS PRIMEROS 40 MINUTOS, que es el que el comerciante manda
     * por WhatsApp apenas cobra. Fiscal le pone el folio al documento al emitir;
     * la venta recién lo guarda cuando llega el veredicto del SII, media hora
     * después o más. Tomando el folio de la venta, en todo ese rato el PDF salía
     * sin número, sin la leyenda de consulta y declarándose comprobante de
     * cortesía, mientras el ticket del mesón de la MISMA venta ya decía
     * "BOLETA ELECTRÓNICA N° 1007".
     */
    it('YA TRAE EL FOLIO Y LA LEYENDA DEL SII antes de que el SII responda', async () => {
      await solicitarCaf(39);
      const ventaId = await crearBorrador();
      await agregarLinea(ventaId);
      expect((await http.post(`/ventas/${ventaId}/emitir`)).status).toBe(201);
      const { folio } = (await http.get(`/dte/por-origen/${ventaId}`)).body as { folio: number };
      // La venta todavía no lo tiene: este es justo el rato que se probaba mal.
      expect(await consultarVenta(ventaId)).toMatchObject({ folio: null });

      const texto = textoDelPdf((await http.get(`/ventas/${ventaId}/comprobante.pdf`)).body);

      expect(texto).toContain(`BOLETA ELECTRÓNICA N° ${folio}`);
      expect(texto).toContain('Verifique en www.sii.cl');
      expect(texto).not.toContain('Comprobante de cortesía');
      expect(texto).not.toContain('Folio del SII pendiente');
    });

    it('también lo devuelve para el comprobante interno, que no tiene DTE', async () => {
      const ventaId = await crearBorrador({ tipoDocumento: 'ticket' });
      await agregarLinea(ventaId);
      await http.post(`/ventas/${ventaId}/emitir`);

      const respuesta = await http.get(`/ventas/${ventaId}/comprobante.pdf`);

      expect(respuesta.status).toBe(200);
      expect(respuesta.body.subarray(0, 5).toString()).toBe('%PDF-');
    });

    it('un borrador no tiene comprobante que entregar', async () => {
      const ventaId = await crearBorrador();
      await agregarLinea(ventaId);

      const respuesta = await http.get(`/ventas/${ventaId}/comprobante.pdf`);

      expect(respuesta.status).toBeGreaterThanOrEqual(400);
      expect(respuesta.status).toBeLessThan(500);
    });
  });


  /**
   * El medio de pago no es un dato de ventas: vive en tesorería, en el cobro
   * imputado a esta venta. Se cruza con una consulta de lectura y llega SOLO en
   * el detalle, nunca en el listado (ahí sería una consulta por fila).
   *
   * Ojo con la distinción, que se confunde fácil: `formaPago` es el dato FISCAL
   * del DTE (contado, crédito) y `medioPago` es con qué entró la plata.
   */
  describe('detalle de venta: forma de pago y medio de pago', () => {
    it('el detalle trae la forma de pago fiscal', async () => {
      const ventaId = await crearBorrador({ formaPago: 'contado' });

      const venta = await consultarVenta(ventaId);

      expect(venta.formaPago).toBe('contado');
    });

    it('sin cobro todavía, el medio de pago viene en null y no rompe nada', async () => {
      const ventaId = await crearBorrador();
      await agregarLinea(ventaId);
      await http.post(`/ventas/${ventaId}/emitir`);

      const venta = await consultarVenta(ventaId);

      expect(venta.medioPago).toBeNull();
    });

    it('cobrada, el detalle dice con qué se pagó', async () => {
      const clienteId = await crearClienteConsumidorFinal();
      const ventaId = await crearBorrador({ clienteId, formaPago: 'contado' });
      await agregarLinea(ventaId);
      await http.post(`/ventas/${ventaId}/emitir`);

      const cuenta = await http.post('/cuentas').send({ nombre: 'Caja', tipo: 'caja' });
      expect(cuenta.status).toBe(201);
      const cobro = await http.post('/cobros').send({
        clienteId,
        cuentaDestinoId: cuenta.body.id,
        medioPago: 'debito',
        fecha: '2026-07-10T12:00:00.000Z',
        imputaciones: [{ ventaId, monto: 10000, saldoPendiente: 10000 }],
      });
      expect(cobro.status).toBe(201);

      const venta = await consultarVenta(ventaId);

      expect(venta.medioPago).toBe('debito');
    });

    /**
     * Quién vendió lo estampa el mapper desde el contexto del usuario, así que
     * NO vive en el agregado: sale de una consulta a la propia tabla, cruzada
     * con los nombres de identidad. En lote, no una consulta por fila.
     */
    it('el listado y el detalle dicen quién hizo la venta', async () => {
      const ventaId = await crearBorrador();
      await agregarLinea(ventaId);
      await http.post(`/ventas/${ventaId}/emitir`);

      const venta = await consultarVenta(ventaId);
      const listado = await http.get('/ventas');
      const enLista = listado.body.items.find((v: { id: string }) => v.id === ventaId);

      // El cliente e2e firma el token con el usuario de pruebas, así que la
      // venta queda a su nombre; lo que importa es que el nombre llegue.
      expect(typeof venta.vendedor === 'string' || venta.vendedor === null).toBe(true);
      expect(enLista.vendedor).toBe(venta.vendedor);
    });

    it('Mis ventas filtra por medio de pago, y el resumen suma solo esas', async () => {
      const cuentaId = ((await http.post('/cuentas').send({ nombre: 'Caja', tipo: 'caja' })).body as { id: string }).id;
      const cobrada = async (medioPago: string, precio: number) => {
        const clienteId = await crearClienteConsumidorFinal();
        const ventaId = await crearBorrador({ clienteId });
        await agregarLinea(ventaId, { precioUnitario: precio });
        await http.post(`/ventas/${ventaId}/emitir`);
        const { totales } = (await consultarVenta(ventaId)) as { totales: { total: number } };
        const total = totales.total;
        const cobro = await http.post('/cobros').send({
          clienteId,
          cuentaDestinoId: cuentaId,
          medioPago,
          fecha: '2026-07-10T12:00:00.000Z',
          imputaciones: [{ ventaId, monto: total, saldoPendiente: total }],
        });
        expect(cobro.status).toBe(201);
        return ventaId;
      };
      const conDebito = await cobrada('debito', 10000);
      await cobrada('efectivo', 20000);

      const listado = await http.get('/ventas?medioPago=debito');
      const resumen = await http.get('/ventas/resumen?medioPago=debito');

      expect((listado.body as { items: Array<{ id: string }> }).items.map((v) => v.id)).toEqual([conDebito]);
      expect(resumen.body).toEqual({ cantidad: 1, monto: 11900, busca: null, medioPago: 'debito' });
    });

    it('con "Paga con dos", cada medio suma solo lo que se pagó con él', async () => {
      const cuentaId = ((await http.post('/cuentas').send({ nombre: 'Caja', tipo: 'caja' })).body as { id: string }).id;
      const clienteId = await crearClienteConsumidorFinal();
      const ventaId = await crearBorrador({ clienteId });
      await agregarLinea(ventaId, { precioUnitario: 10000 });
      await http.post(`/ventas/${ventaId}/emitir`);
      const parte = async (medioPago: string, monto: number, saldoPendiente: number) => {
        const cobro = await http.post('/cobros').send({
          clienteId,
          cuentaDestinoId: cuentaId,
          medioPago,
          fecha: '2026-07-10T12:00:00.000Z',
          imputaciones: [{ ventaId, monto, saldoPendiente }],
        });
        expect(cobro.status).toBe(201);
      };
      await parte('efectivo', 5000, 11900);
      await parte('debito', 6900, 6900);

      const enDebito = await http.get('/ventas/resumen?medioPago=debito');
      const enEfectivo = await http.get('/ventas/resumen?medioPago=efectivo');
      const sinFiltro = await http.get('/ventas/resumen');

      expect(enDebito.body).toMatchObject({ cantidad: 1, monto: 6900 });
      expect(enEfectivo.body).toMatchObject({ cantidad: 1, monto: 5000 });
      expect(sinFiltro.body).toMatchObject({ cantidad: 1, monto: 11900 });
    });

    it('Mis ventas filtra por quién atendió', async () => {
      const ventaId = await crearBorrador();
      await agregarLinea(ventaId);
      await http.post(`/ventas/${ventaId}/emitir`);

      const suyas = await http.get(`/ventas?vendedorId=${USUARIO_ID_PRUEBA}`);
      const deOtro = await http.get(`/ventas?vendedorId=${UniqueEntityId.crear().toString()}`);
      const resumenDeOtro = await http.get(`/ventas/resumen?vendedorId=${UniqueEntityId.crear().toString()}`);

      expect((suyas.body as { total: number }).total).toBe(1);
      expect((deOtro.body as { total: number }).total).toBe(0);
      expect((resumenDeOtro.body as { cantidad: number }).cantidad).toBe(0);
    });

    it('el listado NO trae el medio de pago: sería una consulta por fila', async () => {
      const ventaId = await crearBorrador();
      await agregarLinea(ventaId);
      await http.post(`/ventas/${ventaId}/emitir`);

      const listado = await http.get('/ventas');

      expect(listado.status).toBe(200);
      expect(listado.body.items[0].medioPago).toBeUndefined();
    });
  });


  /**
   * Hasta ahora la nota de crédito no dejaba NINGUNA marca en la venta: se
   * devolvía la plata del cajón y el Resumen seguía contando la venta entera.
   */
  describe('la devolución se descuenta de la venta', () => {
    it('una venta sin notas de crédito tiene 0 devuelto', async () => {
      const ventaId = await crearBorrador();
      await agregarLinea(ventaId);
      await http.post(`/ventas/${ventaId}/emitir`);

      expect((await consultarVenta(ventaId)).acreditado).toBe(0);
    });

    it('emitida la nota de crédito, la venta dice cuánto se devolvió', async () => {
      const { ventaId } = await ventaBoletaCongelada();
      expect((await consultarVenta(ventaId)).acreditado).toBe(0);

      const nc = await http.post('/notas-credito').send({
        comprobanteId: ventaId,
        CodigoReferenciaSii: 'anula',
        motivo: 'Devolución del cliente',
        fecha: '2026-07-11T12:00:00.000Z',
      });
      expect(nc.status).toBe(201);
      await http.post(`/notas-credito/${nc.body.id}/lineas`).send({
        linea: { descripcion: 'Notebook', cantidad: 1, precioUnitario: 50000, tasaIva: '19' },
      });
      const emitida = await http.post(`/notas-credito/${nc.body.id}/emitir`);
      expect(emitida.status).toBe(201);

      // El detalle y el listado tienen que decir lo mismo.
      const venta = await consultarVenta(ventaId);
      expect(venta.acreditado).toBeGreaterThan(0);
      const listado = await http.get('/ventas');
      const enLista = listado.body.items.find((v: { id: string }) => v.id === ventaId);
      expect(enLista.acreditado).toBe(venta.acreditado);
    });

    it('un borrador de nota de crédito todavía no devolvió nada', async () => {
      const { ventaId } = await ventaBoletaCongelada();
      const nc = await http.post('/notas-credito').send({
        comprobanteId: ventaId,
        CodigoReferenciaSii: 'anula',
        motivo: 'Devolución del cliente',
        fecha: '2026-07-11T12:00:00.000Z',
      });
      await http.post(`/notas-credito/${nc.body.id}/lineas`).send({
        linea: { descripcion: 'Notebook', cantidad: 1, precioUnitario: 50000, tasaIva: '19' },
      });

      // Sin emitir, la plata no salió: la venta no puede figurar devuelta.
      expect((await consultarVenta(ventaId)).acreditado).toBe(0);
    });
  });


  /**
   * Con dos locales, la pregunta que el dueño hace todos los días es cuánto
   * vendió cada uno. Estos tests son los que se rompen si el listado de ventas
   * vuelve a mezclar los locales.
   */
  describe('cada venta queda registrada en su local', () => {
    async function tenantConPlanPyme(): Promise<void> {
      await app.get(DataSource).query(
        `INSERT INTO tenancy_tenants (id, nombre, subdominio, rubro, plan, estado, sucursales_adicionales)
         VALUES ($1, 'Almacén de pruebas', 'pruebas-ventas-multilocal', 'botilleria', 'inicio', 'activo', 9)
         ON CONFLICT (id) DO UPDATE SET plan = 'inicio', sucursales_adicionales = 9`,
        [TENANT_ID_PRUEBA],
      );
    }

    function enLocal(sucursalId: string) {
      const agente = request(app.getHttpServer());
      const token = firmarTokenDePruebas(TENANT_ID_PRUEBA);
      const con = (req: request.Test) =>
        req
          .set('X-Tenant', TENANT_ID_PRUEBA)
          .set('X-Sucursal', sucursalId)
          .set('Authorization', `Bearer ${token}`);
      return {
        get: (url: string) => con(agente.get(url)),
        post: (url: string) => con(agente.post(url)),
      };
    }

    async function abrirLocal(nombre: string, codigoSii?: string): Promise<string> {
      await tenantConPlanPyme();
      const respuesta = await http.post('/sucursales').send({ nombre, codigoSii });
      expect(respuesta.status).toBe(201);
      return respuesta.body.id;
    }

    it('el listado de un local no muestra las ventas del otro', async () => {
      const norte = await abrirLocal('Sucursal Norte');
      await crearBorrador();

      const enNorte = await enLocal(norte).get('/ventas');

      expect(enNorte.status).toBe(200);
      expect(enNorte.body.items).toHaveLength(0);
    });

    it('el resumen de un local no suma la plata del otro', async () => {
      // Zona prohibida: es el número que el dueño mira para saber cuánto vendió.
      // El filtro de local va en las TRES subconsultas del resumen (los
      // documentos, sus líneas y sus notas de crédito), y eso se prueba.
      const norte = await abrirLocal('Sucursal Norte');
      const aca = await crearBorrador();
      await agregarLinea(aca, { precioUnitarioBruto: 8000, cantidad: 1, precioUnitario: undefined });
      expect((await http.post(`/ventas/${aca}/emitir`)).status).toBe(201);

      const enNorte = await enLocal(norte).get('/ventas/resumen');
      const enEsteLocal = await http.get('/ventas/resumen');

      expect(enNorte.body).toEqual({ cantidad: 0, monto: 0, busca: null });
      expect(enEsteLocal.body).toEqual({ cantidad: 1, monto: 8000, busca: null });
    });

    it('el consolidado muestra las ventas de todos los locales', async () => {
      // Es la vista que el dueño quiere al entrar: el negocio entero.
      const norte = await abrirLocal('Sucursal Norte');
      await crearBorrador();
      const clienteId = await crearClienteConsumidorFinal();
      const enNorteRespuesta = await enLocal(norte).post('/ventas').send({
        tipoDocumento: 'boleta',
        clienteId,
        fecha: '2026-07-10T12:00:00.000Z',
        formaPago: 'contado',
      });
      expect(enNorteRespuesta.status).toBe(201);

      const token = firmarTokenDePruebas(TENANT_ID_PRUEBA);
      const consolidado = await request(app.getHttpServer())
        .get('/ventas')
        .set('X-Tenant', TENANT_ID_PRUEBA)
        .set('Authorization', `Bearer ${token}`);

      expect(consolidado.body.items).toHaveLength(2);
    });

    it('una venta se sigue encontrando por su id desde el otro local', async () => {
      // A propósito: es lo que permite recibir en un local la devolución de
      // algo comprado en el otro, o cobrar ahí una venta a crédito.
      const norte = await abrirLocal('Sucursal Norte');
      const ventaId = await crearBorrador();

      const desdeNorte = await enLocal(norte).get(`/ventas/${ventaId}`);

      expect(desdeNorte.status).toBe(200);
      expect(desdeNorte.body.id).toBe(ventaId);
    });

    it('sin local activo no se abre una venta', async () => {
      const clienteId = await crearClienteConsumidorFinal();
      const token = firmarTokenDePruebas(TENANT_ID_PRUEBA);

      const respuesta = await request(app.getHttpServer())
        .post('/ventas')
        .set('X-Tenant', TENANT_ID_PRUEBA)
        .set('Authorization', `Bearer ${token}`)
        .send({
          tipoDocumento: 'boleta',
          clienteId,
          fecha: '2026-07-10T12:00:00.000Z',
          formaPago: 'contado',
        });

      expect(respuesta.status).toBe(409);
      expect(respuesta.body.code).toBe('SIN_SUCURSAL_ACTIVA');
    });

    it('la numeración sigue siendo del negocio, no de cada local', async () => {
      // El folio de una boleta sale de un CAF que el SII le da al RUT de la
      // empresa. Numerar por local rompería la secuencia que el SII exige.
      const norte = await abrirLocal('Sucursal Norte', '81');
      const clienteId = await crearClienteConsumidorFinal();
      await solicitarCaf(39);
      await registrarCertificadoVigente();

      const primera = await crearBorrador({ clienteId });
      await agregarLinea(primera);
      const emitida1 = await http.post(`/ventas/${primera}/emitir`).send({});
      expect(emitida1.status).toBe(201);

      const segundaRespuesta = await enLocal(norte).post('/ventas').send({
        tipoDocumento: 'boleta',
        clienteId,
        fecha: '2026-07-10T12:00:00.000Z',
        formaPago: 'contado',
      });
      const segunda = segundaRespuesta.body.id;
      await enLocal(norte)
        .post(`/ventas/${segunda}/lineas`)
        .send({
          linea: { descripcion: 'Servicio genérico', cantidad: 1, precioUnitario: 10000, tasaIva: '19' },
        });
      const emitida2 = await enLocal(norte).post(`/ventas/${segunda}/emitir`).send({});
      expect(emitida2.status).toBe(201);

      // Correlativos consecutivos aunque sean de locales distintos.
      expect(emitida2.body.correlativo).toBe(emitida1.body.correlativo + 1);
    });
  });


  /**
   * La nota de crédito es del local donde se hizo la devolución. Se fija al
   * crearla y no cambia más: antes el sistema la reescribía en cada guardado
   * con el local de la sesión, y cuando el SII la aceptaba (lo guarda un
   * proceso sin local) quedaba sin local o en el de otro.
   */
  describe('la nota de crédito se queda en su local', () => {
    const PERIODO = 'desde=2026-01-01T00:00:00&hasta=2026-12-31T23:59:59';
    type NotaListada = { id: string; sucursalId: string | null; estado: string; correlativo: number | null };
    const cuerpo = <T>(respuesta: request.Response): T => respuesta.body as T;
    const idDe = (respuesta: request.Response): string => cuerpo<{ id: string }>(respuesta).id;
    const codigoDe = (respuesta: request.Response): string => cuerpo<{ code: string }>(respuesta).code;

    async function abrirNorte(): Promise<string> {
      await app.get(DataSource).query(
        `INSERT INTO tenancy_tenants (id, nombre, subdominio, rubro, plan, estado, sucursales_adicionales)
         VALUES ($1, 'Almacén de pruebas', 'pruebas-notas-por-local', 'botilleria', 'inicio', 'activo', 9)
         ON CONFLICT (id) DO UPDATE SET plan = 'inicio', sucursales_adicionales = 9`,
        [TENANT_ID_PRUEBA],
      );
      const respuesta = await http.post('/sucursales').send({ nombre: 'Sucursal Norte' });
      expect(respuesta.status).toBe(201);
      return idDe(respuesta);
    }

    /** Un cliente HTTP parado en otro local, o en "Todos los locales" con `null`. */
    function parado(sucursalId: string | null) {
      const agente = request(app.getHttpServer() as Parameters<typeof request>[0]);
      const token = firmarTokenDePruebas(TENANT_ID_PRUEBA);
      const con = (req: request.Test) =>
        req
          .set('X-Tenant', TENANT_ID_PRUEBA)
          .set('Authorization', `Bearer ${token}`)
          .set('X-Sucursal', sucursalId ?? 'consolidado');
      return {
        get: (url: string) => con(agente.get(url)),
        post: (url: string) => con(agente.post(url)),
      };
    }

    const notaSobre = (ventaId: string, precio = 50000) => ({
      comprobanteId: ventaId,
      CodigoReferenciaSii: 'corrige_montos',
      motivo: 'Devolución',
      fecha: '2026-07-10T12:00:00.000Z',
      lineas: [{ descripcion: 'Notebook', cantidad: 1, precioUnitario: precio, tasaIva: '19' }],
    });

    async function localDeLaNota(id: string): Promise<string | null> {
      const filas = await app
        .get(DataSource)
        .query<Array<{ sucursal_id: string | null }>>('SELECT sucursal_id FROM notas_credito WHERE id = $1', [id]);
      return filas[0].sucursal_id;
    }

    const notaPorId = async (id: string) => cuerpo<NotaListada>(await http.get(`/notas-credito/${id}`));

    it('hecha en Norte, sigue en Norte después de que el SII la acepta con la sesión en otro local', async () => {
      const norte = await abrirNorte();
      const { ventaId } = await ventaBoletaCongelada(); // vendida en la casa matriz
      await solicitarCaf(61);

      const nc = await parado(norte).post('/notas-credito').send(notaSobre(ventaId));
      expect(nc.status).toBe(201);
      expect((await parado(norte).post(`/notas-credito/${idDe(nc)}/emitir`)).status).toBe(201);

      // La respuesta del SII se procesa desde la casa matriz: es lo que antes
      // se llevaba la nota a otro local.
      expect((await http.post('/fiscal/procesos/enviar-sobres')).status).toBe(201);
      expect((await http.post('/fiscal/procesos/consultar-veredictos')).status).toBe(201);

      expect((await notaPorId(idDe(nc))).estado).toBe('congelada');
      expect(await localDeLaNota(idDe(nc))).toBe(norte);
    });

    it('el listado de un local muestra sus notas, y "Todos los locales" las de todos', async () => {
      const norte = await abrirNorte();
      const { ventaId } = await ventaBoletaCongelada();
      const enNorte = idDe(await parado(norte).post('/notas-credito').send(notaSobre(ventaId, 1000)));
      const enMatriz = idDe(await http.post('/notas-credito').send(notaSobre(ventaId, 2000)));

      const deNorte = cuerpo<NotaListada[]>(await parado(norte).get('/notas-credito'));
      const todas = cuerpo<NotaListada[]>(await parado(null).get('/notas-credito'));
      // Las de una venta se ven todas desde cualquier local: son parte de la venta.
      const deLaVenta = cuerpo<NotaListada[]>(await parado(norte).get('/notas-credito').query({ ventaId }));

      expect(deNorte.map((n) => n.id)).toEqual([enNorte]);
      expect(deNorte[0].sucursalId).toBe(norte);
      expect(todas.map((n) => n.id).sort()).toEqual([enNorte, enMatriz].sort());
      expect(deLaVenta).toHaveLength(2);
    });

    it('desde "Todos los locales" no se abre una nota: hay que elegir el local de la devolución', async () => {
      await abrirNorte();
      const { ventaId } = await ventaBoletaCongelada();

      const respuesta = await parado(null).post('/notas-credito').send(notaSobre(ventaId));

      expect(respuesta.status).toBe(409);
      expect(codigoDe(respuesta)).toBe('SIN_SUCURSAL_ACTIVA');
    });

    it('no se emite parado en otro local ni desde "Todos los locales"', async () => {
      const norte = await abrirNorte();
      const { ventaId } = await ventaBoletaCongelada();
      const nc = idDe(await parado(norte).post('/notas-credito').send(notaSobre(ventaId)));

      const desdeOtro = await http.post(`/notas-credito/${nc}/emitir`);
      const desdeTodos = await parado(null).post(`/notas-credito/${nc}/emitir`);

      expect(desdeOtro.status).toBe(409);
      expect(codigoDe(desdeOtro)).toBe('NOTA_DE_OTRO_LOCAL');
      expect(desdeTodos.status).toBe(409);
      expect(codigoDe(desdeTodos)).toBe('SIN_SUCURSAL_ACTIVA');
      // Y sigue siendo un borrador de Norte, sin número.
      expect(await localDeLaNota(nc)).toBe(norte);
      expect((await notaPorId(nc)).correlativo).toBeNull();
    });

    /**
     * LA NOTA DE DÉBITO, IGUAL: el listado y la consulta dicen de qué local es,
     * para que la pantalla desde "Todos los locales" la emita parada en él.
     */
    it('la nota de débito dice su local en el listado y en la consulta, y se emite parada ahí', async () => {
      const norte = await abrirNorte();
      const { ventaId } = await ventaBoletaCongelada();
      await solicitarCaf(56);
      const nd = await parado(norte).post('/notas-debito').send({ ...notaSobre(ventaId, 3000), motivo: 'Flete no cobrado' });
      expect(nd.status).toBe(201);

      const todas = cuerpo<NotaListada[]>(await parado(null).get('/notas-debito'));
      expect(todas.find((n) => n.id === idDe(nd))?.sucursalId).toBe(norte);
      expect(cuerpo<NotaListada>(await http.get(`/notas-debito/${idDe(nd)}`)).sucursalId).toBe(norte);
      expect((await parado(norte).post(`/notas-debito/${idDe(nd)}/emitir`)).status).toBe(201);
    });

    it('Reportes: cada devolución cuenta en su local, y los locales suman lo mismo que el negocio entero', async () => {
      const norte = await abrirNorte();
      const { ventaId } = await ventaBoletaCongelada();
      const enNorte = idDe(await parado(norte).post('/notas-credito').send(notaSobre(ventaId, 10000)));
      expect((await parado(norte).post(`/notas-credito/${enNorte}/emitir`)).status).toBe(201);
      const enMatriz = idDe(await http.post('/notas-credito').send(notaSobre(ventaId, 20000)));
      expect((await http.post(`/notas-credito/${enMatriz}/emitir`)).status).toBe(201);

      const devueltoEn = async (sucursalId: string | null) =>
        cuerpo<{ totales: { devuelto: number } }>(await parado(sucursalId).get(`/reportes/ventas?${PERIODO}`)).totales
          .devuelto;
      const norteDevuelto = await devueltoEn(norte);
      const matrizDevuelto = await devueltoEn(SUCURSAL_ID_PRUEBA);
      const consolidado = await devueltoEn(null);

      expect(norteDevuelto).toBe(11900);
      expect(matrizDevuelto).toBe(23800);
      expect(norteDevuelto + matrizDevuelto).toBe(consolidado);
    });
  });


  /**
   * Los números que el dueño mira para decidir. Lo importante que se prueba
   * acá: que salgan del backend ya sumados (un mes son cientos de ventas), que
   * respeten el local activo, y que la comparación entre locales los muestre a
   * todos aunque estés parado en uno.
   */
  describe('GET /reportes/ventas', () => {
    const PERIODO = 'desde=2026-01-01T00:00:00&hasta=2026-12-31T23:59:59';

    async function ventaEmitidaDe(monto: number): Promise<void> {
      const ventaId = await crearBorrador();
      await agregarLinea(ventaId, { precioUnitario: monto, cantidad: 1 });
      const emitida = await http.post(`/ventas/${ventaId}/emitir`).send({});
      expect(emitida.status).toBe(201);
    }

    it('suma el período: total, IVA, documentos', async () => {
      await ventaEmitidaDe(10000);
      await ventaEmitidaDe(20000);

      const respuesta = await http.get(`/reportes/ventas?${PERIODO}`);

      expect(respuesta.status).toBe(200);
      expect(respuesta.body.totales.documentos).toBe(2);
      // Las líneas del helper van en modo NETO (mandan `precioUnitario` sin
      // bruto), así que el IVA se suma: 10.000 + 20.000 más 19%.
      expect(respuesta.body.totales.total).toBe(35700);
      expect(respuesta.body.totales.neto).toBe(30000);
      expect(respuesta.body.totales.iva).toBe(5700);
    });

    it('cuenta la boleta que el SII ya aceptó: congelada sigue siendo plata que entró', async () => {
      // Contaba solo 'emitida'. La boleta que el SII acepta pasa a 'congelada',
      // así que el negocio que emite de verdad veía su reporte en $0.
      const { total } = await ventaBoletaCongelada();

      const reporte = await http.get(`/reportes/ventas?${PERIODO}`);
      expect(reporte.status).toBe(200);
      const { totales, porDia, porProducto } = reporte.body as {
        totales: { documentos: number; total: number };
        porDia: Array<{ total: number }>;
        porProducto: Array<{ vendido: number }>;
      };
      expect(totales).toMatchObject({ documentos: 1, total });
      expect(porDia.reduce((suma, d) => suma + d.total, 0)).toBe(total);
      expect(porProducto.reduce((suma, p) => suma + p.vendido, 0)).toBe(total);

      const avanzado = await http.get(`/reportes/avanzado?${PERIODO}`);
      expect(avanzado.status).toBe(200);
      const { comparacion } = avanzado.body as { comparacion: { actual: number; documentosActual: number } };
      expect(comparacion).toMatchObject({ actual: total, documentosActual: 1 });
    });

    it('lista lo que más se vendió', async () => {
      await ventaEmitidaDe(10000);

      const respuesta = await http.get(`/reportes/ventas?${PERIODO}`);

      expect(respuesta.body.porProducto.length).toBeGreaterThan(0);
      expect(respuesta.body.porProducto[0].vendido).toBe(11900);
    });

    it('un rango al revés responde vacío en vez de reventar', async () => {
      const respuesta = await http.get(
        '/reportes/ventas?desde=2026-12-31T00:00:00&hasta=2026-01-01T00:00:00',
      );

      expect(respuesta.status).toBe(200);
      expect(respuesta.body.totales).toBeNull();
    });

    // "LO QUE MÁS SE VENDIÓ" CORTA EN 20, Y ESO HAY QUE DECIRLO.
    //
    // La tabla de la pantalla mostraba 20 productos sin decir que había más, y
    // el archivo que se baja traía los mismos 20: el que abría el Excel para
    // revisar un producto que no era de los más vendidos no lo encontraba
    // nunca, y nada le avisaba que faltaba el resto. La pantalla sigue
    // mostrando 20 (una tabla de 300 filas no se lee), pero ahora dice cuántos
    // hay, y el archivo los trae todos.
    describe('los 20 de la pantalla y el archivo completo', () => {
      /** 25 productos distintos vendidos en el período: más que el tope de la pantalla. */
      async function venderProductosDistintos(cuantos: number): Promise<void> {
        const clienteId = await crearClienteConsumidorFinal();
        for (let i = 0; i < cuantos; i++) {
          const creada = await http.post('/ventas').send({
            tipoDocumento: 'boleta',
            clienteId,
            fecha: '2026-07-10T12:00:00.000Z',
            formaPago: 'contado',
            // El precio baja con el número para que el orden sea previsible: el
            // producto 0 es el que más vendió y el último, el que menos.
            lineas: [{ descripcion: `Producto ${i}`, cantidad: 1, precioUnitario: 10000 - i, tasaIva: '19' }],
          });
          expect(creada.status).toBe(201);
          expect((await http.post(`/ventas/${creada.body.id}/emitir`)).status).toBe(201);
        }
      }

      /** El cuerpo del reporte, tipado: `body` es `any` y así no avisa de nada. */
      function reporteDe(cuerpo: unknown) {
        return cuerpo as {
          porProducto: Array<{ descripcion: string }>;
          productosDistintos?: number;
        };
      }

      it('la pantalla trae 20 y dice cuántos hay en total', async () => {
        await venderProductosDistintos(25);

        const respuesta = await http.get(`/reportes/ventas?${PERIODO}`);
        expect(respuesta.status).toBe(200);
        const reporte = reporteDe(respuesta.body);

        expect(reporte.porProducto).toHaveLength(20);
        // Sin este número, la pantalla no tiene con qué avisar que cortó.
        expect(reporte.productosDistintos).toBe(25);
      });

      it('el archivo que se baja trae los 25, no los 20 de la pantalla', async () => {
        await venderProductosDistintos(25);

        const respuesta = await http.get(`/reportes/ventas/productos?${PERIODO}`);
        expect(respuesta.status).toBe(200);
        const todos = reporteDe(respuesta.body);

        expect(todos.porProducto.length).toBeGreaterThan(20);
        expect(todos.porProducto).toHaveLength(25);
        // El que quedaba afuera: el que menos vendió.
        expect(todos.porProducto.map((p) => p.descripcion)).toContain('Producto 24');
        // Y es la misma pregunta que la de la pantalla: el conteo cuadra con la lista.
        const enPantalla = reporteDe((await http.get(`/reportes/ventas?${PERIODO}`)).body);
        expect(enPantalla.productosDistintos).toBe(todos.porProducto.length);
      });

      it('un rango al revés responde vacío en vez de reventar', async () => {
        const respuesta = await http.get(
          '/reportes/ventas/productos?desde=2026-12-31T00:00:00&hasta=2026-01-01T00:00:00',
        );

        expect(respuesta.status).toBe(200);
        expect(reporteDe(respuesta.body).porProducto).toEqual([]);
      });
    });


    it('parado en un local, los totales son de ESE local', async () => {
      const norte = await abrirLocalParaReportes('Sucursal Norte');
      await ventaEmitidaDe(10000);

      const enNorte = await enLocalParaReportes(norte).get(`/reportes/ventas?${PERIODO}`);

      expect(enNorte.body.totales.documentos).toBe(0);
      expect(enNorte.body.totales.total).toBe(0);
    });

    it('la comparación entre locales los muestra a TODOS, aunque estés parado en uno', async () => {
      // Es toda la gracia del reporte por local: si se filtrara por el local
      // activo, mostraría una sola barra y no habría nada que comparar.
      const norte = await abrirLocalParaReportes('Sucursal Norte');
      await ventaEmitidaDe(10000);

      const enNorte = await enLocalParaReportes(norte).get(`/reportes/ventas?${PERIODO}`);

      const nombres = enNorte.body.porLocal.map((l: { nombre: string }) => l.nombre);
      expect(nombres).toContain('Casa matriz');
      expect(nombres).toContain('Sucursal Norte');
      const matriz = enNorte.body.porLocal.find(
        (l: { nombre: string }) => l.nombre === 'Casa matriz',
      );
      expect(matriz.total).toBe(11900);
    });

    it('el libro de ventas trae una fila por documento, con neto, IVA y total', async () => {
      await ventaEmitidaDe(10000);

      const respuesta = await http.get(`/reportes/libros?${PERIODO}`);

      expect(respuesta.status).toBe(200);
      expect(respuesta.body.ventas).toHaveLength(1);
      const fila = respuesta.body.ventas[0];
      expect(fila.neto).toBe(10000);
      expect(fila.iva).toBe(1900);
      expect(fila.total).toBe(11900);
      expect(fila.anulada).toBe(false);
    });

    it('el libro INCLUYE las anuladas, marcadas', async () => {
      // El SII exige que el folio anulado figure: un salto de numeración sin
      // explicación es un problema. Por eso el libro no las esconde, al revés
      // que los reportes de gestión.
      //
      // La anulación se hace por SQL porque el endpoint solo anula borradores y
      // rechazadas; lo que se prueba acá es qué hace el LIBRO con una venta que
      // ya tomó número y terminó anulada, que es el estado que dejan las
      // anulaciones reales.
      const ventaId = await crearBorrador();
      await agregarLinea(ventaId, { precioUnitario: 10000, cantidad: 1 });
      await http.post(`/ventas/${ventaId}/emitir`).send({});
      await app
        .get(DataSource)
        .query(`UPDATE comprobantes_venta SET estado = 'anulada' WHERE id = $1`, [ventaId]);

      const respuesta = await http.get(`/reportes/libros?${PERIODO}`);

      expect(respuesta.body.ventas).toHaveLength(1);
      expect(respuesta.body.ventas[0].anulada).toBe(true);
    });

    it('un borrador descartado NO entra al libro', async () => {
      // Nunca tomó número, así que para el SII no existió. Filtrar por "no es
      // borrador" no alcanzaba: al descartarlo queda en estado 'anulada' y se
      // colaba en el libro con folio vacío.
      const ventaId = await crearBorrador();
      await agregarLinea(ventaId, { precioUnitario: 10000, cantidad: 1 });
      await http.post(`/ventas/${ventaId}/anular`).send({});

      const respuesta = await http.get(`/reportes/libros?${PERIODO}`);

      expect(respuesta.body.ventas).toHaveLength(0);
    });

    it('EL COMPROBANTE INTERNO NO ENTRA AL LIBRO: el SII nunca lo vio', async () => {
      // Existe para el comercio que emite en OTRO sistema: Gestio registra la
      // venta pero no manda nada al SII. Toma correlativo igual, así que sin
      // filtrarlo el negocio le declaraba al contador IVA débito por documentos
      // que para el SII no existen: pagaba IVA de más.
      const clienteId = await crearClienteConsumidorFinal();
      const ventaId = (
        await http.post('/ventas').send({
          tipoDocumento: 'ticket',
          clienteId,
          fecha: '2026-07-10T12:00:00.000Z',
          formaPago: 'contado',
          autorizacionInternoId: await autorizacionParaVenderSinBoleta(),
        })
      ).body.id;
      await agregarLinea(ventaId, { precioUnitario: 10000, cantidad: 1 });
      const emitida = await http.post(`/ventas/${ventaId}/emitir`).send({});
      expect(emitida.status).toBe(201);

      const respuesta = await http.get(`/reportes/libros?${PERIODO}`);

      expect(respuesta.body.ventas).toHaveLength(0);
    });

    it('la boleta y la factura SÍ entran: esas el SII las tiene', async () => {
      await ventaEmitidaDe(10000);

      const respuesta = await http.get(`/reportes/libros?${PERIODO}`);

      expect(respuesta.body.ventas).toHaveLength(1);
      expect(respuesta.body.ventas[0].tipoDocumento).toBe('boleta');
    });

    it('los borradores sin tocar tampoco entran', async () => {
      const ventaId = await crearBorrador();
      await agregarLinea(ventaId, { precioUnitario: 10000, cantidad: 1 });

      const respuesta = await http.get(`/reportes/libros?${PERIODO}`);

      expect(respuesta.body.ventas).toHaveLength(0);
    });

    async function abrirLocalParaReportes(nombre: string): Promise<string> {
      await app.get(DataSource).query(
        `INSERT INTO tenancy_tenants (id, nombre, subdominio, rubro, plan, estado, sucursales_adicionales)
         VALUES ($1, 'Almacén de pruebas', 'pruebas-reportes', 'botilleria', 'inicio', 'activo', 9)
         ON CONFLICT (id) DO UPDATE SET plan = 'inicio', sucursales_adicionales = 9`,
        [TENANT_ID_PRUEBA],
      );
      const respuesta = await http.post('/sucursales').send({ nombre });
      expect(respuesta.status).toBe(201);
      return respuesta.body.id;
    }

    function enLocalParaReportes(sucursalId: string) {
      const agente = request(app.getHttpServer());
      const token = firmarTokenDePruebas(TENANT_ID_PRUEBA);
      return {
        get: (url: string) =>
          agente
            .get(url)
            .set('X-Tenant', TENANT_ID_PRUEBA)
            .set('X-Sucursal', sucursalId)
            .set('Authorization', `Bearer ${token}`),
      };
    }
  });


  /**
   * El tablero avanzado: lo que el dueño mira para DECIDIR.
   *
   * A diferencia del resumen ("cuánto vendí"), acá se prueba lo que responde
   * "qué hago con eso": si vengo mejor o peor que antes, a qué hora vendo,
   * quién vende y a quién dejé de verle la cara.
   */
  describe('GET /reportes/avanzado', () => {
    const JULIO = 'desde=2026-07-01T00:00:00.000Z&hasta=2026-07-31T00:00:00.000Z';

    async function ventaEmitidaEn(fecha: string, monto: number, clienteId?: string): Promise<void> {
      const ventaId = await crearBorrador(clienteId ? { clienteId } : {});
      await agregarLinea(ventaId, { precioUnitario: monto, cantidad: 1 });
      const emitida = await http.post(`/ventas/${ventaId}/emitir`).send({});
      expect(emitida.status).toBe(201);
      // Emitir estampa la fecha REAL del momento, como corresponde a un
      // documento tributario: la del borrador no manda. Para probar períodos
      // hay que correrla en la base, que es la única forma de tener un "mes
      // pasado" dentro de un test.
      await app
        .get(DataSource)
        .query('UPDATE comprobantes_venta SET fecha = $1 WHERE id = $2', [fecha, ventaId]);
    }

    it('compara contra el período anterior del MISMO largo', async () => {
      // El período pedido son 30 días de julio, así que el anterior son los 30
      // días previos: junio. Comparar contra "el mes pasado" completo cuando se
      // pidieron diez días diría que el negocio se desplomó.
      await ventaEmitidaEn('2026-06-15T12:00:00.000Z', 10000);
      await ventaEmitidaEn('2026-07-10T12:00:00.000Z', 20000);

      const respuesta = await http.get(`/reportes/avanzado?${JULIO}`);

      expect(respuesta.status).toBe(200);
      expect(respuesta.body.comparacion.actual).toBe(23800);
      expect(respuesta.body.comparacion.anterior).toBe(11900);
      expect(respuesta.body.comparacion.documentosActual).toBe(1);
      expect(respuesta.body.comparacion.variacion).toBe(100);
    });

    it('sin período anterior no inventa un porcentaje', async () => {
      // Dividir por cero daría "infinito por ciento". Se devuelve null y la
      // pantalla dice "sin base para comparar".
      await ventaEmitidaEn('2026-07-10T12:00:00.000Z', 20000);

      const respuesta = await http.get(`/reportes/avanzado?${JULIO}`);

      expect(respuesta.body.comparacion.anterior).toBe(0);
      expect(respuesta.body.comparacion.variacion).toBeNull();
    });

    it('agrupa por hora de CHILE, no de UTC', async () => {
      // Las 12:00 UTC de un julio chileno son las 08:00 de la mañana acá. En
      // UTC el turno de la tarde aparecería de madrugada y el dato no serviría
      // para decidir a qué hora poner gente.
      await ventaEmitidaEn('2026-07-10T12:00:00.000Z', 10000);

      const respuesta = await http.get(`/reportes/avanzado?${JULIO}`);

      expect(respuesta.body.porHora).toEqual([{ hora: 8, total: 11900, documentos: 1 }]);
    });

    it('agrupa por día de la semana, también en día chileno', async () => {
      // El 10 de julio de 2026 fue viernes en Chile. La medianoche UTC del
      // sábado 11 todavía es viernes acá (UTC-4), y contarla como sábado
      // repartiría el día fuerte entre dos.
      await ventaEmitidaEn('2026-07-11T02:00:00.000Z', 10000);

      const respuesta = await http.get(`/reportes/avanzado?${JULIO}`);

      // 5 = viernes (0 es domingo).
      expect(respuesta.body.porDiaSemana).toEqual([{ dia: 5, total: 11900, documentos: 1 }]);
    });

    it('dice quién vendió cuánto', async () => {
      await ventaEmitidaEn('2026-07-10T12:00:00.000Z', 10000);

      const respuesta = await http.get(`/reportes/avanzado?${JULIO}`);

      expect(respuesta.body.porVendedor).toHaveLength(1);
      expect(respuesta.body.porVendedor[0].nombre).toBe('Usuario de pruebas');
      expect(respuesta.body.porVendedor[0].total).toBe(11900);
      expect(respuesta.body.porVendedor[0].documentos).toBe(1);
    });

    it('lista a los clientes que dejaron de comprar, y no a los que siguen viniendo', async () => {
      const dormido = await crearClienteFactura();
      const activo = await crearClienteFactura({
        nombre: 'Distribuidora Sur SpA',
        rut: '77.111.222-6',
      });
      await ventaEmitidaEn('2020-01-15T12:00:00.000Z', 50000, dormido);
      await ventaEmitidaEn(new Date().toISOString(), 10000, activo);

      const respuesta = await http.get(`/reportes/avanzado?${JULIO}`);

      const nombres = respuesta.body.clientesDormidos.map((c: { nombre: string }) => c.nombre);
      expect(nombres).toContain('Comercial Los Andes SpA');
      expect(nombres).not.toContain('Distribuidora Sur SpA');
      const [fila] = respuesta.body.clientesDormidos;
      expect(fila.totalHistorico).toBe(59500);
      expect(fila.diasSinComprar).toBeGreaterThan(30);
    });

    it('el consumidor final genérico nunca sale como cliente dormido', async () => {
      // Es LA contraparte de todas las boletas de mostrador, así que siempre
      // sería "el que más compró y hace más tiempo que no viene". Llamarlo no
      // se puede: no es una persona, es el mostrador.
      const generico = await sembrarConsumidorFinal();
      await ventaEmitidaEn('2020-01-15T12:00:00.000Z', 50000, generico);

      const respuesta = await http.get(`/reportes/avanzado?${JULIO}`);

      expect(respuesta.body.clientesDormidos).toHaveLength(0);
    });

    /** La contraparte genérica la siembra el alta del tenant; esta suite firma tokens de uno que no pasa por ahí. */
    async function sembrarConsumidorFinal(): Promise<string> {
      const [fila]: Array<{ id: string }> = await app.get(DataSource).query(
        `INSERT INTO clientes_clientes
           (id, tenant_id, nombre, razon_social, es_consumidor_final, activo, notas)
         VALUES (gen_random_uuid(), $1, 'Consumidor Final', 'Consumidor Final', true, true, '')
         RETURNING id`,
        [TENANT_ID_PRUEBA],
      );
      return fila.id;
    }

    it('parado en un local, el detalle es de ESE local', async () => {
      const norte = await abrirLocalParaReportes('Sucursal Norte');
      await ventaEmitidaEn('2026-07-10T12:00:00.000Z', 10000);

      const enNorte = await enLocalParaReportes(norte).get(`/reportes/avanzado?${JULIO}`);

      expect(enNorte.body.comparacion.actual).toBe(0);
      expect(enNorte.body.porHora).toHaveLength(0);
      expect(enNorte.body.porVendedor).toHaveLength(0);
    });

    it('un rango al revés responde vacío en vez de reventar', async () => {
      const respuesta = await http.get(
        '/reportes/avanzado?desde=2026-12-31T00:00:00.000Z&hasta=2026-01-01T00:00:00.000Z',
      );

      expect(respuesta.status).toBe(200);
      expect(respuesta.body.comparacion).toBeNull();
      expect(respuesta.body.porHora).toEqual([]);
      expect(respuesta.body.porDiaSemana).toEqual([]);
    });

    async function abrirLocalParaReportes(nombre: string): Promise<string> {
      await app.get(DataSource).query(
        `INSERT INTO tenancy_tenants (id, nombre, subdominio, rubro, plan, estado, sucursales_adicionales)
         VALUES ($1, 'Almacén de pruebas', 'pruebas-avanzado', 'botilleria', 'inicio', 'activo', 9)
         ON CONFLICT (id) DO UPDATE SET plan = 'inicio', sucursales_adicionales = 9`,
        [TENANT_ID_PRUEBA],
      );
      // Un negocio Pyme CON Reportes encendido, que trae el tablero: desde el
      // 24-10-2026 el servidor mira que el negocio lo tenga, también para el admin.
      await app.get(DataSource).query(
        `UPDATE tenancy_configuraciones SET jsonb_modulos_activos = $2::jsonb WHERE tenant_id = $1`,
        [
          TENANT_ID_PRUEBA,
          // Lo que el negocio de pruebas tiene por sus flags viejos, que ya trae Reportes.
          JSON.stringify(modulosDesdeFlagsLegado({ stockActivo: true, emiteConSii: true })),
        ],
      );
      app.get(VigenciaDelPlanCache).olvidarTodo();
      const respuesta = await http.post('/sucursales').send({ nombre });
      expect(respuesta.status).toBe(201);
      return respuesta.body.id;
    }

    function enLocalParaReportes(sucursalId: string) {
      const agente = request(app.getHttpServer());
      const token = firmarTokenDePruebas(TENANT_ID_PRUEBA);
      return {
        get: (url: string) =>
          agente
            .get(url)
            .set('X-Tenant', TENANT_ID_PRUEBA)
            .set('X-Sucursal', sucursalId)
            .set('Authorization', `Bearer ${token}`),
      };
    }
  });


  /**
   * EL HORARIO DEL ALCOHOL SALIÓ DEL SISTEMA (24-10-2026, decisión del dueño).
   * Lo que se sigue sabiendo es si el producto es alcohol, porque lo usa el
   * impuesto a las bebidas; a qué hora se vende ya no lo decide el servidor.
   */
  describe('el alcohol se vende a cualquier hora', () => {
    beforeEach(async () => {
      await sembrarConfiguracionDePruebas(app.get(DataSource));
    });

    it('ya no hay dónde fijar un horario, y la venta de alcohol sale', async () => {
      const horario = await http.patch('/configuracion/alcohol').send({ desde: '10:00', hasta: '11:00' });
      expect(horario.status).toBe(404);

      const productoId = await crearProducto({ nombre: 'Vino tinto', esAlcohol: true });
      const ventaId = await crearBorrador();
      const linea = await http.post(`/ventas/${ventaId}/lineas`).send({
        linea: { productoId, descripcion: 'Vino tinto', cantidad: 1, precioUnitario: 5000, tasaIva: '19' },
      });
      expect(linea.status).toBe(201);

      const emitida = await http.post(`/ventas/${ventaId}/emitir`).send({});

      expect(emitida.status).toBe(201);
    });
  });


  /**
   * Venta por caja o pack.
   *
   * La botillería vende la lata suelta y el pack de seis más barato. Hasta acá
   * la única forma era crear dos productos, y entonces el stock quedaba partido
   * en dos fichas para la MISMA mercadería física.
   *
   * La línea se guarda en UNIDADES, no en packs: es lo que hace que el stock y
   * el documento que ve el SII sigan siendo verdad sin que nadie más se entere.
   */
  describe('vender por pack', () => {
    async function productoConPack(unidades: number, precioPack: number): Promise<string> {
      const productoId = await crearProducto({ nombre: 'Cerveza lata', precio: 1500 });
      const respuesta = await http
        .patch(`/productos/${productoId}/pack`)
        .send({ unidades, precio: precioPack });
      expect(respuesta.status).toBe(200);
      return productoId;
    }

    it('el total de la línea es EXACTO el precio del pack', async () => {
      // 6 latas a $6.990 el pack no divide exacto ($1.165); lo que sobra va al
      // descuento de la línea en vez de inventar un unitario con decimales.
      const productoId = await productoConPack(6, 6990);
      const ventaId = await crearBorrador();

      const respuesta = await http.post(`/ventas/${ventaId}/lineas/pack`).send({ productoId, packs: 1 });

      expect(respuesta.status).toBe(201);
      const venta = await consultarVenta(ventaId);
      expect(venta.totales.total).toBe(6990);
    });

    it('la línea queda en UNIDADES, para que el stock y el SII sigan siendo verdad', async () => {
      const productoId = await productoConPack(6, 6990);
      const ventaId = await crearBorrador();

      await http.post(`/ventas/${ventaId}/lineas/pack`).send({ productoId, packs: 2 });

      const venta = await consultarVenta(ventaId);
      expect(venta.lineas[0].cantidad).toBe(12);
      expect(venta.lineas[0].descripcion).toMatch(/pack de 6/);
    });

    it('dos packs cobran dos packs', async () => {
      const productoId = await productoConPack(6, 6990);
      const ventaId = await crearBorrador();

      await http.post(`/ventas/${ventaId}/lineas/pack`).send({ productoId, packs: 2 });

      const venta = await consultarVenta(ventaId);
      expect(venta.totales.total).toBe(13980);
    });

    it('un producto sin pack lo dice, en vez de vender cualquier cosa', async () => {
      const productoId = await crearProducto({ nombre: 'Cerveza lata' });
      const ventaId = await crearBorrador();

      const respuesta = await http.post(`/ventas/${ventaId}/lineas/pack`).send({ productoId, packs: 1 });

      expect(respuesta.status).toBe(409);
      expect(respuesta.body.code).toBe('PRODUCTO_SIN_PACK');
    });

    it('sacar el pack lo deja como cualquier producto', async () => {
      const productoId = await productoConPack(6, 6990);
      await http.patch(`/productos/${productoId}/pack`).send({ unidades: null, precio: null });
      const ventaId = await crearBorrador();

      const respuesta = await http.post(`/ventas/${ventaId}/lineas/pack`).send({ productoId, packs: 1 });

      expect(respuesta.status).toBe(409);
    });

    it('un pack que divide exacto no deja descuento', async () => {
      const productoId = await productoConPack(6, 6000);
      const ventaId = await crearBorrador();

      await http.post(`/ventas/${ventaId}/lineas/pack`).send({ productoId, packs: 1 });

      const venta = await consultarVenta(ventaId);
      expect(venta.lineas[0].descuento).toBe(0);
      expect(venta.totales.total).toBe(6000);
    });
  });


  /**
   * Envases retornables.
   *
   * El que no trae casco vacío paga una garantía por el envase, y la recupera
   * cuando lo devuelve. Va en su PROPIA línea del documento porque el cliente
   * tiene que ver cuánto de lo que pagó le van a devolver: sumarlo al precio de
   * la bebida haría imposible explicárselo.
   */
  describe('envases retornables', () => {
    async function productoConEnvase(precio: number, deposito: number): Promise<string> {
      const productoId = await crearProducto({ nombre: 'Cerveza retornable', precio });
      const respuesta = await http.patch(`/productos/${productoId}/envase`).send({ deposito });
      expect(respuesta.status).toBe(200);
      return productoId;
    }

    it('cobra el envase de los que NO trajo, en su propia línea', async () => {
      const productoId = await productoConEnvase(1500, 500);
      const ventaId = await crearBorrador();

      const respuesta = await http
        .post(`/ventas/${ventaId}/lineas/envase`)
        .send({ productoId, cantidad: 6, envasesDevueltos: 4 });

      expect(respuesta.status).toBe(201);
      const venta = await consultarVenta(ventaId);
      expect(venta.lineas).toHaveLength(2);
      // 6 cervezas a 1.500 más 2 envases a 500.
      expect(venta.totales.total).toBe(10000);
      expect(venta.lineas[1].descripcion).toMatch(/Envase en garantía/);
      expect(venta.lineas[1].cantidad).toBe(2);
    });

    it('si trajo todos los cascos no se cobra envase ni se ensucia el documento', async () => {
      // Una línea en $0 en la boleta es ruido para el cliente.
      const productoId = await productoConEnvase(1500, 500);
      const ventaId = await crearBorrador();

      await http
        .post(`/ventas/${ventaId}/lineas/envase`)
        .send({ productoId, cantidad: 6, envasesDevueltos: 6 });

      const venta = await consultarVenta(ventaId);
      expect(venta.lineas).toHaveLength(1);
      expect(venta.totales.total).toBe(9000);
    });

    it('sin cascos devueltos se cobran todos los envases', async () => {
      const productoId = await productoConEnvase(1500, 500);
      const ventaId = await crearBorrador();

      await http.post(`/ventas/${ventaId}/lineas/envase`).send({ productoId, cantidad: 2 });

      const venta = await consultarVenta(ventaId);
      expect(venta.totales.total).toBe(4000);
    });

    it('traer MÁS cascos que botellas no genera una línea negativa', async () => {
      // El cliente quiere su plata de vuelta, y eso es un egreso de caja, no una
      // venta: la venta no puede quedar con una línea en negativo.
      const productoId = await productoConEnvase(1500, 500);
      const ventaId = await crearBorrador();

      await http
        .post(`/ventas/${ventaId}/lineas/envase`)
        .send({ productoId, cantidad: 2, envasesDevueltos: 10 });

      const venta = await consultarVenta(ventaId);
      expect(venta.lineas).toHaveLength(1);
      expect(venta.totales.total).toBe(3000);
    });

    it('la línea del envase NO descuenta stock de la bebida', async () => {
      // Si el envase llevara el productoId, el descuento de stock le restaría
      // unidades a la bebida por segunda vez.
      const productoId = await productoConEnvase(1500, 500);
      const ventaId = await crearBorrador();

      await http
        .post(`/ventas/${ventaId}/lineas/envase`)
        .send({ productoId, cantidad: 6, envasesDevueltos: 0 });

      const venta = await consultarVenta(ventaId);
      expect(venta.lineas[0].productoId).toBe(productoId);
      expect(venta.lineas[1].productoId).toBeNull();
    });

    it('un producto sin envase lo dice, en vez de cobrar cualquier cosa', async () => {
      const productoId = await crearProducto({ nombre: 'Papas fritas' });
      const ventaId = await crearBorrador();

      const respuesta = await http
        .post(`/ventas/${ventaId}/lineas/envase`)
        .send({ productoId, cantidad: 1 });

      expect(respuesta.status).toBe(409);
      expect(respuesta.body.code).toBe('PRODUCTO_SIN_ENVASE');
    });
  });

  /**
   * "LLEVANDO 3, $1.000".
   *
   * Es con lo que el almacén de barrio le compite al minimarket. Antes la única
   * forma era que el cajero tipeara el descuento a mano en cada venta: o se
   * olvidaba, y el cliente pagaba de más y no volvía, o se equivocaba de monto
   * y el negocio regalaba plata sin que apareciera en ningún reporte.
   */
  describe('promociones aplicadas por el sistema', () => {
    async function promoTresPorMil(productoId: string): Promise<string> {
      const respuesta = await http.post('/promociones').send({
        productoId,
        nombre: 'Llevando 3, $1.000',
        tipo: 'llevando',
        cantidad: 3,
        precio: 1000,
      });
      expect(respuesta.status).toBe(201);
      return respuesta.body.id;
    }

    /** Vende esa cantidad del producto y devuelve el comprobante armado. */
    async function venderCon(
      productoId: string,
      cantidad: number,
      precio: number,
      extra: Record<string, unknown> = {},
    ) {
      const ventaId = await crearBorrador({
        lineas: [
          {
            productoId,
            descripcion: 'Bebida',
            cantidad,
            precioUnitarioBruto: precio,
            tasaIva: '19',
            ...extra,
          },
        ],
      });
      return (await http.get(`/ventas/${ventaId}`)).body;
    }

    it('el descuento lo pone el SISTEMA, no el cajero', async () => {
      const productoId = await crearProducto({ nombre: 'Bebida', precio: 400 });
      await promoTresPorMil(productoId);

      const comprobante = await venderCon(productoId, 3, 400);

      // 3 x $400 = $1.200, y con la promo paga $1.000.
      expect(comprobante.totales.total).toBe(1000);
      // El nombre sale en el ticket: el cliente tiene que poder leer por qué le
      // cobraron menos.
      expect(comprobante.lineas[0].descripcion).toContain('Llevando 3, $1.000');
    });

    it('llevando 2 no pasa nada: el cartel dice 3', async () => {
      const productoId = await crearProducto({ nombre: 'Bebida', precio: 400 });
      await promoTresPorMil(productoId);

      const comprobante = await venderCon(productoId, 2, 400);

      expect(comprobante.totales.total).toBe(800);
    });

    it('llevando 7 entran DOS grupos y la que sobra va a precio normal', async () => {
      const productoId = await crearProducto({ nombre: 'Bebida', precio: 400 });
      await promoTresPorMil(productoId);

      const comprobante = await venderCon(productoId, 7, 400);

      // 6 por $2.000 más una a $400.
      expect(comprobante.totales.total).toBe(2400);
    });

    it('una promo apagada no descuenta nada', async () => {
      // La del 18 se apaga y vuelve el año que viene: borrarla obligaría a
      // cargarla entera de nuevo, y ahí el comerciante la deja prendida todo el
      // año regalando plata.
      const productoId = await crearProducto({ nombre: 'Bebida', precio: 400 });
      const promoId = await promoTresPorMil(productoId);
      await http.patch(`/promociones/${promoId}/estado`).send({ activa: false });

      const comprobante = await venderCon(productoId, 3, 400);

      expect(comprobante.totales.total).toBe(1200);
    });

    it('la promo cargada mal se borra y deja de estorbar en la lista', async () => {
      // Apagarla no alcanza: la que se escribió mal no vuelve nunca y hay que
      // leerla cada vez para no confundirla con la buena.
      const productoId = await crearProducto({ nombre: 'Bebida', precio: 400 });
      const promoId = await promoTresPorMil(productoId);

      const borrada = await http.delete(`/promociones/${promoId}`);

      expect(borrada.status).toBe(204);
      expect((await http.get('/promociones')).body).toEqual([]);
      // Y deja de descontar en el mostrador.
      const comprobante = (await venderCon(productoId, 3, 400)) as { totales: { total: number } };
      expect(comprobante.totales.total).toBe(1200);
      // Borrarla de nuevo avisa que ya no está, no revienta con un 500.
      expect((await http.delete(`/promociones/${promoId}`)).status).toBe(404);
    });

    it('una promo que ya terminó no descuenta', async () => {
      const productoId = await crearProducto({ nombre: 'Bebida', precio: 400 });
      await http.post('/promociones').send({
        productoId,
        nombre: 'Promo del 18',
        tipo: 'porcentaje',
        porcentaje: 50,
        desde: '2020-09-15',
        hasta: '2020-09-19',
      });

      const comprobante = await venderCon(productoId, 2, 400);

      expect(comprobante.totales.total).toBe(800);
    });

    it('con dos promos cargadas se aplica la que MÁS le conviene al cliente', async () => {
      // Que el comerciante haya dejado dos prendidas es su problema; cobrarle
      // de más al cliente por eso sería del sistema.
      const productoId = await crearProducto({ nombre: 'Bebida', precio: 400 });
      await promoTresPorMil(productoId);
      await http.post('/promociones').send({
        productoId,
        nombre: '50% off',
        tipo: 'porcentaje',
        porcentaje: 50,
      });

      const comprobante = await venderCon(productoId, 3, 400);

      // El 50% rebaja $600 y la de 3 por $1.000 solo $200.
      expect(comprobante.totales.total).toBe(600);
    });

    it('NO pisa un descuento escrito a mano por el cajero', async () => {
      // Es una decisión de una persona sobre esa venta, y el sistema no la discute.
      // Dentro del tope del descuento a mano (20%), que si no pide la clave.
      const productoId = await crearProducto({ nombre: 'Bebida', precio: 400 });
      await promoTresPorMil(productoId);

      const comprobante = await venderCon(productoId, 3, 400, { descuento: 100 });

      // Con la promo serían $1.000; con el descuento del cajero, $1.100.
      expect(comprobante.totales.total).toBe(1100);
    });

    /**
     * "6 CERVEZAS Y EL HIELO, $12.000".
     *
     * Es la forma de vender de la botillería y no se puede armar con una promo
     * por cantidad: esa mira UN producto, y el combo cruza productos distintos.
     */
    it('el combo se arma solo cuando el carrito lleva todo lo que pide', async () => {
      const cerveza = await crearProducto({ nombre: 'Cerveza', precio: 2200 });
      const hielo = await crearProducto({ nombre: 'Hielo', precio: 1500 });
      await http.post('/promociones').send({
        nombre: '6 cervezas y el hielo',
        tipo: 'combo',
        precio: 12000,
        items: [
          { productoId: cerveza, cantidad: 6 },
          { productoId: hielo, cantidad: 1 },
        ],
      });

      const ventaId = await crearBorrador({
        lineas: [
          { productoId: cerveza, descripcion: 'Cerveza', cantidad: 6, precioUnitarioBruto: 2200, tasaIva: '19' },
          { productoId: hielo, descripcion: 'Hielo', cantidad: 1, precioUnitarioBruto: 1500, tasaIva: '19' },
        ],
      });
      const comprobante = (await http.get(`/ventas/${ventaId}`)).body;

      // 6 x $2.200 + $1.500 = $14.700, y con el combo paga $12.000.
      expect(comprobante.totales.total).toBe(12000);
    });

    it('sin el hielo NO se arma: el cartel dice "y el hielo"', async () => {
      const cerveza = await crearProducto({ nombre: 'Cerveza', precio: 2200 });
      const hielo = await crearProducto({ nombre: 'Hielo', precio: 1500 });
      await http.post('/promociones').send({
        nombre: '6 cervezas y el hielo',
        tipo: 'combo',
        precio: 12000,
        items: [
          { productoId: cerveza, cantidad: 6 },
          { productoId: hielo, cantidad: 1 },
        ],
      });

      const ventaId = await crearBorrador({
        lineas: [
          { productoId: cerveza, descripcion: 'Cerveza', cantidad: 6, precioUnitarioBruto: 2200, tasaIva: '19' },
        ],
      });
      const comprobante = (await http.get(`/ventas/${ventaId}`)).body;

      expect(comprobante.totales.total).toBe(13200);
    });

    it('lo que sobra del combo se cobra al precio de siempre', async () => {
      const cerveza = await crearProducto({ nombre: 'Cerveza', precio: 2200 });
      const hielo = await crearProducto({ nombre: 'Hielo', precio: 1500 });
      await http.post('/promociones').send({
        nombre: '6 cervezas y el hielo',
        tipo: 'combo',
        precio: 12000,
        items: [
          { productoId: cerveza, cantidad: 6 },
          { productoId: hielo, cantidad: 1 },
        ],
      });

      const ventaId = await crearBorrador({
        lineas: [
          { productoId: cerveza, descripcion: 'Cerveza', cantidad: 7, precioUnitarioBruto: 2200, tasaIva: '19' },
          { productoId: hielo, descripcion: 'Hielo', cantidad: 1, precioUnitarioBruto: 1500, tasaIva: '19' },
        ],
      });
      const comprobante = (await http.get(`/ventas/${ventaId}`)).body;

      // El combo ($12.000) más la séptima cerveza suelta ($2.200).
      expect(comprobante.totales.total).toBe(14200);
    });

    it('el COMBO gana sobre la promo por cantidad del mismo producto', async () => {
      // El combo es lo que el cliente pide por su nombre: si la promo por
      // cantidad se comiera las cervezas antes, el combo no se armaría y el
      // cliente no se llevaría lo que fue a buscar.
      const cerveza = await crearProducto({ nombre: 'Cerveza', precio: 2200 });
      const hielo = await crearProducto({ nombre: 'Hielo', precio: 1500 });
      await http.post('/promociones').send({
        nombre: '6 cervezas y el hielo',
        tipo: 'combo',
        precio: 12000,
        items: [
          { productoId: cerveza, cantidad: 6 },
          { productoId: hielo, cantidad: 1 },
        ],
      });
      await http.post('/promociones').send({
        productoId: cerveza,
        nombre: 'Llevando 6, $12.500',
        tipo: 'llevando',
        cantidad: 6,
        precio: 12500,
      });

      const ventaId = await crearBorrador({
        lineas: [
          { productoId: cerveza, descripcion: 'Cerveza', cantidad: 6, precioUnitarioBruto: 2200, tasaIva: '19' },
          { productoId: hielo, descripcion: 'Hielo', cantidad: 1, precioUnitarioBruto: 1500, tasaIva: '19' },
        ],
      });
      const comprobante = (await http.get(`/ventas/${ventaId}`)).body;

      expect(comprobante.totales.total).toBe(12000);
    });

    /**
     * "CUALQUIER LATA, 3 POR $3.000" (24-10-2026): la promo de una categoría
     * suma latas distintas. Hasta acá había que cargar una promo por cada lata.
     */
    it('la promo de una categoría suma productos distintos de esa categoría', async () => {
      const cerveza = await crearProducto({ nombre: 'Cerveza lata', precio: 1200, categoria: 'Latas' });
      const bebida = await crearProducto({ nombre: 'Bebida lata', precio: 1200, categoria: 'latas ' });
      const pan = await crearProducto({ nombre: 'Pan', precio: 1200, categoria: 'Panadería' });
      const creada = await http.post('/promociones').send({
        categoria: 'Latas',
        nombre: 'Cualquier lata, 3 por $3.000',
        tipo: 'llevando',
        cantidad: 3,
        precio: 3000,
      });
      expect(creada.status).toBe(201);
      expect((await http.get('/promociones')).body[0]).toMatchObject({ categoria: 'Latas', productoId: null });

      const ventaId = await crearBorrador({
        lineas: [
          { productoId: cerveza, descripcion: 'Cerveza lata', cantidad: 2, precioUnitarioBruto: 1200, tasaIva: '19' },
          { productoId: bebida, descripcion: 'Bebida lata', cantidad: 1, precioUnitarioBruto: 1200, tasaIva: '19' },
          { productoId: pan, descripcion: 'Pan', cantidad: 3, precioUnitarioBruto: 1200, tasaIva: '19' },
        ],
      });
      const comprobante = (await http.get(`/ventas/${ventaId}`)).body;

      // Tres latas distintas por $3.000, y el pan (otra categoría) a $3.600.
      expect(comprobante.totales.total).toBe(6600);
    });

    it('una promo de una categoría que ningún producto tiene no se guarda', async () => {
      await crearProducto({ nombre: 'Cerveza lata', precio: 1200, categoria: 'Latas' });
      const respuesta = await http.post('/promociones').send({
        categoria: 'Lataz',
        nombre: 'Cualquier lata, 3 por $3.000',
        tipo: 'llevando',
        cantidad: 3,
        precio: 3000,
      });
      expect(respuesta.status).toBe(409);
      expect(respuesta.body.code).toBe('PROMOCION_INVALIDA');
    });

    it('un producto sin promo se cobra igual que siempre', async () => {
      const productoId = await crearProducto({ nombre: 'Bebida', precio: 400 });

      const comprobante = await venderCon(productoId, 3, 400);

      expect(comprobante.totales.total).toBe(1200);
    });
  });

  /**
   * "YA TE DEBE MUCHO".
   *
   * Es la conversación que el almacenero tiene todas las semanas y que el
   * sistema no ayudaba a tener: la deuda se veía en otra pantalla, pero al fiar
   * no frenaba nada, así que el número crecía hasta que era tarde para cobrarlo.
   *
   * El tope no es una prohibición: es el momento en que alguien MIRA antes de
   * seguir fiando. Para fiarle igual, el dueño le sube el tope, y eso queda como
   * una decisión suya en vez de un descuido.
   */
  /**
   * EL TOPE DEL DESCUENTO A MANO LO REVISA EL SERVIDOR (re-auditoría del 19-10).
   * Antes la clave del administrador la pedía solo la pantalla, y el servidor
   * aceptaba cualquier descuento. El negocio de pruebas tiene el tope por
   * defecto, 20%.
   */
  describe('el tope del descuento a mano', () => {
    const conDescuento = (descuento: number) => [
      { descripcion: 'Queso mantecoso', cantidad: 1, precioUnitarioBruto: 10000, tasaIva: '19', descuento },
    ];
    async function venta(lineas: unknown[], extra: Record<string, unknown> = {}) {
      return http.post('/ventas').send({
        tipoDocumento: 'boleta',
        clienteId: await crearClienteConsumidorFinal(),
        fecha: '2026-07-10T12:00:00.000Z',
        formaPago: 'contado',
        lineas,
        ...extra,
      });
    }
    async function autorizar(porcentaje: number): Promise<string> {
      const r = await http
        .post('/mostrador/autorizar-descuento')
        .send({ clave: CLAVE_DE_ADMIN_E2E, porcentaje, monto: porcentaje * 100, sobre: 'Queso mantecoso' });
      expect(r.status).toBe(200);
      return (r.body as { autorizacionId: string }).autorizacionId;
    }

    it('hasta el tope la venta sale sin clave', async () => {
      expect((await venta(conDescuento(2000))).status).toBe(201);
    });

    it('sobre el tope, sin autorización, la venta no se crea', async () => {
      const r = await venta(conDescuento(5000));
      expect(r.status).toBe(409);
      expect((r.body as { code: string }).code).toBe('DESCUENTO_SIN_AUTORIZAR');
    });

    it('con una autorización por menos de lo que lleva, tampoco', async () => {
      const id = await autorizar(30);
      const r = await venta(conDescuento(5000), { autorizacionDescuentoId: id });
      expect(r.status).toBe(409);
    });

    it('con la autorización que alcanza sale, y el reintento del mismo cobro también', async () => {
      const id = await autorizar(50);
      const primera = await venta(conDescuento(5000), { autorizacionDescuentoId: id, claveIdempotencia: 'cobro-queso' });
      const reintento = await venta(conDescuento(5000), { autorizacionDescuentoId: id, claveIdempotencia: 'cobro-queso' });
      expect(primera.status).toBe(201);
      expect(reintento.status).toBe(201);
      expect((reintento.body as { id: string }).id).toBe((primera.body as { id: string }).id);
    });

    it('la autorización se usa una vez: otra cuenta no la puede reusar', async () => {
      const id = await autorizar(50);
      expect((await venta(conDescuento(5000), { autorizacionDescuentoId: id, claveIdempotencia: 'cobro-1' })).status).toBe(201);
      expect((await venta(conDescuento(5000), { autorizacionDescuentoId: id, claveIdempotencia: 'cobro-2' })).status).toBe(409);
    });

    it('agregar el renglón de a uno sobre el tope tampoco pasa', async () => {
      const ventaId = await crearBorrador();
      const r = await http.post(`/ventas/${ventaId}/lineas`).send({ linea: conDescuento(5000)[0] });
      expect(r.status).toBe(409);
    });

    it('bajar la cantidad sube el % y también se revisa', async () => {
      const ventaId = await crearBorrador();
      const linea = await http.post(`/ventas/${ventaId}/lineas`).send({
        linea: { descripcion: 'Queso mantecoso', cantidad: 10, precioUnitarioBruto: 1000, tasaIva: '19', descuento: 2000 },
      });
      expect(linea.status).toBe(201);
      const { lineas } = (await consultarVenta(ventaId)) as { lineas: Array<{ id: string }> };
      const cambio = await http.patch(`/ventas/${ventaId}/lineas/${lineas[0].id}`).send({ cantidad: 4 });
      expect(cambio.status).toBe(409);
    });

    /**
     * EL PRECIO BAJO EL DE LISTA TAMBIÉN ES DESCUENTO (24-10-2026): por la API
     * se mandaba el renglón más barato que el catálogo, sin descuento, y el
     * tope ni se miraba.
     */
    describe('el precio se compara con el del catálogo', () => {
      const lata = (productoId: string, cantidad: number, precioUnitarioBruto: number, extra: Record<string, unknown> = {}) => ({
        productoId,
        descripcion: 'Cristal lata 470',
        cantidad,
        precioUnitarioBruto,
        tasaIva: '19',
        ...extra,
      });

      it('un precio 50% bajo el de lista, sin descuento, pide la clave', async () => {
        const productoId = await crearProducto({ nombre: 'Cristal lata 470', precio: 1200 });
        const r = await venta([lata(productoId, 2, 600)]);
        expect(r.status).toBe(409);
        expect((r.body as { code: string }).code).toBe('DESCUENTO_SIN_AUTORIZAR');
        // Agregado de a uno, tampoco.
        const ventaId = await crearBorrador();
        expect((await http.post(`/ventas/${ventaId}/lineas`).send({ linea: lata(productoId, 2, 600) })).status).toBe(409);
      });

      it('a precio de lista, o un poco bajo hasta el tope, sale como siempre', async () => {
        const productoId = await crearProducto({ nombre: 'Cristal lata 470', precio: 1200 });
        expect((await venta([lata(productoId, 2, 1200)])).status).toBe(201);
        expect((await venta([lata(productoId, 2, 1000)])).status).toBe(201);
      });

      it('el six-pack a su precio, con su redondeo, sale sin clave aunque el tope sea 1%', async () => {
        const productoId = await crearProducto({ nombre: 'Cristal lata 470', precio: 1200 });
        const six = await http.put(`/productos/${productoId}/presentaciones`).send({
          presentaciones: [{ nombre: 'Six-pack', equivalencia: 6, precio: 5990, codigo: '7802100000012', paraVender: true, paraComprar: false }],
        });
        expect(six.status).toBe(200);
        // $999 la lata está 17% bajo la lista de $1.200, pero es el precio del six-pack.
        expect((await http.patch('/configuracion/tope-descuento').send({ porcentaje: 1 })).status).toBeLessThan(300);
        const r = await venta([lata(productoId, 6, 999, { descuento: 4, redondeo: 4 })]);
        expect(r.status).toBe(201);
        const { totales } = (await consultarVenta((r.body as { id: string }).id)) as { totales: { total: number } };
        expect(totales.total).toBe(5990);
      });
    });
  });

  describe('tope de fiado', () => {
    async function fiar(clienteId: string, monto: number) {
      const ventaId = await crearBorrador({
        clienteId,
        formaPago: 'credito',
        lineas: [
          { descripcion: 'Mercadería', cantidad: 1, precioUnitarioBruto: monto, tasaIva: '19' },
        ],
      });
      return http.post(`/ventas/${ventaId}/emitir`).send({});
    }

    it('sin tope cargado se fía como siempre', async () => {
      // Es el caso de casi todos los clientes, y de todos los que ya existían.
      const clienteId = await crearClienteConsumidorFinal({ nombre: 'Vecina del 3' });

      const emitida = await fiar(clienteId, 50000);

      expect(emitida.status).toBe(201);
    });

    it('con tope, la venta que lo pasa NO se emite', async () => {
      const clienteId = await crearClienteConsumidorFinal({ nombre: 'Vecino del 5' });
      await http.patch(`/clientes/${clienteId}/tope-fiado`).send({ tope: 20000, clave: CLAVE_DE_ADMIN_E2E });

      const emitida = await fiar(clienteId, 30000);

      expect(emitida.status).toBe(409);
      expect(emitida.body.code).toBe('TOPE_DE_FIADO_SUPERADO');
    });

    it('el aviso dice cuánto debe y cuánto era el tope', async () => {
      // Sin esos dos números, el que atiende tiene que ir a buscarlos a otra
      // pantalla con el cliente adelante.
      const clienteId = await crearClienteConsumidorFinal({ nombre: 'Vecino del 5' });
      await http.patch(`/clientes/${clienteId}/tope-fiado`).send({ tope: 20000, clave: CLAVE_DE_ADMIN_E2E });

      const emitida = await fiar(clienteId, 30000);

      expect(emitida.body.message).toContain('20.000');
      expect(emitida.body.message).toContain('Vecino del 5');
    });

    it('lo que YA debe cuenta para el tope', async () => {
      // Fiar de a poco no puede ser la forma de saltarse el límite.
      const clienteId = await crearClienteConsumidorFinal({ nombre: 'Vecino del 5' });
      await http.patch(`/clientes/${clienteId}/tope-fiado`).send({ tope: 20000, clave: CLAVE_DE_ADMIN_E2E });

      const primera = await fiar(clienteId, 15000);
      expect(primera.status).toBe(201);
      const segunda = await fiar(clienteId, 15000);

      expect(segunda.status).toBe(409);
      expect(segunda.body.code).toBe('TOPE_DE_FIADO_SUPERADO');
    });

    it('al contado NO frena nada, aunque deba de más', async () => {
      // La plata entra en el momento: la deuda del cliente no cambia.
      const clienteId = await crearClienteConsumidorFinal({ nombre: 'Vecino del 5' });
      await http.patch(`/clientes/${clienteId}/tope-fiado`).send({ tope: 1000, clave: CLAVE_DE_ADMIN_E2E });

      const ventaId = await crearBorrador({
        clienteId,
        formaPago: 'contado',
        lineas: [
          { descripcion: 'Mercadería', cantidad: 1, precioUnitarioBruto: 30000, tasaIva: '19' },
        ],
      });
      const emitida = await http.post(`/ventas/${ventaId}/emitir`).send({});

      expect(emitida.status).toBe(201);
    });

    it('subirle el tope lo destraba: es la decisión del dueño', async () => {
      const clienteId = await crearClienteConsumidorFinal({ nombre: 'Vecino del 5' });
      await http.patch(`/clientes/${clienteId}/tope-fiado`).send({ tope: 20000, clave: CLAVE_DE_ADMIN_E2E });
      expect((await fiar(clienteId, 30000)).status).toBe(409);

      await http.patch(`/clientes/${clienteId}/tope-fiado`).send({ tope: 50000, clave: CLAVE_DE_ADMIN_E2E });

      expect((await fiar(clienteId, 30000)).status).toBe(201);
    });

    it('sacarle el tope también lo destraba', async () => {
      const clienteId = await crearClienteConsumidorFinal({ nombre: 'Vecino del 5' });
      await http.patch(`/clientes/${clienteId}/tope-fiado`).send({ tope: 20000, clave: CLAVE_DE_ADMIN_E2E });
      expect((await fiar(clienteId, 30000)).status).toBe(409);

      await http.patch(`/clientes/${clienteId}/tope-fiado`).send({ tope: null, clave: CLAVE_DE_ADMIN_E2E });

      expect((await fiar(clienteId, 30000)).status).toBe(201);
    });

    it('tope 0 es "a este no se le fía nada", distinto de no tener tope', async () => {
      const clienteId = await crearClienteConsumidorFinal({ nombre: 'El que nunca paga' });
      await http.patch(`/clientes/${clienteId}/tope-fiado`).send({ tope: 0, clave: CLAVE_DE_ADMIN_E2E });

      const emitida = await fiar(clienteId, 1000);

      expect(emitida.status).toBe(409);
    });

    it('la venta rechazada NO gasta un correlativo', async () => {
      // Un número saltado en la secuencia después hay que explicárselo al SII.
      const clienteId = await crearClienteConsumidorFinal({ nombre: 'Vecino del 5' });
      await http.patch(`/clientes/${clienteId}/tope-fiado`).send({ tope: 1000, clave: CLAVE_DE_ADMIN_E2E });
      await fiar(clienteId, 30000);

      const otroId = await crearBorrador({
        lineas: [
          { descripcion: 'Mercadería', cantidad: 1, precioUnitarioBruto: 1000, tasaIva: '19' },
        ],
      });
      const emitida = await http.post(`/ventas/${otroId}/emitir`).send({});

      expect(emitida.status).toBe(201);
      expect(emitida.body.correlativo).toBe(1);
    });
  });

  /**
   * CUÁL MARCA SE MUEVE Y CUÁL ESTÁ PARADA.
   *
   * La botillería vive de tener las veinte marcas, y el aviso de stock mínimo
   * no le sirve para eso: avisa cuando ya NO queda. Lo que hace falta es lo
   * contrario, ver la marca que lleva un mes ocupando góndola y plata sin
   * venderse, porque esa es la que hay que rematar o dejar de pedir.
   */
  describe('rotación por marca', () => {
    const PERIODO_ROTACION = 'desde=2026-01-01T00:00:00&hasta=2026-12-31T23:59:59';

    async function venderDe(productoId: string, cantidad: number, precio: number) {
      const ventaId = await crearBorrador({
        lineas: [
          { productoId, descripcion: 'Bebida', cantidad, precioUnitarioBruto: precio, tasaIva: '19' },
        ],
      });
      const emitida = await http.post(`/ventas/${ventaId}/emitir`).send({});
      expect(emitida.status).toBe(201);
    }

    it('separa lo que se vendió de lo que quedó parado', async () => {
      const cristal = await crearProducto({ nombre: 'Cerveza Cristal', marca: 'Cristal', costo: 800 });
      await http.post(`/inventario/stock/${cristal}/entrada`).send({ cantidad: 20, motivo: 'compra' });
      await venderDe(cristal, 5, 2000);

      const respuesta = await http.get(`/reportes/ventas?${PERIODO_ROTACION}`);

      const fila = respuesta.body.porMarca.find((m: { marca: string }) => m.marca === 'Cristal');
      expect(fila.unidadesVendidas).toBe(5);
      expect(fila.vendido).toBe(10000);
      // Quedan 15 en góndola, a $800 de costo cada una.
      expect(fila.unidadesEnGondola).toBe(15);
      expect(fila.plataParada).toBe(12000);
    });

    it('la marca que NO se vendió aparece igual, con la plata que tiene parada', async () => {
      // Es la fila que este reporte existe para mostrar: sin ella, la marca
      // muerta es invisible hasta que alguien mira la góndola.
      const escudo = await crearProducto({ nombre: 'Cerveza Escudo', marca: 'Escudo', costo: 700 });
      await http.post(`/inventario/stock/${escudo}/entrada`).send({ cantidad: 10, motivo: 'compra' });

      const respuesta = await http.get(`/reportes/ventas?${PERIODO_ROTACION}`);

      const fila = respuesta.body.porMarca.find((m: { marca: string }) => m.marca === 'Escudo');
      expect(fila.unidadesVendidas).toBe(0);
      expect(fila.plataParada).toBe(7000);
      // Sin ventas en el período no hay "días sin vender" que calcular.
      expect(fila.diasSinVender).toBeNull();
    });

    it('los productos SIN marca cargada no ensucian la tabla', async () => {
      // Todos juntos en una fila "sin marca" sería la más grande y no diría nada.
      // A su precio de lista: uno más bajo es un descuento y pide la clave sobre el tope.
      const suelto = await crearProducto({ nombre: 'Producto suelto', precio: 1000 });
      await http.post(`/inventario/stock/${suelto}/entrada`).send({ cantidad: 10, motivo: 'compra' });
      await venderDe(suelto, 2, 1000);

      const respuesta = await http.get(`/reportes/ventas?${PERIODO_ROTACION}`);

      expect(respuesta.body.porMarca.every((m: { marca: string | null }) => m.marca !== null)).toBe(
        true,
      );
    });

    it('junta los productos de la misma marca en una sola fila', async () => {
      // Es el punto: la decisión no es sobre un envase, es sobre la marca.
      const litro = await crearProducto({ nombre: 'Cristal 1L', marca: 'Cristal', precio: 2000 });
      const lata = await crearProducto({ nombre: 'Cristal lata', marca: 'Cristal', precio: 1000 });
      await venderDe(litro, 2, 2000);
      await venderDe(lata, 3, 1000);

      const respuesta = await http.get(`/reportes/ventas?${PERIODO_ROTACION}`);

      const filas = respuesta.body.porMarca.filter((m: { marca: string }) => m.marca === 'Cristal');
      expect(filas).toHaveLength(1);
      expect(filas[0].unidadesVendidas).toBe(5);
      expect(filas[0].vendido).toBe(7000);
    });
  });

  /**
   * CUÁNTO LE TOCA A CADA UNO, SOBRE LO COBRADO.
   *
   * Es toda la diferencia del rubro: en una distribuidora la mitad de lo que
   * sale del camión queda fiado, y pagar comisión por una venta que todavía no
   * se cobró es pagar dos veces cuando el cliente no paga.
   */
  describe('comisión del vendedor', () => {
    const PERIODO_COMISION = `desde=${new Date(Date.now() - 86400000).toISOString()}&hasta=${new Date(Date.now() + 86400000).toISOString()}`;

    /** Le pone comisión al usuario con el que esta suite firma sus tokens. */
    async function comisionDe(porcentaje: number | null) {
      await app
        .get(DataSource)
        .query(`UPDATE identidad_usuarios SET comision_porcentaje = $1 WHERE tenant_id = $2`, [
          porcentaje,
          TENANT_ID_PRUEBA,
        ]);
    }

    /** Emite una venta y le cobra `cobrado` (0 = la deja fiada). */
    async function venderYCobrar(monto: number, cobrado: number) {
      const clienteId = await crearClienteConsumidorFinal();
      const ventaId = await crearBorrador({
        clienteId,
        lineas: [
          { descripcion: 'Mercadería', cantidad: 1, precioUnitarioBruto: monto, tasaIva: '19' },
        ],
      });
      const emitida = await http.post(`/ventas/${ventaId}/emitir`).send({});
      expect(emitida.status).toBe(201);
      if (cobrado > 0) {
        const cuenta = await http
          .post('/cuentas')
          .send({ nombre: 'Caja', tipo: 'caja', saldoInicial: 0 });
        const cobro = await http.post('/cobros').send({
          clienteId,
          fecha: new Date().toISOString(),
          medioPago: 'efectivo',
          cuentaDestinoId: cuenta.body.id,
          imputaciones: [{ ventaId, monto: cobrado, saldoPendiente: monto }],
        });
        expect(cobro.status).toBe(201);
      }
    }

    it('la comisión sale de lo COBRADO, no de lo vendido', async () => {
      await comisionDe(3);
      await venderYCobrar(100000, 100000);

      const respuesta = await http.get(`/reportes/comisiones?${PERIODO_COMISION}`);

      expect(respuesta.status).toBe(200);
      expect(respuesta.body[0].cobrado).toBe(100000);
      expect(respuesta.body[0].comision).toBe(3000);
    });

    it('lo que quedó FIADO no genera comisión todavía', async () => {
      // Es el punto: pagar por una venta no cobrada es pagar dos veces cuando el
      // cliente después no paga.
      await comisionDe(3);
      await venderYCobrar(100000, 0);

      const respuesta = await http.get(`/reportes/comisiones?${PERIODO_COMISION}`);

      expect(respuesta.body).toEqual([]);
    });

    it('el cobro PARCIAL genera comisión solo por lo que entró', async () => {
      await comisionDe(3);
      await venderYCobrar(100000, 40000);

      const respuesta = await http.get(`/reportes/comisiones?${PERIODO_COMISION}`);

      expect(respuesta.body[0].cobrado).toBe(40000);
      expect(respuesta.body[0].comision).toBe(1200);
    });

    it('sin porcentaje cargado la comisión es cero, no un error', async () => {
      // El que no tiene comisión pactada no gana comisión, y su fila igual sirve
      // para ver cuánto cobró.
      await comisionDe(null);
      await venderYCobrar(100000, 100000);

      const respuesta = await http.get(`/reportes/comisiones?${PERIODO_COMISION}`);

      expect(respuesta.body[0].cobrado).toBe(100000);
      expect(respuesta.body[0].porcentaje).toBeNull();
      expect(respuesta.body[0].comision).toBe(0);
    });
  });

  // ---------------------------------------------------------------------
  // Encargos con seña (la torta del sábado).
  // ---------------------------------------------------------------------
  describe('encargos con seña', () => {
    /** Una caja vacía, para poder ver exactamente cuánta plata entró. */
    async function cajaVacia(): Promise<string> {
      const respuesta = await http
        .post('/cuentas')
        .send({ nombre: 'Caja del mostrador', tipo: 'caja', saldoInicial: 0 });
      expect(respuesta.status).toBe(201);
      return respuesta.body.id;
    }

    async function saldoDeCaja(cuentaId: string): Promise<number> {
      const cuentas = await http.get('/cuentas');
      return cuentas.body.find((c: { id: string }) => c.id === cuentaId).saldo;
    }

    // LA SEÑA SIEMPRE ENTRA A UNA CAJA (auditoría del front 12-11, S1): sin
    // medio entra como efectivo, así que el efectivo del local necesita a dónde
    // ir, igual que en cualquier cobro del mostrador. Las pruebas que eligen
    // otra cuenta la pisan con la suya.
    beforeEach(async () => {
      const caja = await cajaVacia();
      const config = await http.put('/cuentas/destino-por-medio').send({ destinos: [{ medio: 'efectivo', cuentaId: caja }] });
      expect(config.status).toBe(200);
    });

    async function tomarEncargo(
      overrides: Partial<Record<string, unknown>> = {},
    ): Promise<{ id: string; saldo: number }> {
      const respuesta = await http.post('/encargos').send({
        clienteId: await crearClienteConsumidorFinal(),
        fechaRetiro: '2026-08-15',
        items: [
          { descripcion: 'Torta de mil hojas 20 porciones', cantidad: 1, precioUnitario: 35000 },
        ],
        ...overrides,
      });
      expect(respuesta.status).toBe(201);
      return respuesta.body;
    }

    it('toma el encargo y deja anotado el saldo que falta', async () => {
      const { id, saldo } = await tomarEncargo({ senia: 10000 });

      expect(id).toEqual(expect.any(String));
      expect(saldo).toBe(25000);
    });

    // "ERAN DOS TORTAS, NO UNA" (29-11-2026): se corrige sin anular, y el
    // abono ya cobrado no se toca.
    it('se corrige la cantidad, el día y la nota, y contesta el saldo nuevo', async () => {
      const { id } = await tomarEncargo({ senia: 10000 });

      const corregido = await http.patch(`/encargos/${id}`).send({
        fechaRetiro: '2026-08-16',
        notas: 'Que diga Feliz cumpleaños Sofía',
        items: [{ descripcion: 'Torta de mil hojas 20 porciones', cantidad: 2, precioUnitario: 35000 }],
      });

      expect(corregido.status).toBe(200);
      expect(corregido.body).toEqual({ total: 70000, saldo: 60000 });
      const lista = (await http.get('/encargos')).body as Array<{
        id: string;
        fechaRetiro: string;
        notas: string;
        senia: number;
        items: Array<{ cantidad: number }>;
      }>;
      expect(lista.find((e) => e.id === id)).toMatchObject({
        fechaRetiro: '2026-08-16',
        notas: 'Que diga Feliz cumpleaños Sofía',
        senia: 10000,
        items: [{ cantidad: 2 }],
      });
    });

    it('sin medio, la seña entra como efectivo a la caja del local: no queda anotada sin plata (S1)', async () => {
      const caja = await cajaVacia();
      await http.put('/cuentas/destino-por-medio').send({ destinos: [{ medio: 'efectivo', cuentaId: caja }] });

      await tomarEncargo({ senia: 10000 });

      expect(await saldoDeCaja(caja)).toBe(10000);
    });

    it('la seña entra a la caja el día que la deja, no el día del retiro', async () => {
      // Es plata que de verdad está en el cajón: sin esto el arqueo del día no
      // cuadra nunca.
      const cuentaId = await cajaVacia();

      await tomarEncargo({ senia: 10000, cuentaId, medioPago: 'efectivo' });

      expect(await saldoDeCaja(cuentaId)).toBe(10000);
    });

    it('el reintento con la misma clave del intento no mete la seña dos veces', async () => {
      // Se cortó la señal al tomar el encargo: la pantalla reintenta con la misma clave.
      const cuentaId = await cajaVacia();
      const clienteId = await crearClienteConsumidorFinal();

      const primero = await tomarEncargo({ clienteId, senia: 10000, cuentaId, medioPago: 'efectivo', claveIdempotencia: 'intento-torta' });
      const reintento = await tomarEncargo({ clienteId, senia: 10000, cuentaId, medioPago: 'efectivo', claveIdempotencia: 'intento-torta' });

      expect(reintento.id).toBe(primero.id);
      expect(await saldoDeCaja(cuentaId)).toBe(10000);
      expect((await http.get('/encargos')).body).toHaveLength(1);
    });

    it('el listado muestra lo que hay que tener listo, del día más cercano al más lejano', async () => {
      await tomarEncargo({ fechaRetiro: '2026-08-20' });
      await tomarEncargo({ fechaRetiro: '2026-08-08' });

      const respuesta = await http.get('/encargos');

      expect(respuesta.status).toBe(200);
      expect(respuesta.body.map((e: { fechaRetiro: string }) => e.fechaRetiro)).toEqual([
        '2026-08-08',
        '2026-08-20',
      ]);
    });

    it('marcarlo listo no lo saca del listado: sigue esperando a que lo pasen a buscar', async () => {
      const { id } = await tomarEncargo();

      const marcado = await http.patch(`/encargos/${id}/listo`);

      expect(marcado.status).toBe(200);
      const respuesta = await http.get('/encargos');
      expect(respuesta.body).toHaveLength(1);
      expect(respuesta.body[0].estado).toBe('listo');
    });

    it('al retirar emite la venta por el TOTAL, no por el saldo', async () => {
      // El documento tiene que decir lo que vale la mercadería: si dijera solo
      // el saldo, la panadería declararía de menos.
      const { id } = await tomarEncargo({ senia: 10000 });

      const retiro = await http.patch(`/encargos/${id}/retirar`).send({ tipoDocumento: 'boleta' });

      expect(retiro.status).toBe(200);
      const venta = await consultarVenta(retiro.body.ventaId);
      expect(venta.estado).toBe('emitida');
      expect(venta.totales.total).toBe(35000);
    });

    it('con promoción, antes de cobrar dice el saldo de la boleta, y cobra ese (revisión del 28-11)', async () => {
      // Antes la pantalla decía "Cobrar $20.000" (el saldo de lista) y la
      // boleta salía en $27.000 con la promo: el cliente pagaba de más.
      const productoId = await crearProducto({ nombre: 'Torta del mes', precio: 30000 });
      const promo = await http.post('/promociones').send({ productoId, nombre: 'Torta 10%', tipo: 'porcentaje', porcentaje: 10 });
      expect(promo.status).toBe(201);
      const cuentaId = await cajaVacia();
      await http.put('/cuentas/destino-por-medio').send({ destinos: [{ medio: 'efectivo', cuentaId }] });
      const { id } = await tomarEncargo({
        senia: 10000,
        medioPago: 'efectivo',
        items: [{ productoId, descripcion: 'Torta del mes', cantidad: 1, precioUnitario: 30000 }],
      });

      const saldo = await http.get(`/encargos/${id}/saldo-del-retiro?tipoDocumento=boleta`);
      expect(saldo.status).toBe(200);
      expect(saldo.body).toEqual({ total: 27000, abono: 10000, saldo: 17000, sobrante: 0 });

      const retiro = await http.patch(`/encargos/${id}/retirar`).send({ tipoDocumento: 'boleta', medioPago: 'efectivo' });
      expect(retiro.status).toBe(200);
      expect((retiro.body as { cobrado: number }).cobrado).toBe(17000);
      expect(await saldoDeCaja(cuentaId)).toBe(27000);
      await http.patch(`/promociones/${(promo.body as { id: string }).id}/estado`).send({ activa: false });
    });

    it('en la caja entra la seña primero y solo el saldo el día del retiro', async () => {
      // El neto tiene que ser el total UNA vez: la seña ya había entrado, así
      // que el día del retiro solo puede entrar lo que falta.
      const cuentaId = await cajaVacia();
      const { id } = await tomarEncargo({ senia: 10000, cuentaId, medioPago: 'efectivo' });
      expect(await saldoDeCaja(cuentaId)).toBe(10000);

      await http.patch(`/encargos/${id}/retirar`).send({ cuentaId, medioPago: 'efectivo' });

      expect(await saldoDeCaja(cuentaId)).toBe(35000);
    });

    it('como lo manda la pantalla, solo con el medio: la seña entra y al retirar entra solo el saldo', async () => {
      // Desde C1 la pantalla no manda la cuenta. Antes la seña reventaba con
      // "Id de entidad inválido" (el encargo quedaba guardado sin su seña) y al
      // retirar entraba el total sin descontar la seña.
      const cuentaId = await cajaVacia();
      const config = await http.put('/cuentas/destino-por-medio').send({
        destinos: [{ medio: 'efectivo', cuentaId }],
      });
      expect(config.status).toBe(200);

      const { id } = await tomarEncargo({ senia: 10000, medioPago: 'efectivo' });
      expect(await saldoDeCaja(cuentaId)).toBe(10000);

      const retiro = await http.patch(`/encargos/${id}/retirar`).send({ tipoDocumento: 'boleta', medioPago: 'efectivo' });

      expect(retiro.status).toBe(200);
      expect(await saldoDeCaja(cuentaId)).toBe(35000);
    });

    it('el abono en efectivo y el saldo con débito: cada parte se cobra con su medio, y el cajón no cambia', async () => {
      const caja = await cajaVacia();
      const banco = ((await http.post('/cuentas').send({ nombre: 'Transbank', tipo: 'banco', saldoInicial: 0 })).body as { id: string }).id;
      const config = await http.put('/cuentas/destino-por-medio').send({
        destinos: [
          { medio: 'efectivo', cuentaId: caja },
          { medio: 'debito', cuentaId: banco },
        ],
      });
      expect(config.status).toBe(200);

      const { id } = await tomarEncargo({ senia: 10000, medioPago: 'efectivo' });
      const abono = await http.patch(`/encargos/${id}/abonar`).send({ monto: 5000, medioPago: 'efectivo', claveIdempotencia: 'abono-1' });
      expect(abono.status).toBe(200);
      const retiro = await http.patch(`/encargos/${id}/retirar`).send({ tipoDocumento: 'boleta', medioPago: 'debito' });
      expect(retiro.status).toBe(200);

      // El cajón quedó con el abono; el banco, con el saldo.
      expect(await saldoDeCaja(caja)).toBe(15000);
      expect(await saldoDeCaja(banco)).toBe(20000);
      // Y los informes por medio dicen con qué se pagó cada parte.
      const enEfectivo = await http.get('/ventas/resumen?medioPago=efectivo');
      const enDebito = await http.get('/ventas/resumen?medioPago=debito');
      expect((enEfectivo.body as { monto: number }).monto).toBe(15000);
      expect((enDebito.body as { monto: number }).monto).toBe(20000);
    });

    it('retirado deja de aparecer en lo que hay que tener listo', async () => {
      const { id } = await tomarEncargo();

      await http.patch(`/encargos/${id}/retirar`).send({});

      const respuesta = await http.get('/encargos');
      expect(respuesta.body).toEqual([]);
    });

    it('reintentar el retiro no saca dos boletas por la misma torta, y contesta lo mismo', async () => {
      // Desde el 19-10 el reintento de uno ya entregado no choca: es la misma
      // entrega preguntando de nuevo (la respuesta de la primera se perdió).
      const { id } = await tomarEncargo();
      const primero = await http.patch(`/encargos/${id}/retirar`).send({});

      const segundo = await http.patch(`/encargos/${id}/retirar`).send({});

      expect(segundo.status).toBe(200);
      expect((segundo.body as { ventaId: string }).ventaId).toBe((primero.body as { ventaId: string }).ventaId);
      const listado = await http.get('/ventas');
      expect(listado.body.items ?? listado.body).toHaveLength(1);
      expect(primero.body.ventaId).toEqual(expect.any(String));
    });

    it('reintentar el retiro con la caja no cobra el saldo dos veces', async () => {
      const cuentaId = await cajaVacia();
      const { id } = await tomarEncargo({ senia: 10000, cuentaId, medioPago: 'efectivo' });

      await http.patch(`/encargos/${id}/retirar`).send({ cuentaId, medioPago: 'efectivo' });
      const otraVez = await http.patch(`/encargos/${id}/retirar`).send({ cuentaId, medioPago: 'efectivo' });

      expect(otraVez.status).toBe(200);
      expect(await saldoDeCaja(cuentaId)).toBe(35000);
    });

    it('otro abono baja lo que falta y entra a la caja, una sola vez aunque se reintente', async () => {
      const cuentaId = await cajaVacia();
      const { id } = await tomarEncargo({ senia: 10000, cuentaId, medioPago: 'efectivo' });

      const abono = { monto: 5000, cuentaId, medioPago: 'efectivo', claveIdempotencia: 'abono-jueves' };
      const primero = await http.patch(`/encargos/${id}/abonar`).send(abono);
      const reintento = await http.patch(`/encargos/${id}/abonar`).send(abono);

      expect(primero.status).toBe(200);
      expect(reintento.body).toEqual({ senia: 15000, saldo: 20000 });
      expect(await saldoDeCaja(cuentaId)).toBe(15000);
      const [encargo] = (await http.get('/encargos')).body as Array<{ saldo: number }>;
      expect(encargo.saldo).toBe(20000);

      // Al retirar entra solo lo que falta: el neto del cajón es el total una vez.
      await http.patch(`/encargos/${id}/retirar`).send({ cuentaId, medioPago: 'efectivo' });
      expect(await saldoDeCaja(cuentaId)).toBe(35000);
    });

    it('abonos que llegan a la vez se suman todos: ninguno pisa al otro', async () => {
      const cuentaId = await cajaVacia();
      const { id } = await tomarEncargo({ senia: 10000, cuentaId, medioPago: 'efectivo' });

      const respuestas = await Promise.all(
        [1, 2, 3, 4, 5].map((n) =>
          http.patch(`/encargos/${id}/abonar`).send({ monto: 1000, cuentaId, medioPago: 'efectivo', claveIdempotencia: `a-la-vez-${n}` }),
        ),
      );

      expect(respuestas.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
      const [encargo] = (await http.get('/encargos')).body as Array<{ senia: number; saldo: number }>;
      expect(encargo.senia).toBe(15000);
      expect(encargo.saldo).toBe(20000);
      expect(await saldoDeCaja(cuentaId)).toBe(15000);
    });

    it('no deja abonar más de lo que falta', async () => {
      const { id } = await tomarEncargo({ senia: 10000 });

      const respuesta = await http
        .patch(`/encargos/${id}/abonar`)
        .send({ monto: 30000, claveIdempotencia: 'de-mas' });

      expect(respuesta.status).toBe(409);
      expect((respuesta.body as { code: string }).code).toBe('ENCARGO_INVALIDO');
    });

    it('anular contesta el abono que quedó en la caja', async () => {
      const { id } = await tomarEncargo({ senia: 10000 });

      const anulado = await http.patch(`/encargos/${id}/anular`);

      // Una pantalla de antes, que no pregunta: el abono queda en la caja como siempre.
      expect(anulado.body).toEqual({ senia: 10000, abonoDevuelto: null, devuelto: 0 });
    });

    /**
     * "¿LE DEVOLVISTE EL ABONO?" (24-10-2026): si sí, sale de la caja solo; si
     * no, el negocio se queda con él y en la caja no se mueve nada.
     */
    it('anular diciendo que le devolviste el abono lo saca de la caja solo', async () => {
      const cuentaId = await cajaVacia();
      const { id } = await tomarEncargo({ senia: 10000, cuentaId, medioPago: 'efectivo' });
      expect(await saldoDeCaja(cuentaId)).toBe(10000);

      const anulado = await http.patch(`/encargos/${id}/anular`).send({ devolverAbono: true, cuentaId });
      expect(anulado.body).toEqual({ senia: 10000, abonoDevuelto: true, devuelto: 10000 });
      expect(await saldoDeCaja(cuentaId)).toBe(0);

      // El reintento (señal cortada) no lo saca dos veces.
      await http.patch(`/encargos/${id}/anular`).send({ devolverAbono: true, cuentaId });
      expect(await saldoDeCaja(cuentaId)).toBe(0);
    });

    it('anular quedándose con el abono no saca nada de la caja', async () => {
      const cuentaId = await cajaVacia();
      const { id } = await tomarEncargo({ senia: 10000, cuentaId, medioPago: 'efectivo' });

      const anulado = await http.patch(`/encargos/${id}/anular`).send({ devolverAbono: false });
      expect(anulado.body).toEqual({ senia: 10000, abonoDevuelto: false, devuelto: 0 });
      expect(await saldoDeCaja(cuentaId)).toBe(10000);
    });

    /**
     * EL AVISO DE LOS ENCARGOS DE MAÑANA (24-10-2026): el día antes, en la
     * campana del dueño, con quién y qué lleva. Uno por local y por día.
     */
    it('el día antes avisa en la campana los encargos que se retiran mañana, una sola vez', async () => {
      const clienteId = await crearClienteConsumidorFinal({ nombre: 'Marta Soto' });
      await tomarEncargo({ clienteId, fechaRetiro: '2026-08-15' });
      await tomarEncargo({ fechaRetiro: '2026-08-16' });
      const anulado = await tomarEncargo({ fechaRetiro: '2026-08-15' });
      await http.patch(`/encargos/${anulado.id}/anular`);

      const delDia = await app.get(EncargosDeMananaPort).delDia('2026-08-15');
      expect(delDia).toHaveLength(1);
      expect(delDia[0].encargos).toEqual([{ cliente: 'Marta Soto', que: '1 Torta de mil hojas 20 porciones' }]);

      const avisar = new AvisarEncargosDeMananaUseCase(
        app.get(EncargosDeMananaPort),
        app.get(EventPublisher),
        (tenantId, fn) => TenantContext.run(tenantId, fn),
        // El viernes 14 de agosto a las 09:00 de Chile.
        () => new Date('2026-08-14T13:00:00.000Z'),
      );
      expect(await avisar.execute()).toBe(1);

      // El cron insiste cada hora: el segundo intento no repite el aviso.
      expect(await avisar.execute()).toBe(1);
      const avisos = (await http.get('/notificaciones')).body as Array<{ tipo: string; titulo: string; mensaje: string }>;
      const deEncargos = avisos.filter((a) => a.tipo === 'encargos_de_manana');
      expect(deEncargos).toHaveLength(1);
      expect(deEncargos[0].titulo).toContain('Mañana se retira 1 encargo');
      expect(deEncargos[0].mensaje).toContain('Marta Soto: 1 Torta de mil hojas 20 porciones');
    });

    it('anularlo lo saca del listado sin emitir nada', async () => {
      const { id } = await tomarEncargo({ senia: 10000 });

      const anulado = await http.patch(`/encargos/${id}/anular`);

      expect(anulado.status).toBe(200);
      expect((await http.get('/encargos')).body).toEqual([]);
      const ventas = await http.get('/ventas');
      expect(ventas.body.items ?? ventas.body).toEqual([]);
    });

    it('no acepta una seña mayor que el encargo', async () => {
      const respuesta = await http.post('/encargos').send({
        clienteId: await crearClienteConsumidorFinal(),
        fechaRetiro: '2026-08-15',
        items: [{ descripcion: 'Torta', cantidad: 1, precioUnitario: 35000 }],
        senia: 40000,
      });

      expect(respuesta.status).toBe(409);
      expect(respuesta.body.code).toBe('ENCARGO_INVALIDO');
    });
  });


  /**
   * La palta por unidad o por kilo.
   *
   * La verdulería vende la MISMA palta de las dos formas y el cliente pide como
   * quiere. Hasta acá cada producto tenía una sola unidad, así que la salida era
   * cargar la palta dos veces: dos fichas, dos stocks, y ninguno decía cuántas
   * paltas hay.
   *
   * Igual que el pack: la línea se guarda en la unidad BASE.
   */
  describe('vender en la segunda unidad', () => {
    async function paltaPorKiloYDeAUna(): Promise<string> {
      const productoId = await crearProducto({ nombre: 'Palta hass', precio: 2500 });
      const respuesta = await http
        .patch(`/productos/${productoId}/unidad-alternativa`)
        .send({ unidad: 'unidad', precio: 600, equivalencia: 0.25 });
      expect(respuesta.status).toBe(200);
      return productoId;
    }

    it('tres paltas se cobran $1.800, ni un peso más ni uno menos', async () => {
      const productoId = await paltaPorKiloYDeAUna();
      const ventaId = await crearBorrador();

      const respuesta = await http
        .post(`/ventas/${ventaId}/lineas/unidad-alternativa`)
        .send({ productoId, cantidad: 3 });

      expect(respuesta.status).toBe(201);
      const venta = await consultarVenta(ventaId);
      expect(venta.totales.total).toBe(1800);
    });

    it('la línea queda en KILOS, así el stock descuenta lo que salió de la góndola', async () => {
      const productoId = await paltaPorKiloYDeAUna();
      const ventaId = await crearBorrador();

      await http
        .post(`/ventas/${ventaId}/lineas/unidad-alternativa`)
        .send({ productoId, cantidad: 3 });

      const venta = await consultarVenta(ventaId);
      expect(venta.lineas[0].cantidad).toBe(0.75);
      expect(venta.lineas[0].descripcion).toBe('Palta hass (3 unidad)');
    });

    it('el mismo producto se sigue vendiendo por kilo, con su precio de siempre', async () => {
      // Es el punto de tener UNA ficha: las dos formas conviven sin partir el
      // stock en dos.
      const productoId = await paltaPorKiloYDeAUna();
      const ventaId = await crearBorrador();

      await agregarLinea(ventaId, {
        productoId,
        descripcion: 'Palta hass',
        cantidad: 2,
        // El precio de góndola ya trae el IVA, igual que el de la segunda
        // unidad: los dos caminos cobran lo que dice el cartel.
        precioUnitario: undefined,
        precioUnitarioBruto: 2500,
      });

      const venta = await consultarVenta(ventaId);
      expect(venta.totales.total).toBe(5000);
    });

    it('un producto que se vende de una sola forma lo dice', async () => {
      const productoId = await crearProducto({ nombre: 'Lechuga' });
      const ventaId = await crearBorrador();

      const respuesta = await http
        .post(`/ventas/${ventaId}/lineas/unidad-alternativa`)
        .send({ productoId, cantidad: 2 });

      expect(respuesta.status).toBe(409);
      expect(respuesta.body.code).toBe('PRODUCTO_SIN_UNIDAD_ALTERNATIVA');
    });

    it('sacarle la segunda unidad la apaga', async () => {
      const productoId = await paltaPorKiloYDeAUna();

      const quitada = await http
        .patch(`/productos/${productoId}/unidad-alternativa`)
        .send({ unidad: null, precio: null, equivalencia: null });

      expect(quitada.status).toBe(200);
      const ventaId = await crearBorrador();
      const respuesta = await http
        .post(`/ventas/${ventaId}/lineas/unidad-alternativa`)
        .send({ productoId, cantidad: 2 });
      expect(respuesta.status).toBe(409);
    });
  });


  /**
   * La bodega mayorista: la lista por cantidad y el mínimo de compra.
   *
   * Así cotiza una bodega: 1 a 9 un precio, 10 a 49 otro, 50 o más otro. Y no
   * vende menos de una caja, porque vender una unidad suelta al precio
   * mayorista es regalar el margen.
   */
  describe('lista por cantidad y mínimo de compra', () => {
    async function productoConLista(): Promise<string> {
      const productoId = await crearProducto({ nombre: 'Aceite 900 ml', precio: 1200 });
      const respuesta = await http.patch(`/productos/${productoId}/escalones`).send({
        escalones: [
          { desde: 10, precio: 1050 },
          { desde: 50, precio: 980 },
        ],
      });
      expect(respuesta.status).toBe(200);
      return productoId;
    }

    it('debajo del primer escalón se cotiza el precio de lista', async () => {
      const productoId = await productoConLista();

      const respuesta = await http.get(`/precios-cliente/resolver?productoId=${productoId}&cantidad=9`);

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toMatchObject({ precio: 1200, escalonDesde: null });
    });

    it('llegando a la cantidad, el precio sale de la lista', async () => {
      const productoId = await productoConLista();

      const respuesta = await http.get(`/precios-cliente/resolver?productoId=${productoId}&cantidad=24`);

      expect(respuesta.body).toMatchObject({ precio: 1050, escalonDesde: 10 });
    });

    it('el que compra más paga el escalón más alto', async () => {
      const productoId = await productoConLista();

      const respuesta = await http.get(`/precios-cliente/resolver?productoId=${productoId}&cantidad=60`);

      expect(respuesta.body).toMatchObject({ precio: 980, escalonDesde: 50 });
    });

    it('EL PRECIO PACTADO CON EL CLIENTE GANA SOBRE LA LISTA', async () => {
      // Es un acuerdo con esa persona, hecho sabiendo cuánto compra. Dejar que
      // la lista general lo pise convertiría una negociación en un accidente.
      const productoId = await productoConLista();
      const clienteId = await crearClienteFactura();
      await http.put('/precios-cliente').send({ productoId, clienteId, precio: 900 });

      const respuesta = await http.get(
        `/precios-cliente/resolver?productoId=${productoId}&clienteId=${clienteId}&cantidad=60`,
      );

      expect(respuesta.body).toMatchObject({ precio: 900, especial: true });
    });

    it('la venta que no llega al mínimo NO se emite', async () => {
      const productoId = await crearProducto({ nombre: 'Caja de fideos', precio: 900 });
      await http.patch(`/productos/${productoId}`).send({ minimoDeVenta: 6 });
      const ventaId = await crearBorrador();
      await agregarLinea(ventaId, {
        productoId,
        descripcion: 'Caja de fideos',
        cantidad: 2,
        precioUnitario: 900,
      });

      const respuesta = await http.post(`/ventas/${ventaId}/emitir`);

      expect(respuesta.status).toBe(409);
      expect(respuesta.body.code).toBe('MINIMO_DE_VENTA_NO_ALCANZADO');
      expect(respuesta.body.message).toContain('6');
    });

    it('la venta rechazada por el mínimo NO gasta un correlativo', async () => {
      // Un salto en la secuencia después hay que explicárselo al SII.
      const productoId = await crearProducto({ nombre: 'Caja de fideos', precio: 900 });
      await http.patch(`/productos/${productoId}`).send({ minimoDeVenta: 6 });
      const rechazada = await crearBorrador();
      await agregarLinea(rechazada, { productoId, descripcion: 'Fideos', cantidad: 2, precioUnitario: 900 });
      await http.post(`/ventas/${rechazada}/emitir`);

      const buena = await crearBorrador();
      await agregarLinea(buena, { productoId, descripcion: 'Fideos', cantidad: 6, precioUnitario: 900 });
      const emitida = await http.post(`/ventas/${buena}/emitir`);

      expect(emitida.status).toBe(201);
      expect(emitida.body.correlativo).toBe(1);
    });

    it('dos renglones del mismo producto SUMAN para el mínimo', async () => {
      // Tres y tres son seis: frenar eso sería frenar una venta que sí llega,
      // por la manera de tipearla.
      const productoId = await crearProducto({ nombre: 'Caja de fideos', precio: 900 });
      await http.patch(`/productos/${productoId}`).send({ minimoDeVenta: 6 });
      const ventaId = await crearBorrador();
      await agregarLinea(ventaId, { productoId, descripcion: 'Fideos', cantidad: 3, precioUnitario: 900 });
      await agregarLinea(ventaId, { productoId, descripcion: 'Fideos', cantidad: 3, precioUnitario: 900 });

      const respuesta = await http.post(`/ventas/${ventaId}/emitir`);

      expect(respuesta.status).toBe(201);
    });

    it('sin mínimo cargado se vende de a uno, como siempre', async () => {
      const productoId = await crearProducto({ nombre: 'Lata suelta', precio: 900 });
      const ventaId = await crearBorrador();
      await agregarLinea(ventaId, { productoId, descripcion: 'Lata', cantidad: 1, precioUnitario: 900 });

      const respuesta = await http.post(`/ventas/${ventaId}/emitir`);

      expect(respuesta.status).toBe(201);
    });

    it('la ubicación en el depósito viaja en el listado de productos', async () => {
      // Es lo que necesita el que arma el pedido para encontrar la mercadería.
      const productoId = await crearProducto({ nombre: 'Aceite 900 ml' });
      await http.patch(`/productos/${productoId}`).send({ ubicacion: 'Pasillo 3, rack B' });

      const listado = await http.get('/productos');

      const item = listado.body.find((p: { id: string }) => p.id === productoId);
      expect(item.ubicacion).toBe('Pasillo 3, rack B');
    });
  });

  // ---------------------------------------------------------------------
  // Venta y receta: lo que sale del depósito es el insumo, no el plato.
  // ---------------------------------------------------------------------

  /**
   * LA REGLA QUE ESTOS TESTS HACEN VALER:
   *
   *   Un producto O lleva su propio stock, O se explota por receta.
   *   Nunca las dos, nunca ninguna.
   *
   * El flag que decide cuál de las dos es `sePrepara` ("lo arma la cocina"), y
   * hasta el 21-08-2026 no lo miraba nadie en el mostrador: al vender un plato
   * sin ficha, el handler de inventario anotaba una advertencia en el log y
   * seguía de largo, así que la receta no se consultaba nunca. Probado
   * corriendo el sistema: tres sandwiches vendidos con boleta dejaron el queso
   * en los mismos 10 kg.
   *
   * No había NI UN test que cruzara venta y receta, y por eso vivió meses: el
   * sistema no falla, no avisa, simplemente miente.
   *
   * El otro lado de la regla importa igual o más: el pan de la panadería SÍ
   * lleva su propio stock, y su harina ya bajó en la producción. Explotarle la
   * receta al venderlo descontaría la harina dos veces y rompería el único
   * flujo que hoy cierra bien.
   */
  describe('venta y receta: lo que sale del depósito es el insumo, no el plato', () => {
    async function conStock(nombre: string, cantidad: number, unidad?: string): Promise<string> {
      const id = await crearProducto({ nombre, precio: 1000, ...(unidad === undefined ? {} : { unidad }) });
      const entrada = await http
        .post(`/inventario/stock/${id}/entrada`)
        .send({ cantidad, motivo: 'compra' });
      expect(entrada.status).toBe(201);
      return id;
    }

    async function definirReceta(platoId: string, insumoId: string, cantidad: number): Promise<void> {
      const guardada = await http
        .put(`/productos/${platoId}/receta`)
        .send({ insumos: [{ insumoId, cantidad }] });
      expect(guardada.status).toBe(200);
    }

    /**
     * `null` cuando el producto no tiene ficha de stock, que es lo normal en un
     * plato. Sin ficha el endpoint responde 200 con cuerpo vacío (el caso de
     * uso devuelve `null`), no 404.
     */
    async function stockDe(productoId: string): Promise<number | null> {
      const ficha = await http.get(`/inventario/stock/${productoId}`);
      const cantidad = ficha.body?.cantidad;
      return cantidad === undefined ? null : Number(cantidad);
    }

    async function venderPorMostrador(productoId: string, cantidad: number): Promise<string> {
      const ventaId = await crearBorrador();
      await agregarLinea(ventaId, {
        productoId,
        descripcion: 'Venta de mostrador',
        cantidad,
        precioUnitario: 6900,
        tasaIva: '19',
      });
      const emitida = await http.post(`/ventas/${ventaId}/emitir`);
      expect(emitida.status).toBe(201);
      return ventaId;
    }

    // El caso que se probó a mano y que dejó $3,5 millones al mes fuera del
    // sistema en un restaurant que cobra en mesón.
    it('el plato que arma la cocina descuenta SUS INSUMOS al venderse por el mostrador', async () => {
      const queso = await conStock('Queso', 10, 'kg');
      const sandwich = await crearProducto({ nombre: 'Sandwich', precio: 6900, sePrepara: true });
      await definirReceta(sandwich, queso, 0.2);

      await venderPorMostrador(sandwich, 3);

      expect(await stockDe(queso)).toBe(9.4);
      // Y el plato sigue sin ficha propia: lo que se vendió no se stockea.
      expect(await stockDe(sandwich)).toBeNull();
    });

    // Motivo propio: lo que se vendió fue el plato, lo que salió del depósito
    // fue el queso. Sin esto el dueño no puede preguntar cuánto le consumió la
    // cocina este mes y que el número signifique algo.
    it('el descuento por receta queda en el kardex con motivo `receta`', async () => {
      const queso = await conStock('Queso', 10, 'kg');
      const sandwich = await crearProducto({ nombre: 'Sandwich', precio: 6900, sePrepara: true });
      await definirReceta(sandwich, queso, 0.2);

      await venderPorMostrador(sandwich, 3);

      const movimientos = await http.get(`/inventario/movimientos/${queso}`);
      const porReceta = movimientos.body.filter((m: { motivo: string }) => m.motivo === 'receta');
      expect(porReceta).toHaveLength(1);
      expect(Number(porReceta[0].cantidad)).toBe(0.6);
      expect(porReceta[0].tipo).toBe('salida');
    });

    // LA PANADERÍA. El pan lleva ficha propia, así que la harina ya bajó en la
    // producción: explotarle la receta al venderlo la descontaría dos veces.
    // Si un solo test de este bloque tiene que sobrevivir a un refactor, es
    // este.
    it('el producto que lleva su propio stock NO explota la receta: es la panadería', async () => {
      const harina = await conStock('Harina', 25, 'kg');
      // El pan nace con ficha en 0 (`OnProductoCreadoHandler`): lleva stock
      // propio, que es justamente lo que lo distingue de un plato.
      const pan = await crearProducto({ nombre: 'Pan marraqueta', precio: 1500, unidad: 'kg' });
      await definirReceta(pan, harina, 0.1);

      // La horneada: entran 40 kg de pan y la harina baja por la receta.
      const produccion = await http
        .post('/inventario/produccion')
        .send({ claveIdempotencia: randomUUID(), items: [{ productoId: pan, cantidad: 40 }] });
      expect(produccion.status).toBe(201);
      expect(await stockDe(harina)).toBe(21);

      await venderPorMostrador(pan, 5);

      // Baja el pan, y la harina queda donde la dejó la producción.
      expect(await stockDe(pan)).toBe(35);
      expect(await stockDe(harina)).toBe(21);
    });

    // El bus entrega el evento dos veces por diseño (camino rápido + outbox).
    // Sin referencia idempotente, el arreglo sería un bug peor que el que
    // arregla: la cocina consumiría el doble de todo.
    it('redespachar el comprobante no descuenta los insumos dos veces', async () => {
      // Con CAF: el poller vuelve a despachar el evento a TODOS los
      // suscriptores, y sin folios el handler fiscal lanza y la corrida da
      // fallidos por un motivo que no tiene nada que ver con las recetas.
      await solicitarCaf(39);
      const queso = await conStock('Queso', 10, 'kg');
      const sandwich = await crearProducto({ nombre: 'Sandwich', precio: 6900, sePrepara: true });
      await definirReceta(sandwich, queso, 0.2);
      await venderPorMostrador(sandwich, 3);
      expect(await stockDe(queso)).toBe(9.4);

      const corrida = await app.get(ProcesarOutboxPendienteUseCase).execute(50);

      expect(corrida.fallidos).toBe(0);
      expect(await stockDe(queso)).toBe(9.4);
    });

    // Un plato al que todavía no le cargaron la receta no puede hacer fallar la
    // venta: el folio ya se consumió y el documento ya salió.
    it('el plato sin receta no descuenta nada y no rompe la venta', async () => {
      const sandwich = await crearProducto({ nombre: 'Sandwich', precio: 6900, sePrepara: true });

      const ventaId = await venderPorMostrador(sandwich, 3);

      expect((await consultarVenta(ventaId)).estado).toBe('emitida');
      expect(await stockDe(sandwich)).toBeNull();
    });

    // Las unidades y las sub recetas ya funcionan por el camino del salón; lo
    // que este test fija es que el mostrador use EXACTAMENTE el mismo motor y
    // no una copia que se desincronice.
    it('el mostrador convierte unidades igual que la cocina: 300 g contra un stock en kilos', async () => {
      const carne = await conStock('Carne', 10, 'kg');
      const lomo = await crearProducto({ nombre: 'Lomo a lo pobre', precio: 9900, sePrepara: true });
      const guardada = await http
        .put(`/productos/${lomo}/receta`)
        .send({ insumos: [{ insumoId: carne, cantidad: 300, unidad: 'g' }] });
      expect(guardada.status).toBe(200);

      await venderPorMostrador(lomo, 2);

      expect(await stockDe(carne)).toBe(9.4);
    });
  });

  /**
   * EL MARGEN SE MIDE CON EL COSTO DEL DÍA DE LA VENTA.
   *
   * Antes el reporte comparaba lo vendido contra el costo que el producto tiene
   * el día que se MIRA el reporte. Una venta de marzo se medía contra un costo
   * de agosto: si el proveedor subió en el medio, marzo aparecía perdiendo
   * plata que en marzo se ganó. Servía para comparar productos entre sí, no
   * para saber cuánto dejó una venta, que es la pregunta que el dueño hace.
   */
  describe('el costo se congela en la línea el día de la venta', () => {
    async function venderCon(costo: number | null, precio: number): Promise<string> {
      const productoId = await crearProducto({ nombre: 'Arroz', precio, ...(costo === null ? {} : { costo }) });
      const ventaId = await crearBorrador();
      await agregarLinea(ventaId, {
        productoId,
        descripcion: 'Arroz',
        cantidad: 2,
        precioUnitario: precio,
        tasaIva: '19',
      });
      expect((await http.post(`/ventas/${ventaId}/emitir`)).status).toBe(201);
      return productoId;
    }

    const margenDe = async (productoId: string) => {
      const reporte = await http.get(
        '/reportes/ventas?desde=2026-01-01T00:00:00&hasta=2026-12-31T23:59:59',
      );
      expect(reporte.status).toBe(200);
      return (reporte.body.porProducto ?? []).find(
        (p: { productoId: string }) => p.productoId === productoId,
      );
    };

    it('cambiarle el costo al producto DESPUÉS no cambia el margen de lo ya vendido', async () => {
      const arroz = await venderCon(600, 1000);
      const antes = await margenDe(arroz);
      expect(antes.costo).toBe(1200);

      // El proveedor subió: el costo de hoy es otro.
      const subida = await http.patch(`/productos/${arroz}/costo`).send({ costo: 900 });
      expect(subida.status).toBe(200);

      const despues = await margenDe(arroz);
      expect(despues.costo).toBe(1200);
    });

    // El producto sin costo cargado no inventa un cero: cero sería "regalado" y
    // haría que el margen mintiera para arriba.
    it('el producto sin costo cargado sigue sin costo, no en cero', async () => {
      const arroz = await venderCon(null, 1000);

      const fila = await margenDe(arroz);

      expect(fila.costo).toBeNull();
    });

    // Y el respaldo: las líneas vendidas antes de que la columna existiera no
    // tienen costo congelado, y para esas el costo actual sigue siendo la mejor
    // aproximación que hay. Sin el respaldo, todos los meses viejos se
    // apagarían de golpe.
    it('la línea sin costo congelado cae al costo actual del producto', async () => {
      const arroz = await venderCon(600, 1000);
      await app
        .get(DataSource)
        .query(`UPDATE lineas_venta SET costo_unitario = NULL WHERE producto_id = $1`, [arroz]);

      const fila = await margenDe(arroz);

      expect(fila.costo).toBe(1200);
    });
  });

});
