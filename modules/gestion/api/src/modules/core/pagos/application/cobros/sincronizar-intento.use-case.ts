import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { IntentoCobroPos } from '../../domain/entities/intento-cobro-pos.entity';
import { EstadoIntentoPos } from '../../domain/value-objects/estado-intento-pos.vo';
import { IntentoCobroPosRepository } from '../../domain/repositories/intento-cobro-pos.repository';
import { CatalogoProveedoresTerminal } from '../../domain/ports/proveedor-terminal.port';
import { IntentoCobroPosNoEncontradoException } from '../../pagos.exceptions';
import { LecturaCobroPos, LectorDeCobroPos } from '../lectura-cobro-pos';
import { ResolverMaquinaPort } from '../ports/resolver-maquina.port';
import { CorrerEnNegocio } from '../correr-en-negocio';
import {
  cancelarEnElProveedorSinFallar,
  guardarOReleer,
  preguntarAlProveedor,
  proveedorDeLaMaquina,
} from './hablar-con-la-maquina';

export interface SincronizarPorIdInput {
  intentoId: string;
  /**
   * `true` = preguntarle al proveedor aunque se le haya preguntado hace poco.
   * Es lo que hace "revisar" (la persona miró la máquina) y el aviso del
   * proveedor. La consulta de la pantalla va sin forzar (NF-4).
   */
  forzar?: boolean;
}

export interface SincronizarPorReferenciaInput {
  /** El id que el proveedor le puso al cobro (el order id de Mercado Pago). */
  referenciaProveedor: string;
}

/**
 * PONE EL INTENTO AL DÍA CON LO QUE DICE EL PROVEEDOR.
 *
 * Es la única puerta por la que un cobro vivo cambia según el proveedor: la usa
 * la consulta de la pantalla, "revisar", el barrido y el aviso del proveedor
 * (Mercado Pago avisa por webhook; la entrada `porReferencia` es para eso, y
 * corre sin negocio en el pedido porque el aviso no trae uno).
 *
 * Nunca aprueba a mano: siempre le pregunta al proveedor (§13.1). Y guarda con
 * control de versión (M0-RF4): si dos consultas llegan a la vez y las dos
 * ven "aprobado", solo la que guarda primero publica el evento.
 */
export class SincronizarIntentoUseCase {
  constructor(
    private readonly intentos: IntentoCobroPosRepository,
    private readonly maquinas: ResolverMaquinaPort,
    private readonly proveedores: CatalogoProveedoresTerminal,
    private readonly publisher: EventPublisher,
    private readonly lector: LectorDeCobroPos,
    private readonly correrEnNegocio: CorrerEnNegocio,
    private readonly reloj: () => Date = () => new Date(),
  ) {}

  async porId(input: SincronizarPorIdInput): Promise<LecturaCobroPos> {
    const intento = await this.intentos.buscarPorId(UniqueEntityId.desde(input.intentoId));
    if (intento === null) {
      throw new IntentoCobroPosNoEncontradoException(input.intentoId);
    }
    const alDia = await this.sincronizar(intento, { forzar: input.forzar ?? false });
    return this.lector.leer(alDia);
  }

  /** Sincroniza los intentos con esa referencia, sean del negocio que sean. Devuelve cuántos encontró. */
  async porReferencia(input: SincronizarPorReferenciaInput): Promise<{ intentos: number }> {
    const encontrados = await this.intentos.buscarPorReferenciaEnTodosLosNegocios(input.referenciaProveedor);
    for (const encontrado of encontrados) {
      await this.correrEnNegocio(encontrado.tenantId, encontrado.sucursalId, async () => {
        const intento = await this.intentos.buscarPorId(UniqueEntityId.desde(encontrado.intentoId));
        if (intento !== null) {
          await this.sincronizar(intento, { forzar: true });
        }
      });
    }
    return { intentos: encontrados.length };
  }

  /**
   * Sincroniza un intento ya leído y devuelve cómo quedó (releído, si otro
   * pedido lo cambió primero). No lanza por culpa del proveedor: si no
   * contesta, el intento sigue como estaba y el reloj de la espera corre.
   */
  async sincronizar(intento: IntentoCobroPos, opciones: { forzar: boolean }): Promise<IntentoCobroPos> {
    const ahora = this.reloj();
    // Un cancelado se mira solo cuando alguien trae noticias (el aviso del
    // proveedor, la constancia del agente, la persona que revisa): la consulta
    // de la pantalla cada dos segundos no tiene por qué molestar al proveedor.
    if (opciones.forzar && intento.esperaUnPagoTardio()) {
      return this.buscarPagoTardio(intento, ahora);
    }
    // Un cobro que se está mandando es del pedido que lo manda: tocarlo acá
    // sería pisarle la respuesta de la máquina.
    if (!intento.estado.estaVivo() || intento.seEstaMandando(ahora)) {
      return intento;
    }

    let cambio = false;
    const maquina = await this.maquinas.resolver(intento.terminalId.toString());
    const proveedor = proveedorDeLaMaquina(maquina, this.proveedores);
    if (proveedor !== null && maquina !== null) {
      if (opciones.forzar || intento.tocaConsultar(ahora, proveedor.segundosEntreConsultas)) {
        const respuesta = await preguntarAlProveedor(proveedor, maquina, intento);
        intento.registrarConsulta(ahora);
        if (respuesta !== null) {
          intento.aplicarRespuesta(respuesta, ahora);
        }
        cambio = true;
      }
    }
    // Un `pendiente` cuyo envío ya terminó y del que nadie sabe nada está en
    // duda: el proceso que lo mandaba se pudo haber caído con la máquina ya
    // cobrando.
    if (intento.estado.equals(EstadoIntentoPos.PENDIENTE)) {
      intento.marcarSinRespuesta();
      cambio = true;
    }
    const acabaDeVencer = intento.expirarSiVencio(ahora);
    if (acabaDeVencer) {
      cambio = true;
    }
    if (!cambio) {
      return intento;
    }

    const { intento: guardado, gano } = await guardarOReleer(this.intentos, intento);
    if (gano) {
      await this.publisher.publish(intento.pullDomainEvents());
      // SE LIBERA LA MÁQUINA AL VENCER, no cuando alguien se acuerda. Nuestra
      // espera termina en minutos, pero la orden sigue encolada en la pantalla
      // del aparato y desde ahí todo cobro nuevo rebota. Mientras la orden se
      // pueda cancelar, esto la saca; una vez que vence del lado de Mercado Pago
      // ya no la cancela nadie y hay que esperar a que el aparato sincronice.
      // Mejor esfuerzo: si falla, el intento ya quedó expirado igual.
      if (acabaDeVencer && proveedor !== null && maquina !== null) {
        await cancelarEnElProveedorSinFallar(proveedor, maquina, intento);
      }
      // Los que escuchan pueden haber tocado el intento: la venta que se
      // completa sola lo manda a la bandeja con el motivo si no pudo emitir.
      // Se relee para contestar cómo quedó, no cómo estaba antes de avisar.
      return (await this.intentos.buscarPorId(intento.id)) ?? intento;
    }
    return guardado;
  }

  /**
   * UN COBRO CANCELADO QUE EL CLIENTE IGUAL PAGÓ (Pagos #3).
   *
   * Antes se botaba sin aviso: la caja lo cancelaba mientras el cliente
   * pagaba (el agente del local no contestó, o Mercado Pago no soltó la orden),
   * el aprobado llegaba después y acá se ignoraba. Al cliente se le descontaba
   * la plata y no quedaba venta, ni cobro, ni aviso.
   *
   * Ahora se le pregunta al proveedor, y si dice que se pagó, el pago manda:
   * la venta se completa sola si todavía se puede, y si no, el cobro queda en
   * la bandeja de cobros sin venta con su aviso al dueño.
   */
  private async buscarPagoTardio(intento: IntentoCobroPos, ahora: Date): Promise<IntentoCobroPos> {
    const maquina = await this.maquinas.resolver(intento.terminalId.toString());
    const proveedor = proveedorDeLaMaquina(maquina, this.proveedores);
    if (proveedor === null || maquina === null) {
      return intento;
    }
    const respuesta = await preguntarAlProveedor(proveedor, maquina, intento);
    if (respuesta?.estado !== 'aprobado') {
      return intento;
    }
    const ventaConOtroCobro =
      intento.ventaId !== null && (await this.intentos.otroCobroDeLaVenta(intento.ventaId, intento.id)) !== null;
    intento.registrarConsulta(ahora);
    intento.aprobarDespuesDeCancelar(respuesta, ahora, { ventaConOtroCobro });
    const { intento: guardado, gano } = await guardarOReleer(this.intentos, intento);
    if (!gano) {
      return guardado;
    }
    await this.publisher.publish(intento.pullDomainEvents());
    return (await this.intentos.buscarPorId(intento.id)) ?? intento;
  }
}
