import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { RegistrarCobroUseCase } from './registrar-cobro.use-case';
import { EstadoCobro } from '../../domain/value-objects/estado-cobro.vo';
import {
  ClaveDeCobroDeOtraVentaException,
  CobroAnuladoException,
  CuentaInactivaException,
  CuentaNoEncontradaException,
  VentaDelCobroNoEncontradaException,
} from '../../tesoreria.exceptions';
import { ConsultarCobroUseCase } from './consultar-cobro.use-case';
import { InMemoryCobroRepository } from '../../infrastructure/persistence/in-memory/in-memory-cobro.repository';
import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { CuentaRepository } from '../../domain/repositories/cuenta.repository';
import { DocumentosDelCobroPort } from '../ports/documentos-del-cobro.port';

/** Una cuenta del negocio, activa: lo único que el cobro mira de ella. */
const cuentasQueDevuelven = (cuenta: { activa: boolean; nombre: string } | null) =>
  ({ buscarPorId: jest.fn(() => Promise.resolve(cuenta)) }) as unknown as CuentaRepository;
/** Las ventas que el cliente tiene en el negocio. */
const ventasDelClienteQueSon = (ids?: string[]): DocumentosDelCobroPort => ({
  deEseCliente: jest.fn((_cliente: string, pedidas: string[]) => Promise.resolve(new Set(ids ?? pedidas.map((i) => i.toLowerCase())))),
});
/** La cuenta y las ventas existen y son del negocio: estos casos prueban otra cosa. */
const cuentasDelNegocio = cuentasQueDevuelven({ activa: true, nombre: 'Caja' });
const ventasDelCliente = ventasDelClienteQueSon();

/** Un cobro ya persistido, como lo devuelve el repositorio en el reintento. */
const cobroPrevio = (
  id: UniqueEntityId,
  total = 5000,
  estado = EstadoCobro.PAGADO,
  imputaciones: ReadonlyArray<{ ventaId: string; monto: number }> = [],
) => ({
  id,
  total: () => ({ pesos: total }),
  estado,
  imputaciones: imputaciones.map((i) => ({ ventaId: UniqueEntityId.desde(i.ventaId), monto: { pesos: i.monto } })),
});

/**
 * EL MISMO COBRO NO ENTRA DOS VECES.
 *
 * El caso real es el restaurant con pago mixto: entra el efectivo, se corta la
 * conexión antes de que entre la tarjeta, y el mozo toca cobrar de nuevo. Sin
 * esto, el efectivo se registraba por segunda vez y la caja quedaba con plata
 * que nadie puso.
 */
describe('registrar un cobro que ya se registró', () => {
  function armar(existente: any = null, ganadorPorClave: any = null) {
    const guardados: any[] = [];
    const cobros = {
      guardar: jest.fn(async (c: any) => {
        guardados.push(c);
      }),
      // Como el adapter real: con clave, devuelve el ganador si ya había uno;
      // si no, guarda este y lo devuelve.
      guardarNuevoConClave: jest.fn(async (c: any) => {
        if (ganadorPorClave !== null) {
          return ganadorPorClave;
        }
        guardados.push(c);
        return c;
      }),
      buscarPorId: jest.fn(async () => existente),
      buscarPorClave: jest.fn(async () => null),
      listarPorCliente: jest.fn(async () => []),
      listar: jest.fn(async () => []),
    } as any;
    const publisher = { publish: jest.fn(async () => {}) } as any;
    const saldos = { pendientePorVenta: jest.fn(async () => new Map()) } as any;
    // Estos casos mandan cuenta explícita: la resolución por medio no se toca.
    const cuentaPorMedio = { resolver: jest.fn(async () => { throw new Error('no debería resolver'); }) } as any;
    return { uc: new RegistrarCobroUseCase(cobros, publisher, saldos, cuentaPorMedio, cuentasDelNegocio, ventasDelCliente), cobros, publisher, guardados };
  }

  const input = (id?: string) => ({
    id,
    clienteId: UniqueEntityId.crear().toString(),
    fecha: new Date('2026-03-01T12:00:00Z'),
    medioPago: 'efectivo',
    cuentaDestinoId: UniqueEntityId.crear().toString(),
    imputaciones: [{ ventaId: UniqueEntityId.crear().toString(), monto: 5000, saldoPendiente: 5000 }],
  });

  it('la hora del pago es la del SERVIDOR, aunque el navegador mande otra fecha', async () => {
    // El arqueo del cierre corta por fecha_pago con la hora del servidor: si
    // el cobro se sella con la fecha del cliente, una tablet con el reloj
    // atrasado manda sus cobros al turno anterior y el cierre de hoy aparece
    // con un faltante que nadie puede explicar.
    const { uc, guardados } = armar(null);
    const antes = Date.now();

    await uc.execute({ ...input(), fecha: new Date('2020-01-01T00:00:00Z') });

    expect(guardados).toHaveLength(1);
    const fechaPago = guardados[0].fechaPago as Date;
    expect(fechaPago.getTime()).toBeGreaterThanOrEqual(antes);
    expect(fechaPago.getFullYear()).not.toBe(2020);
  });

  it('con pagadoEn (la venta de la caja instalada), la hora del pago es esa y no la de ahora', async () => {
    // La caja vende sin internet y sube después: su cobro tiene que caer en el
    // turno en que entró la plata, no en el que estaba abierto al subir. La
    // hora ya viene corregida por el servidor; por HTTP no se puede mandar.
    const { uc, guardados } = armar(null);
    const haceDosHoras = new Date(Date.now() - 2 * 60 * 60 * 1000);

    await uc.execute({ ...input(), fecha: haceDosHoras, pagadoEn: haceDosHoras });

    expect((guardados[0] as { fechaPago: Date }).fechaPago.toISOString()).toBe(
      haceDosHoras.toISOString(),
    );
  });

  it('con un id ya usado, no registra nada nuevo y devuelve el de antes', async () => {
    const entrada = input('11111111-1111-5111-8111-111111111111');
    const yaHecho = cobroPrevio(UniqueEntityId.desde('11111111-1111-5111-8111-111111111111'), 5000, EstadoCobro.PAGADO, entrada.imputaciones);
    const { uc, cobros, publisher } = armar(yaHecho);

    const salida = await uc.execute(entrada);

    expect(salida.total).toBe(5000);
    expect(cobros.guardar).not.toHaveBeenCalled();
    expect(publisher.publish).not.toHaveBeenCalled();
  });

  it('con un id nuevo, registra con ESE id: es lo que hace reconocible al reintento', async () => {
    const { uc, guardados } = armar(null);
    const id = '22222222-2222-5222-8222-222222222222';

    const salida = await uc.execute(input(id));

    expect(salida.id).toBe(id);
    expect(guardados[0].id.toString()).toBe(id);
  });

  it('sin id se comporta como siempre: cobro nuevo con id propio', async () => {
    const { uc, guardados } = armar(null);

    const salida = await uc.execute(input());

    expect(salida.id).toBe(guardados[0].id.toString());
  });
});

/**
 * LA CLAVE DE IDEMPOTENCIA POR HTTP.
 *
 * El mecanismo del `id` de arriba existía y hasta tenía test, pero el DTO
 * nunca declaró el campo y el ValidationPipe (whitelist) lo borraba del
 * cuerpo: por HTTP era inalcanzable. La clave cierra ese agujero sin pedirle
 * al cliente que invente el id del agregado, y con un índice único parcial
 * (negocio, clave) respaldando la regla en la base.
 */
describe('registrar un cobro con clave de idempotencia', () => {
  const conClave = (clave?: string) => ({
    claveIdempotencia: clave,
    clienteId: UniqueEntityId.crear().toString(),
    fecha: new Date('2026-03-01T12:00:00Z'),
    medioPago: 'efectivo',
    cuentaDestinoId: UniqueEntityId.crear().toString(),
    imputaciones: [{ ventaId: UniqueEntityId.crear().toString(), monto: 5000, saldoPendiente: 5000 }],
  });

  function armarConClave(opciones: { ganadorPorClave?: any; yaRegistradoPorClave?: any; pendientes?: Map<string, number> } = {}) {
    const guardados: any[] = [];
    const cobros = {
      guardar: jest.fn(async (c: any) => {
        guardados.push(c);
      }),
      guardarNuevoConClave: jest.fn(async (c: any) => {
        if (opciones.ganadorPorClave != null) {
          return opciones.ganadorPorClave;
        }
        guardados.push(c);
        return c;
      }),
      buscarPorId: jest.fn(async () => null),
      buscarPorClave: jest.fn(async () => opciones.yaRegistradoPorClave ?? null),
      listarPorCliente: jest.fn(async () => []),
      listar: jest.fn(async () => []),
    } as any;
    const publisher = { publish: jest.fn(async () => {}) } as any;
    const saldos = { pendientePorVenta: jest.fn(async () => opciones.pendientes ?? new Map()) } as any;
    const cuentaPorMedio = { resolver: jest.fn(async () => { throw new Error('no debería resolver'); }) } as any;
    const uc = new RegistrarCobroUseCase(cobros, publisher, saldos, cuentaPorMedio, cuentasDelNegocio, ventasDelCliente);
    return { uc, cobros, publisher, guardados };
  }

  it('con clave, guarda reclamándola y publica: el camino normal no cambia', async () => {
    const { uc, cobros, publisher, guardados } = armarConClave();

    const salida = await uc.execute(conClave('intento-1'));

    expect(cobros.guardarNuevoConClave).toHaveBeenCalledWith(expect.anything(), 'intento-1');
    expect(cobros.guardar).not.toHaveBeenCalled();
    expect(salida.id).toBe(guardados[0].id.toString());
    expect(publisher.publish).toHaveBeenCalled();
  });

  /**
   * "ANULADO" NO VIAJA DISFRAZADO DE COBRO EXITOSO. El intento 1 registra con
   * la clave, la respuesta se pierde, un supervisor lo anula desde otra
   * pantalla, y el reintento con la misma clave encontraba ese cobro anulado y
   * respondía 200 con `{id, total}`: el cajero se quedaba creyendo que el
   * cobro estaba hecho cuando la plata ya se había revertido.
   */
  it('el reintento sobre un cobro ANULADO avisa, en vez de contestar que sí', async () => {
    const anulado = cobroPrevio(UniqueEntityId.crear(), 5000, EstadoCobro.ANULADO);
    const { uc, cobros, publisher } = armarConClave({ yaRegistradoPorClave: anulado });

    await expect(uc.execute(conClave('intento-1'))).rejects.toBeInstanceOf(CobroAnuladoException);

    // Y no registra nada nuevo a escondidas: la clave sigue siendo de ese cobro.
    expect(cobros.guardarNuevoConClave).not.toHaveBeenCalled();
    expect(publisher.publish).not.toHaveBeenCalled();
  });

  it('la respuesta dice en qué estado quedó el cobro, no solo su id y total', async () => {
    const { uc } = armarConClave();

    const salida = await uc.execute(conClave('intento-1'));

    expect(salida.estado).toBe('pagado');
  });

  it('el reintento tardío devuelve el cobro que ya estaba SIN validar imputaciones de nuevo', async () => {
    // Después del original, la venta ya no tiene pendiente: si la clave se
    // consultara tarde, la validación respondería "sobre imputación" al mismo
    // cobro preguntando de nuevo.
    const idGanador = UniqueEntityId.crear();
    const entrada = conClave('intento-1');
    const ganador = cobroPrevio(idGanador, 5000, EstadoCobro.PAGADO, entrada.imputaciones);
    const { uc, cobros, publisher } = armarConClave({ yaRegistradoPorClave: ganador });

    const salida = await uc.execute(entrada);

    expect(salida).toEqual({ id: idGanador.toString(), total: 5000, estado: 'pagado' });
    expect(cobros.guardarNuevoConClave).not.toHaveBeenCalled();
    expect(publisher.publish).not.toHaveBeenCalled();
  });

  it('si la clave la ganó otro request EN PARALELO, devuelve ese cobro y no publica nada', async () => {
    const idGanador = UniqueEntityId.crear();
    const entrada = conClave('intento-1');
    const ganador = cobroPrevio(idGanador, 5000, EstadoCobro.PAGADO, entrada.imputaciones);
    const { uc, publisher } = armarConClave({ ganadorPorClave: ganador });

    const salida = await uc.execute(entrada);

    expect(salida).toEqual({ id: idGanador.toString(), total: 5000, estado: 'pagado' });
    expect(publisher.publish).not.toHaveBeenCalled();
  });

  it('si el original consumió el pendiente entre la consulta por clave y la validación, igual devuelve el original', async () => {
    // La ventana chica del reintento en paralelo: buscarPorClave dio null,
    // el original commiteó, y el pendiente recalculado ya es $0. Eso no es
    // sobre imputación: es el mismo intento.
    const idGanador = UniqueEntityId.crear();
    const input = conClave('intento-1');
    const ganador = cobroPrevio(idGanador, 5000, EstadoCobro.PAGADO, input.imputaciones);
    const ventaId = input.imputaciones[0].ventaId;
    const { uc, cobros } = armarConClave({ pendientes: new Map([[ventaId, 0]]) });
    // Primera consulta (pre-chequeo): nada. Segunda (tras el rechazo): el ganador.
    cobros.buscarPorClave
      .mockImplementationOnce(async () => null)
      .mockImplementationOnce(async () => ganador);

    const salida = await uc.execute(input);

    expect(salida).toEqual({ id: idGanador.toString(), total: 5000, estado: 'pagado' });
    expect(cobros.guardarNuevoConClave).not.toHaveBeenCalled();
  });

  /**
   * LA CLAVE DE UN COBRO NO SIRVE PARA OTRA VENTA (auditoría 12-11, C1). En
   * el mostrador, tocar "Vaciar" mientras cobraba dejaba la clave de la venta
   * en blanco y el cobro salía con "null:cobro". Desde la segunda vez en el
   * negocio, el servidor reconocía esa clave, contestaba con el cobro de OTRA
   * venta como si fuera éxito y la plata de la venta nueva no entraba a
   * ninguna caja.
   */
  it('una clave que ya es de un cobro de OTRA venta avisa y no registra nada', async () => {
    const deOtraVenta = cobroPrevio(UniqueEntityId.crear(), 5000, EstadoCobro.PAGADO, [
      { ventaId: UniqueEntityId.crear().toString(), monto: 5000 },
    ]);
    const { uc, guardados } = armarConClave({ yaRegistradoPorClave: deOtraVenta });

    await expect(uc.execute(conClave('null:cobro'))).rejects.toBeInstanceOf(ClaveDeCobroDeOtraVentaException);

    expect(guardados).toHaveLength(0);
  });

  it('la misma venta por OTRO monto tampoco es el mismo cobro', async () => {
    const entrada = conClave('intento-1');
    const porOtroMonto = cobroPrevio(UniqueEntityId.crear(), 1100, EstadoCobro.PAGADO, [
      { ventaId: entrada.imputaciones[0].ventaId, monto: 1100 },
    ]);
    const { uc } = armarConClave({ yaRegistradoPorClave: porOtroMonto });

    await expect(uc.execute(entrada)).rejects.toBeInstanceOf(ClaveDeCobroDeOtraVentaException);
  });

  it('si la clave la ganó EN PARALELO un cobro de otra venta, tampoco contesta con ese', async () => {
    const deOtraVenta = cobroPrevio(UniqueEntityId.crear(), 5000, EstadoCobro.PAGADO, [
      { ventaId: UniqueEntityId.crear().toString(), monto: 5000 },
    ]);
    const { uc } = armarConClave({ ganadorPorClave: deOtraVenta });

    await expect(uc.execute(conClave('null:cobro'))).rejects.toBeInstanceOf(ClaveDeCobroDeOtraVentaException);
  });

  it('la clave vacía o de puros espacios no reclama nada: es como no mandarla', async () => {
    const { uc, cobros } = armarConClave();

    await uc.execute(conClave('   '));

    expect(cobros.guardarNuevoConClave).not.toHaveBeenCalled();
    expect(cobros.guardar).toHaveBeenCalled();
  });
});

/**
 * EL COBRO DE LA MÁQUINA SABE DE QUÉ INTENTO SALIÓ.
 *
 * Lo registra la política del cobro integrado (`pagos`) cuando la máquina
 * aprueba, no la pantalla: por HTTP este dato no entra. Lo que se prueba acá es
 * que viaje entero hasta el cobro guardado y que la consulta lo devuelva, que es
 * de donde lo van a leer el papel y el cierre.
 */
describe('registrar el cobro que aprobó la máquina', () => {
  function armar() {
    const cobros = new InMemoryCobroRepository();
    const saldos = { pendientePorVenta: jest.fn(() => Promise.resolve(new Map<string, number>())) };
    const cuentaPorMedio = { resolver: jest.fn(() => Promise.resolve(UniqueEntityId.crear())) };
    const uc = new RegistrarCobroUseCase(cobros, new InMemoryEventPublisher(), saldos, cuentaPorMedio, cuentasDelNegocio, ventasDelCliente);
    return { uc, consultar: new ConsultarCobroUseCase(cobros) };
  }

  const delIntento = (intentoPosId: string) => ({
    claveIdempotencia: `pagopos:${intentoPosId}`,
    clienteId: UniqueEntityId.crear().toString(),
    fecha: new Date('2026-09-16T15:00:00Z'),
    medioPago: 'debito',
    imputaciones: [{ ventaId: UniqueEntityId.crear().toString(), monto: 12990, saldoPendiente: 12990 }],
  });

  it('guarda el intento, la autorización, la marca y los últimos 4, y la consulta los devuelve', async () => {
    const { uc, consultar } = armar();
    const intentoPosId = UniqueEntityId.crear().toString();

    const { id } = await uc.execute({
      ...delIntento(intentoPosId),
      pagoConMaquina: { intentoPosId, autorizacion: 'A1B2C3', marca: 'Visa', ultimos4: '4242' },
    });

    expect(await consultar.execute({ id })).toEqual(
      expect.objectContaining({ intentoPosId, autorizacion: 'A1B2C3', marca: 'Visa', ultimos4: '4242' }),
    );
  });

  it('el cobro de siempre, sin máquina, sale con esos campos vacíos', async () => {
    const { uc, consultar } = armar();

    const { id } = await uc.execute(delIntento(UniqueEntityId.crear().toString()));

    expect(await consultar.execute({ id })).toEqual(
      expect.objectContaining({ intentoPosId: null, autorizacion: null, marca: null, ultimos4: null }),
    );
  });
});

/**
 * EL COBRO VA A UNA CUENTA DEL NEGOCIO Y A UNA VENTA DEL CLIENTE (revisión del
 * 28-11). Antes se creía lo que mandaba la pantalla: con una venta inventada y
 * "por transferencia", `POST /cobros` le bajaba la deuda a cualquier cliente
 * sin clave; con una cuenta ajena, el cobro quedaba "pagado" sin que la plata
 * entrara a ninguna caja.
 */
describe('el cobro es de una cuenta del negocio y de una venta del cliente', () => {
  const VENTA = '0b5c2a10-0000-4000-8000-000000000001';

  function armar(opciones: { cuenta?: { activa: boolean; nombre: string } | null; ventasDelCliente?: string[] } = {}) {
    const publisher = new InMemoryEventPublisher();
    const cuentas = cuentasQueDevuelven(opciones.cuenta === undefined ? { activa: true, nombre: 'Caja' } : opciones.cuenta);
    const deEseCliente = jest.fn((_cliente: string, _ids: string[]) => Promise.resolve(new Set(opciones.ventasDelCliente ?? [VENTA])));
    const documentos: DocumentosDelCobroPort = { deEseCliente };
    const uc = new RegistrarCobroUseCase(
      new InMemoryCobroRepository(),
      publisher,
      { pendientePorVenta: jest.fn(() => Promise.resolve(new Map<string, number>())) },
      { resolver: jest.fn(() => Promise.resolve(UniqueEntityId.crear())) },
      cuentas,
      documentos,
    );
    return { uc, publisher, deEseCliente };
  }

  const cobro = (extra: Record<string, unknown> = {}) => ({
    clienteId: UniqueEntityId.crear().toString(),
    fecha: new Date('2026-11-28T12:00:00Z'),
    medioPago: 'transferencia',
    imputaciones: [{ ventaId: VENTA, monto: 20000, saldoPendiente: 20000 }],
    ...extra,
  });

  it('una venta que no existe, o que es de otro cliente, no se cobra y no se publica nada', async () => {
    const { uc, publisher, deEseCliente } = armar({ ventasDelCliente: [] });
    const pedido = cobro();
    await expect(uc.execute(pedido)).rejects.toThrow(VentaDelCobroNoEncontradaException);
    expect(deEseCliente).toHaveBeenCalledWith(pedido.clienteId, [VENTA]);
    expect(publisher.nombres).toEqual([]);
  });

  it('una cuenta de destino que no es del negocio (o no existe) no recibe el cobro', async () => {
    const { uc, publisher } = armar({ cuenta: null });
    await expect(uc.execute(cobro({ cuentaDestinoId: UniqueEntityId.crear().toString() }))).rejects.toThrow(
      CuentaNoEncontradaException,
    );
    expect(publisher.nombres).toEqual([]);
  });

  it('una cuenta apagada tampoco', async () => {
    const { uc } = armar({ cuenta: { activa: false, nombre: 'Caja vieja' } });
    await expect(uc.execute(cobro({ cuentaDestinoId: UniqueEntityId.crear().toString() }))).rejects.toThrow(
      CuentaInactivaException,
    );
  });

  it('con la venta del cliente, el cobro entra como siempre (el id, sin importar mayúsculas)', async () => {
    const { uc, publisher } = armar();
    const salida = await uc.execute(cobro({ imputaciones: [{ ventaId: VENTA.toUpperCase(), monto: 20000, saldoPendiente: 20000 }] }));
    expect(salida.total).toBe(20000);
    expect(publisher.nombres).toEqual(['cobro.registrado']);
  });
});
