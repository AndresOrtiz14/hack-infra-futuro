import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { IntentoCobroPos } from '../../domain/entities/intento-cobro-pos.entity';
import { MedioPagoPos } from '../../domain/value-objects/medio-pago-pos.vo';
import { TarjetaDelCobro } from '../../domain/value-objects/tarjeta-del-cobro';
import { InMemoryIntentoCobroPosRepository } from '../../infrastructure/persistence/in-memory/in-memory-intento-cobro-pos.repository';
import {
  InMemoryCajaDelTurno,
  InMemoryMontoDeLaVenta,
  InMemoryResolverMaquina,
} from '../../infrastructure/persistence/in-memory/in-memory-cobro-pos.dobles';
import { VentaDelCobroNoSePudoCompletarException } from '../../pagos.exceptions';
import { VentaParaCobrar } from '../ports/monto-de-la-venta.port';
import { CobroDeLaMaquina, VentaDelCobroPort } from '../ports/venta-del-cobro.port';
import { CompletarVentaDelCobroUseCase } from './completar-venta-del-cobro.use-case';

const APROBADO = new Date('2026-09-16T15:00:00Z');
const LOCAL = '7f000000-0000-4000-8000-0000000000b1';
const TERMINAL = '7f000000-0000-4000-8000-0000000000c1';
const VENTA = '7f000000-0000-4000-8000-00000000000a';
const CUENTA_DE_LA_MAQUINA = '7f000000-0000-4000-8000-0000000000e1';
const CAJA_DEL_TURNO = '7f000000-0000-4000-8000-0000000000f1';

/**
 * Ventas y tesorería de mentira, con la MISMA idempotencia que las de verdad:
 * emitir lo emitido no hace nada, y el cobro con una clave ya usada es el mismo.
 */
class VentasYTesoreriaDePrueba implements VentaDelCobroPort {
  readonly cobros = new Map<string, CobroDeLaMaquina>();
  emisiones = 0;
  alEmitir: Error | null = null;
  alCobrar: Error | null = null;
  /** Lo que pasa a decir la venta cuando esta la emite. */
  constructor(private readonly ventas: InMemoryMontoDeLaVenta) {}

  async emitir(ventaId: string): Promise<void> {
    if (this.alEmitir !== null) {
      throw this.alEmitir;
    }
    const venta = await this.ventas.de(ventaId);
    if (venta !== null && venta.estado === 'borrador') {
      this.emisiones += 1;
      this.ventas.poner(ventaId, { ...venta, estado: 'emitida', folio: 100 + this.emisiones });
    }
  }

  registrarCobro(cobro: CobroDeLaMaquina): Promise<void> {
    if (this.alCobrar !== null) {
      return Promise.reject(this.alCobrar);
    }
    if (!this.cobros.has(cobro.claveIdempotencia)) {
      this.cobros.set(cobro.claveIdempotencia, cobro);
    }
    return Promise.resolve();
  }
}

describe('CompletarVentaDelCobroUseCase: la venta se completa sola cuando la máquina aprueba', () => {
  let intentos: InMemoryIntentoCobroPosRepository;
  let ventas: InMemoryMontoDeLaVenta;
  let maquinas: InMemoryResolverMaquina;
  let hechos: VentasYTesoreriaDePrueba;
  let publisher: InMemoryEventPublisher;
  let cajas: InMemoryCajaDelTurno;
  let completar: CompletarVentaDelCobroUseCase;

  beforeEach(() => {
    intentos = new InMemoryIntentoCobroPosRepository();
    ventas = new InMemoryMontoDeLaVenta();
    maquinas = new InMemoryResolverMaquina();
    hechos = new VentasYTesoreriaDePrueba(ventas);
    publisher = new InMemoryEventPublisher();
    cajas = new InMemoryCajaDelTurno(CAJA_DEL_TURNO);
    completar = new CompletarVentaDelCobroUseCase(intentos, ventas, maquinas, hechos, publisher, cajas, () => APROBADO);
    maquinas.registrar({
      terminalId: TERMINAL,
      nombre: 'Caja 1',
      proveedor: 'simulado',
      serial: 'SIM-1',
      credencial: null,
      sucursalId: LOCAL,
      cuentaId: null,
      activa: true,
    });
  });

  function venta(cambios: Partial<VentaParaCobrar> = {}): void {
    ventas.poner(VENTA, {
      monto: 12_990,
      estado: 'borrador',
      sucursalId: LOCAL,
      tipoDocumento: 'boleta',
      folio: null,
      ...cambios,
    });
  }

  async function intentoAprobado(
    opciones: {
      monto?: number;
      ventaId?: string | null;
      tarjeta?: TarjetaDelCobro | null;
      medioPago?: MedioPagoPos | null;
      cajaId?: string | null;
    } = {},
  ): Promise<IntentoCobroPos> {
    const intento = IntentoCobroPos.iniciar({
      terminalId: UniqueEntityId.desde(TERMINAL),
      ventaId: opciones.ventaId === null ? null : UniqueEntityId.desde(opciones.ventaId ?? VENTA),
      monto: Money.desdePesos(opciones.monto ?? 12_990),
      medioPago: opciones.medioPago ?? null,
      descripcion: null,
      sucursalId: UniqueEntityId.desde(LOCAL),
      cajaId: opciones.cajaId ? UniqueEntityId.desde(opciones.cajaId) : null,
      usuarioId: null,
      creado: new Date(APROBADO.getTime() - 20_000),
      vence: new Date(APROBADO.getTime() + 160_000),
    });
    intento.aplicarRespuesta(
      {
        estado: 'aprobado',
        autorizacion: '654321',
        tarjeta: opciones.tarjeta === null ? undefined : (opciones.tarjeta ?? { marca: 'Visa', ultimos4: '4242', tipo: 'credito' }),
      },
      APROBADO,
    );
    intento.pullDomainEvents();
    await intentos.crear(intento);
    return intento;
  }

  const enLaBase = async (intento: IntentoCobroPos) =>
    (await intentos.buscarPorId(UniqueEntityId.desde(intento.id.toString())))!;

  it('emite el borrador y registra el cobro con la clave del intento, la tarjeta y la autorización', async () => {
    venta();
    const intento = await intentoAprobado();

    const salida = await completar.execute({ intentoId: intento.id.toString() });

    expect(salida).toEqual({ resultado: 'completada', ventaId: VENTA });
    expect(hechos.emisiones).toBe(1);
    expect([...hechos.cobros.values()]).toEqual([
      {
        claveIdempotencia: `pagopos:${intento.id.toString()}`,
        intentoId: intento.id.toString(),
        ventaId: VENTA,
        montoPesos: 12_990,
        // El medio REAL: el que informó la máquina, no el que marcó el cajero.
        medioPago: 'credito',
        cuentaId: null,
        autorizacion: '654321',
        marca: 'Visa',
        ultimos4: '4242',
        // Sin turno al mandarlo: la hora del servidor, como siempre.
        pagadoEn: null,
      },
    ]);
  });

  /**
   * UN APROBADO QUE LLEGA TARDE (#27 de la lista del 29-11): la máquina aprueba
   * justo al cerrar la caja y el aviso llega después. El cobro va al turno de
   * la venta, no al que esté abierto cuando llega.
   */
  describe('el aprobado que llega tarde va al turno de la venta', () => {
    const MANDADO = new Date(APROBADO.getTime() - 20_000);

    it('con el turno de la venta abierto, el cobro va a la hora en que la caja lo mandó', async () => {
      venta();
      const intento = await intentoAprobado({ cajaId: CAJA_DEL_TURNO });

      await completar.execute({ intentoId: intento.id.toString() });

      expect([...hechos.cobros.values()][0].pagadoEn).toEqual(MANDADO);
    });

    it('con tarjeta y el turno ya cerrado, queda en el turno de la venta: el siguiente no la espera', async () => {
      venta();
      const intento = await intentoAprobado({ cajaId: CAJA_DEL_TURNO });
      // Se cerró y se abrió otro turno en la misma caja después de mandar el cobro.
      cajas.abiertoDesde = new Date(APROBADO.getTime() - 5_000);

      const salida = await completar.execute({ intentoId: intento.id.toString() });

      expect(salida).toEqual({ resultado: 'completada', ventaId: VENTA });
      expect([...hechos.cobros.values()][0]).toMatchObject({ medioPago: 'credito', pagadoEn: MANDADO });
    });

    it('en efectivo y con el turno ya cerrado, no se anota solo: ese efectivo ya se contó en el cierre', async () => {
      venta();
      const intento = await intentoAprobado({
        cajaId: CAJA_DEL_TURNO,
        tarjeta: { marca: null, ultimos4: null, tipo: 'efectivo' },
      });
      cajas.caja = null; // la caja quedó cerrada

      const salida = await completar.execute({ intentoId: intento.id.toString() });

      expect(salida).toMatchObject({ resultado: 'cobro_sin_caja' });
      expect((salida as { motivo: string }).motivo).toMatch(/ya estaba cerrado/);
      expect(hechos.emisiones).toBe(1);
      expect(hechos.cobros.size).toBe(0);
    });
  });

  it('M3-RF2: el cobro entra a la cuenta de la máquina cuando la máquina tiene una', async () => {
    venta();
    maquinas.registrar({
      terminalId: TERMINAL,
      nombre: 'Caja 1',
      proveedor: 'mercadopago',
      serial: 'SIM-1',
      credencial: 'token',
      sucursalId: LOCAL,
      cuentaId: CUENTA_DE_LA_MAQUINA,
      activa: true,
    });
    const intento = await intentoAprobado();

    await completar.execute({ intentoId: intento.id.toString() });

    expect([...hechos.cobros.values()][0].cuentaId).toBe(CUENTA_DE_LA_MAQUINA);
  });

  /**
   * LO QUE DEJÓ LA PRUEBA CON LA POINT DE VERDAD (30-09-2026): el cliente
   * eligió efectivo en la máquina y los $2.000 quedaron anotados como débito en
   * la cuenta de la máquina. El cierre de ese día mostró un faltante en efectivo
   * y un sobrante en tarjetas por el mismo monto.
   */
  it('el efectivo que informó la máquina entra como efectivo y al cajón, no a la cuenta de la máquina', async () => {
    venta();
    maquinas.registrar({
      terminalId: TERMINAL,
      nombre: 'Caja 1',
      proveedor: 'mercadopago',
      serial: 'NEWLAND_N950__N123',
      credencial: 'token',
      sucursalId: LOCAL,
      cuentaId: CUENTA_DE_LA_MAQUINA,
      activa: true,
    });
    // El cajero marcó débito y el cliente eligió efectivo en la máquina.
    const intento = await intentoAprobado({
      medioPago: MedioPagoPos.DEBITO,
      tarjeta: { marca: null, ultimos4: null, tipo: 'efectivo' },
    });

    await completar.execute({ intentoId: intento.id.toString() });

    const cobro = [...hechos.cobros.values()][0];
    expect(cobro.medioPago).toBe('efectivo');
    // Sin cuenta, tesorería resuelve la del efectivo en el local: el cajón.
    expect(cobro.cuentaId).toBeNull();
  });

  it('si la máquina no informó la tarjeta, vale lo que pidió la caja; y sin eso, débito', async () => {
    venta();
    const conPreferencia = await intentoAprobado({ tarjeta: null, medioPago: MedioPagoPos.CREDITO });
    await completar.execute({ intentoId: conPreferencia.id.toString() });
    expect([...hechos.cobros.values()][0].medioPago).toBe('credito');

    ventas.poner('otra-venta', { monto: 5_000, estado: 'borrador', sucursalId: LOCAL, tipoDocumento: 'boleta', folio: null });
    const sinNada = await intentoAprobado({ tarjeta: null, ventaId: 'otra-venta', monto: 5_000 });
    await completar.execute({ intentoId: sinNada.id.toString() });
    expect([...hechos.cobros.values()][1].medioPago).toBe('debito');
  });

  it('M3-CA2: el mismo aprobado entregado dos veces deja una boleta y un cobro', async () => {
    venta();
    const intento = await intentoAprobado();

    await completar.execute({ intentoId: intento.id.toString() });
    const segunda = await completar.execute({ intentoId: intento.id.toString() });

    expect(segunda).toEqual({ resultado: 'completada', ventaId: VENTA });
    expect(hechos.emisiones).toBe(1);
    expect(hechos.cobros.size).toBe(1);
  });

  it('si la entrega anterior murió después de emitir, no emite de nuevo y registra el cobro que faltaba', async () => {
    venta({ estado: 'emitida', folio: 55 });
    const intento = await intentoAprobado();

    const salida = await completar.execute({ intentoId: intento.id.toString() });

    expect(salida.resultado).toBe('completada');
    expect(hechos.emisiones).toBe(0);
    expect(hechos.cobros.size).toBe(1);
  });

  it('la emisión que choca con una regla deja el cobro en la bandeja con el motivo, avisa y no cobra', async () => {
    venta({ tipoDocumento: 'factura' });
    const intento = await intentoAprobado();
    hechos.alEmitir = new VentaDelCobroNoSePudoCompletarException(
      'Una factura necesita un cliente con RUT y razón social: elige el cliente o cámbiala a boleta.',
    );

    const salida = await completar.execute({ intentoId: intento.id.toString() });

    expect(salida).toEqual({
      resultado: 'en_bandeja',
      motivo: 'Una factura necesita un cliente con RUT y razón social: elige el cliente o cámbiala a boleta.',
    });
    expect(hechos.cobros.size).toBe(0);
    const guardado = await enLaBase(intento);
    expect(guardado.sinVentaDesde).toEqual(APROBADO);
    expect(guardado.motivoSinVenta).toContain('Una factura necesita un cliente con RUT');
    expect(publisher.nombres).toEqual(['pago-pos.cobro-sin-venta']);
  });

  it('la venta anulada mientras el cliente pagaba no se emite: queda en la bandeja', async () => {
    venta({ estado: 'anulada' });
    const intento = await intentoAprobado();

    const salida = await completar.execute({ intentoId: intento.id.toString() });

    expect(salida).toEqual({
      resultado: 'en_bandeja',
      motivo: 'La venta se anuló mientras el cliente pagaba en la máquina.',
    });
    expect(hechos.emisiones).toBe(0);
    expect(hechos.cobros.size).toBe(0);
  });

  it('si el borrador ya no suma lo que cobró la máquina, no emite una boleta por otro monto', async () => {
    venta({ monto: 15_990 });
    const intento = await intentoAprobado({ monto: 12_990 });

    const salida = await completar.execute({ intentoId: intento.id.toString() });

    expect(salida).toEqual({
      resultado: 'en_bandeja',
      motivo: 'La máquina cobró $12.990 y la venta suma $15.990: no se emitió la boleta.',
    });
    expect(hechos.emisiones).toBe(0);
  });

  it('a la bandeja se entra UNA vez: el aviso no se repite con la segunda entrega', async () => {
    venta({ estado: 'anulada' });
    const intento = await intentoAprobado();

    await completar.execute({ intentoId: intento.id.toString() });
    const segunda = await completar.execute({ intentoId: intento.id.toString() });

    expect(segunda.resultado).toBe('en_bandeja');
    expect(publisher.nombres).toEqual(['pago-pos.cobro-sin-venta']);
  });

  it('la boleta salió pero el cobro choca con una regla: lo dice, para que alguien lo resuelva', async () => {
    venta();
    const intento = await intentoAprobado();
    hechos.alCobrar = new VentaDelCobroNoSePudoCompletarException('Configura a qué cuenta va el crédito.');

    const salida = await completar.execute({ intentoId: intento.id.toString() });

    expect(salida).toEqual({
      resultado: 'cobro_sin_caja',
      motivo: 'La boleta salió, pero el cobro de $12.990 no entró a la caja: Configura a qué cuenta va el crédito.',
    });
    // La venta SÍ se emitió: la bandeja de cobros sin venta no es su lugar.
    expect(hechos.emisiones).toBe(1);
    expect((await enLaBase(intento)).sinVentaDesde).toBeNull();
  });

  it('la falla que no es una regla sale tal cual, para que el buzón reintente', async () => {
    venta();
    const intento = await intentoAprobado();
    const hipo = new Error('Connection terminated unexpectedly');
    hechos.alEmitir = hipo;

    await expect(completar.execute({ intentoId: intento.id.toString() })).rejects.toBe(hipo);
    expect((await enLaBase(intento)).sinVentaDesde).toBeNull();
  });

  it('el cobro de prueba de una máquina, sin venta, no tiene nada que completar', async () => {
    const intento = await intentoAprobado({ ventaId: null });

    expect(await completar.execute({ intentoId: intento.id.toString() })).toEqual({
      resultado: 'nada_que_completar',
    });
    expect(hechos.cobros.size).toBe(0);
  });
});
