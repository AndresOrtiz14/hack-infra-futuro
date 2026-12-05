/**
 * Suite de integración HTTP/repo del outbox transaccional (Track F6) y de su poller cableado a un
 * cron real (Track P3). Migra dos scripts manuales ya borrados:
 *
 * - `scripts/verificar-f6-outbox.ts`: guardar un comprobante emitido escribe su evento en la tabla
 *   `outbox_events` DENTRO de la misma transacción (`publishedAt = null`); un handler que falla dej
 *   la fila sin publicar con `attempts` incrementado; una segunda corrida del poller, con el handler
 *   ya sano, la publica.
 * - `scripts/verificar-p3-cron-outbox.ts`: el poller no se invoca manualmente en producción —
 *   `OutboxSchedulerService` lo dispara solo vía `@Cron(...)`. Este test inserta un evento pendiente
 *   a mano y espera (sin llamar `ProcesarOutboxPendienteUseCase.execute()` en ningún momento) a que
 *   el cron real de la app lo procese solo.
 *
 * Ninguno de los dos casos es alcanzable por HTTP: el primero necesita simular un handler que falla
 * (no hay forma de inyectar eso desde afuera de la app), y el segundo necesita observar el cron real
 * corriendo sin invocación manual — por eso ambas describes usan `app.get(...)` y acceso directo al
 * repositorio en vez de supertest.
 */
import { INestApplication } from '@nestjs/common';
import { DataSource, IsNull } from 'typeorm';
import {
  AppDePruebas,
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
} from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA } from './utils/variables-de-entorno';
import { SIN_TENANT, TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { TasaIva } from '@shared/domain/value-objects/tasa-iva.vo';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { OutboxEventOrmEntity } from '@shared/infrastructure/outbox/outbox-event.orm-entity';
import { ProcesarOutboxPendienteUseCase } from '@shared/infrastructure/outbox/procesar-outbox-pendiente.use-case';
import { ComprobanteVenta } from '@modules/ventas/domain/entities/comprobante-venta.entity';
import { LineaVenta } from '@modules/ventas/domain/entities/linea-venta.entity';
import { TipoDocumentoVenta } from '@modules/ventas/domain/value-objects/tipo-documento-venta.vo';
import { ReceptorFiscal } from '@modules/ventas/domain/value-objects/receptor-fiscal.vo';
import { ComprobanteVentaRepository } from '@modules/ventas/domain/repositories/comprobante-venta.repository';
import { TenantRepository } from '@modules/tenancy/domain/repositories/tenant.repository';
import { Tenant } from '@modules/tenancy/domain/entities/tenant.entity';
import { Subdominio } from '@modules/tenancy/domain/value-objects/subdominio.vo';
import { Rubro } from '@modules/tenancy/domain/value-objects/rubro.vo';
import { UsuarioRepository } from '@modules/identidad/domain/repositories/usuario.repository';
import { Usuario } from '@modules/identidad/domain/entities/usuario.entity';
import { NombreUsuario } from '@modules/identidad/domain/value-objects/nombre-usuario.vo';
import { PasswordHash } from '@modules/identidad/domain/value-objects/password-hash.vo';
import { NotificacionRepository } from '@modules/notificaciones/domain/repositories/notificacion.repository';
import { Notificacion } from '@modules/notificaciones/domain/entities/notificacion.entity';
import { TipoNotificacion } from '@modules/notificaciones/domain/value-objects/tipo-notificacion.vo';

// El test del cron (describe de más abajo) necesita que `OutboxSchedulerService` corra cada pocos
// segundos en vez de los 30s de producción. Ese patrón se fija en `test/utils/variables-de-entorno.ts`
// (`OUTBOX_POLL_CRON`) y NO acá: el decorador `@Cron(...)` lee el env var cuando se DEFINE la clase,
// o sea al importar el módulo, y en este archivo los `import` de arriba ya arrastran el `AppModule`
// entero — cualquier asignación en el cuerpo llegaría tarde. `setupFiles` corre antes que todo eso.
// `OUTBOX_POLL_ENABLED`, en cambio, SÍ se lee en cada tick (dentro de `manejarCron()`), así que ese
// sí se puede prender por describe — ver el describe del cron más abajo.

function crearComprobanteEmitido(): ComprobanteVenta {
  const comprobante = ComprobanteVenta.crear({
    tipoDocumento: TipoDocumentoVenta.BOLETA,
    clienteId: UniqueEntityId.crear(),
    fecha: new Date('2026-07-10T12:00:00.000Z'),
    lineas: [
      LineaVenta.crear({ descripcion: 'Outbox F6', cantidad: 1, precioUnitario: Money.desdePesos(1000), tasaIva: TasaIva.IVA_19 }),
    ],
  });
  comprobante.emitir(1, ReceptorFiscal.consumidorFinal());
  return comprobante;
}

/**
 * El poller deja las filas recién nacidas al camino rápido (margen de frescura,
 * ver MARGEN_CAMINO_RAPIDO_SEG_POR_DEFECTO): la fila se commitea ANTES de que
 * el caso de uso llame a publish(), así que si el poller la levantara al
 * instante las mismas reacciones correrían dos veces en paralelo.
 *
 * Estos tests prueban la REDELIVERY, no la primera entrega, así que envejecen
 * la cola pendiente para entrar en la población del poller: es lo que en la
 * vida real hace el paso del tiempo.
 */
const envejecerColaPendiente = async (dataSource: DataSource) => {
  await dataSource.query(
    "UPDATE outbox_events SET created_at = created_at - interval '5 minutes' WHERE published_at IS NULL",
  );
};

describe('Outbox transaccional (F6): guardar deja la fila pendiente y el poller reintenta tras un fallo', () => {
  let app: INestApplication;
  let entorno: AppDePruebas;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
  });

  beforeEach(async () => {
    await limpiarTablas(app);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  // No hay endpoint HTTP para "guardar un agregado y mirar directo la fila del outbox", ni para
  // simular un handler que falla la primera vez — de ahí el acceso directo al repo real
  // (`app.get(ComprobanteVentaRepository)`) y a un `DomainEventBus`/`ProcesarOutboxPendienteUseCase`
  // instanciados a mano (no los del contenedor de Nest: así el handler de prueba no interfiere con
  // los handlers reales de inventario/tesorería/fiscal que reaccionan a `comprobante.emitido`).
  it('guarda el evento en la misma transacción del comprobante y el poller lo publica reintentando tras un fallo', async () => {
    const dataSource = app.get(DataSource);
    const comprobanteRepo = app.get(ComprobanteVentaRepository);
    const outboxRepo = dataSource.getRepository(OutboxEventOrmEntity);

    const comprobante = crearComprobanteEmitido();
    // El local va explícito por la misma razón que el tenant: llamar al repo
    // sin pasar por HTTP no abre ningún scope, y una venta se guarda en un
    // local concreto.
    await TenantContext.run(entorno.tenantId, () =>
      SucursalContext.runEn(SUCURSAL_ID_PRUEBA, () => comprobanteRepo.guardar(comprobante)),
    );

    // 1. Recién guardado: la fila existe, con el evento correcto y SIN publicar.
    const filaOutbox = await outboxRepo.findOne({ where: { aggregateId: comprobante.id.toString() } });
    expect(filaOutbox).not.toBeNull();
    expect(filaOutbox!.eventName).toBe('comprobante.emitido');
    expect(filaOutbox!.publishedAt).toBeNull();

    // 2. Un handler que falla la PRIMERA vez (ej: SimpleAPI caído) — el poller debe dejar la fila
    // pendiente, con `attempts` incrementado y `lastError` capturado, no perder el evento.
    const bus = new DomainEventBus();
    let intentos = 0;
    bus.subscribe('comprobante.emitido', async () => {
      intentos++;
      if (intentos === 1) {
        throw new Error('Fallo simulado (ej: SimpleAPI caído)');
      }
    });
    const poller = new ProcesarOutboxPendienteUseCase(dataSource, bus);

    await envejecerColaPendiente(dataSource);
    const primeraCorrida = await poller.execute(10);
    expect(primeraCorrida.fallidos).toBeGreaterThanOrEqual(1);

    const filaTrasFallo = await outboxRepo.findOne({ where: { aggregateId: comprobante.id.toString() } });
    expect(filaTrasFallo!.publishedAt).toBeNull();
    expect(filaTrasFallo!.attempts).toBe(1);
    expect(filaTrasFallo!.lastError).toContain('Fallo simulado');
    // El backoff la aparta un rato: la corrida siguiente NO la vuelve a intentar.
    // Sin esto, una fila envenenada se reintenta cada 30s para siempre y —como el
    // poller lee las más viejas primero, con un límite por corrida— tapa la cola:
    // en la base de desarrollo dejó 12 filas que el poller jamás llegó a leer.
    expect(filaTrasFallo!.nextAttemptAt!.getTime()).toBeGreaterThan(Date.now());
    expect((await poller.execute(10)).procesados).toBe(0);

    // 3. Cumplida la espera, el handler ya "se arregló" (intentos > 1 no lanza) — publica y marca
    // `publishedAt`, sin haber perdido el evento en el camino.
    await outboxRepo.update(filaTrasFallo!.id, { nextAttemptAt: new Date(Date.now() - 1000) });
    const segundaCorrida = await poller.execute(10);
    expect(segundaCorrida.publicados).toBeGreaterThanOrEqual(1);

    const filaFinal = await outboxRepo.findOne({ where: { aggregateId: comprobante.id.toString() } });
    expect(filaFinal!.publishedAt).not.toBeNull();
  });
});

describe('Poller vía cron real (P3): procesa un evento pendiente del outbox solo, sin invocación manual', () => {
  let app: INestApplication;
  let entorno: AppDePruebas;
  let outboxPollEnabledOriginal: string | undefined;

  beforeAll(async () => {
    // `OUTBOX_POLL_ENABLED` sí se lee en cada tick (a diferencia de `OUTBOX_POLL_CRON`, ver
    // comentario de cabecera), así que alcanza con prenderlo acá, para esta app nada más, y
    // restaurarlo en el afterAll de este describe — la app de la describe anterior queda cerrada
    // para cuando esto corre (Jest ejecuta las describes del archivo en orden, una detrás de otra),
    // así que no hay dos crons reales compitiendo por las mismas filas del outbox.
    outboxPollEnabledOriginal = process.env.OUTBOX_POLL_ENABLED;
    process.env.OUTBOX_POLL_ENABLED = 'true';
    entorno = await crearAppDePruebas();
    app = entorno.app;
  });

  beforeEach(async () => {
    await limpiarTablas(app);
  });

  afterAll(async () => {
    await cerrarApp(app);
    if (outboxPollEnabledOriginal === undefined) {
      delete process.env.OUTBOX_POLL_ENABLED;
    } else {
      process.env.OUTBOX_POLL_ENABLED = outboxPollEnabledOriginal;
    }
  });

  // Inserta una fila de outbox pendiente A MANO (simulando una que quedó de un crash) y espera a
  // que el CRON real de la app (`OutboxSchedulerService`, cableado a `*/2 * * * * *` para este
  // archivo, ver cabecera) la procese solo — en ningún momento se llama
  // `ProcesarOutboxPendienteUseCase.execute()` manualmente.
  it('el cron real procesa un evento pendiente sin que el test invoque el use case manualmente', async () => {
    const dataSource = app.get(DataSource);
    const bus = app.get(DomainEventBus);
    const outboxRepo = dataSource.getRepository(OutboxEventOrmEntity);

    let recibido = false;
    bus.subscribe('verificacion.outbox.evento', () => {
      recibido = true;
    });

    const aggregateId = '00000000-0000-4000-8000-000000000001';
    const fila = outboxRepo.create({
      tenantId: entorno.tenantId,
      aggregateId,
      eventName: 'verificacion.outbox.evento',
      payload: { eventName: 'verificacion.outbox.evento', aggregateId, occurredOn: new Date().toISOString() },
      occurredOn: new Date(),
      publishedAt: null,
      attempts: 0,
      lastError: null,
    });
    await outboxRepo.save(fila);
    await envejecerColaPendiente(dataSource);

    const limiteEsperaMs = 10000;
    const inicio = Date.now();
    let filaActualizada = await outboxRepo.findOne({ where: { id: fila.id } });
    while ((filaActualizada?.publishedAt ?? null) === null && Date.now() - inicio < limiteEsperaMs) {
      await new Promise((resolve) => setTimeout(resolve, 300));
      filaActualizada = await outboxRepo.findOne({ where: { id: fila.id } });
    }

    expect(filaActualizada).not.toBeNull();
    expect(filaActualizada!.publishedAt).not.toBeNull();
    expect(recibido).toBe(true);
  });
});

/**
 * Los dos describes de arriba usan handlers de juguete: uno instancia su propio
 * `DomainEventBus`, el otro inserta un `eventName` que nadie escucha. Ninguno
 * toca un repositorio tenant-scoped, y por eso ninguno detectaba el bug real.
 *
 * Este usa el poller DEL CONTENEDOR, con los handlers reales de inventario,
 * tesorería y fiscal enganchados. El poller corre fuera de todo request, así
 * que es el único que tiene que abrir el scope de tenant por su cuenta: cuando
 * no lo hacía, cada repositorio consultaba `__default__` y los handlers fallaban
 * (o escribían en un tenant fantasma) mientras el evento se reintentaba para
 * siempre.
 */
describe('El poller con los handlers REALES: abre el scope del tenant y no duplica nada', () => {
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

  /**
   * Deja una boleta emitida con producto de catálogo, para que el evento
   * `comprobante.emitido` toque a los TRES suscriptores: inventario (descuenta
   * stock), tesorería (carga la cuenta corriente) y fiscal (timbra el DTE).
   * El CAF es obligatorio: sin folios el handler fiscal lanza y no se llega a
   * probar nada.
   */
  async function emitirBoletaCompleta() {
    const caf = await http.post('/fiscal/cafs').send({ tipoDte: 39, cantidad: 50 });
    expect(caf.status).toBe(201);

    const cliente = await http.post('/clientes').send({ nombre: 'Cliente de mostrador' });
    expect(cliente.status).toBe(201);

    const producto = await http.post('/productos').send({
      nombre: 'Tomate perita',
      precio: 1290,
      tasaIva: '19',
    });
    expect(producto.status).toBe(201);

    const borrador = await http.post('/ventas').send({
      tipoDocumento: 'boleta',
      clienteId: cliente.body.id,
      fecha: '2026-07-10T12:00:00.000Z',
      formaPago: 'contado',
    });
    expect(borrador.status).toBe(201);

    const linea = await http.post(`/ventas/${borrador.body.id}/lineas`).send({
      linea: {
        productoId: producto.body.id,
        descripcion: 'Tomate perita',
        cantidad: 2,
        precioUnitario: 1290,
        tasaIva: '19',
      },
    });
    expect(linea.status).toBe(201);

    const emitida = await http.post(`/ventas/${borrador.body.id}/emitir`);
    expect(emitida.status).toBe(201);

    return { ventaId: borrador.body.id, clienteId: cliente.body.id, productoId: producto.body.id };
  }

  const contar = async (tabla: string, donde = '1=1') => {
    const filas = await app.get(DataSource).query(`SELECT count(*)::int AS n FROM ${tabla} WHERE ${donde}`);
    return filas[0].n as number;
  };

  // El camino rápido ya aplicó todo dentro del request; el poller vuelve a
  // despachar el MISMO evento. Con el scope arreglado los handlers encuentran
  // sus guardas de idempotencia (que son tenant-scoped) y no hacen nada: sin el
  // scope, la corrida fallaba con `CuentaCorrienteNoEncontradaException` y —lo
  // que es peor— el descuento de stock se aplicaba bajo el tenant `__default__`.
  it('redespachar los eventos ya aplicados no duplica plata, ni stock, ni DTE', async () => {
    await emitirBoletaCompleta();

    const antes = {
      ctaCte: await contar('tesoreria_movimientos_cta_cte'),
      stock: await contar('inventario_movimientos'),
      dte: await contar('documentos_tributarios'),
      caja: await contar('tesoreria_movimientos_caja'),
    };
    expect(antes.ctaCte).toBeGreaterThan(0);
    expect(antes.stock).toBeGreaterThan(0);

    const poller = app.get(ProcesarOutboxPendienteUseCase);
    await envejecerColaPendiente(app.get(DataSource));
    const corrida = await poller.execute(50);

    expect(corrida.fallidos).toBe(0);
    expect(await contar('tesoreria_movimientos_cta_cte')).toBe(antes.ctaCte);
    expect(await contar('inventario_movimientos')).toBe(antes.stock);
    expect(await contar('documentos_tributarios')).toBe(antes.dte);
    expect(await contar('tesoreria_movimientos_caja')).toBe(antes.caja);
  });

  it('deja la cola vacía: ninguna fila queda pendiente ni con error', async () => {
    await emitirBoletaCompleta();

    await envejecerColaPendiente(app.get(DataSource));
    await app.get(ProcesarOutboxPendienteUseCase).execute(50);

    const outboxRepo = app.get(DataSource).getRepository(OutboxEventOrmEntity);
    expect(await outboxRepo.count({ where: { publishedAt: IsNull() } })).toBe(0);
    const conError = await outboxRepo.find({ where: { publishedAt: IsNull() } });
    expect(conError.map((f) => f.lastError)).toEqual([]);
  });

  // El síntoma que delató el bug: las escrituras del poller caían en un tenant
  // fantasma. En la base de desarrollo eso dejó 63 movimientos de stock y 12
  // fichas duplicadas bajo `__default__`.
  it('el poller no escribe nada bajo el tenant centinela', async () => {
    await emitirBoletaCompleta();

    await envejecerColaPendiente(app.get(DataSource));
    await app.get(ProcesarOutboxPendienteUseCase).execute(50);

    // El centinela sale de la constante, no escrito a mano: cuando cambió de
    // `__sin_tenant__` al uuid nulo, el literal de acá dejó de existir en la
    // base y estas tres comprobaciones habrían pasado sin comprobar nada.
    const bajoCentinela = `tenant_id = '${SIN_TENANT}'`;
    expect(await contar('inventario_movimientos', bajoCentinela)).toBe(0);
    expect(await contar('inventario_stocks', bajoCentinela)).toBe(0);
    expect(await contar('outbox_events', bajoCentinela)).toBe(0);
  });
});

/**
 * Los tres módulos que publicaban al bus sin pasar por el outbox.
 *
 * No es una omisión de diseño, es deriva: el outbox nació cubriendo los seis
 * agregados de core y se fue extendiendo módulo por módulo. Tenancy, identidad
 * y notificaciones quedaron atrás.
 *
 * El caso caro es `tenant.creado`: es lo que dispara el sembrado del usuario
 * admin, las cuentas de tesorería y la casa matriz. Si el proceso moría entre
 * el commit de la fila del tenant y el `publish()` del caso de uso, quedaba un
 * negocio creado sin admin y sin forma de entrar. Y nada lo reintentaba: el
 * poller solo redespacha lo que está en la tabla, y ese evento nunca llegaba.
 *
 * Se va por el repositorio y no por HTTP a propósito: lo que se prueba es que
 * la fila del outbox se escribe en la MISMA transacción del `guardar()`, o sea
 * antes de que el caso de uso llegue a publicar nada.
 */
describe('Outbox: tenancy, identidad y notificaciones también encolan', () => {
  let app: INestApplication;
  let entorno: AppDePruebas;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
  });

  beforeEach(async () => {
    await limpiarTablas(app);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  const filaDe = async (aggregateId: string) =>
    app.get(DataSource).getRepository(OutboxEventOrmEntity).findOne({ where: { aggregateId } });

  it('tenancy: guardar un tenant deja tenant.creado pendiente en el outbox', async () => {
    const tenants = app.get(TenantRepository);
    const tenant = Tenant.crear(
      {
        nombre: 'Panadería del outbox',
        subdominio: Subdominio.crear('panaderia-outbox'),
        rubro: Rubro.desdeCodigo('almacen'),
        hostnamePrincipal: 'panaderia-outbox.higestio.com',
        rut: null,
      },
      new Date(),
    );

    // Sin scope de tenant: el alta pública corre así, y es justo el caso en que
    // el evento no puede depender del contexto para saber de quién es.
    await tenants.guardar(tenant);

    const fila = await filaDe(tenant.id.toString());
    expect(fila).not.toBeNull();
    expect(fila!.eventName).toBe('tenant.creado');
    expect(fila!.publishedAt).toBeNull();
    // El tenant de la fila es el negocio recién creado, no el del contexto:
    // el poller abre el scope con esta columna para redespachar.
    expect(fila!.tenantId).toBe(tenant.id.toString());
  });

  it('identidad: guardar un usuario deja usuario.creado pendiente en el outbox', async () => {
    const usuarios = app.get(UsuarioRepository);
    const usuario = Usuario.crear({
      username: NombreUsuario.crear('cajera-outbox'),
      passwordHash: PasswordHash.crear('$2b$10$abcdefghijklmnopqrstuvwxyz012345678901234567890123456'),
    });

    await TenantContext.run(entorno.tenantId, () => usuarios.guardar(usuario));

    const fila = await filaDe(usuario.id.toString());
    expect(fila).not.toBeNull();
    expect(fila!.eventName).toBe('usuario.creado');
    expect(fila!.publishedAt).toBeNull();
  });

  it('notificaciones: guardar una notificación deja notificacion.creada pendiente en el outbox', async () => {
    const notificaciones = app.get(NotificacionRepository);
    const notificacion = Notificacion.crear({
      tenantId: UniqueEntityId.desde(entorno.tenantId),
      tipo: TipoNotificacion.desdeCodigo('sistema'),
      titulo: 'Aviso del outbox',
    });

    await TenantContext.run(entorno.tenantId, () => notificaciones.guardar(notificacion));

    const fila = await filaDe(notificacion.id.toString());
    expect(fila).not.toBeNull();
    expect(fila!.eventName).toBe('notificacion.creada');
    expect(fila!.publishedAt).toBeNull();
  });
});
