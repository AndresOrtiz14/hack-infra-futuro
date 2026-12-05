import { generateKeyPairSync, KeyObject, sign } from 'node:crypto';
import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CatalogoProveedoresTerminal } from '../../domain/ports/proveedor-terminal.port';
import {
  AgenteSinLlaveDeCobrosException,
  ConstanciaDelAgenteInvalidaException,
} from '../../pagos.exceptions';
import { InMemoryIntentoCobroPosRepository } from '../../infrastructure/persistence/in-memory/in-memory-intento-cobro-pos.repository';
import { InMemoryConstanciaDelAgenteRepository } from '../../infrastructure/persistence/in-memory/in-memory-constancia-del-agente.repository';
import {
  InMemoryCajaDelTurno,
  InMemoryMontoDeLaVenta,
  InMemoryResolverMaquina,
} from '../../infrastructure/persistence/in-memory/in-memory-cobro-pos.dobles';
import {
  DEVOLVER_EN_TRANSBANK,
  MaquinaPorElAgenteAdapter,
  MOTIVOS_TRANSBANK,
} from '../../infrastructure/por-el-agente/maquina-por-el-agente.adapter';
import {
  leerConstanciaRevisada,
  RevisorDeConstanciasEd25519,
} from '../../infrastructure/por-el-agente/revisor-de-constancias';
import { LectorDeCobroPos } from '../lectura-cobro-pos';
import { CorrerEnNegocio } from '../correr-en-negocio';
import { ConstanciaDelAgente, LlaveDelAgentePort } from '../ports/constancias-del-agente.port';
import { IniciarCobroPosUseCase } from './iniciar-cobro-pos.use-case';
import { SincronizarIntentoUseCase } from './sincronizar-intento.use-case';
import { CancelarCobroPosUseCase } from './cancelar-cobro-pos.use-case';
import { RecibirConstanciaDelAgenteUseCase } from './recibir-constancia-del-agente.use-case';

const NEGOCIO = 'minimarket-de-prueba';
const LOCAL = '7f000000-0000-4000-8000-0000000000b1';
const VENTA = '7f000000-0000-4000-8000-00000000000a';
const CAJA = '7f000000-0000-4000-8000-0000000000e1';
const MAQUINA = '7f000000-0000-4000-8000-000000000900';
const COBRO = '7f000000-0000-4000-8000-000000000001';
const T0 = new Date('2026-10-29T15:00:00Z');

class LlaveFija extends LlaveDelAgentePort {
  constructor(public llave: string | null) {
    super();
  }
  delLocal(sucursalId: string): Promise<string | null> {
    return Promise.resolve(sucursalId === LOCAL ? this.llave : null);
  }
}

function llaves(): { privada: KeyObject; publica: string } {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  // Los últimos 32 bytes del SPKI son la llave cruda, que es lo que da el agente en /identidad.
  return {
    privada: privateKey,
    publica: publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64'),
  };
}

function firmar(
  privada: KeyObject,
  constancia: Partial<ConstanciaDelAgente>,
): { firmado: string; firma: string } {
  const firmado = JSON.stringify({
    v: 1,
    idCobro: COBRO,
    agente: 'agente-1',
    estado: 'aprobado',
    monto: 12_990,
    boleta: '123456',
    codigo: 0,
    mensaje: 'Aprobado',
    autorizacion: 'T00001',
    operacion: '77',
    ultimos4: '4242',
    tipoTarjeta: 'CR',
    marca: 'VI',
    cuando: T0.toISOString(),
    ...constancia,
  });
  return { firmado, firma: sign(null, Buffer.from(firmado), privada).toString('base64') };
}

/**
 * Transbank por el cable (y Getnet por el wifi) en HiGestio, 29-10-2026: el
 * servidor no le habla a la máquina, y cree cómo terminó un cobro solo si lo
 * firmó el agente del local de la venta.
 */
describe('Cobro con la máquina por el agente del local', () => {
  let constancias: InMemoryConstanciaDelAgenteRepository;
  let llave: LlaveFija;
  let agente: ReturnType<typeof llaves>;
  let iniciar: IniciarCobroPosUseCase;
  let sincronizar: SincronizarIntentoUseCase;
  let cancelar: CancelarCobroPosUseCase;
  let recibir: RecibirConstanciaDelAgenteUseCase;

  const enNegocio = <T>(fn: () => Promise<T>) => TenantContext.run(NEGOCIO, fn);
  const correrEnNegocio: CorrerEnNegocio = (tenantId, _sucursalId, fn) =>
    TenantContext.run(tenantId, fn);

  beforeEach(() => {
    const intentos = new InMemoryIntentoCobroPosRepository();
    constancias = new InMemoryConstanciaDelAgenteRepository();
    agente = llaves();
    llave = new LlaveFija(agente.publica);
    const maquinas = new InMemoryResolverMaquina();
    maquinas.registrar({
      terminalId: MAQUINA,
      nombre: 'Transbank caja',
      proveedor: 'transbank',
      serial: 'COM3',
      credencial: null,
      sucursalId: LOCAL,
      cuentaId: null,
      activa: true,
    });
    const ventas = new InMemoryMontoDeLaVenta();
    ventas.poner(VENTA, {
      monto: 12_990,
      estado: 'borrador',
      sucursalId: LOCAL,
      tipoDocumento: 'boleta',
      folio: null,
    });
    const publisher = new InMemoryEventPublisher();
    const transbank = new MaquinaPorElAgenteAdapter(
      constancias,
      leerConstanciaRevisada,
      MOTIVOS_TRANSBANK,
      DEVOLVER_EN_TRANSBANK,
    );
    const catalogo: CatalogoProveedoresTerminal = { para: () => transbank };
    const lector = new LectorDeCobroPos(maquinas, ventas);
    const reloj = () => T0;
    iniciar = new IniciarCobroPosUseCase(
      intentos,
      maquinas,
      ventas,
      new InMemoryCajaDelTurno(CAJA),
      catalogo,
      publisher,
      lector,
      180,
      reloj,
    );
    sincronizar = new SincronizarIntentoUseCase(
      intentos,
      maquinas,
      catalogo,
      publisher,
      lector,
      correrEnNegocio,
      reloj,
    );
    cancelar = new CancelarCobroPosUseCase(intentos, maquinas, catalogo, publisher, lector, reloj);
    recibir = new RecibirConstanciaDelAgenteUseCase(
      intentos,
      maquinas,
      llave,
      new RevisorDeConstanciasEd25519(),
      constancias,
      sincronizar,
      reloj,
    );
  });

  const cobrar = () =>
    iniciar.execute({
      id: COBRO,
      ventaId: VENTA,
      terminalId: MAQUINA,
      sucursalId: LOCAL,
      usuarioId: null,
    });

  it('mandar no sale a la red y no se aprueba solo: espera la constancia del agente', async () => {
    await enNegocio(async () => {
      expect((await cobrar()).estado).toBe('sin_respuesta');
      expect((await sincronizar.porId({ intentoId: COBRO, forzar: true })).estado).toBe(
        'sin_respuesta',
      );
    });
  });

  it('la constancia firmada por el agente del local aprueba, con la tarjeta que informó la máquina', async () => {
    await enNegocio(async () => {
      await cobrar();
      const lectura = await recibir.execute({ intentoId: COBRO, ...firmar(agente.privada, {}) });
      expect(lectura).toMatchObject({
        estado: 'aprobado',
        autorizacion: 'T00001',
        tarjeta: { marca: 'Visa', ultimos4: '4242', tipo: 'credito' },
      });
    });
  });

  it('una firma de otra llave, o un estado cambiado después de firmar, no aprueban nada', async () => {
    await enNegocio(async () => {
      await cobrar();
      await expect(
        recibir.execute({ intentoId: COBRO, ...firmar(llaves().privada, {}) }),
      ).rejects.toBeInstanceOf(ConstanciaDelAgenteInvalidaException);
      const { firmado, firma } = firmar(agente.privada, { estado: 'rechazado', codigo: 1 });
      await expect(
        recibir.execute({
          intentoId: COBRO,
          firmado: firmado.replace('"rechazado"', '"aprobado"'),
          firma,
        }),
      ).rejects.toBeInstanceOf(ConstanciaDelAgenteInvalidaException);
      expect((await sincronizar.porId({ intentoId: COBRO, forzar: true })).estado).toBe(
        'sin_respuesta',
      );
    });
  });

  it('la constancia de otro cobro no se cree', async () => {
    await enNegocio(async () => {
      await cobrar();
      await expect(
        recibir.execute({
          intentoId: COBRO,
          ...firmar(agente.privada, { idCobro: '7f000000-0000-4000-8000-000000000002' }),
        }),
      ).rejects.toBeInstanceOf(ConstanciaDelAgenteInvalidaException);
    });
  });

  it('P23: la aprobada por otro monto no se bota ni completa la venta: queda en la bandeja con lo que cobró', async () => {
    await enNegocio(async () => {
      await cobrar();

      const lectura = await recibir.execute({ intentoId: COBRO, ...firmar(agente.privada, { monto: 1_299 }) });

      expect(lectura.estado).toBe('aprobado');
      expect(lectura.motivoSinVenta).toBe(
        'La máquina cobró $1.299 y la venta suma $12.990: no se emitió la boleta. Devuélvele el pago al cliente y cóbrale de nuevo.',
      );
    });
  });

  it('sin el agente registrado en el local, pide emparejar el computador de la caja', async () => {
    await enNegocio(async () => {
      await cobrar();
      llave.llave = null;
      await expect(
        recibir.execute({ intentoId: COBRO, ...firmar(agente.privada, {}) }),
      ).rejects.toBeInstanceOf(AgenteSinLlaveDeCobrosException);
    });
  });

  it('un rechazo de Transbank se dice en palabras de la persona', async () => {
    await enNegocio(async () => {
      await cobrar();
      const lectura = await recibir.execute({
        intentoId: COBRO,
        ...firmar(agente.privada, { estado: 'rechazado', codigo: 9 }),
      });
      expect(lectura.estado).toBe('rechazado');
      expect(lectura.motivo).toBe('La máquina no pudo leer la tarjeta. Intenta de nuevo.');
    });
  });

  it('si el agente nunca recibió el cobro, se puede cancelar en el sistema', async () => {
    await enNegocio(async () => {
      await cobrar();
      expect((await cancelar.execute({ intentoId: COBRO })).estado).toBe('cancelado');
    });
  });

  it('Pagos #3: la constancia aprobada de un cobro que la caja canceló no se bota, lo deja aprobado', async () => {
    await enNegocio(async () => {
      await cobrar();
      // El agente no contestó y la caja canceló; el cliente igual pagó en la máquina.
      await cancelar.execute({ intentoId: COBRO });

      const lectura = await recibir.execute({ intentoId: COBRO, ...firmar(agente.privada, {}) });

      expect(lectura.estado).toBe('aprobado');
      expect(lectura.autorizacion).toBe('T00001');
    });
  });
});
