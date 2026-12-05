import { Logger } from '@nestjs/common';
import { ConexionPos } from '../../domain/entities/conexion-pos.entity';
import { ProveedorPos } from '../../domain/value-objects/proveedor-pos.vo';
import { ConexionPosRepository } from '../../domain/repositories/conexion-pos.repository';
import { CatalogoDeAutorizaciones } from '../../domain/ports/autorizacion-oauth.port';
import { ContextoDeNegocioPort } from '../ports/contexto-de-negocio.port';
import { EstadoDeAutorizacionPort } from '../ports/estado-de-autorizacion.port';
import { OrigenesPermitidosPort } from '../ports/origenes-permitidos.port';

export interface VolverDeLaAutorizacionInput {
  proveedor: string;
  codigo: string | null;
  estado: string | null;
  /** Lo que manda el proveedor si el dueño no autorizó (`access_denied`). */
  error: string | null;
  ahora?: Date;
}

/**
 * - `volver`: se sabe a qué origen devolver al dueño, con `ok` o `error`.
 * - `rechazada`: el `state` no es nuestro o apunta afuera. No se redirige a
 *   ninguna parte: redirigir a lo que diga un `state` adulterado es justo lo
 *   que el atacante quiere.
 */
export type ResultadoDeLaVuelta =
  | { tipo: 'volver'; origen: string; resultado: 'ok' | 'error' }
  | { tipo: 'rechazada' };

/**
 * "CONECTAR CON MERCADO PAGO", LA VUELTA (M2-RF2).
 *
 * Llega sin sesión, así que el negocio sale del `state` firmado y de ningún
 * otro lado. Se cambia el `code` por tokens y se guardan cifrados. Si el dueño
 * vuelve a conectar la MISMA cuenta, se renueva la conexión que ya tenía en vez
 * de sumar otra: sus máquinas siguen colgando de ella.
 *
 * Un problema del proveedor no es una página de error: el dueño vuelve a su
 * pantalla con `conexion=error` y puede intentar de nuevo.
 */
export class VolverDeLaAutorizacionUseCase {
  private readonly logger = new Logger(VolverDeLaAutorizacionUseCase.name);

  constructor(
    private readonly conexiones: ConexionPosRepository,
    private readonly autorizaciones: CatalogoDeAutorizaciones,
    private readonly estados: EstadoDeAutorizacionPort,
    private readonly origenes: OrigenesPermitidosPort,
    private readonly contexto: ContextoDeNegocioPort,
  ) {}

  async execute(input: VolverDeLaAutorizacionInput): Promise<ResultadoDeLaVuelta> {
    const ahora = input.ahora ?? new Date();
    if (input.estado === null) {
      return { tipo: 'rechazada' };
    }
    const lectura = this.estados.leer(input.estado);
    if (!lectura.valido || lectura.datos.proveedor !== input.proveedor) {
      return { tipo: 'rechazada' };
    }
    const { negocioId, origen, venceEl } = lectura.datos;
    // La lista de orígenes se vuelve a mirar: pudo cambiar entre la ida y la vuelta.
    if (!this.origenes.esPermitido(origen)) {
      return { tipo: 'rechazada' };
    }
    if (venceEl <= ahora || input.error !== null || input.codigo === null || input.codigo.trim() === '') {
      return { tipo: 'volver', origen, resultado: 'error' };
    }

    const proveedor = ProveedorPos.desdeClave(lectura.datos.proveedor);
    const codigo = input.codigo;
    try {
      await this.contexto.ejecutarEn(negocioId, () => this.conectar(proveedor, codigo, ahora));
      return { tipo: 'volver', origen, resultado: 'ok' };
    } catch (error) {
      this.logger.warn(
        `La vuelta de ${proveedor.nombreVisible} no se pudo completar para el negocio ${negocioId}: ${(error as Error).message}`,
      );
      return { tipo: 'volver', origen, resultado: 'error' };
    }
  }

  private async conectar(proveedor: ProveedorPos, codigo: string, ahora: Date): Promise<void> {
    const concedida = await this.autorizaciones.para(proveedor).canjearCodigo(codigo, ahora);
    const existente = await this.conexiones.buscarPorCuentaDelProveedor(proveedor, concedida.cuentaProveedorId);
    if (existente !== null) {
      existente.reconectarPorOAuth(concedida.tokens, concedida.cuenta, ahora);
      await this.conexiones.guardar(existente);
      return;
    }
    const conexion = ConexionPos.conectarPorOAuth({
      proveedor,
      tokens: concedida.tokens,
      cuenta: concedida.cuenta,
      cuentaProveedorId: concedida.cuentaProveedorId,
      ahora,
    });
    await this.conexiones.guardar(conexion);
  }
}
