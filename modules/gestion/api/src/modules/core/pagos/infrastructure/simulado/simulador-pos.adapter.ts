import { Injectable } from '@nestjs/common';
import {
  ConsultaCobroTerminal,
  EstadoDeLaMaquina,
  ProveedorTerminalPort,
  ResultadoDevolucion,
  ResultadoProveedor,
  SolicitudCobroTerminal,
  SolicitudDevolucion,
} from '../../domain/ports/proveedor-terminal.port';

/**
 * La máquina de mentira de la demo (el modo simulado del módulo, análogo al
 * `FISCAL_MODO` simulado): acepta el envío y aprueba a la primera consulta,
 * así el flujo completo de la caja —mandar, esperar, cobrar— se puede mostrar
 * sin hardware. Un monto terminado en 13 se rechaza por fondos insuficientes,
 * para poder demostrar también el camino triste sin desenchufar nada.
 */
@Injectable()
export class SimuladorPosAdapter implements ProveedorTerminalPort {
  /** Nadie a quien cuidarle el límite: se puede preguntar siempre. */
  readonly segundosEntreConsultas = 0;

  private readonly montos = new Map<string, number>();

  enviarCobro(solicitud: SolicitudCobroTerminal): Promise<ResultadoProveedor> {
    this.montos.set(solicitud.idempotencyKey, solicitud.montoPesos);
    return Promise.resolve({ estado: 'en_terminal' });
  }

  consultarCobro(consulta: ConsultaCobroTerminal): Promise<ResultadoProveedor> {
    // Un reinicio del server borra el mapa: los cobros que quedaron colgados
    // se aprueban igual, para que la demo nunca quede trabada en "esperando".
    const monto = this.montos.get(consulta.idempotencyKey) ?? 0;
    if (monto % 100 === 13) {
      return Promise.resolve({ estado: 'rechazado', motivoRechazo: 'Fondos insuficientes' });
    }
    return Promise.resolve({
      estado: 'aprobado',
      autorizacion: `SIM-${consulta.idempotencyKey.slice(0, 8)}`,
      tarjeta: { marca: 'Visa', ultimos4: '4242', tipo: 'debito' },
      respuesta: { proveedor: 'simulado' },
    });
  }

  cancelarCobro(consulta: ConsultaCobroTerminal): Promise<void> {
    this.montos.delete(consulta.idempotencyKey);
    return Promise.resolve();
  }

  devolver(solicitud: SolicitudDevolucion): Promise<ResultadoDevolucion> {
    return Promise.resolve({ estado: 'devuelta', referenciaDevolucion: `SIM-DEV-${solicitud.idempotencyKey.slice(0, 8)}` });
  }

  estadoDeLaMaquina(): Promise<EstadoDeLaMaquina> {
    return Promise.resolve({ existe: true, modo: 'integrado' });
  }
}
