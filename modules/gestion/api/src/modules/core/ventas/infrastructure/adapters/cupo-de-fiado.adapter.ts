import { Injectable, Optional } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { UsuarioContext } from '@shared/infrastructure/usuario-context';
import { UsuarioRepository } from '@modules/identidad/domain/repositories/usuario.repository';
import {
  AlcanceDelNegocioPort,
  elNegocioUsaElModulo,
} from '@modules/identidad/application/ports/alcance-del-negocio.port';
import { ClienteRepository } from '@modules/clientes/domain/repositories/cliente.repository';
import { CuentaCorrienteClienteRepository } from '@modules/tesoreria/domain/repositories/cuenta-corriente-cliente.repository';
import { CupoDeFiadoPort, EstadoDelCupo } from '../../application/ports/cupo-de-fiado.port';

/**
 * El tope lo pone clientes; lo que ya debe lo sabe tesorería.
 *
 * EL CUPO SE CONSUME, NO SE PREGUNTA: antes esto leía la deuda sin candado y
 * decidía en el aire, así que dos ventas fiadas simultáneas (el cliente en la
 * caja 1, la señora con la misma cuenta en la caja 2) veían la misma deuda y
 * las dos pasaban el tope juntas. Ahora la verificación aprobada deja una
 * RESERVA bajo el candado de la cuenta corriente del cliente
 * (`consumirCupoDeFiado`): la segunda venta ve la reserva de la primera y
 * rebota. La reserva la consume el cargo real de la venta al aterrizar en el
 * kardex, y si la venta no llega a emitirse, expira sola y libera el cupo.
 */
@Injectable()
export class CupoDeFiadoAdapter implements CupoDeFiadoPort {
  constructor(
    private readonly clientes: ClienteRepository,
    private readonly cuentas: CuentaCorrienteClienteRepository,
    /**
     * El plan y los módulos del negocio, lo mismo que mira el candado. Sin él
     * (pruebas) se fía como siempre.
     */
    @Optional() private readonly alcance?: AlcanceDelNegocioPort,
    /** Quién vende y qué módulos tiene, leído de la base como el candado. Sin él, se fía como siempre. */
    @Optional() private readonly usuarios?: UsuarioRepository,
  ) {}

  async laPersonaPuedeFiar(): Promise<boolean> {
    const usuarioId = UsuarioContext.actual();
    if (this.usuarios === undefined || usuarioId === null) return true;
    const usuario = await this.usuarios.buscarPorId(UniqueEntityId.desde(usuarioId));
    if (usuario === null) return true;
    return usuario.esAdmin || usuario.modulosPermitidos.some((m) => m.clave === 'cuenta_corriente');
  }

  async verificar(clienteId: string, monto: number, comprobanteId: string): Promise<EstadoDelCupo> {
    // CON FIADO APAGADO NO SE FÍA (#79, 29-11-2026). Apagarlo solo escondía el
    // botón: el servidor seguía aceptando ventas a crédito, y su deuda quedaba
    // en una pantalla que el negocio ya no ve. Si no se sabe (el negocio no
    // está o la base no contestó), se decide como el candado: que sí.
    if (this.alcance !== undefined) {
      const alcance = await this.alcance.alcanceDe(TenantContext.currentTenantId());
      if (!elNegocioUsaElModulo(alcance, 'cuenta_corriente')) {
        return {
          permitido: false,
          deuda: 0,
          tope: null,
          mensaje: 'Fiado está apagado en este negocio. Cobra con otro medio, o enciende Fiado en Configuración.',
          fiadoApagado: true,
        };
      }
    }

    const cliente = await this.clientes.buscarPorId(UniqueEntityId.desde(clienteId));
    const tope = cliente?.topeFiado ?? null;

    // Sin tope no hay nada que hacer valer NI que reservar: es el caso de
    // casi todos los clientes, y de todos los que ya existían antes de que
    // esto se pudiera cargar.
    if (tope === null) {
      const cuenta = await this.cuentas.buscarPorClienteId(UniqueEntityId.desde(clienteId));
      return { permitido: true, deuda: cuenta?.saldoDeudor.pesos ?? 0, tope: null, mensaje: '' };
    }

    const montoRedondeado = Math.round(monto);
    // La reserva viaja CON el id del comprobante: es lo que hace que el
    // reintento de esta misma venta reencuentre la suya en vez de dejar otra
    // (ver el contrato en `consumirCupoDeFiado`).
    const resultado = await this.cuentas.consumirCupoDeFiado(
      UniqueEntityId.desde(clienteId),
      montoRedondeado,
      tope,
      comprobanteId,
    );
    if (resultado.permitido) {
      return { permitido: true, deuda: resultado.deuda, tope, mensaje: '' };
    }
    const quedaria = resultado.deuda + montoRedondeado;
    return {
      permitido: false,
      // `deuda` incluye lo que está pasando por caja en este momento: para el
      // tope, una venta a medio cobrar YA es deuda.
      deuda: resultado.deuda,
      tope,
      mensaje:
        `${cliente?.nombre ?? 'El cliente'} ya debe ${pesos(resultado.deuda)} y su tope es ${pesos(tope)}. ` +
        `Con esta venta quedaría en ${pesos(quedaria)}. Cóbrale algo de lo que debe, o súbele el tope si igual le quieres fiar.`,
    };
  }
}

/** El monto como lo lee el comerciante, no como lo guarda la base. */
function pesos(monto: number): string {
  return `$${monto.toLocaleString('es-CL')}`;
}
