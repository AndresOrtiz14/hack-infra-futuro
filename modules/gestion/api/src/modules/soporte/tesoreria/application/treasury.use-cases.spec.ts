import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { InMemoryCuentaRepository } from '../infrastructure/persistence/in-memory/in-memory-cuenta.repository';
import { InMemoryMovimientoCuentaRepository } from '../infrastructure/persistence/in-memory/in-memory-movimiento-cuenta.repository';
import { InMemoryCobroRepository } from '../infrastructure/persistence/in-memory/in-memory-cobro.repository';
import { InMemoryCierreCajaRepository } from '../infrastructure/persistence/in-memory/in-memory-cierre-caja.repository';
import { InMemoryCategoriaDeCajaRepository } from '../infrastructure/persistence/in-memory/in-memory-categoria-de-caja.repository';
import { InMemoryDestinoPorMedioRepository } from '../infrastructure/persistence/in-memory/in-memory-destino-por-medio.repository';
import { InMemoryDesactivacionDeCuenta } from '../infrastructure/persistence/in-memory/in-memory-desactivacion-de-cuenta';
import { InMemoryAperturaDeCaja } from '../infrastructure/persistence/in-memory/in-memory-apertura-de-caja';
import {
  CuentaConSaldoException,
  CuentaEsDestinoDeMedioException,
  ImputacionExcedePendienteException,
  CobroSinImputacionesException,
  CierreYaCerradoException,
  BilletajeInvalidoException,
  ClaveIncorrectaException,
  CuentaNoEsCajaException,
  CuentaConTurnoAbiertoException,
  CuentaNoEncontradaException,
  CierreCajaNoEncontradoException,
  CierreNoEsElUltimoException,
  MotivoObligatorioException,
  RetiroInvalidoException,
  HayVentasSinCobroException,
} from '../tesoreria.exceptions';
import { AjustarSaldoDeCuentaUseCase } from './cuenta/ajustar-saldo-de-cuenta.use-case';
import { AnularAjusteDeCuentaUseCase } from './cuenta/anular-ajuste-de-cuenta.use-case';
import { CajaCerradaEvent } from '../domain/events/caja-cerrada.event';
import { CierreCaja } from '../domain/entities/cierre-caja.entity';
import { ResumenCierre } from '../domain/value-objects/resumen-cierre.vo';
import { CrearCuentaUseCase } from './cuenta/crear-cuenta.use-case';
import { AplicarMovimientoCuentaUseCase } from './cuenta/aplicar-movimiento-cuenta.use-case';
import { DesactivarCuentaUseCase } from './cuenta/desactivar-cuenta.use-case';
import { ConsultarCuentaUseCase } from './cuenta/consultar-cuenta.use-case';
import { RegistrarCobroUseCase } from './cobro/registrar-cobro.use-case';
import { AnularCobroUseCase } from './cobro/anular-cobro.use-case';
import { AbrirCajaUseCase } from './cierre-caja/abrir-caja.use-case';
import { CerrarCajaUseCase } from './cierre-caja/cerrar-caja.use-case';
import { VentasSinCobroPort } from './ports/ventas-sin-cobro.port';
import { ConsultarArqueoUseCase } from './cierre-caja/consultar-arqueo.use-case';
import { ArqueoCalculado, ArqueoDeCajaPort } from './ports/arqueo-de-caja.port';
import { ListarCuentasActivasUseCase } from './cuenta/listar-cuentas-activas.use-case';
import { ElegirCuentaPrincipalUseCase } from './cuenta/elegir-cuenta-principal.use-case';
import { EliminarCuentaUseCase } from './cuenta/eliminar-cuenta.use-case';
import { ConfirmacionDeIdentidadPort } from './ports/confirmacion-de-identidad.port';
import { ReabrirCierreUseCase } from './cierre-caja/reabrir-cierre.use-case';

describe('Treasury · casos de uso', () => {
  let cuentas: InMemoryCuentaRepository;
  let movimientosCuenta: InMemoryMovimientoCuentaRepository;
  let cobros: InMemoryCobroRepository;
  let cierres: InMemoryCierreCajaRepository;
  let categorias: InMemoryCategoriaDeCajaRepository;
  let destinos: InMemoryDestinoPorMedioRepository;
  let desactivacion: InMemoryDesactivacionDeCuenta;
  let publisher: InMemoryEventPublisher;

  beforeEach(() => {
    // El kardex se le pasa a la cuenta: es el único que lo escribe, dentro de
    // `aplicarMovimientoAtomico`. Construirlos por separado dejaría al test
    // leyendo un kardex distinto del que se escribe.
    movimientosCuenta = new InMemoryMovimientoCuentaRepository();
    cuentas = new InMemoryCuentaRepository(movimientosCuenta);
    cobros = new InMemoryCobroRepository();
    cierres = new InMemoryCierreCajaRepository();
    categorias = new InMemoryCategoriaDeCajaRepository();
    destinos = new InMemoryDestinoPorMedioRepository();
    desactivacion = new InMemoryDesactivacionDeCuenta(cuentas, cierres, destinos);
    publisher = new InMemoryEventPublisher();
  });

  const crearCuenta = (saldoInicial?: number) =>
    new CrearCuentaUseCase(cuentas, publisher).execute({ nombre: 'Caja', tipo: 'caja', saldoInicial });

  /** La apertura atómica, con el reloj inyectable para fechar el turno a voluntad. */
  const abrirCaja = (cuentaId: string, fecha = new Date()) =>
    new AbrirCajaUseCase(new InMemoryAperturaDeCaja(cuentas, cierres, () => fecha)).execute({ cuentaId });

  describe('Cuenta', () => {
    it('crea la cuenta y publica cuenta.creada', async () => {
      const { id } = await crearCuenta(1000);
      // La cuenta nace en $0 y el saldo inicial entra como un movimiento más:
      // por eso son dos eventos y no uno.
      expect(publisher.nombres).toEqual(['cuenta.creada', 'cuenta.movimiento_aplicado']);
      expect((await new ConsultarCuentaUseCase(cuentas, categorias).execute({ id }))?.saldo).toBe(1000);
    });

    it('sin saldo inicial no hay movimiento de apertura', async () => {
      const { id } = await crearCuenta();
      expect(publisher.nombres).toEqual(['cuenta.creada']);
      expect(await movimientosCuenta.listarPorCuenta(UniqueEntityId.desde(id))).toHaveLength(0);
    });

    /**
     * T8 — el saldo inicial tiene que dejar su fila de kardex, como cualquier
     * otro peso que entra. Sin ella la cuenta arranca con un monto que ninguna
     * línea explica: en la base de desarrollo eso dejó un descuadre de exactamente
     * $50.000 entre `saldo_actual` (102.770) y la suma del kardex (52.770).
     */
    it('crear con saldo inicial deja su fila de apertura en el kardex', async () => {
      const { id } = await crearCuenta(50000);

      const kardex = await movimientosCuenta.listarPorCuenta(UniqueEntityId.desde(id));
      expect(kardex).toHaveLength(1);
      expect(kardex[0].delta.pesos).toBe(50000);
      expect(kardex[0].saldoResultante.pesos).toBe(50000);
      expect(kardex[0].referenciaId).toBe(`apertura:${id}`);

      // El invariante de negocio: el saldo es exactamente lo que el kardex explica.
      const saldo = (await new ConsultarCuentaUseCase(cuentas, categorias).execute({ id }))?.saldo;
      expect(saldo).toBe(kardex.reduce((suma, m) => suma + m.delta.pesos, 0));
    });

    it('aplicar un movimiento negativo bajo cero publica cuenta.en_descubierto', async () => {
      const { id } = await crearCuenta(0);
      publisher.limpiar();
      await new AplicarMovimientoCuentaUseCase(cuentas, movimientosCuenta, publisher).execute({
        cuentaId: id,
        delta: -500,
        concepto: 'retiro',
      });
      expect(publisher.nombres).toContain('cuenta.movimiento_aplicado');
      expect(publisher.nombres).toContain('cuenta.en_descubierto');
      expect((await new ConsultarCuentaUseCase(cuentas, categorias).execute({ id }))?.saldo).toBe(-500);
    });

    it('es idempotente por referenciaId: reentregar el mismo movimiento no lo aplica dos veces', async () => {
      const { id } = await crearCuenta(1000);
      publisher.limpiar();
      const aplicar = new AplicarMovimientoCuentaUseCase(cuentas, movimientosCuenta, publisher);
      await aplicar.execute({ cuentaId: id, delta: -300, concepto: 'Pago compra f-1', referenciaId: 'compra:f-1' });
      await aplicar.execute({ cuentaId: id, delta: -300, concepto: 'Pago compra f-1', referenciaId: 'compra:f-1' });
      expect((await new ConsultarCuentaUseCase(cuentas, categorias).execute({ id }))?.saldo).toBe(700);
      expect(publisher.nombres).toEqual(['cuenta.movimiento_aplicado']);
    });

    it('no desactiva una cuenta con saldo distinto de cero', async () => {
      const { id } = await crearCuenta(1000);
      await expect(new DesactivarCuentaUseCase(desactivacion, { confirmar: () => Promise.resolve(true) }, cuentas).execute({ cuentaId: id, clave: 'x' })).rejects.toThrow(
        CuentaConSaldoException,
      );
    });

    /**
     * El cajón vacío NO alcanza para sacar la caja: lo que bloquea el local es
     * el TURNO abierto, y un turno sobre $0 bloquea igual. Sin esta regla, la
     * caja se iba con el turno vivo, el local no podía volver a abrir y ese
     * turno ya no se veía en ninguna pantalla.
     */
    it('no desactiva una caja con el turno abierto, aunque esté en $0', async () => {
      const { id } = await crearCuenta(0);
      await abrirCaja(id);
      await expect(new DesactivarCuentaUseCase(desactivacion, { confirmar: () => Promise.resolve(true) }, cuentas).execute({ cuentaId: id, clave: 'x' })).rejects.toThrow(
        CuentaConTurnoAbiertoException,
      );
      expect((await new ConsultarCuentaUseCase(cuentas, categorias).execute({ id }))?.activa).toBe(true);
    });

    /**
     * LA VERIFICACIÓN INVERSA DEL 23-08: una caja que es DESTINO de un medio
     * no se apaga. Sin esta regla, el mapa quedaba apuntando a una caja muerta
     * y cada cobro por ese medio quedaba "pagado" sin entrar a ninguna caja
     * ($53.391 en 15 cobros en un cliente real). El error nombra el medio.
     */
    it('no desactiva una caja que es destino de un medio, y el error nombra el medio', async () => {
      const { id } = await crearCuenta(0);
      await destinos.guardar([{ medio: 'efectivo', cuentaId: UniqueEntityId.desde(id) }]);
      await expect(new DesactivarCuentaUseCase(desactivacion, { confirmar: () => Promise.resolve(true) }, cuentas).execute({ cuentaId: id, clave: 'x' })).rejects.toThrow(
        CuentaEsDestinoDeMedioException,
      );
      await expect(new DesactivarCuentaUseCase(desactivacion, { confirmar: () => Promise.resolve(true) }, cuentas).execute({ cuentaId: id, clave: 'x' })).rejects.toThrow(
        /el efectivo/,
      );
      expect((await new ConsultarCuentaUseCase(cuentas, categorias).execute({ id }))?.activa).toBe(true);
      // Reasignado el destino, la desactivación pasa.
      await destinos.guardar([]);
      await new DesactivarCuentaUseCase(desactivacion, { confirmar: () => Promise.resolve(true) }, cuentas).execute({ cuentaId: id, clave: 'x' });
      expect((await new ConsultarCuentaUseCase(cuentas, categorias).execute({ id }))?.activa).toBe(false);
    });
  });

  describe('acciones de dueño sobre las cuentas (confirman con clave)', () => {
    /**
     * La identidad de mentira: acepta una sola clave, como la real. La regla
     * es "clave de un ADMIN activo", da igual quién esté logueado: por eso el
     * puerto no recibe usuario.
     */
    const identidadQueAcepta = (claveBuena: string): ConfirmacionDeIdentidadPort => ({
      confirmar: async (clave) => clave === claveBuena,
    });
    const DUEÑO = { clave: 'la-clave' };

    it('la clave mala dice que se pide la de un administrador, no la de la sesión', () => {
      const mensaje = new ClaveIncorrectaException().message;
      expect(mensaje).toMatch(/administrador/);
      expect(mensaje).not.toMatch(/usuario de la sesión/);
    });

    it('LA CLAVE MALA FRENA TODO: ni elimina ni cambia la principal', async () => {
      const { id } = await crearCuenta(0);
      const identidad = identidadQueAcepta('la-clave');
      await expect(
        new EliminarCuentaUseCase(cuentas, identidad, desactivacion).execute({ cuentaId: id, clave: 'otra' }),
      ).rejects.toThrow(ClaveIncorrectaException);
      await expect(
        new ElegirCuentaPrincipalUseCase(cuentas, identidad).execute({ cuentaId: id, clave: 'otra' }),
      ).rejects.toThrow(ClaveIncorrectaException);
      // Y la cuenta sigue como estaba.
      expect((await new ConsultarCuentaUseCase(cuentas, categorias).execute({ id }))?.activa).toBe(true);
    });

    it('UN ID INVENTADO ES 404 CON CUALQUIER CLAVE: la respuesta no dice si la clave era la buena', async () => {
      // Antes la clave se miraba primero: con un id inventado, la clave mala
      // daba "clave incorrecta" y la buena daba "no encontrada". Probar claves
      // contra un id falso servía para saber cuándo se acertó.
      const INVENTADO = '00000000-0000-4000-8000-0000000000aa';
      const identidad = identidadQueAcepta('la-clave');
      let preguntas = 0;
      const identidadQueCuenta: ConfirmacionDeIdentidadPort = {
        confirmar: async (clave) => {
          preguntas += 1;
          return identidad.confirmar(clave);
        },
      };

      for (const clave of ['otra', 'la-clave']) {
        await expect(
          new EliminarCuentaUseCase(cuentas, identidadQueCuenta, desactivacion).execute({ cuentaId: INVENTADO, clave }),
        ).rejects.toThrow(CuentaNoEncontradaException);
        await expect(
          new ElegirCuentaPrincipalUseCase(cuentas, identidadQueCuenta).execute({ cuentaId: INVENTADO, clave }),
        ).rejects.toThrow(CuentaNoEncontradaException);
        await expect(
          new ReabrirCierreUseCase(cierres, identidadQueCuenta, cuentas, movimientosCuenta, publisher).execute({
            cierreId: INVENTADO,
            clave,
            motivo: 'faltó contar el sobre',
          }),
        ).rejects.toThrow(CierreCajaNoEncontradoException);
      }
      // Y la clave ni se probó: tampoco suma intentos contra el tope.
      expect(preguntas).toBe(0);
    });

    it('DESACTIVAR PIDE LA MISMA CLAVE QUE ELIMINAR: con la mala la cuenta sigue activa', async () => {
      const { id } = await crearCuenta(0);
      await expect(
        new DesactivarCuentaUseCase(desactivacion, identidadQueAcepta('la-clave'), cuentas).execute({ cuentaId: id, clave: 'otra' }),
      ).rejects.toThrow(ClaveIncorrectaException);
      expect((await new ConsultarCuentaUseCase(cuentas, categorias).execute({ id }))?.activa).toBe(true);
      await new DesactivarCuentaUseCase(desactivacion, identidadQueAcepta('la-clave'), cuentas).execute({ cuentaId: id, ...DUEÑO });
      expect((await new ConsultarCuentaUseCase(cuentas, categorias).execute({ id }))?.activa).toBe(false);
    });

    it('eliminar desactiva la cuenta y desaparece del listado', async () => {
      const { id } = await crearCuenta(0);
      await new EliminarCuentaUseCase(cuentas, identidadQueAcepta('la-clave'), desactivacion).execute({ cuentaId: id, ...DUEÑO });
      const activas = await new ListarCuentasActivasUseCase(cuentas, categorias).execute();
      expect(activas.find((c) => c.id === id)).toBeUndefined();
    });

    it('no se elimina una cuenta con plata adentro', async () => {
      const { id } = await crearCuenta(5000);
      await expect(
        new EliminarCuentaUseCase(cuentas, identidadQueAcepta('la-clave'), desactivacion).execute({ cuentaId: id, ...DUEÑO }),
      ).rejects.toThrow(CuentaConSaldoException);
    });

    it('A LO MÁS UNA PRINCIPAL: marcar la nueva desmarca la anterior', async () => {
      const { id: primera } = await crearCuenta(0);
      const { id: segunda } = await crearCuenta(0);
      const elegir = new ElegirCuentaPrincipalUseCase(cuentas, identidadQueAcepta('la-clave'));
      await elegir.execute({ cuentaId: primera, ...DUEÑO });
      await elegir.execute({ cuentaId: segunda, ...DUEÑO });
      const activas = await new ListarCuentasActivasUseCase(cuentas, categorias).execute();
      expect(activas.find((c) => c.id === primera)?.esPrincipal).toBe(false);
      expect(activas.find((c) => c.id === segunda)?.esPrincipal).toBe(true);
    });

    it('la principal solo puede ser una caja, no el banco', async () => {
      const { id } = await new CrearCuentaUseCase(cuentas, publisher).execute({ nombre: 'Banco', tipo: 'banco' });
      await expect(
        new ElegirCuentaPrincipalUseCase(cuentas, identidadQueAcepta('la-clave')).execute({ cuentaId: id, ...DUEÑO }),
      ).rejects.toThrow(CuentaNoEsCajaException);
    });

    it('el cajero sin sesión de admin igual puede: lo que autoriza es la CLAVE del jefe', async () => {
      // No hay usuarioId en ningún lado del input: la regla es "clave de un
      // admin activo", tipeada sobre la sesión que sea. El jefe se acerca al
      // mostrador, tipea y listo — sin cerrar la sesión del cajero.
      const { id } = await crearCuenta(0);
      await new EliminarCuentaUseCase(cuentas, identidadQueAcepta('clave-del-jefe'), desactivacion).execute({
        cuentaId: id,
        clave: 'clave-del-jefe',
      });
      expect((await new ConsultarCuentaUseCase(cuentas, categorias).execute({ id }))?.activa).toBe(false);
    });

    it('eliminar la principal le suelta la marca', async () => {
      const { id } = await crearCuenta(0);
      await new ElegirCuentaPrincipalUseCase(cuentas, identidadQueAcepta('la-clave')).execute({ cuentaId: id, ...DUEÑO });
      await new EliminarCuentaUseCase(cuentas, identidadQueAcepta('la-clave'), desactivacion).execute({ cuentaId: id, ...DUEÑO });
      const eliminada = await new ConsultarCuentaUseCase(cuentas, categorias).execute({ id });
      expect(eliminada?.esPrincipal).toBe(false);
    });
  });

  describe('poner o sacar plata de una cuenta (con motivo y anulable)', () => {
    const crearBanco = () => new CrearCuentaUseCase(cuentas, publisher).execute({ nombre: 'Banco', tipo: 'banco', saldoInicial: 100000 });
    const ajustar = () => new AjustarSaldoDeCuentaUseCase(cuentas, cierres, publisher);
    const anular = () => new AnularAjusteDeCuentaUseCase(cuentas, movimientosCuenta, cierres, publisher);
    const saldoDe = async (id: string) => (await cuentas.buscarPorId(UniqueEntityId.desde(id)))!.saldo.pesos;

    it('sin motivo no se mueve nada', async () => {
      const banco = await crearBanco();
      await expect(ajustar().execute({ cuentaId: banco.id, delta: -5000, motivo: '  ' })).rejects.toThrow(MotivoObligatorioException);
      expect(await saldoDe(banco.id)).toBe(100000);
    });

    it('con motivo queda en el kardex con su motivo, y se anula con una reversa (no se borra)', async () => {
      const banco = await crearBanco();
      const r = await ajustar().execute({ cuentaId: banco.id, delta: -5000, motivo: 'comisión del banco', claveDeAjuste: 'k1' });
      expect(r).toEqual({ saldo: 95000, concepto: 'Sacó plata: comisión del banco' });
      // El doble toque con la misma clave es un solo ajuste.
      await ajustar().execute({ cuentaId: banco.id, delta: -5000, motivo: 'comisión del banco', claveDeAjuste: 'k1' });
      expect(await saldoDe(banco.id)).toBe(95000);

      const [mov] = (await movimientosCuenta.listarPorCuenta(UniqueEntityId.desde(banco.id))).filter((m) =>
        m.referenciaId?.startsWith('ajuste-manual:'),
      );
      await anular().execute({ cuentaId: banco.id, movimientoId: mov.id.toString() });
      await anular().execute({ cuentaId: banco.id, movimientoId: mov.id.toString() });
      expect(await saldoDe(banco.id)).toBe(100000);
      const kardex = await movimientosCuenta.listarPorCuenta(UniqueEntityId.desde(banco.id));
      expect(kardex.map((m) => m.concepto)).toEqual(
        expect.arrayContaining(['Sacó plata: comisión del banco', 'Anulado: Sacó plata: comisión del banco']),
      );
    });

    it('en una caja, solo con el turno abierto (así entra al cuadre del turno)', async () => {
      const caja = await crearCuenta(5000);
      await expect(ajustar().execute({ cuentaId: caja.id, delta: 2000, motivo: 'sencillo' })).rejects.toThrow(RetiroInvalidoException);
      await abrirCaja(caja.id);
      await ajustar().execute({ cuentaId: caja.id, delta: 2000, motivo: 'sencillo' });
      expect(await saldoDe(caja.id)).toBe(7000);
    });

    // Auditoría del front del 12-11 (S24): con $10.000 en la caja, "sacó
    // plata" por $1.000.000 la dejaba en -$990.000. El retiro ya lo frenaba.
    it('de una caja no se saca más de lo que hay, y a ciegas no se dice cuánto hay', async () => {
      const caja = await crearCuenta(10000);
      await abrirCaja(caja.id);
      const error = await ajustar()
        .execute({ cuentaId: caja.id, delta: -1000000, motivo: 'se lo llevó el dueño', aCiegas: true })
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(RetiroInvalidoException);
      expect((error as Error).message).not.toContain('10.000');
      expect(await saldoDe(caja.id)).toBe(10000);
      // Lo que hay, sí se puede sacar.
      await ajustar().execute({ cuentaId: caja.id, delta: -10000, motivo: 'al banco' });
      expect(await saldoDe(caja.id)).toBe(0);
    });

    it('solo se anula un "poner o sacar plata", no un cobro ni un gasto', async () => {
      const banco = await crearBanco();
      const [apertura] = await movimientosCuenta.listarPorCuenta(UniqueEntityId.desde(banco.id));
      await expect(anular().execute({ cuentaId: banco.id, movimientoId: apertura.id.toString() })).rejects.toThrow(
        RetiroInvalidoException,
      );
    });
  });

  describe('Cobro', () => {
    const SIN_SALDOS_CONOCIDOS = { pendientePorVenta: async () => new Map<string, number>() };
    // Cuenta explícita en todos estos casos: el puerto no debería intervenir.
    const SIN_RESOLUCION = { resolver: async () => { throw new Error('no debería resolver'); } };
    // La cuenta y las ventas existen y son del cliente: la validación contra
    // la base se prueba en e2e, donde la base existe.
    const CUENTA_DEL_NEGOCIO = { buscarPorId: () => Promise.resolve({ activa: true, nombre: 'Caja' }) } as never;
    const VENTAS_DEL_CLIENTE = { deEseCliente: (_c: string, ids: string[]) => Promise.resolve(new Set(ids.map((i) => i.toLowerCase()))) };

    const registrar = (imputaciones: { ventaId: string; monto: number; saldoPendiente: number }[]) =>
      // Sin saldos conocidos: el caso de uso acepta lo declarado, que es el
      // comportamiento para ventas sin cargo registrado. La validación contra
      // el kardex se prueba en e2e, que es donde el kardex existe.
      new RegistrarCobroUseCase(cobros, publisher, SIN_SALDOS_CONOCIDOS, SIN_RESOLUCION, CUENTA_DEL_NEGOCIO, VENTAS_DEL_CLIENTE).execute({
        clienteId: 'cli-1',
        fecha: new Date('2026-05-01'),
        medioPago: 'efectivo',
        cuentaDestinoId: 'cuenta-1',
        imputaciones,
      });

    it('registra un cobro imputado y publica cobro.registrado', async () => {
      const { total } = await registrar([{ ventaId: 'v1', monto: 3000, saldoPendiente: 5000 }]);
      expect(total).toBe(3000);
      expect(publisher.nombres).toEqual(['cobro.registrado']);
    });

    it('una imputación no puede exceder el saldo pendiente de la venta', async () => {
      await expect(registrar([{ ventaId: 'v1', monto: 6000, saldoPendiente: 5000 }])).rejects.toThrow(
        ImputacionExcedePendienteException,
      );
    });

    it('un cobro sin imputaciones no se puede pagar', async () => {
      await expect(registrar([])).rejects.toThrow(CobroSinImputacionesException);
    });

    it('anula un cobro pagado y publica cobro.anulado', async () => {
      const { id } = await registrar([{ ventaId: 'v1', monto: 3000, saldoPendiente: 5000 }]);
      publisher.limpiar();
      await new AnularCobroUseCase(cobros, publisher).execute({ cobroId: id });
      expect(publisher.nombres).toEqual(['cobro.anulado']);
    });
  });

  describe('CierreCaja', () => {
    /**
     * El arqueo de mentira: lo que el kardex y las ventas dirían. El caso de
     * uso ya no recibe totales del cliente — los calcula por este puerto.
     */
    const arqueoQueDice = (parcial: Partial<ArqueoCalculado> = {}): ArqueoDeCajaPort => ({
      calcular: async () => ({
        entradas: 10000,
        salidas: 2000,
        entradasEfectivo: 10000,
        salidasEfectivo: 2000,
        otrosMedios: 0,
        deltaTotal: 8000,
        ventasDelDia: 8000,
        porMedio: [],
        detalle: [],
        ...parcial,
      }),
    });

    /** Abre la caja de una cuenta REAL con $5.000, como en el mostrador. */
    const abrirCajaConCincoLucas = async (fecha = new Date('2026-05-01')) => {
      const cuenta = await crearCuenta(5000);
      const { id, saldoAlAbrir } = await abrirCaja(cuenta.id, fecha);
      return { cierreId: id, cuentaId: cuenta.id, saldoAlAbrir };
    };

    it('cierra la caja del día y publica caja.cerrada; no se reabre', async () => {
      const { cierreId } = await abrirCajaConCincoLucas();
      const cerrar = new CerrarCajaUseCase(cierres, cuentas, arqueoQueDice(), publisher);
      const cierre = { cierreId, contado: 13000, fecha: new Date('2026-05-01T22:00:00Z') };
      const { descuadre } = await cerrar.execute(cierre);
      // 5000 al abrir + 10000 en efectivo − 2000 de egresos = 13000 contados.
      expect(descuadre).toBe(0);
      expect(publisher.nombres).toContain('caja.cerrada');
      await expect(cerrar.execute(cierre)).rejects.toThrow(CierreYaCerradoException);
    });

    describe('con ventas del turno sin cobro (02-12-2026)', () => {
      const conPendientes = (cantidad: number, pendiente: number) =>
        ({ delTurno: jest.fn(() => Promise.resolve({ cantidad, pendiente })) }) as unknown as VentasSinCobroPort;

      it('NO SE CIERRA: 409 HAY_VENTAS_SIN_COBRO con cuántas y por cuánto, y el turno sigue abierto', async () => {
        const { cierreId } = await abrirCajaConCincoLucas();
        const cerrar = new CerrarCajaUseCase(cierres, cuentas, arqueoQueDice(), publisher, conPendientes(2, 12500));
        const intento = cerrar.execute({ cierreId, contado: 13000, fecha: new Date('2026-05-01T22:00:00Z') });
        await expect(intento).rejects.toThrow(HayVentasSinCobroException);
        await expect(intento).rejects.toMatchObject({
          code: 'HAY_VENTAS_SIN_COBRO',
          datosParaLaPantalla: { cantidad: 2, pendiente: 12500, puedeCerrarIgual: false },
        });
        expect((await cierres.buscarPorId(UniqueEntityId.desde(cierreId)))?.estado.esAbierto()).toBe(true);
        expect(publisher.nombres).not.toContain('caja.cerrada');
      });

      it('la marca de cerrar igual no le sirve al que no es administrador', async () => {
        const { cierreId } = await abrirCajaConCincoLucas();
        const cerrar = new CerrarCajaUseCase(cierres, cuentas, arqueoQueDice(), publisher, conPendientes(1, 3000));
        await expect(
          cerrar.execute({ cierreId, contado: 13000, fecha: new Date('2026-05-01T22:00:00Z'), cerrarConVentasSinCobro: true }),
        ).rejects.toThrow(HayVentasSinCobroException);
      });

      it('el administrador con la marca cierra igual, y la respuesta dice lo que quedó sin cobrar', async () => {
        const { cierreId } = await abrirCajaConCincoLucas();
        const cerrar = new CerrarCajaUseCase(cierres, cuentas, arqueoQueDice(), publisher, conPendientes(1, 3000));
        const r = await cerrar.execute({
          cierreId,
          contado: 13000,
          fecha: new Date('2026-05-01T22:00:00Z'),
          cerrarConVentasSinCobro: true,
          esAdmin: true,
        });
        expect(r.cerradaConVentasSinCobro).toEqual({ cantidad: 1, pendiente: 3000 });
        expect(publisher.nombres).toContain('caja.cerrada');
      });

      it('sin ventas pendientes se cierra como siempre, sin marca en la respuesta', async () => {
        const { cierreId } = await abrirCajaConCincoLucas();
        const delTurno = jest.fn(() => Promise.resolve({ cantidad: 0, pendiente: 0 }));
        const ventas = { delTurno } as unknown as VentasSinCobroPort;
        const r = await new CerrarCajaUseCase(cierres, cuentas, arqueoQueDice(), publisher, ventas).execute({
          cierreId,
          contado: 13000,
          fecha: new Date('2026-05-01T22:00:00Z'),
        });
        expect(r.descuadre).toBe(0);
        expect(r).not.toHaveProperty('cerradaConVentasSinCobro');
        expect(delTurno).toHaveBeenCalledWith(cierreId);
      });
    });

    it('LA APERTURA CONGELA EL SALDO: el cuadre parte de esa foto, no de una reconstrucción', async () => {
      const { saldoAlAbrir, cierreId } = await abrirCajaConCincoLucas();
      expect(saldoAlAbrir).toBe(5000);
      const guardado = await cierres.buscarPorId(UniqueEntityId.desde(cierreId));
      expect(guardado?.saldoAlAbrir?.pesos).toBe(5000);
    });

    it('EL RESUMEN LO CALCULA EL SERVIDOR, no el navegador: se graba lo que dice el kardex', async () => {
      const { cierreId } = await abrirCajaConCincoLucas();
      // El cajero contó de menos: faltan $1.000 y el cierre lo tiene que decir.
      await new CerrarCajaUseCase(cierres, cuentas, arqueoQueDice(), publisher).execute({
        cierreId,
        contado: 12000,
        fecha: new Date('2026-05-01T22:00:00Z'),
      });
      const cerrado = await cierres.buscarPorId(UniqueEntityId.desde(cierreId));
      expect(cerrado?.resumen?.cobros.pesos).toBe(10000);
      expect(cerrado?.resumen?.egresos.pesos).toBe(2000);
      expect(cerrado?.resumen?.saldoInicial.pesos).toBe(5000);
      expect(cerrado?.resumen?.saldoFinal.pesos).toBe(12000);
      expect(cerrado?.resumen?.descuadre().pesos).toBe(-1000);
    });

    it('el billetaje que suma exacto queda guardado con el cierre', async () => {
      const { cierreId } = await abrirCajaConCincoLucas();
      await new CerrarCajaUseCase(cierres, cuentas, arqueoQueDice(), publisher).execute({
        cierreId,
        contado: 13000,
        billetaje: { '10000': 1, '2000': 1, '1000': 1 },
        fecha: new Date('2026-05-01T22:00:00Z'),
      });
      const cerrado = await cierres.buscarPorId(UniqueEntityId.desde(cierreId));
      expect(cerrado?.billetaje?.aRegistro()).toEqual({ '10000': 1, '2000': 1, '1000': 1 });
      expect(cerrado?.cerradoEn?.toISOString()).toBe('2026-05-01T22:00:00.000Z');
    });

    it('el billetaje que NO suma lo declarado rechaza el cierre entero', async () => {
      const { cierreId } = await abrirCajaConCincoLucas();
      const cerrar = new CerrarCajaUseCase(cierres, cuentas, arqueoQueDice(), publisher);
      await expect(
        cerrar.execute({
          cierreId,
          contado: 13000,
          billetaje: { '10000': 1 },
          fecha: new Date('2026-05-01T22:00:00Z'),
        }),
      ).rejects.toThrow(BilletajeInvalidoException);
      // Y la caja sigue abierta: no quedó un cierre a medias.
      const sigueAbierto = await cierres.buscarPorId(UniqueEntityId.desde(cierreId));
      expect(sigueAbierto?.estado.esAbierto()).toBe(true);
    });

    /**
     * Se abrió con $5.000 y se anotó un retiro de $8.000: el sistema espera
     * -$3.000 en el cajón. Pasa cuando se vendió sin anotar y con esa plata se
     * pagó algo. Antes el cierre reventaba con un error interno y el turno
     * quedaba abierto para siempre, justo el que más había que revisar.
     */
    it('EL CAJÓN EN ROJO TAMBIÉN SE CIERRA, y el descuadre dice cuánto sobró', async () => {
      const { cierreId } = await abrirCajaConCincoLucas();
      const cerrar = new CerrarCajaUseCase(
        cierres,
        cuentas,
        arqueoQueDice({ entradasEfectivo: 0, salidasEfectivo: 8000, entradas: 0, salidas: 8000, deltaTotal: -8000 }),
        publisher,
      );

      const resultado = await cerrar.execute({ cierreId, contado: 1000, fecha: new Date('2026-05-01T22:00:00Z') });

      expect(resultado.enCajon).toBe(-3000);
      expect(resultado.descuadre).toBe(4000);
      expect(resultado.lineas[0]).toEqual({ medio: 'efectivo', esperado: -3000, declarado: 1000, descuadre: 4000, operaciones: null });
      const cerrado = await cierres.buscarPorId(UniqueEntityId.desde(cierreId));
      expect(cerrado?.estado.esAbierto()).toBe(false);
    });

    /**
     * La caja simple pide dos números: la plata y el total de la máquina. Si
     * ese día no se registró ninguna venta con tarjeta pero la máquina dice
     * $4.500, esa diferencia es lo que hay que mirar (una venta con tarjeta
     * anotada como efectivo). Antes el total de la máquina se botaba.
     */
    it('EL TOTAL DE LA MÁQUINA QUEDA aunque el sistema no haya visto ventas con tarjeta', async () => {
      const { cierreId } = await abrirCajaConCincoLucas();
      const cerrar = new CerrarCajaUseCase(cierres, cuentas, arqueoQueDice(), publisher);

      const resultado = await cerrar.execute({
        cierreId,
        contado: 13000,
        declarados: [{ medio: 'tarjeta', monto: 4500, operaciones: 1 }],
        fecha: new Date('2026-05-01T22:00:00Z'),
      });

      expect(resultado.lineas).toEqual([
        { medio: 'efectivo', esperado: 13000, declarado: 13000, descuadre: 0, operaciones: null },
        { medio: 'tarjeta', esperado: 0, declarado: 4500, descuadre: 4500, operaciones: 1 },
      ]);
      expect(resultado.sinVoucher).toBe(false);
    });

    /**
     * LO QUE NO QUEDÓ ANOTADO SE DICE (#76 de la lista del 29-11). El cierre
     * queda grabado aunque el movimiento del descuadre o del retiro choque con
     * otra cosa; antes eso pasaba en silencio, y ahora vuelve en `avisos`.
     */
    it('si el descuadre y el retiro no quedan anotados, el cierre igual queda y avisa qué faltó', async () => {
      const { cierreId } = await abrirCajaConCincoLucas();
      // La caja choca con una venta que está subiendo: el movimiento no entra.
      const conChoque = Object.create(cuentas) as InMemoryCuentaRepository;
      conChoque.aplicarMovimientoAtomico = () => Promise.reject(new Error('lock timeout'));
      const cerrar = new CerrarCajaUseCase(cierres, conChoque, arqueoQueDice(), publisher);

      // Faltan $1.000 (contó 12.000 de 13.000) y deja $2.000: se lleva $10.000.
      const r = await cerrar.execute({ cierreId, contado: 12000, dejaEnCajon: 2000, fecha: new Date('2026-05-01T22:00:00Z') });

      expect(r.descuadre).toBe(-1000);
      expect(r.avisos).toEqual([
        'El faltante de $1.000 no quedó anotado en la caja todavía. El cierre sí quedó; se anota solo cuando abras la caja de nuevo.',
        'Lo que te llevaste ($10.000) no quedó anotado como retiro todavía. Quedó escrito en el cierre y se anota solo cuando abras la caja de nuevo.',
      ]);
      const cerrado = await cierres.buscarPorId(UniqueEntityId.desde(cierreId));
      expect(cerrado?.estado.esAbierto()).toBe(false);
    });

    it('si todo quedó anotado, no hay avisos', async () => {
      const { cierreId } = await abrirCajaConCincoLucas();

      const r = await new CerrarCajaUseCase(cierres, cuentas, arqueoQueDice(), publisher).execute({
        cierreId,
        contado: 12000,
        dejaEnCajon: 2000,
        fecha: new Date('2026-05-01T22:00:00Z'),
      });

      expect(r.avisos).toEqual([]);
    });

    it('declarar $0 en la máquina sin ventas con tarjeta no agrega una línea vacía', async () => {
      const { cierreId } = await abrirCajaConCincoLucas();
      const cerrar = new CerrarCajaUseCase(cierres, cuentas, arqueoQueDice(), publisher);

      const resultado = await cerrar.execute({
        cierreId,
        contado: 13000,
        declarados: [{ medio: 'tarjeta', monto: 0 }],
        fecha: new Date('2026-05-01T22:00:00Z'),
      });

      expect(resultado.lineas.map((l) => l.medio)).toEqual(['efectivo']);
    });

    it('EL FONDO FIJO SUGIERE CUÁNTO LEVANTAR, y el tope avisa que hay de más', async () => {
      const cuenta = await crearCuenta(5000);
      // El negocio deja $3.000 de sencillo y avisa desde $10.000.
      const guardada = (await cuentas.buscarPorId(UniqueEntityId.desde(cuenta.id)))!;
      guardada.ajustarTopesDelCajon({
        fondoFijo: Money.desdePesos(3000),
        topeDeEfectivo: Money.desdePesos(10000),
      });
      await cuentas.guardar(guardada);
      const { id } = await abrirCaja(cuenta.id, new Date('2026-05-01'));

      // En el cajón quedan 5000 + 10000 − 2000 = 13000: pasa el tope de 10.000
      // y sobran 10.000 sobre el fondo fijo.
      const arqueo = await new ConsultarArqueoUseCase(cierres, cuentas, arqueoQueDice()).execute(id);
      expect(arqueo.enCajon).toBe(13000);
      expect(arqueo.hayDemasiadoEfectivo).toBe(true);
      expect(arqueo.sugerenciaDeLevantada).toBe(10000);
    });

    /**
     * El listado es de dónde la pantalla saca los topes para mostrarlos y
     * precargar el formulario. Se guardaban bien pero el DTO no los devolvía,
     * así que la caja se veía "sin configurar" aunque estuviera configurada.
     */
    it('EL LISTADO DEVUELVE LOS TOPES: si no, la pantalla los muestra vacíos', async () => {
      const cuenta = await crearCuenta(0);
      const guardada = (await cuentas.buscarPorId(UniqueEntityId.desde(cuenta.id)))!;
      guardada.ajustarTopesDelCajon({
        fondoFijo: Money.desdePesos(30000),
        topeDeEfectivo: Money.desdePesos(400000),
      });
      await cuentas.guardar(guardada);

      const [enElListado] = await new ListarCuentasActivasUseCase(cuentas, categorias).execute();
      expect(enElListado.fondoFijo).toBe(30000);
      expect(enElListado.topeDeEfectivo).toBe(400000);
      const consultada = await new ConsultarCuentaUseCase(cuentas, categorias).execute({ id: cuenta.id });
      expect(consultada?.fondoFijo).toBe(30000);
    });

    it('sin topes configurados no sugiere ni avisa nada', async () => {
      const { cierreId } = await abrirCajaConCincoLucas();
      const arqueo = await new ConsultarArqueoUseCase(cierres, cuentas, arqueoQueDice()).execute(cierreId);
      expect(arqueo.fondoFijo).toBeNull();
      expect(arqueo.topeDeEfectivo).toBeNull();
      expect(arqueo.hayDemasiadoEfectivo).toBe(false);
      expect(arqueo.sugerenciaDeLevantada).toBe(0);
    });

    it('el arqueo en vivo sale de la misma cuenta que el cierre', async () => {
      const { cierreId } = await abrirCajaConCincoLucas();
      const arqueo = await new ConsultarArqueoUseCase(cierres, cuentas, arqueoQueDice({ otrosMedios: 3000 })).execute(cierreId);
      expect(arqueo.saldoInicial).toBe(5000);
      expect(arqueo.enCajon).toBe(13000);
      expect(arqueo.otrosMedios).toBe(3000);
      expect(arqueo.ventasDelDia).toBe(8000);
    });

    /**
     * El día del cierre es el día de CHILE, no el de UTC.
     *
     * La caja se abre con el instante en que se abrió (`new Date()` desde el
     * front, columna `timestamptz`), así que el que cierra a las 21:00 caía ya
     * en el día siguiente en UTC: el comerciante veía el cierre de hoy fechado
     * mañana. Justo los que cierran de noche — restaurant, botillería, almacén
     * de barrio — lo veían TODOS los días.
     *
     * La hora va fija en el test y no sale del reloj: si dependiera de `new
     * Date()` el test pasaría 20 horas al día y fallaría solo de noche, que es
     * exactamente cómo se coló el bug.
     */
    const NOCHE_DEL_2_DE_AGOSTO = new Date('2026-08-03T02:30:00.000Z'); // 22:30 en Chile

    const cerrarCajaAbiertaEl = async (fecha: Date) => {
      const { cierreId } = await abrirCajaConCincoLucas(fecha);
      const cerrar = new CerrarCajaUseCase(cierres, cuentas, arqueoQueDice(), publisher);
      const reintentar = () => cerrar.execute({ cierreId, contado: 13000, fecha });
      await reintentar();
      return { reintentar };
    };

    it('el cierre de las 22:30 de Chile queda fechado HOY, no mañana', async () => {
      await cerrarCajaAbiertaEl(NOCHE_DEL_2_DE_AGOSTO);

      const evento = publisher.publicados.find(
        (e) => e.eventName === 'caja.cerrada',
      ) as CajaCerradaEvent;
      expect(evento.fecha).toBe('2026-08-02');
    });

    it('el error de cierre repetido nombra el día chileno', async () => {
      const { reintentar } = await cerrarCajaAbiertaEl(NOCHE_DEL_2_DE_AGOSTO);

      await expect(reintentar()).rejects.toThrow('2026-08-02');
    });

    /**
     * EL FALTANTE SE COBRA UNA SOLA VEZ.
     *
     * Antes el cierre anotaba "faltaron $1.000" y la cuenta seguía diciendo lo
     * que el sistema creía tener; a la mañana siguiente la pantalla comparaba lo
     * contado contra ese saldo viejo y anotaba los mismos $1.000 como "faltó al
     * abrir". El arqueo de verdad (kardex en memoria) se arma acá a mano.
     */
    describe('el faltante una sola vez', () => {
      const aplicar = (cuentaId: string, delta: number, concepto: string) =>
        new AplicarMovimientoCuentaUseCase(cuentas, movimientosCuenta, publisher).execute({
          cuentaId,
          delta,
          concepto,
          medioPago: 'efectivo',
        });
      /** El arqueo que de verdad sale del kardex del turno: entradas y salidas en efectivo desde la apertura. */
      const arqueoDelKardex: ArqueoDeCajaPort = {
        calcular: async (cuentaId, desde, hasta) => {
          const movs = (await movimientosCuenta.listarPorCuenta(UniqueEntityId.desde(cuentaId), { desde })).filter(
            (m) => !hasta || m.fecha < hasta,
          );
          const entradas = movs.filter((m) => m.delta.pesos > 0).reduce((s, m) => s + m.delta.pesos, 0);
          const salidas = -movs.filter((m) => m.delta.pesos < 0).reduce((s, m) => s + m.delta.pesos, 0);
          return {
            entradas,
            salidas,
            entradasEfectivo: entradas,
            salidasEfectivo: salidas,
            otrosMedios: 0,
            deltaTotal: entradas - salidas,
            ventasDelDia: 0,
            porMedio: [],
            detalle: [],
          };
        },
      };
      const saldoDe = async (cuentaId: string) => (await cuentas.buscarPorId(UniqueEntityId.desde(cuentaId)))!.saldo.pesos;
      const reloj = { ahora: new Date('2026-05-01T12:00:00Z') };
      const abrirContando = (cuentaId: string, contado: number) =>
        new AbrirCajaUseCase(new InMemoryAperturaDeCaja(cuentas, cierres, () => reloj.ahora)).execute({ cuentaId, contado });

      /** Un día con $13.000 esperados y $12.000 contados: faltan $1.000. */
      const unDiaConFaltante = async () => {
        const cuenta = await crearCuenta(5000);
        const pausa = () => new Promise((r) => setTimeout(r, 5));
        await pausa();
        reloj.ahora = new Date();
        const { id } = await abrirContando(cuenta.id, 5000);
        await pausa();
        await aplicar(cuenta.id, 10000, 'Ventas');
        await aplicar(cuenta.id, -2000, 'Pan');
        const cerrado = await new CerrarCajaUseCase(cierres, cuentas, arqueoDelKardex, publisher).execute({
          cierreId: id,
          contado: 12000,
          fecha: new Date(Date.now() + 5),
        });
        return { cuentaId: cuenta.id, cierreId: id, cerrado };
      };

      it('al cerrar con faltante la caja queda en lo contado, con el descuadre anotado en el kardex', async () => {
        const { cuentaId, cerrado } = await unDiaConFaltante();
        expect(cerrado.descuadre).toBe(-1000);
        expect(await saldoDe(cuentaId)).toBe(12000);
        const kardex = await movimientosCuenta.listarPorCuenta(UniqueEntityId.desde(cuentaId));
        expect(kardex.find((m) => m.referenciaId?.startsWith('descuadre-cierre:'))?.delta.pesos).toBe(-1000);
      });

      it('al abrir contando lo mismo que se contó al cerrar, no aparece otro faltante', async () => {
        const { cuentaId } = await unDiaConFaltante();
        reloj.ahora = new Date(Date.now() + 1000);
        const abierta = await abrirContando(cuentaId, 12000);
        expect(abierta.ajusteAlAbrir).toBe(0);
        expect(abierta.saldoAlAbrir).toBe(12000);
      });

      it('si de noche sacaron plata sin anotar, el ajuste al abrir es solo eso', async () => {
        const { cuentaId } = await unDiaConFaltante();
        reloj.ahora = new Date(Date.now() + 1000);
        const abierta = await abrirContando(cuentaId, 11500);
        expect(abierta.ajusteAlAbrir).toBe(-500);
        expect(abierta.saldoAlAbrir).toBe(11500);
      });

      it('un cierre de antes del arreglo (sin el descuadre anotado) se asienta al abrir y no sale como faltó al abrir', async () => {
        // Como los cierres de producción de antes: el resumen dice que faltaron
        // $1.000, pero la cuenta sigue en lo que el sistema creía ($13.000).
        const cuenta = await crearCuenta(13000);
        const viejo = CierreCaja.crear({
          cuentaId: UniqueEntityId.desde(cuenta.id),
          fecha: new Date('2026-04-30T12:00:00Z'),
          saldoAlAbrir: Money.desdePesos(5000),
        });
        viejo.cerrar(
          ResumenCierre.crear({
            cobros: Money.desdePesos(10000),
            egresos: Money.desdePesos(2000),
            ventasDelDia: Money.desdePesos(0),
            saldoInicial: Money.desdePesos(5000),
            saldoFinal: Money.desdePesos(12000),
          }),
          { cerradoEn: new Date('2026-04-30T22:00:00Z') },
        );
        await cierres.guardar(viejo);

        reloj.ahora = new Date(Date.now() + 1000);
        const abierta = await abrirContando(cuenta.id, 12000);
        expect(abierta.descuadreAnteriorAsentado).toBe(-1000);
        expect(abierta.ajusteAlAbrir).toBe(0);
        expect(abierta.saldoAlAbrir).toBe(12000);
      });

      it('SOLO SE REABRE EL ÚLTIMO CIERRE: el de ayer, con el de hoy ya cerrado, no', async () => {
        const { cuentaId, cierreId: deAyer } = await unDiaConFaltante();
        reloj.ahora = new Date(Date.now() + 1000);
        const { id: deHoy } = await abrirContando(cuentaId, 12000);
        await new CerrarCajaUseCase(cierres, cuentas, arqueoDelKardex, publisher).execute({
          cierreId: deHoy,
          contado: 12000,
          fecha: new Date(Date.now() + 2000),
        });
        const reabrir = new ReabrirCierreUseCase(cierres, { confirmar: () => Promise.resolve(true) }, cuentas, movimientosCuenta, publisher);
        await expect(reabrir.execute({ cierreId: deAyer, clave: 'x', motivo: 'revisar' })).rejects.toThrow(
          CierreNoEsElUltimoException,
        );
        await expect(reabrir.execute({ cierreId: deHoy, clave: 'x', motivo: 'revisar' })).resolves.toBeDefined();
      });

      it('reabrir el cierre deshace el descuadre anotado: el turno se vuelve a contar entero', async () => {
        const { cuentaId, cierreId } = await unDiaConFaltante();
        await new ReabrirCierreUseCase(
          cierres,
          { confirmar: () => Promise.resolve(true) },
          cuentas,
          movimientosCuenta,
          publisher,
        ).execute({ cierreId, clave: 'x', motivo: 'faltó contar un sobre' });
        expect(await saldoDe(cuentaId)).toBe(13000);
      });
    });
  });
});
