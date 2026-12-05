import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CatalogoProveedoresTerminal, ResultadoProveedor } from '../../domain/ports/proveedor-terminal.port';
import { PagoPosAprobadoEvent } from '../../domain/events/pago-pos-aprobado.event';
import {
  CancelarEnLaMaquinaException,
  CobroPosYaResueltoException,
  IdDeCobroEnUsoException,
  IntentoCobroPosModificadoException,
  MaquinaDeOtroLocalException,
  ProveedorRechazoElEnvioException,
  TerminalPosInactivaException,
  TerminalSinCredencialException,
  VentaDeOtroLocalException,
  VentaDelCobroNoEncontradaException,
  VentaNoEstaEnBorradorException,
  VentaYaCobradaException,
  YaHayUnCobroEnCursoException,
} from '../../pagos.exceptions';
import { InMemoryIntentoCobroPosRepository } from '../../infrastructure/persistence/in-memory/in-memory-intento-cobro-pos.repository';
import {
  InMemoryCajaDelTurno,
  InMemoryMontoDeLaVenta,
  InMemoryResolverMaquina,
} from '../../infrastructure/persistence/in-memory/in-memory-cobro-pos.dobles';
import { ProveedorGuionado } from '../../infrastructure/simulado/proveedor-guionado';
import { LectorDeCobroPos } from '../lectura-cobro-pos';
import { CorrerEnNegocio } from '../correr-en-negocio';
import { MaquinaResuelta } from '../ports/resolver-maquina.port';
import { IniciarCobroPosUseCase } from './iniciar-cobro-pos.use-case';
import { SincronizarIntentoUseCase } from './sincronizar-intento.use-case';
import { CancelarCobroPosUseCase } from './cancelar-cobro-pos.use-case';
import { ListarCobrosAbiertosUseCase } from './listar-cobros-abiertos.use-case';
import { ListarCobrosSinVentaUseCase } from './listar-cobros-sin-venta.use-case';
import { MOTIVO_PAGADO_DOS_VECES } from '../../domain/entities/intento-cobro-pos.entity';

const LOCAL = '7f000000-0000-4000-8000-0000000000b1';
const OTRO_LOCAL = '7f000000-0000-4000-8000-0000000000b2';
const VENTA = '7f000000-0000-4000-8000-00000000000a';
const USUARIO = '7f000000-0000-4000-8000-0000000000d1';
const CAJA = '7f000000-0000-4000-8000-0000000000e1';
const T0 = new Date('2026-09-16T15:00:00Z');

const id = (n: number) => `7f000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const APROBADO: ResultadoProveedor = {
  estado: 'aprobado',
  autorizacion: 'A1',
  tarjeta: { marca: 'Visa', ultimos4: '4242', tipo: 'debito' },
};

describe('Cobro con máquina', () => {
  let intentos: InMemoryIntentoCobroPosRepository;
  let maquinas: InMemoryResolverMaquina;
  let ventas: InMemoryMontoDeLaVenta;
  let cajas: InMemoryCajaDelTurno;
  let proveedor: ProveedorGuionado;
  let publisher: InMemoryEventPublisher;
  let ahora: Date;
  let iniciar: IniciarCobroPosUseCase;
  let sincronizar: SincronizarIntentoUseCase;
  let cancelar: CancelarCobroPosUseCase;
  let maquina: MaquinaResuelta;

  const reloj = () => ahora;
  const pasan = (segundos: number) => {
    ahora = new Date(ahora.getTime() + segundos * 1_000);
  };
  const correrEnNegocio: CorrerEnNegocio = (tenantId, _sucursalId, fn) => TenantContext.run(tenantId, fn);

  beforeEach(() => {
    intentos = new InMemoryIntentoCobroPosRepository();
    maquinas = new InMemoryResolverMaquina();
    ventas = new InMemoryMontoDeLaVenta();
    cajas = new InMemoryCajaDelTurno(CAJA);
    proveedor = new ProveedorGuionado();
    publisher = new InMemoryEventPublisher();
    ahora = T0;
    const catalogo: CatalogoProveedoresTerminal = { para: () => proveedor };
    const lector = new LectorDeCobroPos(maquinas, ventas);
    iniciar = new IniciarCobroPosUseCase(intentos, maquinas, ventas, cajas, catalogo, publisher, lector, 180, reloj);
    sincronizar = new SincronizarIntentoUseCase(intentos, maquinas, catalogo, publisher, lector, correrEnNegocio, reloj);
    cancelar = new CancelarCobroPosUseCase(intentos, maquinas, catalogo, publisher, lector, reloj);

    maquina = maquinas.registrar({
      terminalId: id(900),
      nombre: 'Caja 1',
      proveedor: 'mercadopago',
      serial: 'NEWLAND_N950__N123',
      credencial: 'token-del-comercio',
      sucursalId: LOCAL,
      cuentaId: null,
      activa: true,
    });
    ventas.poner(VENTA, { monto: 12_990, estado: 'borrador', sucursalId: LOCAL, tipoDocumento: 'boleta', folio: null });
  });

  const cobrar = (sobrescribir: Partial<Parameters<IniciarCobroPosUseCase['execute']>[0]> = {}) =>
    iniciar.execute({
      id: id(1),
      ventaId: VENTA,
      terminalId: maquina.terminalId,
      sucursalId: LOCAL,
      usuarioId: USUARIO,
      ...sobrescribir,
    });

  describe('mandar a la máquina', () => {
    it('manda el total de la venta leído en el servidor, con el id como clave de idempotencia', async () => {
      proveedor.alEnviar({ estado: 'en_terminal', referenciaProveedor: 'ORD-1' });

      const lectura = await cobrar();

      expect(lectura).toMatchObject({
        id: id(1),
        estado: 'en_terminal',
        monto: 12_990,
        terminal: { id: maquina.terminalId, nombre: 'Caja 1' },
        dondeCancelar: 'en_la_maquina',
        venta: { id: VENTA, estado: 'borrador', tipoDocumento: 'boleta', folio: null },
      });
      expect(proveedor.envios).toEqual([
        {
          idempotencyKey: id(1),
          serial: 'NEWLAND_N950__N123',
          credencial: 'token-del-comercio',
          montoPesos: 12_990,
          medioPago: null,
          descripcion: null,
        },
      ]);
      const guardado = await intentos.buscarPorId(UniqueEntityId.desde(id(1)));
      expect(guardado?.sucursalId?.toString()).toBe(LOCAL);
      expect(guardado?.cajaId?.toString()).toBe(CAJA);
      expect(guardado?.usuarioId?.toString()).toBe(USUARIO);
      expect(guardado?.referenciaProveedor).toBe('ORD-1');
    });

    it('M0-RF1: el cobro queda guardado ANTES de hablar con la máquina', async () => {
      let yaEstabaGuardado = false;
      proveedor.alEnviar(async () => {
        yaEstabaGuardado = (await intentos.buscarPorId(UniqueEntityId.desde(id(1)))) !== null;
        return { estado: 'en_terminal' };
      });

      await cobrar();

      expect(yaEstabaGuardado).toBe(true);
    });

    it('M0-RF1: si guardar falla, la máquina nunca se entera', async () => {
      intentos.crear = () => Promise.reject(new Error('la base no contesta'));

      await expect(cobrar()).rejects.toThrow('la base no contesta');
      expect(proveedor.envios).toHaveLength(0);
    });

    it('doble clic con el mismo id: un solo cobro y un solo envío', async () => {
      const primera = await cobrar();
      const segunda = await cobrar();

      expect(segunda.id).toBe(primera.id);
      expect(proveedor.envios).toHaveLength(1);
    });

    it('M0-RF3: otro cobro para la misma venta responde con el id del que está andando', async () => {
      await cobrar();

      const error = await cobrar({ id: id(2) }).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(YaHayUnCobroEnCursoException);
      expect((error as YaHayUnCobroEnCursoException).datosParaLaPantalla).toEqual({ intentoId: id(1) });
      expect(proveedor.envios).toHaveLength(1);
    });

    it('una venta ya pagada con la máquina no se vuelve a cobrar', async () => {
      proveedor.alEnviar(APROBADO);
      await cobrar();

      await expect(cobrar({ id: id(2) })).rejects.toThrow(VentaYaCobradaException);
      expect(proveedor.envios).toHaveLength(1);
    });

    it('M0-RF2: si el envío no contesta, queda sin respuesta (no rechazado) y la consulta lo termina', async () => {
      proveedor.alEnviar(new Error('se cortó la red'));

      const lectura = await cobrar();

      expect(lectura.estado).toBe('sin_respuesta');
      expect(lectura.dondeCancelar).toBe('aqui');
      expect(publisher.nombres).toEqual([]);

      proveedor.alConsultar(APROBADO);
      const alDia = await sincronizar.porId({ intentoId: id(1) });

      expect(alDia.estado).toBe('aprobado');
      expect(alDia.tarjeta).toEqual({ marca: 'Visa', ultimos4: '4242', tipo: 'debito' });
      expect(proveedor.envios).toHaveLength(1);
      expect(publisher.nombres).toEqual(['pago-pos.aprobado']);
    });

    it('si el proveedor dice que no lo tomó, queda rechazado con el motivo en palabras', async () => {
      proveedor.alEnviar(new ProveedorRechazoElEnvioException('La máquina ya tiene un cobro pendiente.'));

      const lectura = await cobrar();

      expect(lectura.estado).toBe('rechazado');
      expect(lectura.motivo).toBe('La máquina ya tiene un cobro pendiente.');
      expect(publisher.nombres).toEqual(['pago-pos.rechazado']);
    });

    it('la venta tiene que existir, estar en borrador y ser de este local', async () => {
      await expect(cobrar({ ventaId: id(77) })).rejects.toThrow(VentaDelCobroNoEncontradaException);

      ventas.poner(id(78), { monto: 5_000, estado: 'emitida', sucursalId: LOCAL, tipoDocumento: 'boleta', folio: 10 });
      await expect(cobrar({ id: id(3), ventaId: id(78) })).rejects.toThrow(VentaNoEstaEnBorradorException);

      await expect(cobrar({ id: id(4), sucursalId: OTRO_LOCAL })).rejects.toThrow(VentaDeOtroLocalException);
      expect(proveedor.envios).toHaveLength(0);
    });

    it('la máquina tiene que estar encendida, conectada y ser de este local', async () => {
      maquinas.registrar({ ...maquina, terminalId: id(901), activa: false });
      await expect(cobrar({ terminalId: id(901) })).rejects.toThrow(TerminalPosInactivaException);

      maquinas.registrar({ ...maquina, terminalId: id(902), credencial: null });
      await expect(cobrar({ terminalId: id(902) })).rejects.toThrow(TerminalSinCredencialException);

      maquinas.registrar({ ...maquina, terminalId: id(903), sucursalId: OTRO_LOCAL });
      await expect(cobrar({ terminalId: id(903) })).rejects.toThrow(MaquinaDeOtroLocalException);
      expect(proveedor.envios).toHaveLength(0);
    });

    it('un reintento con los ids en mayúsculas es el mismo cobro, no "un id de otro cobro"', async () => {
      await cobrar();

      const reintento = await cobrar({
        id: id(1).toUpperCase(),
        ventaId: VENTA.toUpperCase(),
        terminalId: maquina.terminalId.toUpperCase(),
      });

      expect(reintento.id).toBe(id(1));
      expect(proveedor.envios).toHaveLength(1);
    });

    it('una sesión con el local en mayúsculas cobra la venta de su local', async () => {
      const lectura = await cobrar({ sucursalId: LOCAL.toUpperCase() });

      expect(lectura.estado).toBe('en_terminal');
      const guardado = await intentos.buscarPorId(UniqueEntityId.desde(id(1)));
      expect(guardado?.sucursalId?.toString()).toBe(LOCAL);
    });

    it('el mismo id no puede ser el de otra venta', async () => {
      await cobrar();
      ventas.poner(id(79), { monto: 1_000, estado: 'borrador', sucursalId: LOCAL, tipoDocumento: 'boleta', folio: null });

      await expect(cobrar({ ventaId: id(79) })).rejects.toThrow(IdDeCobroEnUsoException);
    });

    it('el cobro de prueba de una máquina va sin venta y por el mismo camino', async () => {
      const lectura = await iniciar.cobroDePrueba({
        terminalId: maquina.terminalId,
        montoPesos: 50,
        sucursalId: LOCAL,
        usuarioId: USUARIO,
      });

      expect(lectura).toMatchObject({ estado: 'en_terminal', monto: 50, venta: null, ventaId: null });
      expect(proveedor.envios[0].descripcion).toContain('Prueba');
    });
  });

  describe('preguntar cómo va', () => {
    it('cuando el proveedor aprueba, publica pago-pos.aprobado una vez', async () => {
      await cobrar();
      proveedor.alConsultar(APROBADO);

      await sincronizar.porId({ intentoId: id(1) });
      await sincronizar.porId({ intentoId: id(1) });

      expect(publisher.nombres).toEqual(['pago-pos.aprobado']);
      const evento = publisher.publicados[0] as PagoPosAprobadoEvent;
      expect(evento).toMatchObject({ intentoId: id(1), ventaId: VENTA, sucursalId: LOCAL, usuarioId: USUARIO, monto: 12_990 });
    });

    it('P23: si la máquina aprobó otro monto, el pago no se bota pero la venta no se completa: va a la bandeja', async () => {
      await cobrar();
      proveedor.alConsultar({ ...APROBADO, montoPesos: 1 });

      const lectura = await sincronizar.porId({ intentoId: id(1) });

      expect(lectura.estado).toBe('aprobado');
      expect(lectura.motivoSinVenta).toContain('La máquina cobró $1 y la venta suma $12.990');
      expect(publisher.nombres).toEqual(['pago-pos.cobro-sin-venta']);
      const bandeja = await new ListarCobrosSinVentaUseCase(intentos, new LectorDeCobroPos(maquinas, ventas)).execute();
      expect(bandeja.map((cobro) => cobro.id)).toEqual([id(1)]);
    });

    it('P23: si la máquina aprobó lo mismo que se le pidió, la venta se completa como siempre', async () => {
      await cobrar();
      proveedor.alConsultar({ ...APROBADO, montoPesos: 12_990 });

      await sincronizar.porId({ intentoId: id(1) });

      expect(publisher.nombres).toEqual(['pago-pos.aprobado']);
    });

    it('si el proveedor no contesta, el cobro sigue esperando', async () => {
      await cobrar();
      proveedor.alConsultar(new Error('sin red'));

      const lectura = await sincronizar.porId({ intentoId: id(1) });

      expect(lectura.estado).toBe('en_terminal');
    });

    it('M0-RF4: dos consultas a la vez que ven aprobado publican UN solo aprobado', async () => {
      await cobrar();
      let soltar: () => void = () => undefined;
      const lasDosPreguntaron = new Promise<void>((resolver) => {
        soltar = resolver;
      });
      proveedor.alConsultar(async () => {
        if (proveedor.consultas.length === 2) {
          soltar();
        }
        await lasDosPreguntaron;
        return APROBADO;
      });

      const [una, otra] = await Promise.all([
        sincronizar.porId({ intentoId: id(1) }),
        sincronizar.porId({ intentoId: id(1) }),
      ]);

      expect(proveedor.consultas).toHaveLength(2);
      expect(una.estado).toBe('aprobado');
      expect(otra.estado).toBe('aprobado');
      expect(publisher.nombres).toEqual(['pago-pos.aprobado']);
    });

    it('guardar un cobro que otro pedido cambió falla en vez de pisarlo', async () => {
      await cobrar();
      const primero = await intentos.buscarPorId(UniqueEntityId.desde(id(1)));
      const segundo = await intentos.buscarPorId(UniqueEntityId.desde(id(1)));
      primero?.registrarConsulta(T0);
      segundo?.registrarConsulta(T0);

      await intentos.guardar(primero!);

      await expect(intentos.guardar(segundo!)).rejects.toThrow(IntentoCobroPosModificadoException);
    });

    it('no le pregunta al proveedor más seguido de lo que permite, salvo que la persona pida revisar', async () => {
      await cobrar();
      proveedor.segundosEntreConsultas = 60;

      await sincronizar.porId({ intentoId: id(1) });
      pasan(5);
      await sincronizar.porId({ intentoId: id(1) });
      expect(proveedor.consultas).toHaveLength(1);

      await sincronizar.porId({ intentoId: id(1), forzar: true });
      expect(proveedor.consultas).toHaveLength(2);
    });

    it('un cobro que se está mandando no se consulta; uno que quedó pendiente de un proceso caído queda sin respuesta', async () => {
      proveedor.alEnviar(new Error('nunca llega'));
      const guardarDeVerdad = intentos.guardar.bind(intentos);
      intentos.guardar = () => Promise.reject(new Error('el proceso se cayó'));
      await expect(cobrar()).rejects.toThrow('el proceso se cayó');
      intentos.guardar = guardarDeVerdad;
      proveedor.alConsultar(new Error('no sé nada'));

      expect((await sincronizar.porId({ intentoId: id(1) })).estado).toBe('pendiente');
      expect(proveedor.consultas).toHaveLength(0);

      pasan(31);
      expect((await sincronizar.porId({ intentoId: id(1) })).estado).toBe('sin_respuesta');
    });

    it('vence la espera sin respuesta y queda expirado, pero se sigue preguntando', async () => {
      await cobrar();
      pasan(181);

      expect((await sincronizar.porId({ intentoId: id(1) })).estado).toBe('expirado');

      proveedor.alConsultar(APROBADO);
      expect((await sincronizar.porId({ intentoId: id(1) })).estado).toBe('aprobado');
    });

    /**
     * LO QUE DEJÓ LA NOCHE DE PRUEBAS DEL 29-09-2026. Nuestra espera vence en
     * minutos, pero la orden se quedaba encolada en la pantalla de la Point y
     * desde ahí TODO cobro nuevo rebotaba. Cancelarla al vencer es lo que libera
     * la máquina, y hay que hacerlo mientras la orden todavía se puede cancelar.
     */
    it('al vencer la espera le pide al proveedor que saque la orden de la máquina, una sola vez', async () => {
      proveedor.alEnviar({ estado: 'en_terminal', referenciaProveedor: 'ORD-VENCIDA' });
      await cobrar();
      pasan(181);

      expect((await sincronizar.porId({ intentoId: id(1) })).estado).toBe('expirado');
      expect(proveedor.cancelaciones).toHaveLength(1);
      expect(proveedor.cancelaciones[0].referenciaProveedor).toBe('ORD-VENCIDA');

      // Se sigue preguntando, pero no se cancela de nuevo en cada vuelta.
      await sincronizar.porId({ intentoId: id(1), forzar: true });
      expect(proveedor.cancelaciones).toHaveLength(1);
    });

    it('el aviso del proveedor encuentra el cobro por su referencia, sea del negocio que sea', async () => {
      const negocio = '7f000000-0000-4000-8000-0000000000f1';
      proveedor.alEnviar({ estado: 'en_terminal', referenciaProveedor: 'ORD-77' });
      await TenantContext.run(negocio, () => cobrar());
      proveedor.alConsultar(APROBADO);

      const resultado = await sincronizar.porReferencia({ referenciaProveedor: 'ORD-77' });

      expect(resultado).toEqual({ intentos: 1 });
      const intento = await TenantContext.run(negocio, () => intentos.buscarPorId(UniqueEntityId.desde(id(1))));
      expect(intento?.estado.codigo).toBe('aprobado');
    });
  });

  describe('cancelar', () => {
    it('antes de llegar a la máquina se cancela aquí, y se le avisa al proveedor', async () => {
      proveedor.alEnviar(new Error('se cortó'));
      await cobrar();
      proveedor.alConsultar(new Error('no sé'));

      const lectura = await cancelar.execute({ intentoId: id(1) });

      expect(lectura.estado).toBe('cancelado');
      expect(lectura.dondeCancelar).toBeNull();
      expect(proveedor.cancelaciones).toHaveLength(1);
    });

    it('si ya llegó a la máquina, responde que se cancele en la máquina', async () => {
      proveedor.alEnviar({ estado: 'en_terminal', referenciaProveedor: 'ORD-5' });
      await cobrar();

      await expect(cancelar.execute({ intentoId: id(1) })).rejects.toThrow(CancelarEnLaMaquinaException);

      expect(proveedor.cancelaciones).toHaveLength(0);
      expect((await intentos.buscarPorId(UniqueEntityId.desde(id(1))))?.estado.codigo).toBe('en_terminal');
    });

    it('si el proveedor revela que la máquina lo tiene, tampoco se cancela aquí', async () => {
      proveedor.alEnviar(new Error('se cortó'));
      await cobrar();
      proveedor.alConsultar({ estado: 'en_terminal', referenciaProveedor: 'ORD-6' });

      await expect(cancelar.execute({ intentoId: id(1) })).rejects.toThrow(CancelarEnLaMaquinaException);

      const guardado = await intentos.buscarPorId(UniqueEntityId.desde(id(1)));
      expect(guardado?.estado.codigo).toBe('en_terminal');
      expect(guardado?.referenciaProveedor).toBe('ORD-6');
    });

    it('si el cliente ya pagó, no se cancela: responde aprobado (el pago real manda)', async () => {
      proveedor.alEnviar(new Error('se cortó'));
      await cobrar();
      proveedor.alConsultar(APROBADO);

      const lectura = await cancelar.execute({ intentoId: id(1) });

      expect(lectura.estado).toBe('aprobado');
      expect(publisher.nombres).toEqual(['pago-pos.aprobado']);
      expect(proveedor.cancelaciones).toHaveLength(0);
    });

    it('cancelar dos veces es lo mismo que una; un cobro aprobado no se cancela', async () => {
      proveedor.alEnviar(new Error('se cortó'));
      await cobrar();
      proveedor.alConsultar(new Error('no sé'));
      await cancelar.execute({ intentoId: id(1) });

      expect((await cancelar.execute({ intentoId: id(1) })).estado).toBe('cancelado');

      ventas.poner(id(80), { monto: 2_000, estado: 'borrador', sucursalId: LOCAL, tipoDocumento: 'boleta', folio: null });
      proveedor.alEnviar(APROBADO);
      await cobrar({ id: id(2), ventaId: id(80) });
      await expect(cancelar.execute({ intentoId: id(2) })).rejects.toThrow(CobroPosYaResueltoException);
    });

    it('una venta con el cobro cancelado se puede volver a cobrar', async () => {
      proveedor.alEnviar(new Error('se cortó'));
      await cobrar();
      proveedor.alConsultar(new Error('no sé'));
      await cancelar.execute({ intentoId: id(1) });

      proveedor.alEnviar({ estado: 'en_terminal' });
      const otra = await cobrar({ id: id(2) });

      expect(otra.estado).toBe('en_terminal');
    });
  });

  describe('el pago que llega después de cancelar (Pagos #3)', () => {
    /** La caja cancela un cobro que no sabe dónde está, mientras el cliente paga en la máquina. */
    async function canceladoMientrasPaga(): Promise<void> {
      proveedor.alEnviar(new Error('se cortó'));
      await cobrar();
      proveedor.alConsultar(new Error('no sé'));
      await cancelar.execute({ intentoId: id(1) });
      publisher.limpiar();
    }

    it('si el proveedor después dice que se pagó, el cobro queda aprobado y la venta se completa sola', async () => {
      await canceladoMientrasPaga();
      proveedor.alConsultar(APROBADO);

      const lectura = await sincronizar.porId({ intentoId: id(1), forzar: true });

      expect(lectura.estado).toBe('aprobado');
      expect(lectura.autorizacion).toBe('A1');
      expect(publisher.nombres).toEqual(['pago-pos.aprobado']);
      expect(publisher.publicados[0]).toMatchObject({ intentoId: id(1), ventaId: VENTA, monto: 12_990 });
    });

    it('el aviso del proveedor que llega tarde también lo encuentra', async () => {
      proveedor.alEnviar({ estado: 'en_terminal', referenciaProveedor: 'ORD-9' });
      await cobrar();
      proveedor.alConsultar({ estado: 'sin_respuesta' });
      pasan(200);
      await sincronizar.porId({ intentoId: id(1), forzar: true });
      await cancelar.execute({ intentoId: id(1) });
      publisher.limpiar();
      proveedor.alConsultar(APROBADO);

      await sincronizar.porReferencia({ referenciaProveedor: 'ORD-9' });

      expect((await intentos.buscarPorId(UniqueEntityId.desde(id(1))))?.estado.codigo).toBe('aprobado');
      expect(publisher.nombres).toEqual(['pago-pos.aprobado']);
    });

    it('la consulta de la pantalla no le pregunta al proveedor por un cancelado', async () => {
      await canceladoMientrasPaga();
      proveedor.alConsultar(APROBADO);
      const consultasAntes = proveedor.consultas.length;

      const lectura = await sincronizar.porId({ intentoId: id(1) });

      expect(lectura.estado).toBe('cancelado');
      expect(proveedor.consultas).toHaveLength(consultasAntes);
    });

    it('si el proveedor confirma que no se pagó, sigue cancelado y no avisa nada', async () => {
      await canceladoMientrasPaga();
      proveedor.alConsultar({ estado: 'cancelado' });

      const lectura = await sincronizar.porId({ intentoId: id(1), forzar: true });

      expect(lectura.estado).toBe('cancelado');
      expect(publisher.nombres).toEqual([]);
    });

    it('si la venta ya se cobró con otro, queda en la bandeja con su aviso: se le cobró dos veces', async () => {
      await canceladoMientrasPaga();
      proveedor.alEnviar(APROBADO);
      await cobrar({ id: id(2) });
      ventas.poner(VENTA, { monto: 12_990, estado: 'emitida', sucursalId: LOCAL, tipoDocumento: 'boleta', folio: 41 });
      publisher.limpiar();
      proveedor.alConsultar(APROBADO);

      const lectura = await sincronizar.porId({ intentoId: id(1), forzar: true });

      expect(lectura.estado).toBe('cancelado');
      expect(lectura.motivoSinVenta).toBe(MOTIVO_PAGADO_DOS_VECES);
      expect(publisher.nombres).toEqual(['pago-pos.cobro-sin-venta']);
      const bandeja = await new ListarCobrosSinVentaUseCase(intentos, new LectorDeCobroPos(maquinas, ventas)).execute();
      expect(bandeja.map((cobro) => cobro.id)).toEqual([id(1)]);

      // Llegar de nuevo no avisa otra vez.
      await sincronizar.porId({ intentoId: id(1), forzar: true });
      expect(publisher.nombres).toEqual(['pago-pos.cobro-sin-venta']);
    });
  });

  it('retomar al recargar: los cobros vivos de la máquina', async () => {
    await cobrar();
    const listar = new ListarCobrosAbiertosUseCase(intentos, new LectorDeCobroPos(maquinas, ventas));

    const abiertos = await listar.execute({ terminalId: maquina.terminalId });

    expect(abiertos.map((cobro) => cobro.id)).toEqual([id(1)]);
    expect(await listar.execute({ terminalId: id(999) })).toEqual([]);
  });
});
