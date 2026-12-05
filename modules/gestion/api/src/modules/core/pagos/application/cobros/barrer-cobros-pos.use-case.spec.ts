import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CatalogoProveedoresTerminal, ResultadoProveedor } from '../../domain/ports/proveedor-terminal.port';
import { PagoPosSinVentaEvent } from '../../domain/events/pago-pos-sin-venta.event';
import { InMemoryIntentoCobroPosRepository } from '../../infrastructure/persistence/in-memory/in-memory-intento-cobro-pos.repository';
import {
  InMemoryCajaDelTurno,
  InMemoryMontoDeLaVenta,
  InMemoryResolverMaquina,
} from '../../infrastructure/persistence/in-memory/in-memory-cobro-pos.dobles';
import { ProveedorGuionado } from '../../infrastructure/simulado/proveedor-guionado';
import { LectorDeCobroPos } from '../lectura-cobro-pos';
import { CorrerEnNegocio } from '../correr-en-negocio';
import { IniciarCobroPosUseCase } from './iniciar-cobro-pos.use-case';
import { SincronizarIntentoUseCase } from './sincronizar-intento.use-case';
import { BarrerCobrosPosUseCase, HORAS_QUE_SE_SIGUE_PREGUNTANDO } from './barrer-cobros-pos.use-case';
import { ListarCobrosSinVentaUseCase } from './listar-cobros-sin-venta.use-case';

const NEGOCIO_A = '7f000000-0000-4000-8000-0000000000a1';
const NEGOCIO_B = '7f000000-0000-4000-8000-0000000000a2';
const LOCAL = '7f000000-0000-4000-8000-0000000000b1';
const MAQUINA = '7f000000-0000-4000-8000-000000000900';
const T0 = new Date('2026-09-16T15:00:00Z');
const id = (n: number) => `7f000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const APROBADO: ResultadoProveedor = { estado: 'aprobado', autorizacion: 'A1' };

describe('El barrido de los cobros con máquina (M0-RF6)', () => {
  let intentos: InMemoryIntentoCobroPosRepository;
  let ventas: InMemoryMontoDeLaVenta;
  let proveedor: ProveedorGuionado;
  let publisher: InMemoryEventPublisher;
  let ahora: Date;
  let iniciar: IniciarCobroPosUseCase;
  let barrer: BarrerCobrosPosUseCase;
  let sinVenta: ListarCobrosSinVentaUseCase;
  /** En qué negocio corrió cada intento que tocó el barrido. */
  let negociosAbiertos: string[];

  const pasanMinutos = (minutos: number) => {
    ahora = new Date(ahora.getTime() + minutos * 60_000);
  };

  beforeEach(() => {
    intentos = new InMemoryIntentoCobroPosRepository();
    const maquinas = new InMemoryResolverMaquina();
    ventas = new InMemoryMontoDeLaVenta();
    proveedor = new ProveedorGuionado();
    publisher = new InMemoryEventPublisher();
    ahora = T0;
    negociosAbiertos = [];
    const reloj = () => ahora;
    const catalogo: CatalogoProveedoresTerminal = { para: () => proveedor };
    const lector = new LectorDeCobroPos(maquinas, ventas);
    const correrEnNegocio: CorrerEnNegocio = (tenantId, _sucursalId, fn) => {
      negociosAbiertos.push(tenantId);
      return TenantContext.run(tenantId, fn);
    };
    const sincronizar = new SincronizarIntentoUseCase(intentos, maquinas, catalogo, publisher, lector, correrEnNegocio, reloj);
    iniciar = new IniciarCobroPosUseCase(
      intentos,
      maquinas,
      ventas,
      new InMemoryCajaDelTurno(),
      catalogo,
      publisher,
      lector,
      180,
      reloj,
    );
    barrer = new BarrerCobrosPosUseCase(intentos, sincronizar, ventas, publisher, correrEnNegocio, 10, reloj);
    sinVenta = new ListarCobrosSinVentaUseCase(intentos, lector);

    maquinas.registrar({
      terminalId: MAQUINA,
      nombre: 'Caja 1',
      proveedor: 'simulado',
      serial: 'SIM-1',
      credencial: null,
      sucursalId: LOCAL,
      cuentaId: null,
      activa: true,
    });
  });

  async function cobroEn(negocio: string, n: number): Promise<void> {
    const ventaId = id(100 + n);
    ventas.poner(ventaId, { monto: 9_990, estado: 'borrador', sucursalId: LOCAL, tipoDocumento: 'boleta', folio: null });
    await TenantContext.run(negocio, () =>
      iniciar.execute({ id: id(n), ventaId, terminalId: MAQUINA, sucursalId: LOCAL, usuarioId: null }),
    );
  }

  const estadoEn = async (negocio: string, n: number) =>
    (await TenantContext.run(negocio, () => intentos.buscarPorId(UniqueEntityId.desde(id(n)))))?.estado.codigo;

  it('pone al día los cobros vivos de todos los negocios, cada uno en el suyo', async () => {
    await cobroEn(NEGOCIO_A, 1);
    await cobroEn(NEGOCIO_B, 2);
    proveedor.alConsultar(APROBADO);

    const resumen = await barrer.execute();

    expect(resumen).toEqual({ sincronizados: 2, sinVenta: 0, errores: [] });
    expect(await estadoEn(NEGOCIO_A, 1)).toBe('aprobado');
    expect(await estadoEn(NEGOCIO_B, 2)).toBe('aprobado');
    expect(negociosAbiertos.sort()).toEqual([NEGOCIO_A, NEGOCIO_B]);
    expect(publisher.nombres).toEqual(['pago-pos.aprobado', 'pago-pos.aprobado']);
  });

  it('deja de preguntar por los cobros vivos más viejos que el plazo', async () => {
    await cobroEn(NEGOCIO_A, 1);
    pasanMinutos(HORAS_QUE_SE_SIGUE_PREGUNTANDO * 60 + 1);

    const resumen = await barrer.execute();

    expect(resumen.sincronizados).toBe(0);
    expect(proveedor.consultas).toHaveLength(0);
  });

  it('un aprobado cuya venta no quedó hecha entra a la bandeja y avisa UNA sola vez', async () => {
    await cobroEn(NEGOCIO_A, 1);
    proveedor.alConsultar(APROBADO);
    await barrer.execute();
    publisher.limpiar();

    pasanMinutos(5);
    expect((await barrer.execute()).sinVenta).toBe(0);

    pasanMinutos(6);
    const resumen = await barrer.execute();
    await barrer.execute();

    expect(resumen.sinVenta).toBe(1);
    expect(publisher.nombres).toEqual(['pago-pos.cobro-sin-venta']);
    expect(publisher.publicados[0] as PagoPosSinVentaEvent).toMatchObject({ intentoId: id(1), ventaId: id(101), monto: 9_990 });
    const bandeja = await TenantContext.run(NEGOCIO_A, () => sinVenta.execute());
    expect(bandeja.map((cobro) => cobro.id)).toEqual([id(1)]);
  });

  it('un aprobado cuya venta quedó emitida se revisa y no avisa', async () => {
    await cobroEn(NEGOCIO_A, 1);
    proveedor.alConsultar(APROBADO);
    await barrer.execute();
    ventas.poner(id(101), { monto: 9_990, estado: 'emitida', sucursalId: LOCAL, tipoDocumento: 'boleta', folio: 55 });
    publisher.limpiar();

    pasanMinutos(11);
    const resumen = await barrer.execute();

    expect(resumen.sinVenta).toBe(0);
    expect(publisher.nombres).toEqual([]);
    const revisado = await TenantContext.run(NEGOCIO_A, () => intentos.buscarPorId(UniqueEntityId.desde(id(1))));
    expect(revisado?.ventaRevisadaEn).toEqual(ahora);
  });

  it('un cobro sale solo de la bandeja cuando su venta queda hecha', async () => {
    await cobroEn(NEGOCIO_A, 1);
    proveedor.alConsultar(APROBADO);
    await barrer.execute();
    pasanMinutos(11);
    await barrer.execute();

    ventas.poner(id(101), { monto: 9_990, estado: 'emitida', sucursalId: LOCAL, tipoDocumento: 'boleta', folio: 56 });

    expect(await TenantContext.run(NEGOCIO_A, () => sinVenta.execute())).toEqual([]);
  });

  it('el plazo de la venta corre desde que se aprobó, aunque se haya aprobado en la misma vuelta', async () => {
    // Un reloj que avanza un milisegundo cada vez que se lee, como el de verdad.
    let tic = 0;
    const relojQueAvanza = () => new Date(T0.getTime() + tic++);
    const maquinas = new InMemoryResolverMaquina();
    maquinas.registrar({
      terminalId: MAQUINA,
      nombre: 'Caja 1',
      proveedor: 'simulado',
      serial: 'SIM-1',
      credencial: null,
      sucursalId: LOCAL,
      cuentaId: null,
      activa: true,
    });
    const catalogo: CatalogoProveedoresTerminal = { para: () => proveedor };
    const lector = new LectorDeCobroPos(maquinas, ventas);
    const correr: CorrerEnNegocio = (tenantId, _sucursalId, fn) => TenantContext.run(tenantId, fn);
    const sincronizar = new SincronizarIntentoUseCase(intentos, maquinas, catalogo, publisher, lector, correr, relojQueAvanza);
    const sinEspera = new BarrerCobrosPosUseCase(intentos, sincronizar, ventas, publisher, correr, 0, relojQueAvanza);
    await cobroEn(NEGOCIO_A, 1);
    proveedor.alConsultar(APROBADO);

    const resumen = await sinEspera.execute();

    expect(resumen.sincronizados).toBe(1);
    expect(resumen.sinVenta).toBe(1);
  });

  it('un cobro con problemas no frena a los demás', async () => {
    await cobroEn(NEGOCIO_A, 1);
    await cobroEn(NEGOCIO_B, 2);
    proveedor.alConsultar(APROBADO);
    const buscarDeVerdad = intentos.buscarPorId.bind(intentos);
    intentos.buscarPorId = (intentoId) =>
      intentoId.toString() === id(1) ? Promise.reject(new Error('fila rota')) : buscarDeVerdad(intentoId);

    const resumen = await barrer.execute();

    expect(resumen.sincronizados).toBe(1);
    expect(resumen.errores).toEqual([`cobro ${id(1)}: fila rota`]);
    expect(await estadoEn(NEGOCIO_B, 2)).toBe('aprobado');
  });
});
