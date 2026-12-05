import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { InMemoryCuentaRepository } from '../persistence/in-memory/in-memory-cuenta.repository';
import { InMemoryDestinoPorMedioRepository } from '../persistence/in-memory/in-memory-destino-por-medio.repository';
import { InMemoryVentaDevuelta } from '../persistence/in-memory/in-memory-venta-devuelta';
import { InMemoryMovimientoCuentaRepository } from '../persistence/in-memory/in-memory-movimiento-cuenta.repository';
import { InMemoryCuentaCorrienteClienteRepository } from '../persistence/in-memory/in-memory-cuenta-corriente-cliente.repository';
import { Cuenta } from '../../domain/entities/cuenta.entity';
import { TipoCuenta } from '../../domain/value-objects/tipo-cuenta.vo';
import { AplicarMovimientoCuentaUseCase } from '../../application/cuenta/aplicar-movimiento-cuenta.use-case';
import { ResolverCuentaDeDevolucionUseCase } from '../../application/cuenta/resolver-cuenta-de-devolucion.use-case';
import { CrearCuentaCorrienteClienteUseCase } from '../../application/cuenta-corriente/crear-cuenta-corriente-cliente.use-case';
import { CargarCuentaCorrienteUseCase } from '../../application/cuenta-corriente/cargar-cuenta-corriente.use-case';
import { AbonarCuentaCorrienteUseCase } from '../../application/cuenta-corriente/abonar-cuenta-corriente.use-case';
import { ConsultarCuentaCorrienteUseCase } from '../../application/cuenta-corriente/consultar-cuenta-corriente.use-case';
import { OnClienteCreadoHandler } from './on-cliente-creado.handler';
import { OnComprobanteEmitidoHandler } from './on-comprobante-emitido.handler';
import { OnComprobanteAnuladoHandler } from './on-comprobante-anulado.handler';
import { OnNotaCreditoEmitidaHandler } from './on-nota-credito-emitida.handler';
import { OnNotaDebitoEmitidaHandler } from './on-nota-debito-emitida.handler';
import { OnCobroRegistradoHandler } from './on-cobro-registrado.handler';
import { AplicarCobroEnSecuencia } from '../persistence/in-memory/aplicar-cobro-en-secuencia';
import { OnCobroAnuladoHandler } from './on-cobro-anulado.handler';
import { OnCompraPagadaHandler } from './on-compra-pagada.handler';
import { OnGastoRegistradoHandler } from './on-gasto-registrado.handler';
import { OnGastoAnuladoHandler } from './on-gasto-anulado.handler';
import { InMemoryCierreCajaRepository } from '../persistence/in-memory/in-memory-cierre-caja.repository';
import { AnotarMovimientoDeGastoUseCase } from '../../application/cuenta/anotar-movimiento-de-gasto.use-case';
import { CierreCaja } from '../../domain/entities/cierre-caja.entity';
import { ResumenCierre } from '../../domain/value-objects/resumen-cierre.vo';
import { diaChileno } from '@shared/domain/dia-chileno';
import { CuentaNoEncontradaException } from '../../tesoreria.exceptions';

/**
 * Suite de integración de los event handlers de tesorería: usa el
 * `DomainEventBus` real (mismo objeto como bus Y como `EventPublisher`, igual
 * que en producción — `EventPublisher` es `useExisting: DomainEventBus`) con
 * repos in-memory, para verificar el E2E lógico:
 * comprobante.emitido carga la deuda, un cobro la abona y devuelve la caja,
 * las anulaciones revierten, y todo es idempotente ante redespachos del
 * outbox (mismo evento entregado dos veces).
 */
describe('Event handlers de tesorería', () => {
  let bus: DomainEventBus;
  let cuentas: InMemoryCuentaRepository;
  let movimientosCuenta: InMemoryMovimientoCuentaRepository;
  let cuentasCorrientes: InMemoryCuentaCorrienteClienteRepository;
  let consultarCtaCte: ConsultarCuentaCorrienteUseCase;
  let aplicarMovimientoCuenta: AplicarMovimientoCuentaUseCase;
  let destinos: InMemoryDestinoPorMedioRepository;
  let ventas: InMemoryVentaDevuelta;
  let cajaId: string;
  let cierres: InMemoryCierreCajaRepository;

  beforeEach(async () => {
    bus = new DomainEventBus();
    movimientosCuenta = new InMemoryMovimientoCuentaRepository();
    // El mismo kardex que escribe la cuenta: así los tests pueden leer con qué
    // medio quedó cada movimiento, que es lo que mira el arqueo del cajón.
    cuentas = new InMemoryCuentaRepository(movimientosCuenta);
    cuentasCorrientes = new InMemoryCuentaCorrienteClienteRepository();

    const caja = Cuenta.crear({ nombre: 'Caja principal', tipo: TipoCuenta.CAJA });
    await cuentas.guardar(caja);
    cajaId = caja.id.toString();

    const crearCtaCte = new CrearCuentaCorrienteClienteUseCase(cuentasCorrientes, bus);
    const cargarCtaCte = new CargarCuentaCorrienteUseCase(cuentasCorrientes, bus);
    const abonarCtaCte = new AbonarCuentaCorrienteUseCase(cuentasCorrientes, bus);
    consultarCtaCte = new ConsultarCuentaCorrienteUseCase(cuentasCorrientes);
    aplicarMovimientoCuenta = new AplicarMovimientoCuentaUseCase(cuentas, movimientosCuenta, bus);
    destinos = new InMemoryDestinoPorMedioRepository();
    ventas = new InMemoryVentaDevuelta(movimientosCuenta);
    const resolverCuenta = new ResolverCuentaDeDevolucionUseCase(cuentas, destinos, ventas);

    new OnClienteCreadoHandler(bus, crearCtaCte).onModuleInit();
    new OnComprobanteEmitidoHandler(bus, cargarCtaCte).onModuleInit();
    new OnComprobanteAnuladoHandler(
      bus,
      consultarCtaCte,
      abonarCtaCte,
      aplicarMovimientoCuenta,
      resolverCuenta,
      ventas,
    ).onModuleInit();
    new OnNotaCreditoEmitidaHandler(
      bus,
      consultarCtaCte,
      abonarCtaCte,
      aplicarMovimientoCuenta,
      resolverCuenta,
      ventas,
    ).onModuleInit();
    new OnNotaDebitoEmitidaHandler(bus, consultarCtaCte, cargarCtaCte).onModuleInit();
    // El doble en secuencia: la atomicidad real la prueba el e2e contra
    // Postgres, acá lo que importa es que la caja suba y la deuda baje (y al
    // revés en la anulación, que ahora pasa por el mismo puerto).
    const aplicarCobro = new AplicarCobroEnSecuencia(aplicarMovimientoCuenta, abonarCtaCte, cargarCtaCte);
    new OnCobroRegistradoHandler(bus, aplicarCobro).onModuleInit();
    new OnCobroAnuladoHandler(bus, aplicarCobro).onModuleInit();
    new OnCompraPagadaHandler(bus, aplicarMovimientoCuenta).onModuleInit();
    cierres = new InMemoryCierreCajaRepository();
    const anotarGasto = new AnotarMovimientoDeGastoUseCase(aplicarMovimientoCuenta, cuentas, cierres, movimientosCuenta);
    new OnGastoRegistradoHandler(bus, anotarGasto).onModuleInit();
    new OnGastoAnuladoHandler(bus, anotarGasto).onModuleInit();

    // cliente.creado abre la cuenta corriente en cero antes de cada escenario.
    await bus.publish([
      { eventName: 'cliente.creado', aggregateId: 'cli-1', occurredOn: new Date(), nombre: 'Juan', rut: null, esConsumidorFinal: false } as any,
    ]);
  });

  it('cliente.creado abre la cuenta corriente en saldo cero', async () => {
    const estado = await consultarCtaCte.execute({ clienteId: 'cli-1' });
    expect(estado).not.toBeNull();
    expect(estado!.saldoDeudor).toBe(0);
  });

  it('comprobante.emitido carga la deuda del cliente por el total del documento', async () => {
    await bus.publish([
      {
        eventName: 'comprobante.emitido',
        aggregateId: 'comp-1',
        occurredOn: new Date(),
        clienteId: 'cli-1',
        tipoDocumento: 'factura',
        numero: 1,
        snapshot: { fechaEmision: new Date('2026-05-01'), totales: { total: { pesos: 10000 } } },
      } as any,
    ]);
    const estado = await consultarCtaCte.execute({ clienteId: 'cli-1' });
    expect(estado!.saldoDeudor).toBe(10000);
    expect(estado!.movimientos).toEqual([
      expect.objectContaining({ tipo: 'cargo', monto: 10000, origen: 'venta', referenciaId: 'comp-1' }),
    ]);
  });

  it('es idempotente: el mismo comprobante.emitido entregado dos veces no duplica el cargo', async () => {
    const evento = {
      eventName: 'comprobante.emitido',
      aggregateId: 'comp-1',
      occurredOn: new Date(),
      clienteId: 'cli-1',
      tipoDocumento: 'factura',
      numero: 1,
      snapshot: { fechaEmision: new Date('2026-05-01'), totales: { total: { pesos: 10000 } } },
    } as any;
    await bus.publish([evento]);
    await bus.publish([evento]); // redespacho del outbox
    const estado = await consultarCtaCte.execute({ clienteId: 'cli-1' });
    expect(estado!.saldoDeudor).toBe(10000);
    expect(estado!.movimientos).toHaveLength(1);
  });

  it('comprobante.anulado revierte el cargo original aunque el evento no traiga el monto', async () => {
    await bus.publish([
      {
        eventName: 'comprobante.emitido',
        aggregateId: 'comp-1',
        occurredOn: new Date(),
        clienteId: 'cli-1',
        tipoDocumento: 'factura',
        numero: 1,
        snapshot: { fechaEmision: new Date('2026-05-01'), totales: { total: { pesos: 10000 } } },
      } as any,
    ]);
    await bus.publish([
      { eventName: 'comprobante.anulado', aggregateId: 'comp-1', occurredOn: new Date(), clienteId: 'cli-1', numero: 1 } as any,
    ]);
    const estado = await consultarCtaCte.execute({ clienteId: 'cli-1' });
    expect(estado!.saldoDeudor).toBe(0);
  });

  it("nota-credito.emitida 'a_favor' rebaja la deuda resolviendo el cliente vía el comprobante referenciado", async () => {
    await bus.publish([
      {
        eventName: 'comprobante.emitido',
        aggregateId: 'comp-1',
        occurredOn: new Date(),
        clienteId: 'cli-1',
        tipoDocumento: 'factura',
        numero: 1,
        snapshot: { fechaEmision: new Date('2026-05-01'), totales: { total: { pesos: 10000 } } },
      } as any,
    ]);
    await bus.publish([
      {
        eventName: 'nota-credito.emitida',
        aggregateId: 'nc-1',
        occurredOn: new Date(),
        comprobanteId: 'comp-1',
        numero: 1,
        motivo: 'Devolución',
        snapshot: { totales: { total: { pesos: 4000 } } },
      } as any,
    ]);
    const estado = await consultarCtaCte.execute({ clienteId: 'cli-1' });
    expect(estado!.saldoDeudor).toBe(6000);
  });

  it("nota-credito.emitida 'efectivo' saca la plata de la caja y NO deja saldo a favor", async () => {
    // La caja arranca con plata: el cobro de $10.000 de esa venta.
    await aplicarMovimientoCuenta.execute({ cuentaId: cajaId, delta: 10000, concepto: 'Cobro previo' });
    ventas.registrar('comp-1', { cobros: [{ cuentaId: cajaId, medio: 'efectivo', monto: 10000 }] });

    await bus.publish([
      {
        eventName: 'comprobante.emitido',
        aggregateId: 'comp-1',
        occurredOn: new Date(),
        clienteId: 'cli-1',
        tipoDocumento: 'boleta',
        numero: 1,
        snapshot: { fechaEmision: new Date('2026-05-01'), totales: { total: { pesos: 10000 } } },
      } as any,
    ]);
    const deudaAntes = (await consultarCtaCte.execute({ clienteId: 'cli-1' }))!.saldoDeudor;

    await bus.publish([
      {
        eventName: 'nota-credito.emitida',
        aggregateId: 'nc-efectivo',
        occurredOn: new Date(),
        comprobanteId: 'comp-1',
        numero: 1,
        motivo: 'Devolución en efectivo',
        formaDevolucion: 'efectivo',
        snapshot: { totales: { total: { pesos: 4000 } } },
      } as any,
    ]);

    // La plata salió del cajón...
    const caja = await cuentas.buscarPorId(UniqueEntityId.desde(cajaId));
    expect(caja!.saldo.pesos).toBe(6000);
    // ...y la deuda del cliente NO se tocó: devolverle efectivo Y dejarle saldo
    // a favor sería devolverle el doble.
    expect((await consultarCtaCte.execute({ clienteId: 'cli-1' }))!.saldoDeudor).toBe(deudaAntes);
  });

  it("nota-credito.emitida 'efectivo' es idempotente: reentregar el evento no saca la plata dos veces", async () => {
    await aplicarMovimientoCuenta.execute({ cuentaId: cajaId, delta: 10000, concepto: 'Cobro previo' });
    ventas.registrar('comp-1', { cobros: [{ cuentaId: cajaId, medio: 'efectivo', monto: 10000 }] });
    const evento = {
      eventName: 'nota-credito.emitida',
      aggregateId: 'nc-repetida',
      occurredOn: new Date(),
      comprobanteId: 'comp-1',
      numero: 1,
      motivo: 'Devolución',
      formaDevolucion: 'efectivo',
      snapshot: { totales: { total: { pesos: 3000 } } },
    } as any;

    await bus.publish([evento]);
    await bus.publish([evento]);

    const caja = await cuentas.buscarPorId(UniqueEntityId.desde(cajaId));
    expect(caja!.saldo.pesos).toBe(7000);
  });

  it('una nota vieja sin formaDevolucion se comporta como a_favor (compatibilidad)', async () => {
    await bus.publish([
      {
        eventName: 'comprobante.emitido',
        aggregateId: 'comp-1',
        occurredOn: new Date(),
        clienteId: 'cli-1',
        tipoDocumento: 'factura',
        numero: 1,
        snapshot: { fechaEmision: new Date('2026-05-01'), totales: { total: { pesos: 10000 } } },
      } as any,
    ]);
    await bus.publish([
      {
        eventName: 'nota-credito.emitida',
        aggregateId: 'nc-vieja',
        occurredOn: new Date(),
        comprobanteId: 'comp-1',
        numero: 1,
        motivo: 'Sin forma declarada',
        snapshot: { totales: { total: { pesos: 4000 } } },
      } as any,
    ]);
    expect((await consultarCtaCte.execute({ clienteId: 'cli-1' }))!.saldoDeudor).toBe(6000);
  });

  /**
   * A8 del PRD del cobro integrado: devolver una venta pagada con tarjeta
   * sacaba billetes del cajón. La plata tiene que salir por donde salió de
   * verdad: la cuenta del cobro con tarjeta, o la caja del local de la venta.
   */
  describe('nota-credito.emitida: la devolución sale por donde salió la plata (A8)', () => {
    let transbankId: string;

    /** Una venta de $12.990 cobrada con débito, que entró a Transbank por cobrar. */
    beforeEach(async () => {
      const transbank = Cuenta.crear({ nombre: 'Transbank por cobrar', tipo: TipoCuenta.BILLETERA_DIGITAL });
      await cuentas.guardar(transbank);
      transbankId = transbank.id.toString();
      await destinos.guardar([
        { medio: 'efectivo', cuentaId: UniqueEntityId.desde(cajaId) },
        { medio: 'debito', cuentaId: transbank.id },
        { medio: 'credito', cuentaId: transbank.id },
      ]);
      await aplicarMovimientoCuenta.execute({ cuentaId: cajaId, delta: 20000, concepto: 'Fondo del cajón' });
      await aplicarMovimientoCuenta.execute({
        cuentaId: transbankId,
        delta: 12990,
        concepto: 'Cobro venta-debito',
        medioPago: 'debito',
      });
      ventas.registrar('venta-debito', { cobros: [{ cuentaId: transbankId, medio: 'debito', monto: 12990 }] });
    });

    const devolucion = (
      id: string,
      formaDevolucion: string,
      comprobanteId = 'venta-debito',
      pesos = 12990,
    ): DomainEvent & Record<string, unknown> => ({
      eventName: 'nota-credito.emitida',
      aggregateId: id,
      occurredOn: new Date(),
      comprobanteId,
      numero: 1,
      motivo: 'Devolución',
      formaDevolucion,
      snapshot: { totales: { total: { pesos } } },
    });

    const saldo = async (cuentaId: string) =>
      (await cuentas.buscarPorId(UniqueEntityId.desde(cuentaId)))!.saldo.pesos;

    const salidaDe = async (cuentaId: string, notaId: string) =>
      (await movimientosCuenta.listarPorCuenta(UniqueEntityId.desde(cuentaId))).find(
        (m) => m.referenciaId === `nota-credito:${notaId}`,
      );

    it("'tarjeta': el cajón no cambia y la cuenta de tarjeta baja", async () => {
      await bus.publish([devolucion('nc-tarjeta', 'tarjeta')]);

      expect(await saldo(cajaId)).toBe(20000);
      expect(await saldo(transbankId)).toBe(0);
      expect((await salidaDe(transbankId, 'nc-tarjeta'))!.medioPago!.codigo).toBe('debito');
    });

    it("'tarjeta' es idempotente: reentregar el evento no la descuenta dos veces", async () => {
      await bus.publish([devolucion('nc-tarjeta', 'tarjeta')]);
      await bus.publish([devolucion('nc-tarjeta', 'tarjeta')]);

      expect(await saldo(transbankId)).toBe(0);
      expect(await saldo(cajaId)).toBe(20000);
    });

    it("'efectivo' sobre la misma venta con débito (pasa): sale del cajón y la cuenta de tarjeta no cambia", async () => {
      await bus.publish([devolucion('nc-efectivo', 'efectivo')]);

      expect(await saldo(cajaId)).toBe(20000 - 12990);
      expect(await saldo(transbankId)).toBe(12990);
      expect((await salidaDe(cajaId, 'nc-efectivo'))!.medioPago!.codigo).toBe('efectivo');
    });

    it("'efectivo' sale de la caja del LOCAL DE LA VENTA, aunque la nota se emita desde el consolidado", async () => {
      // El local Norte tiene su propia caja, y la venta se hizo ahí.
      const cajaNorte = Cuenta.crear({ nombre: 'Caja Norte', tipo: TipoCuenta.CAJA });
      await cuentas.guardar(cajaNorte);
      await SucursalContext.runEn('local-norte', () =>
        destinos.guardar([{ medio: 'efectivo', cuentaId: cajaNorte.id }]),
      );
      await aplicarMovimientoCuenta.execute({ cuentaId: cajaNorte.id.toString(), delta: 8000, concepto: 'Fondo Norte' });
      ventas.registrar('venta-norte', { local: 'local-norte', cobros: [{ cuentaId: transbankId, medio: 'debito', monto: 5000 }] });

      // Sin local no hay cajón: antes salía de la primera caja activa del negocio.
      await SucursalContext.run({ tipo: 'consolidado' }, () =>
        bus.publish([devolucion('nc-norte', 'efectivo', 'venta-norte', 5000)]),
      );

      expect(await saldo(cajaNorte.id.toString())).toBe(3000);
      expect(await saldo(cajaId)).toBe(20000);
    });

    it("'efectivo' sale de la caja del LOCAL DE LA NOTA cuando la devolución se hace en otro local", async () => {
      // La venta fue en Norte y el cliente la devolvió en Sur: los billetes
      // salieron del cajón de Sur, y es el arqueo de Sur el que tiene que bajar.
      const cajaNorte = Cuenta.crear({ nombre: 'Caja Norte', tipo: TipoCuenta.CAJA });
      const cajaSur = Cuenta.crear({ nombre: 'Caja Sur', tipo: TipoCuenta.CAJA });
      await cuentas.guardar(cajaNorte);
      await cuentas.guardar(cajaSur);
      await SucursalContext.runEn('local-norte', () =>
        destinos.guardar([{ medio: 'efectivo', cuentaId: cajaNorte.id }]),
      );
      await SucursalContext.runEn('local-sur', () => destinos.guardar([{ medio: 'efectivo', cuentaId: cajaSur.id }]));
      await aplicarMovimientoCuenta.execute({ cuentaId: cajaNorte.id.toString(), delta: 8000, concepto: 'Fondo Norte' });
      await aplicarMovimientoCuenta.execute({ cuentaId: cajaSur.id.toString(), delta: 8000, concepto: 'Fondo Sur' });
      ventas.registrar('venta-norte', { local: 'local-norte', cobros: [{ cuentaId: transbankId, medio: 'debito', monto: 5000 }] });

      await SucursalContext.runEn('local-sur', () =>
        bus.publish([devolucion('nc-en-sur', 'efectivo', 'venta-norte', 5000)]),
      );

      expect(await saldo(cajaSur.id.toString())).toBe(3000);
      expect(await saldo(cajaNorte.id.toString())).toBe(8000);
    });
  });

  /**
   * P8 (auditoría del 12-11-2026): la nota devolvía en efectivo una venta fiada
   * o nunca cobrada. El cajón quedaba en negativo y el cliente seguía debiendo
   * lo que se le devolvió. En plata sale solo lo que entró por la venta; el
   * resto rebaja la deuda y, si sobra, queda a favor.
   */
  describe('nota-credito.emitida: en plata sale solo lo que entró por la venta (P8)', () => {
    let transbankId: string;

    beforeEach(async () => {
      const transbank = Cuenta.crear({ nombre: 'Transbank por cobrar', tipo: TipoCuenta.BILLETERA_DIGITAL });
      await cuentas.guardar(transbank);
      transbankId = transbank.id.toString();
      await destinos.guardar([
        { medio: 'efectivo', cuentaId: UniqueEntityId.desde(cajaId) },
        { medio: 'debito', cuentaId: transbank.id },
      ]);
      await aplicarMovimientoCuenta.execute({ cuentaId: cajaId, delta: 20000, concepto: 'Fondo del cajón' });
    });

    const emitida = (ventaId: string, pesos: number): DomainEvent =>
      ({
        eventName: 'comprobante.emitido',
        aggregateId: ventaId,
        occurredOn: new Date(),
        clienteId: 'cli-1',
        tipoDocumento: 'boleta',
        numero: 1,
        snapshot: { fechaEmision: new Date('2026-11-12'), totales: { total: { pesos } } },
      }) as DomainEvent;

    /** El cobro como lo deja el mostrador: entra a la cuenta y baja la deuda de esa venta. */
    const cobrada = (cobroId: string, ventaId: string, cuentaId: string, medioPago: string, total: number): DomainEvent =>
      ({
        eventName: 'cobro.registrado',
        aggregateId: cobroId,
        occurredOn: new Date(),
        clienteId: 'cli-1',
        cuentaDestinoId: cuentaId,
        medioPago,
        total,
        fechaPago: new Date('2026-11-12'),
        imputaciones: [{ ventaId, monto: total }],
      }) as DomainEvent;

    const nota = (id: string, formaDevolucion: string, comprobanteId: string, pesos: number): DomainEvent =>
      ({
        eventName: 'nota-credito.emitida',
        aggregateId: id,
        occurredOn: new Date(),
        comprobanteId,
        numero: 1,
        motivo: 'Devolución',
        formaDevolucion,
        snapshot: { totales: { total: { pesos } } },
      }) as DomainEvent;

    const saldo = async (cuentaId: string) =>
      (await cuentas.buscarPorId(UniqueEntityId.desde(cuentaId)))!.saldo.pesos;
    const deuda = async () => (await consultarCtaCte.execute({ clienteId: 'cli-1' }))!.saldoDeudor;

    it("una venta fiada devuelta en 'efectivo' no saca plata del cajón: rebaja la deuda", async () => {
      await bus.publish([emitida('fiada', 10000)]);
      ventas.registrar('fiada', { notas: ['nc-fiada'] });

      await bus.publish([nota('nc-fiada', 'efectivo', 'fiada', 10000)]);

      expect(await saldo(cajaId)).toBe(20000);
      expect(await deuda()).toBe(0);
    });

    it("cobrada a medias y devuelta en 'efectivo': sale lo cobrado y el resto rebaja la deuda", async () => {
      await bus.publish([emitida('a-medias', 10000), cobrada('cobro-4000', 'a-medias', cajaId, 'efectivo', 4000)]);
      ventas.registrar('a-medias', { cobros: [{ cuentaId: cajaId, medio: 'efectivo', monto: 4000 }], notas: ['nc-medias'] });
      expect([await saldo(cajaId), await deuda()]).toEqual([24000, 6000]);

      await bus.publish([nota('nc-medias', 'efectivo', 'a-medias', 10000)]);

      expect(await saldo(cajaId)).toBe(20000);
      expect(await deuda()).toBe(0);
    });

    it('reentregar esa nota no saca más plata ni vuelve a rebajar la deuda', async () => {
      await bus.publish([emitida('a-medias', 10000), cobrada('cobro-4000', 'a-medias', cajaId, 'efectivo', 4000)]);
      ventas.registrar('a-medias', { cobros: [{ cuentaId: cajaId, medio: 'efectivo', monto: 4000 }], notas: ['nc-medias'] });

      await bus.publish([nota('nc-medias', 'efectivo', 'a-medias', 10000)]);
      await bus.publish([nota('nc-medias', 'efectivo', 'a-medias', 10000)]);

      expect(await saldo(cajaId)).toBe(20000);
      expect(await deuda()).toBe(0);
    });

    it('la segunda nota en efectivo no saca lo que la primera ya devolvió', async () => {
      await bus.publish([emitida('a-medias', 10000), cobrada('cobro-5000', 'a-medias', cajaId, 'efectivo', 5000)]);
      ventas.registrar('a-medias', { cobros: [{ cuentaId: cajaId, medio: 'efectivo', monto: 5000 }], notas: ['nc-1', 'nc-2'] });

      await bus.publish([nota('nc-1', 'efectivo', 'a-medias', 5000)]);
      expect([await saldo(cajaId), await deuda()]).toEqual([20000, 5000]);

      await bus.publish([nota('nc-2', 'efectivo', 'a-medias', 5000)]);
      expect([await saldo(cajaId), await deuda()]).toEqual([20000, 0]);
    });

    it("'tarjeta' no anula en la máquina más de lo que pasó por ella: el resto queda a favor", async () => {
      await bus.publish([
        emitida('mixta', 10000),
        cobrada('cobro-debito', 'mixta', transbankId, 'debito', 4000),
        cobrada('cobro-efectivo', 'mixta', cajaId, 'efectivo', 6000),
      ]);
      ventas.registrar('mixta', {
        cobros: [
          { cuentaId: transbankId, medio: 'debito', monto: 4000 },
          { cuentaId: cajaId, medio: 'efectivo', monto: 6000 },
        ],
        notas: ['nc-tarjeta'],
      });

      await bus.publish([nota('nc-tarjeta', 'tarjeta', 'mixta', 10000)]);

      expect(await saldo(transbankId)).toBe(0);
      expect(await saldo(cajaId)).toBe(26000);
      expect(await deuda()).toBe(-6000);
    });
  });

  describe('comprobante.anulado de una venta que el SII rechazó: devuelve la plata como se eligió (punto 2)', () => {
    let transbankId: string;
    let cajaNorteId: string;

    /** Una venta de $12.990 hecha en Norte, cobrada con débito. Norte tiene su cajón. */
    beforeEach(async () => {
      const transbank = Cuenta.crear({ nombre: 'Transbank por cobrar', tipo: TipoCuenta.BILLETERA_DIGITAL });
      const cajaNorte = Cuenta.crear({ nombre: 'Caja Norte', tipo: TipoCuenta.CAJA });
      await cuentas.guardar(transbank);
      await cuentas.guardar(cajaNorte);
      transbankId = transbank.id.toString();
      cajaNorteId = cajaNorte.id.toString();
      await SucursalContext.runEn('local-norte', () =>
        destinos.guardar([
          { medio: 'efectivo', cuentaId: cajaNorte.id },
          { medio: 'debito', cuentaId: transbank.id },
        ]),
      );
      await aplicarMovimientoCuenta.execute({ cuentaId: cajaId, delta: 20000, concepto: 'Fondo del cajón' });
      await aplicarMovimientoCuenta.execute({ cuentaId: cajaNorteId, delta: 20000, concepto: 'Fondo Norte' });
      await aplicarMovimientoCuenta.execute({ cuentaId: transbankId, delta: 12990, concepto: 'Cobro', medioPago: 'debito' });
      ventas.registrar('venta-rechazada', {
        local: 'local-norte',
        cobros: [{ cuentaId: transbankId, medio: 'debito', monto: 12990 }],
      });
    });

    const anulada = (formaDevolucion: string | null): DomainEvent & Record<string, unknown> => ({
      eventName: 'comprobante.anulado',
      aggregateId: 'venta-rechazada',
      occurredOn: new Date(),
      clienteId: 'cli-1',
      folio: 7,
      formaDevolucion,
      total: 12990,
    });

    const saldo = async (cuentaId: string) =>
      (await cuentas.buscarPorId(UniqueEntityId.desde(cuentaId)))!.saldo.pesos;

    it("'efectivo': sale del cajón del LOCAL DE LA VENTA aunque se anule desde el consolidado, y una sola vez", async () => {
      await SucursalContext.run({ tipo: 'consolidado' }, () => bus.publish([anulada('efectivo')]));
      await bus.publish([anulada('efectivo')]);

      expect(await saldo(cajaNorteId)).toBe(20000 - 12990);
      expect(await saldo(cajaId)).toBe(20000);
      expect(await saldo(transbankId)).toBe(12990);
      const salida = (await movimientosCuenta.listarPorCuenta(UniqueEntityId.desde(cajaNorteId))).find(
        (m) => m.referenciaId === 'anulacion-venta:venta-rechazada',
      );
      expect(salida).toMatchObject({ concepto: 'Devolución por anular la venta N° 7' });
      expect(salida!.medioPago!.codigo).toBe('efectivo');
    });

    it("'tarjeta': sale de la cuenta donde entró el cobro, el cajón no se toca", async () => {
      await bus.publish([anulada('tarjeta')]);

      expect(await saldo(transbankId)).toBe(0);
      expect(await saldo(cajaNorteId)).toBe(20000);
    });

    it("'efectivo' o 'tarjeta' no tocan la cuenta corriente: hacer las dos cosas sería devolver el doble", async () => {
      await bus.publish([
        {
          eventName: 'comprobante.emitido',
          aggregateId: 'venta-rechazada',
          occurredOn: new Date(),
          clienteId: 'cli-1',
          tipoDocumento: 'boleta',
          numero: 7,
          snapshot: { fechaEmision: new Date('2026-10-19'), totales: { total: { pesos: 12990 } } },
        } as DomainEvent,
      ]);
      await bus.publish([anulada('efectivo')]);

      const estado = await consultarCtaCte.execute({ clienteId: 'cli-1' });
      expect(estado!.movimientos.filter((m) => m.referenciaId === 'venta-rechazada:anulacion')).toEqual([]);
    });

    /** La venta rechazada de $12.990, emitida a nombre de cli-1: su cargo queda en la cuenta corriente. */
    const emitidaRechazada = (): DomainEvent =>
      ({
        eventName: 'comprobante.emitido',
        aggregateId: 'venta-rechazada',
        occurredOn: new Date(),
        clienteId: 'cli-1',
        tipoDocumento: 'boleta',
        numero: 7,
        snapshot: { fechaEmision: new Date('2026-10-19'), totales: { total: { pesos: 12990 } } },
      }) as DomainEvent;

    it("#8 · fiada y anulada en 'efectivo': no sale plata del cajón y se le borra la deuda", async () => {
      ventas.registrar('venta-rechazada', { local: 'local-norte' });
      await bus.publish([emitidaRechazada()]);

      await bus.publish([anulada('efectivo')]);

      expect(await saldo(cajaNorteId)).toBe(20000);
      expect((await consultarCtaCte.execute({ clienteId: 'cli-1' }))!.saldoDeudor).toBe(0);
    });

    it("#8 · cobrada a medias y anulada en 'efectivo': sale lo cobrado, el resto de la deuda se borra, y una sola vez", async () => {
      ventas.registrar('venta-rechazada', {
        local: 'local-norte',
        cobros: [{ cuentaId: cajaNorteId, medio: 'efectivo', monto: 5000 }],
      });
      await bus.publish([
        emitidaRechazada(),
        {
          eventName: 'cobro.registrado',
          aggregateId: 'cobro-5000',
          occurredOn: new Date(),
          clienteId: 'cli-1',
          cuentaDestinoId: cajaNorteId,
          medioPago: 'efectivo',
          total: 5000,
          fechaPago: new Date('2026-10-19'),
          imputaciones: [{ ventaId: 'venta-rechazada', monto: 5000 }],
        } as DomainEvent,
      ]);
      expect(await saldo(cajaNorteId)).toBe(25000);

      await bus.publish([anulada('efectivo')]);
      await bus.publish([anulada('efectivo')]);

      expect(await saldo(cajaNorteId)).toBe(20000);
      expect((await consultarCtaCte.execute({ clienteId: 'cli-1' }))!.saldoDeudor).toBe(0);
    });

    // Hallazgo G de la revisión del 30-11: la venta ya tuvo una nota de crédito
    // que devolvió (en plata o a su cuenta) y que el SII rechazó después. Esa
    // devolución quedó hecha: anular la venta no la puede volver a dar.
    describe('después de una nota de crédito que ya devolvió', () => {
      const notaEmitida = (id: string): DomainEvent =>
        ({
          eventName: 'nota-credito.emitida',
          aggregateId: id,
          occurredOn: new Date(),
          comprobanteId: 'venta-rechazada',
          numero: 1,
          motivo: 'Devolución',
          formaDevolucion: 'efectivo',
          snapshot: { totales: { total: { pesos: 12990 } } },
        }) as DomainEvent;

      it("cobrada en efectivo y ya devuelta en efectivo por la nota: anular en 'efectivo' no le deja nada a favor", async () => {
        ventas.registrar('venta-rechazada', {
          local: 'local-norte',
          cobros: [{ cuentaId: cajaNorteId, medio: 'efectivo', monto: 12990 }],
          notas: ['nc-rechazada'],
        });
        await bus.publish([
          emitidaRechazada(),
          {
            eventName: 'cobro.registrado',
            aggregateId: 'cobro-12990',
            occurredOn: new Date(),
            clienteId: 'cli-1',
            cuentaDestinoId: cajaNorteId,
            medioPago: 'efectivo',
            total: 12990,
            fechaPago: new Date('2026-10-19'),
            imputaciones: [{ ventaId: 'venta-rechazada', monto: 12990 }],
          } as DomainEvent,
        ]);
        await bus.publish([notaEmitida('nc-rechazada')]);
        expect(await saldo(cajaNorteId)).toBe(20000);

        await bus.publish([anulada('efectivo')]);
        await bus.publish([anulada('efectivo')]);

        expect(await saldo(cajaNorteId)).toBe(20000);
        expect((await consultarCtaCte.execute({ clienteId: 'cli-1' }))!.saldoDeudor).toBe(0);
      });

      it("fiada y ya rebajada de su deuda por la nota: anular en 'efectivo' no le deja nada a favor", async () => {
        ventas.registrar('venta-rechazada', { local: 'local-norte', notas: ['nc-rechazada'] });
        await bus.publish([emitidaRechazada()]);
        await bus.publish([notaEmitida('nc-rechazada')]);
        expect((await consultarCtaCte.execute({ clienteId: 'cli-1' }))!.saldoDeudor).toBe(0);

        await bus.publish([anulada('efectivo')]);

        expect(await saldo(cajaNorteId)).toBe(20000);
        expect((await consultarCtaCte.execute({ clienteId: 'cli-1' }))!.saldoDeudor).toBe(0);
      });
    });

    it("'a_favor': no sale plata, se revierte el cargo de la venta en la cuenta corriente", async () => {
      await bus.publish([
        {
          eventName: 'comprobante.emitido',
          aggregateId: 'venta-rechazada',
          occurredOn: new Date(),
          clienteId: 'cli-1',
          tipoDocumento: 'boleta',
          numero: 7,
          snapshot: { fechaEmision: new Date('2026-10-19'), totales: { total: { pesos: 12990 } } },
        } as DomainEvent,
      ]);
      await bus.publish([anulada('a_favor')]);

      expect((await consultarCtaCte.execute({ clienteId: 'cli-1' }))!.saldoDeudor).toBe(0);
      expect(await saldo(cajaNorteId)).toBe(20000);
      expect(await saldo(transbankId)).toBe(12990);
    });
  });

  it('nota-debito.emitida aumenta la deuda resolviendo el cliente vía el comprobante referenciado', async () => {
    await bus.publish([
      {
        eventName: 'comprobante.emitido',
        aggregateId: 'comp-1',
        occurredOn: new Date(),
        clienteId: 'cli-1',
        tipoDocumento: 'factura',
        numero: 1,
        snapshot: { fechaEmision: new Date('2026-05-01'), totales: { total: { pesos: 10000 } } },
      } as any,
    ]);
    await bus.publish([
      {
        eventName: 'nota-debito.emitida',
        aggregateId: 'nd-1',
        occurredOn: new Date(),
        comprobanteId: 'comp-1',
        numero: 1,
        motivo: 'Recargo',
        snapshot: { totales: { total: { pesos: 1000 } } },
      } as any,
    ]);
    const estado = await consultarCtaCte.execute({ clienteId: 'cli-1' });
    expect(estado!.saldoDeudor).toBe(11000);
  });

  /**
   * LA NOTA DE DÉBITO DE UNA VENTA AL CONTADO SE COBRA AL EMITIRLA (24-10-2026):
   * se carga como cualquier venta y el cobro que registra la pantalla contra la
   * nota la deja en cero y mete la plata a la caja. Antes salía sin anotar nada
   * y la plata no entraba en ninguna parte.
   */
  it('nota-debito.emitida sobre una venta al contado: el cobro contra la nota no deja deuda y entra a la caja', async () => {
    await bus.publish([
      {
        eventName: 'comprobante.emitido',
        aggregateId: 'comp-1',
        occurredOn: new Date(),
        clienteId: 'cli-1',
        tipoDocumento: 'factura',
        numero: 1,
        snapshot: { fechaEmision: new Date('2026-05-01'), totales: { total: { pesos: 10000 } } },
      } as any,
    ]);
    const nota = (aggregateId: string, formaPagoDelOriginal: string) =>
      ({
        eventName: 'nota-debito.emitida',
        aggregateId,
        occurredOn: new Date(),
        comprobanteId: 'comp-1',
        numero: 1,
        motivo: 'Flete',
        snapshot: { totales: { total: { pesos: 1000 } } },
        formaPagoDelOriginal,
      }) as any;
    await bus.publish([nota('nd-contado', 'contado')]);
    // Queda en la libreta hasta que llega su cobro (si se corta, se ve y se cobra).
    expect((await consultarCtaCte.execute({ clienteId: 'cli-1' }))!.saldoDeudor).toBe(11000);
    await bus.publish([
      {
        eventName: 'cobro.registrado',
        aggregateId: 'cobro-nd',
        occurredOn: new Date(),
        clienteId: 'cli-1',
        cuentaDestinoId: cajaId,
        medioPago: 'efectivo',
        total: 1000,
        fechaPago: new Date('2026-05-02'),
        imputaciones: [{ ventaId: 'nd-contado', monto: 1000 }],
      } as any,
    ]);
    expect((await consultarCtaCte.execute({ clienteId: 'cli-1' }))!.saldoDeudor).toBe(10000);
    expect((await cuentas.buscarPorId(UniqueEntityId.desde(cajaId)))!.saldo.pesos).toBe(1000);
  });

  it('nota-debito.emitida sobre una venta fiada se suma a la deuda del cliente', async () => {
    await bus.publish([
      {
        eventName: 'comprobante.emitido',
        aggregateId: 'comp-1',
        occurredOn: new Date(),
        clienteId: 'cli-1',
        tipoDocumento: 'factura',
        numero: 1,
        snapshot: { fechaEmision: new Date('2026-05-01'), totales: { total: { pesos: 10000 } } },
      } as any,
      {
        eventName: 'nota-debito.emitida',
        aggregateId: 'nd-credito',
        occurredOn: new Date(),
        comprobanteId: 'comp-1',
        numero: 1,
        motivo: 'Interés',
        snapshot: { totales: { total: { pesos: 1000 } } },
        formaPagoDelOriginal: 'credito',
      } as any,
    ]);
    expect((await consultarCtaCte.execute({ clienteId: 'cli-1' }))!.saldoDeudor).toBe(11000);
  });

  it('cobro.registrado acredita la caja y abona la cta cte del cliente', async () => {
    await bus.publish([
      {
        eventName: 'comprobante.emitido',
        aggregateId: 'comp-1',
        occurredOn: new Date(),
        clienteId: 'cli-1',
        tipoDocumento: 'factura',
        numero: 1,
        snapshot: { fechaEmision: new Date('2026-05-01'), totales: { total: { pesos: 10000 } } },
      } as any,
    ]);
    await bus.publish([
      {
        eventName: 'cobro.registrado',
        aggregateId: 'cobro-1',
        occurredOn: new Date(),
        clienteId: 'cli-1',
        cuentaDestinoId: cajaId,
        medioPago: 'efectivo',
        total: 10000,
        fechaPago: new Date('2026-05-02'),
        imputaciones: [{ ventaId: 'comp-1', monto: 10000 }],
      } as any,
    ]);
    const estadoCtaCte = await consultarCtaCte.execute({ clienteId: 'cli-1' });
    expect(estadoCtaCte!.saldoDeudor).toBe(0);
    const caja = await cuentas.buscarPorId(UniqueEntityId.desde(cajaId));
    expect(caja!.saldo.pesos).toBe(10000);
  });

  it('cobro.anulado revierte la caja y vuelve a cargar la cta cte del cliente', async () => {
    await bus.publish([
      {
        eventName: 'comprobante.emitido',
        aggregateId: 'comp-1',
        occurredOn: new Date(),
        clienteId: 'cli-1',
        tipoDocumento: 'factura',
        numero: 1,
        snapshot: { fechaEmision: new Date('2026-05-01'), totales: { total: { pesos: 10000 } } },
      } as any,
    ]);
    await bus.publish([
      {
        eventName: 'cobro.registrado',
        aggregateId: 'cobro-1',
        occurredOn: new Date(),
        clienteId: 'cli-1',
        cuentaDestinoId: cajaId,
        medioPago: 'efectivo',
        total: 10000,
        fechaPago: new Date('2026-05-02'),
        imputaciones: [{ ventaId: 'comp-1', monto: 10000 }],
      } as any,
    ]);
    await bus.publish([
      {
        eventName: 'cobro.anulado',
        aggregateId: 'cobro-1',
        occurredOn: new Date(),
        clienteId: 'cli-1',
        cuentaDestinoId: cajaId,
        total: 10000,
        imputaciones: [{ ventaId: 'comp-1', monto: 10000 }],
      } as any,
    ]);
    const estadoCtaCte = await consultarCtaCte.execute({ clienteId: 'cli-1' });
    expect(estadoCtaCte!.saldoDeudor).toBe(10000);
    const caja = await cuentas.buscarPorId(UniqueEntityId.desde(cajaId));
    expect(caja!.saldo.pesos).toBe(0);
  });

  /**
   * La reversa se protege POR MITAD con la referencia `{cobroId}:anulacion`:
   * la caja no se debita dos veces y la deuda no vuelve dos veces, aunque el
   * evento se reentregue o una pasada vieja haya quedado a medias. En
   * producción además las dos mitades van en UNA transacción
   * (`AplicarCobroAtomicoStore.revertir`); acá el doble en secuencia ejercita
   * las guardas, y la atomicidad real la fija el e2e contra Postgres.
   */
  describe('cobro.anulado: la caja tiene su propia guarda, no solo la de la cta cte', () => {
    const eventoCobro = {
      eventName: 'cobro.registrado',
      aggregateId: 'cobro-1',
      occurredOn: new Date(),
      clienteId: 'cli-1',
      cuentaDestinoId: '',
      medioPago: 'efectivo',
      total: 10000,
      fechaPago: new Date('2026-05-02'),
      imputaciones: [{ ventaId: 'comp-1', monto: 10000 }],
    };
    const eventoAnulacion = {
      eventName: 'cobro.anulado',
      aggregateId: 'cobro-1',
      occurredOn: new Date(),
      clienteId: 'cli-1',
      cuentaDestinoId: '',
      total: 10000,
      imputaciones: [{ ventaId: 'comp-1', monto: 10000 }],
    };

    const cobrarYAnular = async () => {
      await bus.publish([
        {
          eventName: 'comprobante.emitido',
          aggregateId: 'comp-1',
          occurredOn: new Date(),
          clienteId: 'cli-1',
          tipoDocumento: 'factura',
          numero: 1,
          snapshot: { fechaEmision: new Date('2026-05-01'), totales: { total: { pesos: 10000 } } },
        } as any,
      ]);
      await bus.publish([{ ...eventoCobro, cuentaDestinoId: cajaId } as any]);
    };

    it('el redespacho del mismo evento no debita la caja dos veces', async () => {
      await cobrarYAnular();
      const evento = { ...eventoAnulacion, cuentaDestinoId: cajaId } as any;
      await bus.publish([evento]);
      await bus.publish([evento]); // reentrega del outbox

      const caja = await cuentas.buscarPorId(UniqueEntityId.desde(cajaId));
      expect(caja!.saldo.pesos).toBe(0);
    });

    it('tampoco la debita dos veces si la primera pasada murió antes de tocar la cta cte', async () => {
      await cobrarYAnular();
      const evento = { ...eventoAnulacion, cuentaDestinoId: cajaId } as any;

      // Simula el crash ENTRE las dos escrituras del doble en secuencia: la
      // caja se debita y la cta cte no llega a tocarse. En producción el store
      // atómico hace este estado irrepresentable (una transacción); acá se
      // ejercita que la REENTREGA repara una anulación que quedó a medias
      // ANTES de ese cambio, que es lo que protege los datos viejos. La única
      // lectura de la cta cte durante la reversa es la del cargo, así que se
      // rompe esa. Falla al leer y no al guardar porque el repositorio
      // in-memory comparte la instancia del agregado: si dejara mutar y solo
      // fallara el guardado, el cambio quedaría igual en memoria.
      const original = cuentasCorrientes.buscarPorClienteId.bind(cuentasCorrientes);
      let lecturas = 0;
      const leer = jest.spyOn(cuentasCorrientes, 'buscarPorClienteId').mockImplementation((id) => {
        lecturas += 1;
        return lecturas === 1
          ? Promise.reject(new Error('se cayó la base justo acá'))
          : original(id);
      });
      await expect(bus.publishStrict(evento)).rejects.toThrow('se cayó la base');
      leer.mockRestore();

      const cajaTrasElCrash = await cuentas.buscarPorId(UniqueEntityId.desde(cajaId));
      expect(cajaTrasElCrash!.saldo.pesos).toBe(0); // ya se debitó
      expect((await consultarCtaCte.execute({ clienteId: 'cli-1' }))!.saldoDeudor).toBe(0); // no se cargó

      // El reintento: la guarda de la cta cte no encuentra nada y deja pasar,
      // pero la referencia del movimiento de caja frena el segundo débito.
      await bus.publish([evento]);

      const caja = await cuentas.buscarPorId(UniqueEntityId.desde(cajaId));
      expect(caja!.saldo.pesos).toBe(0); // sin el referenciaId acá daría -10000
      expect((await consultarCtaCte.execute({ clienteId: 'cli-1' }))!.saldoDeudor).toBe(10000);
    });
  });

  describe('cobro.registrado: el movimiento de la caja queda a la hora del pago (30-10-2026)', () => {
    /**
     * El arqueo cuenta los movimientos de la caja por su fecha. Si el
     * movimiento queda a la hora en que corre el handler, el cobro de una venta
     * de la caja instalada que sube tarde queda en un turno y su plata en otro.
     * Desde el buzón la fecha llega como texto: igual tiene que servir.
     */
    it.each([
      ['como Date', new Date('2026-10-30T10:15:00.000Z')],
      ['como texto, como llega desde el buzón', '2026-10-30T10:15:00.000Z'],
    ])('con la fechaPago %s', async (_caso, fechaPago) => {
      await bus.publish([
        {
          eventName: 'cobro.registrado',
          aggregateId: 'cobro-de-la-caja',
          occurredOn: new Date(),
          clienteId: 'cli-1',
          cuentaDestinoId: cajaId,
          medioPago: 'efectivo',
          total: 2000,
          fechaPago,
          imputaciones: [{ ventaId: 'comp-1', monto: 2000 }],
        } as DomainEvent,
      ]);

      const movimiento = await movimientosCuenta.buscarPorReferencia('cobro:cobro-de-la-caja');
      expect(movimiento?.fecha.toISOString()).toBe('2026-10-30T10:15:00.000Z');
    });
  });

  describe('compra.pagada / gasto.registrado / gasto.anulado (hallazgo: pagos de compras y gastos nunca descontaban el saldo)', () => {
    beforeEach(async () => {
      // Fondea la caja para poder ver el descuento sin depender de saldos negativos.
      await aplicarMovimientoCuenta.execute({ cuentaId: cajaId, delta: 50000, concepto: 'Fondeo inicial' });
    });

    it('compra.pagada descuenta el saldo de la caja una sola vez aunque el evento llegue dos veces', async () => {
      const evento = {
        eventName: 'compra.pagada',
        aggregateId: 'factura-1',
        occurredOn: new Date(),
        proveedorId: 'prov-1',
        cuentaId: cajaId,
        medioPago: 'transferencia',
        total: { pesos: 12000 }, // forma post-serialización JSON del outbox (Money sin toJSON)
      } as any;
      await bus.publish([evento]);
      await bus.publish([evento]); // redespacho del outbox: mismo evento, entrega duplicada
      const caja = await cuentas.buscarPorId(UniqueEntityId.desde(cajaId));
      expect(caja!.saldo.pesos).toBe(38000);
    });

    it('compra.pagada también funciona con la instancia real de Money del camino rápido', async () => {
      await bus.publish([
        {
          eventName: 'compra.pagada',
          aggregateId: 'factura-2',
          occurredOn: new Date(),
          proveedorId: 'prov-1',
          cuentaId: cajaId,
          medioPago: 'efectivo',
          total: Money.desdePesos(8000),
        } as any,
      ]);
      const caja = await cuentas.buscarPorId(UniqueEntityId.desde(cajaId));
      expect(caja!.saldo.pesos).toBe(42000);
    });

    it('compra.pagada sin cuentaId no revienta: se ignora con warning y no toca ninguna caja', async () => {
      await expect(
        bus.publish([
          {
            eventName: 'compra.pagada',
            aggregateId: 'factura-3',
            occurredOn: new Date(),
            proveedorId: 'prov-1',
            cuentaId: '',
            medioPago: 'efectivo',
            total: { pesos: 5000 },
          } as any,
        ]),
      ).resolves.not.toThrow();
      const caja = await cuentas.buscarPorId(UniqueEntityId.desde(cajaId));
      expect(caja!.saldo.pesos).toBe(50000); // sin cambios
    });

    it('compra.pagada contra una cuenta inexistente propaga CuentaNoEncontradaException (mismo manejo que el handler de cobro)', async () => {
      await expect(
        bus.publishStrict({
          eventName: 'compra.pagada',
          aggregateId: 'factura-4',
          occurredOn: new Date(),
          proveedorId: 'prov-1',
          cuentaId: 'no-existe',
          medioPago: 'efectivo',
          total: { pesos: 1000 },
        } as any),
      ).rejects.toThrow(CuentaNoEncontradaException);
    });

    it('gasto.registrado y gasto.anulado corren parados en el local del gasto, aunque se hayan hecho desde "Todos los locales"', async () => {
      // Sin esto el movimiento de caja quedaba sin local, y el arqueo del local
      // dueño de la caja no lo veía.
      const localesVistos: Array<string | null> = [];
      const original = aplicarMovimientoCuenta.execute.bind(aplicarMovimientoCuenta);
      jest.spyOn(aplicarMovimientoCuenta, 'execute').mockImplementation(async (input) => {
        localesVistos.push(SucursalContext.filtro());
        return original(input);
      });
      const base = { occurredOn: new Date(), categoriaId: 'cat-1', cuentaId: cajaId, medioPago: 'efectivo', monto: { pesos: 1000 } };

      const evento = (eventName: string, aggregateId: string, sucursalId: string | null): DomainEvent =>
        ({ ...base, eventName, aggregateId, sucursalId }) as DomainEvent;
      await SucursalContext.run({ tipo: 'consolidado' }, async () => {
        await bus.publish([evento('gasto.registrado', 'gasto-norte', 'local-norte')]);
        await bus.publish([evento('gasto.anulado', 'gasto-norte', 'local-norte')]);
        // El General no tiene local: corre donde esté la sesión.
        await bus.publish([evento('gasto.registrado', 'gasto-general', null)]);
      });

      expect(localesVistos).toEqual(['local-norte', 'local-norte', null]);
    });

    it('gasto.registrado descuenta el saldo de la caja una sola vez aunque el evento llegue dos veces', async () => {
      const evento = {
        eventName: 'gasto.registrado',
        aggregateId: 'gasto-1',
        occurredOn: new Date(),
        categoriaId: 'cat-1',
        cuentaId: cajaId,
        medioPago: 'efectivo',
        monto: { pesos: 7000 },
      } as any;
      await bus.publish([evento]);
      await bus.publish([evento]);
      const caja = await cuentas.buscarPorId(UniqueEntityId.desde(cajaId));
      expect(caja!.saldo.pesos).toBe(43000);
    });

    it('gasto.registrado sin cuentaId no revienta: se ignora con warning y no toca ninguna caja', async () => {
      await expect(
        bus.publish([
          {
            eventName: 'gasto.registrado',
            aggregateId: 'gasto-2',
            occurredOn: new Date(),
            categoriaId: 'cat-1',
            cuentaId: '',
            medioPago: 'efectivo',
            monto: { pesos: 4000 },
          } as any,
        ]),
      ).resolves.not.toThrow();
      const caja = await cuentas.buscarPorId(UniqueEntityId.desde(cajaId));
      expect(caja!.saldo.pesos).toBe(50000); // sin cambios
    });

    it('gasto.anulado repone el monto en la caja una sola vez aunque el evento llegue dos veces', async () => {
      await bus.publish([
        {
          eventName: 'gasto.registrado',
          aggregateId: 'gasto-3',
          occurredOn: new Date(),
          categoriaId: 'cat-1',
          cuentaId: cajaId,
          medioPago: 'efectivo',
          monto: { pesos: 9000 },
        } as any,
      ]);
      const evento = {
        eventName: 'gasto.anulado',
        aggregateId: 'gasto-3',
        occurredOn: new Date(),
        cuentaId: cajaId,
        monto: { pesos: 9000 },
      } as any;
      await bus.publish([evento]);
      await bus.publish([evento]); // redespacho del outbox
      const caja = await cuentas.buscarPorId(UniqueEntityId.desde(cajaId));
      expect(caja!.saldo.pesos).toBe(50000); // vuelve exacto al fondeo inicial, no se repuso dos veces
    });

    /** Con qué medio quedó anotado el movimiento de esa referencia en el kardex de la caja. */
    const medioDelMovimiento = async (referenciaId: string) => {
      const kardex = await movimientosCuenta.listarPorCuenta(UniqueEntityId.desde(cajaId));
      return kardex.find((m) => m.referenciaId === referenciaId)?.medioPago?.codigo ?? null;
    };

    it('compra.pagada por transferencia queda anotada como transferencia: el arqueo no la saca del cajón', async () => {
      await bus.publish([
        {
          eventName: 'compra.pagada',
          aggregateId: 'factura-5',
          occurredOn: new Date(),
          proveedorId: 'prov-1',
          cuentaId: cajaId,
          medioPago: 'transferencia',
          total: { pesos: 714 },
        } as unknown as DomainEvent,
      ]);
      expect(await medioDelMovimiento('compra:factura-5')).toBe('transferencia');
    });

    it('gasto.anulado repone con el medio con que se pagó el gasto: la tarjeta no vuelve al cajón', async () => {
      const base = { occurredOn: new Date(), aggregateId: 'gasto-4', cuentaId: cajaId, monto: { pesos: 7000 } };
      await bus.publish([{ ...base, eventName: 'gasto.registrado', categoriaId: 'cat-1', medioPago: 'tarjeta' } as unknown as DomainEvent]);
      await bus.publish([{ ...base, eventName: 'gasto.anulado', medioPago: 'tarjeta' } as unknown as DomainEvent]);
      // `compras` dice "tarjeta"; tesorería lo anota como débito, que no es efectivo.
      expect(await medioDelMovimiento('gasto-anulacion:gasto-4')).toBe('debito');
    });

    it('un gasto.anulado encolado antes de que viajara el medio se repone igual, sin medio (como siempre)', async () => {
      await bus.publish([
        { eventName: 'gasto.anulado', aggregateId: 'gasto-5', occurredOn: new Date(), cuentaId: cajaId, monto: { pesos: 2000 } } as unknown as DomainEvent,
      ]);
      const caja = await cuentas.buscarPorId(UniqueEntityId.desde(cajaId));
      expect(caja!.saldo.pesos).toBe(52000);
      expect(await medioDelMovimiento('gasto-anulacion:gasto-5')).toBeNull();
    });
  
    /**
     * UN GASTO DE OTRO DÍA NO CAMBIA LO ESPERADO DEL TURNO DE HOY. Antes se
     * anotaba en la caja con la hora de ahora: el turno abierto bajaba por una
     * plata que salió del cajón hace días.
     */
    describe('el gasto de otro día y el turno de hoy', () => {
      const HORA = 60 * 60 * 1000;
      const haceDias = (n: number) => diaChileno(new Date(Date.now() - n * 24 * HORA));
      const saldo = async () => (await cuentas.buscarPorId(UniqueEntityId.desde(cajaId)))!.saldo.pesos;
      const abrirTurno = async (hace: number) => {
        const turno = CierreCaja.crear({ cuentaId: UniqueEntityId.desde(cajaId), fecha: new Date(Date.now() - hace), saldoAlAbrir: Money.desdePesos(50000) });
        await cierres.guardar(turno);
        return turno;
      };
      const gasto = (nombre: 'gasto.registrado' | 'gasto.anulado', id: string, dia: string, cuentaId = cajaId) =>
        ({
          eventName: nombre,
          aggregateId: id,
          occurredOn: new Date(),
          categoriaId: 'cat-1',
          cuentaId,
          medioPago: 'efectivo',
          monto: { pesos: 4000 },
          diaDelGasto: dia,
        }) as unknown as DomainEvent;

      it('un gasto de hace tres días, con el turno de hoy abierto: la caja no se toca (ese cajón ya se contó)', async () => {
        await abrirTurno(2 * HORA);
        await bus.publish([gasto('gasto.registrado', 'g-viejo', haceDias(3))]);
        expect(await saldo()).toBe(50000);
      });

      it('un gasto de ayer con el turno abierto desde antes de ayer: sí se descuenta (es de este turno)', async () => {
        await abrirTurno(5 * 24 * HORA);
        await bus.publish([gasto('gasto.registrado', 'g-ayer', haceDias(1))]);
        expect(await saldo()).toBe(46000);
      });

      it('el gasto de hoy se descuenta como siempre', async () => {
        await abrirTurno(2 * HORA);
        await bus.publish([gasto('gasto.registrado', 'g-hoy', haceDias(0))]);
        expect(await saldo()).toBe(46000);
      });

      it('anular un gasto que quedó en un turno ya cerrado no le devuelve plata al turno de después', async () => {
        const turno = await abrirTurno(2 * HORA);
        await bus.publish([gasto('gasto.registrado', 'g-cerrado', haceDias(0))]);
        expect(await saldo()).toBe(46000);
        const leido = (await cierres.buscarPorId(turno.id))!;
        leido.cerrar(
          ResumenCierre.crear({
            cobros: Money.desdePesos(0),
            egresos: Money.desdePesos(4000),
            ventasDelDia: Money.desdePesos(0),
            saldoInicial: Money.desdePesos(50000),
            saldoFinal: Money.desdePesos(46000),
          }),
          { cerradoEn: new Date(Date.now() + 10) },
        );
        await cierres.guardar(leido);
        await new Promise((r) => setTimeout(r, 20));
        await bus.publish([gasto('gasto.anulado', 'g-cerrado', haceDias(0))]);
        expect(await saldo()).toBe(46000);
      });

      it('en el banco no hay turnos: el gasto viejo se descuenta igual', async () => {
        const banco = Cuenta.crear({ nombre: 'Banco', tipo: TipoCuenta.BANCO });
        await cuentas.guardar(banco);
        await aplicarMovimientoCuenta.execute({ cuentaId: banco.id.toString(), delta: 10000, concepto: 'Fondeo' });
        await bus.publish([gasto('gasto.registrado', 'g-banco', haceDias(5), banco.id.toString())]);
        expect((await cuentas.buscarPorId(banco.id))!.saldo.pesos).toBe(6000);
      });
    });
  });
});
