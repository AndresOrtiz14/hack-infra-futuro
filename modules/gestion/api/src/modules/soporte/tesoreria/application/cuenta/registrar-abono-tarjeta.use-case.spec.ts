import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { InMemoryCuentaRepository } from '../../infrastructure/persistence/in-memory/in-memory-cuenta.repository';
import { InMemoryMovimientoCuentaRepository } from '../../infrastructure/persistence/in-memory/in-memory-movimiento-cuenta.repository';
import { CrearCuentaUseCase } from './crear-cuenta.use-case';
import { RegistrarAbonoTarjetaUseCase } from './registrar-abono-tarjeta.use-case';
import {
  AbonoDeTarjeta,
  AbonosDeTarjetaPort,
  ConciliacionDeTarjetaPort,
  RECLAMO_DE_ABONO_VIVO_SEG,
} from '../ports/abonos-de-tarjeta.port';
import { RegistroDeGastosPort } from '../ports/registro-de-gastos.port';
import { CuentaPorMedioPort } from '../ports/cuenta-por-medio.port';
import { AbonoDeTarjetaInvalidoException, DepositoQueSePisaException } from '../../tesoreria.exceptions';

/**
 * El abono es UNA operación de dos partes (transferencia + gasto) en dos
 * módulos, sin transacción de base común: la garantía es por COMPENSACIÓN. Acá
 * se prueba justamente eso, con dobles: si el gasto falla después de la
 * transferencia, la transferencia se revierte, los saldos quedan como antes y
 * el error sube.
 */
/** El día de un Date como lo guarda la tabla (local, no UTC). */
const aIso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

describe('RegistrarAbonoTarjetaUseCase', () => {
  let cuentas: InMemoryCuentaRepository;
  let publisher: InMemoryEventPublisher;
  let porCobrar: string;
  let banco: string;

  /** Un registro de abonos en memoria: lo justo para la idempotencia y el estado. */
  class AbonosEnMemoria implements AbonosDeTarjetaPort {
    readonly filas: AbonoDeTarjeta[] = [];
    /** La hora del reclamo por clave, como la columna `reclamado_en` de la tabla. */
    readonly reclamadoEn = new Map<string, number>();
    async guardar(a: AbonoDeTarjeta) {
      const i = this.filas.findIndex((x) => x.clave === a.clave);
      if (i >= 0) this.filas[i] = a;
      else this.filas.push(a);
    }
    async buscarPorClave(clave: string) {
      return this.filas.find((x) => x.clave === clave) ?? null;
    }
    buscarPorId(id: string) {
      return Promise.resolve(this.filas.find((x) => x.id === id) ?? null);
    }
    marcarAnulado(id: string) {
      const fila = this.filas.find((x) => x.id === id && x.estado === 'registrado');
      if (fila) fila.estado = 'anulado';
      return Promise.resolve(fila !== undefined);
    }
    async listar() {
      return this.filas;
    }
    cubrenElPeriodo(desde: Date, hasta: Date) {
      const d = aIso(desde);
      const h = aIso(hasta);
      return Promise.resolve(
        this.filas.filter((x) => x.desde !== null && x.hasta !== null && x.desde <= h && x.hasta >= d && x.estado !== 'revertido'),
      );
    }
    // El claim, como el único (tenant, clave) de la base: entra una sola vez.
    async reclamar(a: AbonoDeTarjeta) {
      if (this.filas.some((x) => x.clave === a.clave)) return false;
      this.filas.push(a);
      this.reclamadoEn.set(a.clave, Date.now());
      return true;
    }
    // Como el UPDATE condicional del adapter: solo el reclamo VENCIDO se
    // retoma, y quien lo retoma refresca la hora.
    async retomar(clave: string, antiguedadSeg: number) {
      const fila = this.filas.find((x) => x.clave === clave && x.estado === 'en-curso');
      if (fila === undefined) return false;
      const desde = this.reclamadoEn.get(clave) ?? 0;
      if (Date.now() - desde < antiguedadSeg * 1000) return false;
      this.reclamadoEn.set(clave, Date.now());
      return true;
    }
    async liberar(clave: string, abonoId: string) {
      const i = this.filas.findIndex(
        (x) => x.clave === clave && x.id === abonoId && x.estado === 'en-curso',
      );
      if (i >= 0) this.filas.splice(i, 1);
    }
    /** El "pasó el rato": envejece el reclamo sin tocar relojes globales. */
    envejecerReclamo(clave: string, segundos: number) {
      this.reclamadoEn.set(clave, Date.now() - segundos * 1000);
    }
  }

  const conciliacionQueVende = (debito: number, credito: number): ConciliacionDeTarjetaPort => ({
    vendidoConTarjeta: async () => ({ debito, credito }),
    vendidoConTarjetaPorDia: () => Promise.resolve([]),
    comisionesRegistradas: async () => 0,
  });

  /** Un módulo de compras de mentira: recuerda las categorías y los gastos, y puede fallar a pedido. */
  class ComprasDeMentira implements RegistroDeGastosPort {
    categorias = new Map<string, string>();
    gastos: Array<{ id: string; categoriaId: string; monto: number; cuentaId: string; descripcion: string }> = [];
    fallar = false;
    async asegurarCategoria(nombre: string) {
      if (!this.categorias.has(nombre)) this.categorias.set(nombre, UniqueEntityId.crear().toString());
      return { id: this.categorias.get(nombre)! };
    }
    async registrarGasto(input: {
      categoriaId: string;
      monto: number;
      cuentaId: string;
      descripcion: string;
      claveIdempotencia?: string;
    }) {
      if (this.fallar) throw new Error('compras está caído');
      // Como el adapter real: con clave el id se DERIVA y guardar es upsert
      // por PK — el mismo acto no puede producir dos gastos.
      const id = input.claveIdempotencia
        ? UniqueEntityId.derivado(input.claveIdempotencia).toString()
        : UniqueEntityId.crear().toString();
      const existente = this.gastos.findIndex((g) => g.id === id);
      const fila = { ...input, id };
      if (existente >= 0) this.gastos[existente] = fila;
      else this.gastos.push(fila);
      return { id };
    }
    anulados: string[] = [];
    anularGasto(id: string) {
      this.anulados.push(id);
      return Promise.resolve();
    }
    listarCategorias() {
      return Promise.resolve([...this.categorias.entries()].map(([nombre, id]) => ({ id, nombre })));
    }
  }

  const cuentaPorMedio: CuentaPorMedioPort = {
    resolver: async () => UniqueEntityId.desde(porCobrar),
  };

  const saldo = async (id: string) => (await cuentas.buscarPorId(UniqueEntityId.desde(id)))!.saldo.pesos;

  beforeEach(async () => {
    const movimientos = new InMemoryMovimientoCuentaRepository();
    cuentas = new InMemoryCuentaRepository(movimientos);
    publisher = new InMemoryEventPublisher();
    const crear = new CrearCuentaUseCase(cuentas, publisher);
    porCobrar = (await crear.execute({ nombre: 'Transbank por cobrar', tipo: 'billetera_digital', saldoInicial: 100000 })).id;
    banco = (await crear.execute({ nombre: 'Banco', tipo: 'banco', saldoInicial: 0 })).id;
  });

  it('C4-CA1: abono $98.100 conciliando $100.000 → transfiere $98.100 al banco y registra $1.900 de comisión como gasto contra "por cobrar"', async () => {
    const compras = new ComprasDeMentira();
    const abonos = new AbonosEnMemoria();
    const uc = new RegistrarAbonoTarjetaUseCase(cuentas, cuentaPorMedio, conciliacionQueVende(60000, 40000), compras, abonos, publisher);

    const salida = await uc.execute({
      montoAbonado: 98100,
      fecha: new Date(2026, 7, 18),
      desde: new Date(2026, 7, 14),
      hasta: new Date(2026, 7, 15),
      destinoId: banco,
      clave: 'abono-1',
    });

    // La transferencia movió lo abonado. La comisión NO va en la transferencia:
    // la resta el gasto por su propio camino (acá, el doble solo la anota).
    expect(await saldo(porCobrar)).toBe(100000 - 98100);
    expect(await saldo(banco)).toBe(98100);
    expect(compras.gastos).toEqual([
      expect.objectContaining({ monto: 1900, cuentaId: porCobrar, descripcion: 'Comisión de la máquina de tarjetas 14-08-2026 al 15-08-2026' }),
    ]);
    expect(compras.categorias.has('Comisiones de tarjeta')).toBe(true);
    expect(salida.abono).toMatchObject({ montoAbonado: 98100, montoConciliado: 100000, comision: 1900, estado: 'registrado' });

    // Reintentar con la misma clave no duplica nada.
    const otraVez = await uc.execute({ montoAbonado: 98100, fecha: new Date('2026-08-18'), destinoId: banco, clave: 'abono-1' });
    expect(otraVez.abono.id).toBe(salida.abono.id);
    expect(await saldo(banco)).toBe(98100);
    expect(compras.gastos).toHaveLength(1);
  });

  it('si el gasto falla después de la transferencia, la transferencia se REVIERTE, los saldos quedan como antes y el error sube', async () => {
    const compras = new ComprasDeMentira();
    compras.fallar = true;
    const abonos = new AbonosEnMemoria();
    const uc = new RegistrarAbonoTarjetaUseCase(cuentas, cuentaPorMedio, conciliacionQueVende(100000, 0), compras, abonos, publisher);

    await expect(
      uc.execute({
        montoAbonado: 98100,
        fecha: new Date('2026-08-18'),
        montoConciliado: 100000,
        destinoId: banco,
        clave: 'abono-caido',
      }),
    ).rejects.toThrow('compras está caído');

    expect(await saldo(porCobrar)).toBe(100000);
    expect(await saldo(banco)).toBe(0);
    // Queda la huella: el intento se registró como revertido, y con la misma
    // clave no se reintenta a ciegas.
    expect(abonos.filas[0]).toMatchObject({ clave: 'abono-caido', estado: 'revertido' });
    compras.fallar = false;
    await expect(
      uc.execute({ montoAbonado: 98100, fecha: new Date('2026-08-18'), destinoId: banco, clave: 'abono-caido' }),
    ).rejects.toBeInstanceOf(AbonoDeTarjetaInvalidoException);
  });

  it('sin período ni monto conciliado, transfiere lo abonado y no registra comisión (C4-RN3)', async () => {
    const compras = new ComprasDeMentira();
    const uc = new RegistrarAbonoTarjetaUseCase(cuentas, cuentaPorMedio, conciliacionQueVende(0, 0), compras, new AbonosEnMemoria(), publisher);

    const salida = await uc.execute({ montoAbonado: 98100, fecha: new Date('2026-08-18'), destinoId: banco });

    expect(await saldo(banco)).toBe(98100);
    expect(compras.gastos).toEqual([]);
    expect(salida.abono.comision).toBeNull();
  });

  it('C4-RN4: un abono mayor que el saldo de "por cobrar" se rechaza y los saldos quedan intactos', async () => {
    const compras = new ComprasDeMentira();
    const uc = new RegistrarAbonoTarjetaUseCase(cuentas, cuentaPorMedio, conciliacionQueVende(0, 0), compras, new AbonosEnMemoria(), publisher);

    await expect(uc.execute({ montoAbonado: 150000, fecha: new Date('2026-08-18'), destinoId: banco })).rejects.toThrow(
      /Transbank por cobrar tiene \$100\.000/,
    );
    expect(await saldo(porCobrar)).toBe(100000);
    expect(await saldo(banco)).toBe(0);
    expect(compras.gastos).toEqual([]);
  });

  // Auditoría del front del 12-11 (S23): la cajera cuenta a ciegas, pero un
  // depósito imposible "desde la caja" le contestaba cuánto había en el cajón.
  it('un depósito que no alcanza desde el cajón no dice cuánto hay en el cajón', async () => {
    const cajon = (await new CrearCuentaUseCase(cuentas, publisher).execute({ nombre: 'Caja', tipo: 'caja', saldoInicial: 10000 })).id;
    const uc = new RegistrarAbonoTarjetaUseCase(cuentas, cuentaPorMedio, conciliacionQueVende(0, 0), new ComprasDeMentira(), new AbonosEnMemoria(), publisher);

    const error = await uc
      .execute({ montoAbonado: 999999999, fecha: new Date('2026-08-18'), origenId: cajon, destinoId: banco })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AbonoDeTarjetaInvalidoException);
    expect((error as Error).message).not.toContain('10.000');
    expect((error as Error).message).toMatch(/no alcanza/);
    expect(await saldo(cajon)).toBe(10000);
  });

  it('un abono mayor que lo conciliado se rechaza: no puede haber comisión negativa', async () => {
    const uc = new RegistrarAbonoTarjetaUseCase(cuentas, cuentaPorMedio, conciliacionQueVende(50000, 0), new ComprasDeMentira(), new AbonosEnMemoria(), publisher);
    await expect(
      uc.execute({ montoAbonado: 60000, fecha: new Date('2026-08-18'), desde: new Date('2026-08-14'), hasta: new Date('2026-08-15'), destinoId: banco }),
    ).rejects.toThrow(/no puede ser mayor que lo vendido/);
  });

  /**
   * P5: LA CLAVE SE RECLAMA ANTES DE MOVER PLATA. Dos llamadas verdaderamente
   * en paralelo con la misma clave pasaban las dos el `buscarPorClave` en null
   * y la comisión se registraba DOS veces (la transferencia la salvaba su
   * propia idempotencia). Con el claim, una gana; la otra devuelve lo ya
   * registrado o avisa que está en curso — y la comisión queda UNA.
   */
  it('dos llamadas en paralelo con la misma clave dejan UNA transferencia y UNA comisión', async () => {
    const compras = new ComprasDeMentira();
    const abonos = new AbonosEnMemoria();
    const uc = new RegistrarAbonoTarjetaUseCase(cuentas, cuentaPorMedio, conciliacionQueVende(0, 0), compras, abonos, publisher);
    const llamada = () =>
      uc
        .execute({ montoAbonado: 90000, fecha: new Date('2026-08-18'), montoConciliado: 100000, destinoId: banco, clave: 'paralela' })
        .then((r) => ({ ok: true as const, r }))
        .catch((e) => ({ ok: false as const, e }));

    const [a, b] = await Promise.all([llamada(), llamada()]);

    // Al menos una entra; la otra, o devuelve el mismo abono o rebota con "en curso".
    expect([a, b].some((x) => x.ok)).toBe(true);
    for (const x of [a, b]) {
      if (!x.ok) expect(x.e).toBeInstanceOf(AbonoDeTarjetaInvalidoException);
    }
    expect(await saldo(porCobrar)).toBe(100000 - 90000);
    expect(await saldo(banco)).toBe(90000);
    expect(compras.gastos).toHaveLength(1);
    expect(abonos.filas).toHaveLength(1);
  });

  /**
   * EL CORTE A MITAD DE CAMINO (el caso más probable, sin concurrencia): el
   * proceso murió después de registrar la comisión y antes de completar el
   * abono. El reclamo quedó 'en-curso'; reintentar con la misma clave COMPLETA
   * (deja el abono registrado con su gasto) sin duplicar comisión ni
   * transferencia — el gasto deriva su id de la clave, así que es el mismo.
   */
  it('retomar un abono que quedó en-curso completa sin duplicar la comisión', async () => {
    const compras = new ComprasDeMentira();
    const abonos = new AbonosEnMemoria();
    const uc = new RegistrarAbonoTarjetaUseCase(cuentas, cuentaPorMedio, conciliacionQueVende(0, 0), compras, abonos, publisher);
    const entrada = { montoAbonado: 90000, fecha: new Date('2026-08-18'), montoConciliado: 100000, destinoId: banco, clave: 'cortada' };
    await uc.execute(entrada);
    // El "crash": la fila vuelve al estado del reclamo, como si el proceso
    // hubiera muerto antes de `guardar(registrado)`. Y pasó el rato: el
    // reclamo está MUERTO, que es la única condición para retomarlo.
    abonos.filas[0] = { ...abonos.filas[0], estado: 'en-curso', gastoId: null };
    abonos.envejecerReclamo('cortada', RECLAMO_DE_ABONO_VIVO_SEG + 1);

    const otraVez = await uc.execute(entrada);

    expect(otraVez.abono.estado).toBe('registrado');
    expect(otraVez.abono.gastoId).not.toBeNull();
    expect(compras.gastos).toHaveLength(1);
    expect(await saldo(porCobrar)).toBe(100000 - 90000);
    expect(await saldo(banco)).toBe(90000);
  });

  /**
   * EL DUPLICADO MÁS COMÚN, el que el claim solo no cubría: el segundo toque
   * del doble clic llega cuando el reclamo del primero YA ESTÁ escrito y
   * visible. Antes entraba por la puerta de "retomar lo que quedó a medias" y
   * corría el flujo entero en paralelo con el dueño; ahora ve un reclamo VIVO
   * y se le pide esperar.
   */
  it('el segundo toque no retoma un reclamo VIVO: avisa que se está registrando en otra pantalla', async () => {
    const compras = new ComprasDeMentira();
    const abonos = new AbonosEnMemoria();
    const uc = new RegistrarAbonoTarjetaUseCase(cuentas, cuentaPorMedio, conciliacionQueVende(0, 0), compras, abonos, publisher);
    const entrada = { montoAbonado: 90000, fecha: new Date('2026-08-18'), montoConciliado: 100000, destinoId: banco, clave: 'doble-clic' };
    // El estado exacto que deja el primer request mientras trabaja: reclamo
    // recién puesto, plata todavía sin mover.
    expect(await abonos.reclamar({ ...(await abonoDeReclamo('doble-clic')), estado: 'en-curso' })).toBe(true);

    await expect(uc.execute(entrada)).rejects.toThrow(/ya se está registrando en otra pantalla/);

    // Y nada se movió: ni transferencia ni comisión.
    expect(await saldo(porCobrar)).toBe(100000);
    expect(await saldo(banco)).toBe(0);
    expect(compras.gastos).toEqual([]);
  });

  /**
   * LA OTRA MITAD: el que rebota no puede soltar el reclamo del que sigue
   * trabajando. Antes `liberar` borraba por (tenant, clave) a secas, así que
   * el segundo request —al fallar su validación— dejaba la clave libre y un
   * tercero podía arrancar en paralelo con el dueño original.
   */
  it('liberar solo borra el reclamo PROPIO: el de otro request queda intacto', async () => {
    const abonos = new AbonosEnMemoria();
    const delDueño = { ...(await abonoDeReclamo('compartida')), estado: 'en-curso' as const };
    expect(await abonos.reclamar(delDueño)).toBe(true);

    // Un id ajeno (el que habría generado el segundo request) no borra nada.
    await abonos.liberar('compartida', UniqueEntityId.crear().toString());
    expect(abonos.filas).toHaveLength(1);

    // El dueño sí suelta el suyo.
    await abonos.liberar('compartida', delDueño.id);
    expect(abonos.filas).toHaveLength(0);
  });

  /** El reclamo tal como lo escribe el use case antes de mover plata. */
  async function abonoDeReclamo(clave: string): Promise<AbonoDeTarjeta> {
    return {
      id: UniqueEntityId.crear().toString(),
      clave,
      fecha: '2026-08-18',
      montoAbonado: 90000,
      montoConciliado: 100000,
      comision: 10000,
      desde: null,
      hasta: null,
      medio: 'ambos',
      origenId: porCobrar,
      destinoId: banco,
      gastoId: null,
      estado: 'en-curso',
    };
  }

  it('un rechazo ANTES de mover plata suelta el reclamo: la misma clave sirve al reintento corregido', async () => {
    const compras = new ComprasDeMentira();
    const abonos = new AbonosEnMemoria();
    const uc = new RegistrarAbonoTarjetaUseCase(cuentas, cuentaPorMedio, conciliacionQueVende(0, 0), compras, abonos, publisher);
    // Más de lo que hay en "por cobrar": rebota adentro del lock, sin mover nada.
    await expect(
      uc.execute({ montoAbonado: 150000, fecha: new Date('2026-08-18'), destinoId: banco, clave: 'corregible' }),
    ).rejects.toThrow(/tiene \$100\.000/);
    expect(abonos.filas).toHaveLength(0); // el reclamo no quedó pegado
    // El reintento corregido, con la MISMA clave, entra.
    const corregido = await uc.execute({ montoAbonado: 90000, fecha: new Date('2026-08-18'), destinoId: banco, clave: 'corregible' });
    expect(corregido.abono.estado).toBe('registrado');
    expect(await saldo(banco)).toBe(90000);
  });

  it('la categoría "Comisiones de tarjeta" se crea la primera vez y se reusa: dos abonos, una sola categoría', async () => {
    const compras = new ComprasDeMentira();
    const uc = new RegistrarAbonoTarjetaUseCase(cuentas, cuentaPorMedio, conciliacionQueVende(0, 0), compras, new AbonosEnMemoria(), publisher);
    await uc.execute({ montoAbonado: 40000, fecha: new Date('2026-08-18'), montoConciliado: 41000, destinoId: banco, clave: 'a' });
    await uc.execute({ montoAbonado: 40000, fecha: new Date('2026-08-19'), montoConciliado: 41000, destinoId: banco, clave: 'b' });
    expect(compras.categorias.size).toBe(1);
    expect(compras.gastos).toHaveLength(2);
    expect(new Set(compras.gastos.map((g) => g.categoriaId)).size).toBe(1);
  });

  /**
   * LA MÁQUINA DEPOSITA EL DÉBITO APARTE. Antes el depósito se comparaba contra
   * débito MÁS crédito del período: un depósito solo de débito anotaba como
   * comisión todo el crédito que todavía no llegaba.
   */
  it('un depósito solo de débito se concilia contra lo vendido con débito, no contra débito más crédito', async () => {
    const compras = new ComprasDeMentira();
    const uc = new RegistrarAbonoTarjetaUseCase(cuentas, cuentaPorMedio, conciliacionQueVende(60000, 40000), compras, new AbonosEnMemoria(), publisher);

    const salida = await uc.execute({
      montoAbonado: 58860,
      fecha: new Date(2026, 7, 18),
      desde: new Date(2026, 7, 17),
      hasta: new Date(2026, 7, 17),
      medio: 'debito',
      destinoId: banco,
      clave: 'solo-debito',
    });

    expect(salida.abono).toMatchObject({ medio: 'debito', montoConciliado: 60000, comision: 1140 });
    expect(compras.gastos).toEqual([
      expect.objectContaining({ monto: 1140, descripcion: 'Comisión de la máquina de tarjetas 17-08-2026 al 17-08-2026 con débito' }),
    ]);
  });

  it('el de crédito, contra lo vendido con crédito; y sin decir el medio, los dos juntos como siempre', async () => {
    const compras = new ComprasDeMentira();
    const uc = new RegistrarAbonoTarjetaUseCase(cuentas, cuentaPorMedio, conciliacionQueVende(30000, 20000), compras, new AbonosEnMemoria(), publisher);
    const dia = { fecha: new Date(2026, 7, 18), desde: new Date(2026, 7, 14), hasta: new Date(2026, 7, 14), destinoId: banco };

    const credito = await uc.execute({ ...dia, montoAbonado: 19500, medio: 'credito', clave: 'c' });
    const juntos = await uc.execute({ ...dia, desde: new Date(2026, 7, 13), hasta: new Date(2026, 7, 13), montoAbonado: 49000, clave: 'j' });

    expect(credito.abono).toMatchObject({ medio: 'credito', montoConciliado: 20000, comision: 500 });
    expect(juntos.abono).toMatchObject({ medio: 'ambos', montoConciliado: 50000, comision: 1000 });
  });

  /**
   * DOS DEPÓSITOS SOBRE LOS MISMOS DÍAS contaban la comisión dos veces: cada
   * uno conciliaba contra todo lo vendido en su período.
   */
  it('un depósito que pisa días ya cubiertos con el mismo medio se rechaza, sin mover plata', async () => {
    const compras = new ComprasDeMentira();
    const uc = new RegistrarAbonoTarjetaUseCase(cuentas, cuentaPorMedio, conciliacionQueVende(30000, 0), compras, new AbonosEnMemoria(), publisher);
    await uc.execute({ montoAbonado: 29400, fecha: new Date(2026, 7, 18), desde: new Date(2026, 7, 14), hasta: new Date(2026, 7, 15), destinoId: banco, clave: 'primero' });

    await expect(
      uc.execute({ montoAbonado: 29400, fecha: new Date(2026, 7, 19), desde: new Date(2026, 7, 15), hasta: new Date(2026, 7, 16), destinoId: banco, clave: 'segundo' }),
    ).rejects.toThrow('Esos días ya los cubre el depósito del 18-08-2026 (del 14-08-2026 al 15-08-2026)');
    expect(compras.gastos).toHaveLength(1);
    expect(await saldo(banco)).toBe(29400);
  });

  it('el de débito y el de crédito del mismo día conviven; dos de débito no', async () => {
    const uc = new RegistrarAbonoTarjetaUseCase(cuentas, cuentaPorMedio, conciliacionQueVende(30000, 20000), new ComprasDeMentira(), new AbonosEnMemoria(), publisher);
    const dia = { fecha: new Date(2026, 7, 18), desde: new Date(2026, 7, 17), hasta: new Date(2026, 7, 17), destinoId: banco };

    await uc.execute({ ...dia, montoAbonado: 29400, medio: 'debito', clave: 'deb' });
    await expect(uc.execute({ ...dia, montoAbonado: 19500, medio: 'credito', clave: 'cre' })).resolves.toBeDefined();
    await expect(uc.execute({ ...dia, montoAbonado: 1000, medio: 'debito', clave: 'deb-2' })).rejects.toBeInstanceOf(
      DepositoQueSePisaException,
    );
  });

  /**
   * EL CRÉDITO SALE DE LA CUENTA DEL CRÉDITO: sin decir la cuenta de origen,
   * el depósito de crédito vaciaba la del débito (otra máquina, otro "por
   * cobrar") y el crédito quedaba por cobrar para siempre.
   */
  describe('sin decir de qué cuenta sale', () => {
    let creditoPorCobrar: string;
    const porMedio: CuentaPorMedioPort = {
      resolver: (medio: string) => Promise.resolve(UniqueEntityId.desde(medio === 'credito' ? creditoPorCobrar : porCobrar)),
    };

    beforeEach(async () => {
      creditoPorCobrar = (
        await new CrearCuentaUseCase(cuentas, publisher).execute({ nombre: 'Crédito por cobrar', tipo: 'billetera_digital', saldoInicial: 50000 })
      ).id;
    });

    it('el de crédito sale de la cuenta configurada para el crédito, y la del débito no se toca', async () => {
      const uc = new RegistrarAbonoTarjetaUseCase(cuentas, porMedio, conciliacionQueVende(0, 0), new ComprasDeMentira(), new AbonosEnMemoria(), publisher);

      const salida = await uc.execute({ montoAbonado: 19500, fecha: new Date(2026, 7, 18), medio: 'credito', destinoId: banco, clave: 'cre' });

      expect(salida.abono.origenId).toBe(creditoPorCobrar);
      expect(await saldo(creditoPorCobrar)).toBe(30500);
      expect(await saldo(porCobrar)).toBe(100000);
    });

    it('los dos juntos con el débito y el crédito en cuentas distintas se rechaza sin mover plata', async () => {
      const uc = new RegistrarAbonoTarjetaUseCase(cuentas, porMedio, conciliacionQueVende(0, 0), new ComprasDeMentira(), new AbonosEnMemoria(), publisher);

      await expect(
        uc.execute({ montoAbonado: 1000, fecha: new Date(2026, 7, 18), destinoId: banco, clave: 'juntos' }),
      ).rejects.toThrow('anota el depósito del débito y el del crédito por separado');
      expect(await saldo(banco)).toBe(0);
    });
  });
});
