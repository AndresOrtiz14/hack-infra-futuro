import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { EventPublisher } from '@shared/application/event-publisher';
import { IntentoCobroPos } from '../../domain/entities/intento-cobro-pos.entity';
import { EstadoIntentoPos } from '../../domain/value-objects/estado-intento-pos.vo';
import { MedioPagoPos } from '../../domain/value-objects/medio-pago-pos.vo';
import { ProveedorPos } from '../../domain/value-objects/proveedor-pos.vo';
import { IntentoCobroPosRepository } from '../../domain/repositories/intento-cobro-pos.repository';
import { CatalogoProveedoresTerminal, ProveedorTerminalPort } from '../../domain/ports/proveedor-terminal.port';
import {
  IdDeCobroEnUsoException,
  MaquinaDeOtroLocalException,
  ProveedorRechazoElEnvioException,
  VentaDeOtroLocalException,
  VentaDelCobroNoEncontradaException,
  VentaNoEstaEnBorradorException,
  VentaYaCobradaException,
  YaHayUnCobroEnCursoException,
} from '../../pagos.exceptions';
import { LecturaCobroPos, LectorDeCobroPos } from '../lectura-cobro-pos';
import { MaquinaResuelta, ResolverMaquinaPort } from '../ports/resolver-maquina.port';
import { MontoDeLaVentaPort } from '../ports/monto-de-la-venta.port';
import { CajaDelTurnoPort } from '../ports/caja-del-turno.port';
import { cancelarEnElProveedorSinFallar, exigirMaquinaOperativa, guardarOReleer } from './hablar-con-la-maquina';

export interface IniciarCobroPosInput {
  /**
   * Id de ESTE intento, generado por la pantalla (uuid): dos llamadas con el
   * mismo id son el mismo cobro — la segunda devuelve el primero sin volver a
   * molestar a la máquina.
   */
  id: string;
  ventaId: string;
  terminalId: string;
  /** El local de la sesión (M0-RF5). */
  sucursalId: string;
  /** Quién lo manda (M0-RF5). */
  usuarioId: string | null;
  /** Preferencia de la caja, si la hay ('credito' | 'debito'). Sin ella, elige el cliente en la máquina. */
  medioPago?: string;
}

export interface CobroDePruebaInput {
  id?: string;
  terminalId: string;
  montoPesos: number;
  sucursalId: string;
  usuarioId: string | null;
}

/**
 * LOS UUID SE COMPARAN EN MINÚSCULAS.
 *
 * El validador acepta un uuid en mayúsculas, pero la base siempre lo devuelve
 * en minúsculas. Comparados tal cual, el reintento de un cobro con el id en
 * mayúsculas se leía como "ese id es de otro cobro", y una sesión con el local
 * en mayúsculas no podía cobrar ninguna venta. Por eso se pasan a minúsculas al
 * entrar, y lo que viene de los puertos se compara igual.
 */
const uuid = (valor: string): string => valor.toLowerCase();
const mismoUuid = (uno: string, otro: string): boolean => uuid(uno) === uuid(otro);

/** Qué dice la máquina en el cobro de prueba. */
const DESCRIPCION_DE_PRUEBA = 'Prueba de HiGestio: recházala en la máquina';

/**
 * Manda un cobro a la máquina (M0-RF1 a RF3, RF5).
 *
 * El orden es lo que evita cobrar sin registro:
 *  1. el monto sale de la venta en borrador, leída en el servidor;
 *  2. el intento se GUARDA antes de hablar con la máquina — si el guardado
 *     falla, la máquina nunca se entera;
 *  3. recién ahí se manda. Si el proveedor dice que no lo tomó, queda
 *     rechazado; si no contesta a tiempo, queda `sin_respuesta` y se sigue
 *     preguntando. Nunca rechazado por un corte de red.
 */
export class IniciarCobroPosUseCase {
  constructor(
    private readonly intentos: IntentoCobroPosRepository,
    private readonly maquinas: ResolverMaquinaPort,
    private readonly ventas: MontoDeLaVentaPort,
    private readonly cajas: CajaDelTurnoPort,
    private readonly proveedores: CatalogoProveedoresTerminal,
    private readonly publisher: EventPublisher,
    private readonly lector: LectorDeCobroPos,
    /** Cuántos segundos espera la caja antes de dar el intento por expirado. */
    private readonly esperaSegundos: number,
    private readonly reloj: () => Date = () => new Date(),
  ) {}

  async execute(entrada: IniciarCobroPosInput): Promise<LecturaCobroPos> {
    const input: IniciarCobroPosInput = {
      ...entrada,
      id: uuid(entrada.id),
      ventaId: uuid(entrada.ventaId),
      terminalId: uuid(entrada.terminalId),
      sucursalId: uuid(entrada.sucursalId),
      usuarioId: entrada.usuarioId !== null ? uuid(entrada.usuarioId) : null,
    };
    const id = UniqueEntityId.desde(input.id);
    // El reintento se reconoce ANTES de mirar la venta: si el primero ya se
    // aprobó y la venta quedó emitida, el reintento tiene que ver ese cobro,
    // no un "la venta ya no está abierta".
    const existente = await this.intentos.buscarPorId(id);
    if (existente !== null) {
      const mismaVenta = existente.ventaId !== null && mismoUuid(existente.ventaId.toString(), input.ventaId);
      if (!mismaVenta || !mismoUuid(existente.terminalId.toString(), input.terminalId)) {
        throw new IdDeCobroEnUsoException(input.id);
      }
      return this.lector.leer(existente);
    }

    const maquina = exigirMaquinaOperativa(await this.maquinas.resolver(input.terminalId), input.terminalId);
    const proveedor = this.proveedores.para(ProveedorPos.desdeClave(maquina.proveedor));

    const venta = await this.ventas.de(input.ventaId);
    if (venta === null) {
      throw new VentaDelCobroNoEncontradaException(input.ventaId);
    }
    if (venta.estado !== 'borrador') {
      throw new VentaNoEstaEnBorradorException(venta.estado);
    }
    if (!mismoUuid(venta.sucursalId, input.sucursalId)) {
      throw new VentaDeOtroLocalException();
    }
    if (maquina.sucursalId !== null && !mismoUuid(maquina.sucursalId, input.sucursalId)) {
      throw new MaquinaDeOtroLocalException(maquina.nombre);
    }

    const cajaId = await this.cajas.cajaAbierta();
    const ahora = this.reloj();
    const intento = IntentoCobroPos.iniciar({
      id,
      terminalId: UniqueEntityId.desde(uuid(maquina.terminalId)),
      ventaId: UniqueEntityId.desde(input.ventaId),
      monto: Money.desdePesos(venta.monto),
      medioPago: input.medioPago !== undefined ? MedioPagoPos.desdeClave(input.medioPago) : null,
      descripcion: null,
      sucursalId: UniqueEntityId.desde(input.sucursalId),
      cajaId: cajaId !== null ? UniqueEntityId.desde(uuid(cajaId)) : null,
      usuarioId: input.usuarioId !== null ? UniqueEntityId.desde(input.usuarioId) : null,
      creado: ahora,
      vence: new Date(ahora.getTime() + this.esperaSegundos * 1_000),
    });
    return this.mandar(intento, maquina, proveedor);
  }

  /**
   * El cobro de prueba de una máquina ("Probar", M2-RF6): sin venta, por un
   * monto chico, para que el dueño lo rechace en la máquina. Mismo camino que
   * un cobro de verdad: se guarda antes de mandar y se sigue igual.
   */
  async cobroDePrueba(input: CobroDePruebaInput): Promise<LecturaCobroPos> {
    const terminalId = uuid(input.terminalId);
    const maquina = exigirMaquinaOperativa(await this.maquinas.resolver(terminalId), terminalId);
    const proveedor = this.proveedores.para(ProveedorPos.desdeClave(maquina.proveedor));
    const ahora = this.reloj();
    const intento = IntentoCobroPos.iniciar({
      id: input.id !== undefined ? UniqueEntityId.desde(uuid(input.id)) : undefined,
      terminalId: UniqueEntityId.desde(uuid(maquina.terminalId)),
      ventaId: null,
      monto: Money.desdePesos(input.montoPesos),
      medioPago: null,
      descripcion: DESCRIPCION_DE_PRUEBA,
      sucursalId: UniqueEntityId.desde(uuid(input.sucursalId)),
      cajaId: null,
      usuarioId: input.usuarioId !== null ? UniqueEntityId.desde(uuid(input.usuarioId)) : null,
      creado: ahora,
      vence: new Date(ahora.getTime() + this.esperaSegundos * 1_000),
    });
    return this.mandar(intento, maquina, proveedor);
  }

  private async mandar(
    intento: IntentoCobroPos,
    maquina: MaquinaResuelta,
    proveedor: ProveedorTerminalPort,
  ): Promise<LecturaCobroPos> {
    // M0-RF1: primero queda escrito. Si esto lanza, la máquina nunca se entera.
    const creado = await this.intentos.crear(intento);
    if (!creado.creado) {
      const { existente } = creado;
      if (existente.id.equals(intento.id)) {
        // El doble clic con el mismo id: el otro pedido ya lo está mandando.
        return this.lector.leer(existente);
      }
      if (existente.estado.equals(EstadoIntentoPos.APROBADO)) {
        throw new VentaYaCobradaException(existente.id.toString());
      }
      throw new YaHayUnCobroEnCursoException(existente.id.toString());
    }

    try {
      const respuesta = await proveedor.enviarCobro({
        idempotencyKey: intento.id.toString(),
        serial: maquina.serial,
        credencial: maquina.credencial,
        montoPesos: intento.monto.pesos,
        medioPago: intento.medioPago?.clave ?? null,
        descripcion: intento.descripcion,
      });
      intento.aplicarRespuesta(respuesta, this.reloj());
    } catch (error) {
      if (error instanceof ProveedorRechazoElEnvioException) {
        intento.rechazar(error.motivo, this.reloj());
      } else {
        // M0-RF2: se cortó o tardó. Puede que la máquina lo tenga: se sigue preguntando.
        intento.marcarSinRespuesta();
      }
    }

    const { intento: guardado, gano } = await guardarOReleer(this.intentos, intento);
    if (!gano) {
      // Alguien lo tocó mientras se mandaba. Si lo cancelaron y el proveedor
      // alcanzó a tomarlo, se intenta sacarlo de la máquina.
      if (guardado.estado.equals(EstadoIntentoPos.CANCELADO) && intento.estado.equals(EstadoIntentoPos.EN_TERMINAL)) {
        await cancelarEnElProveedorSinFallar(proveedor, maquina, intento);
      }
      return this.lector.leer(guardado);
    }
    await this.publisher.publish(intento.pullDomainEvents());
    // Igual que al sincronizar: si el proveedor aprobó de una, la venta que se
    // completa sola ya tocó el intento y hay que leer cómo quedó.
    return this.lector.leer((await this.intentos.buscarPorId(intento.id)) ?? intento);
  }
}
