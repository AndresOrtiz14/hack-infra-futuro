import {
  ConsultaCobroTerminal,
  ProveedorTerminalPort,
  ResultadoDevolucion,
  ResultadoProveedor,
  SolicitudCobroTerminal,
} from '../../domain/ports/proveedor-terminal.port';

/**
 * Lo que responde el proveedor en un paso del guion: una respuesta, un error
 * (el corte de red, el proveedor que no toma el cobro) o una función, para
 * cuando la prueba necesita decidir el momento exacto en que contesta.
 */
export type PasoDelGuion = ResultadoProveedor | Error | (() => Promise<ResultadoProveedor>);

/**
 * UN PROVEEDOR SIMULADO AL QUE CADA PRUEBA LE DICTA QUÉ RESPONDER.
 *
 * Es un doble de test, como los repositorios en memoria: ningún módulo lo
 * cablea. Lo usan los specs de los casos de uso y los e2e (reemplazando al
 * simulador de la demo) para armar lo que con una máquina de verdad no se
 * puede repetir a voluntad: el envío que se corta con el pago aprobado igual,
 * la máquina que se queda con el cobro, dos consultas que llegan juntas.
 *
 * Anota todo lo que le piden, así la prueba puede afirmar "la máquina recibió
 * un solo cobro".
 */
export class ProveedorGuionado implements ProveedorTerminalPort {
  segundosEntreConsultas = 0;
  readonly envios: SolicitudCobroTerminal[] = [];
  readonly consultas: ConsultaCobroTerminal[] = [];
  readonly cancelaciones: ConsultaCobroTerminal[] = [];

  private pasoAlEnviar: PasoDelGuion = { estado: 'en_terminal' };
  private pasoAlConsultar: PasoDelGuion = { estado: 'en_terminal' };

  /** Qué contesta al mandar un cobro, de acá en adelante. */
  alEnviar(paso: PasoDelGuion): this {
    this.pasoAlEnviar = paso;
    return this;
  }

  /** Qué contesta al preguntar por un cobro, de acá en adelante. */
  alConsultar(paso: PasoDelGuion): this {
    this.pasoAlConsultar = paso;
    return this;
  }

  /** Vuelve al guion de partida y olvida lo anotado. */
  reiniciar(): void {
    this.envios.length = 0;
    this.consultas.length = 0;
    this.cancelaciones.length = 0;
    this.segundosEntreConsultas = 0;
    this.pasoAlEnviar = { estado: 'en_terminal' };
    this.pasoAlConsultar = { estado: 'en_terminal' };
  }

  enviarCobro(solicitud: SolicitudCobroTerminal): Promise<ResultadoProveedor> {
    this.envios.push(solicitud);
    return ProveedorGuionado.ejecutar(this.pasoAlEnviar);
  }

  consultarCobro(consulta: ConsultaCobroTerminal): Promise<ResultadoProveedor> {
    this.consultas.push(consulta);
    return ProveedorGuionado.ejecutar(this.pasoAlConsultar);
  }

  cancelarCobro(consulta: ConsultaCobroTerminal): Promise<void> {
    this.cancelaciones.push(consulta);
    return Promise.resolve();
  }

  devolver(): Promise<ResultadoDevolucion> {
    return Promise.resolve({ estado: 'devuelta' });
  }

  private static ejecutar(paso: PasoDelGuion): Promise<ResultadoProveedor> {
    if (paso instanceof Error) {
      return Promise.reject(paso);
    }
    if (typeof paso === 'function') {
      return paso();
    }
    return Promise.resolve(paso);
  }
}
