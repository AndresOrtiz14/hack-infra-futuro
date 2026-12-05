import { ProveedorPos } from '../../domain/value-objects/proveedor-pos.vo';
import { CatalogoDeAutorizaciones } from '../../domain/ports/autorizacion-oauth.port';
import { ContextoDeNegocioPort } from '../ports/contexto-de-negocio.port';
import { EstadoDeAutorizacionPort } from '../ports/estado-de-autorizacion.port';
import { OrigenesPermitidosPort } from '../ports/origenes-permitidos.port';
import {
  OrigenNoPermitidoException,
  ProveedorNoDisponibleException,
  ProveedorNoSeConectaAsiException,
} from '../../pagos.exceptions';

/**
 * Cuánto dura la ida y vuelta al proveedor. El `code` de Mercado Pago vale 10
 * minutos, pero el dueño puede tener que entrar a su cuenta primero.
 */
export const DURACION_DE_LA_AUTORIZACION_MS = 30 * 60 * 1_000;

export interface AutorizarConexionInput {
  proveedor: string;
  /** El origen del front que pidió conectar (la cabecera `Origin`). */
  origen: string | null;
  ahora?: Date;
}

/**
 * "CONECTAR CON MERCADO PAGO", PASO 1 (M2-RF2): arma la dirección a la que va el
 * dueño. El `state` lleva firmado de qué negocio es y a qué origen volver.
 */
export class AutorizarConexionUseCase {
  constructor(
    private readonly autorizaciones: CatalogoDeAutorizaciones,
    private readonly estados: EstadoDeAutorizacionPort,
    private readonly origenes: OrigenesPermitidosPort,
    private readonly contexto: ContextoDeNegocioPort,
  ) {}

  execute(input: AutorizarConexionInput): { url: string } {
    const ahora = input.ahora ?? new Date();
    const proveedor = ProveedorPos.desdeClave(input.proveedor);
    if (!proveedor.seConectaPorOAuth()) {
      throw new ProveedorNoSeConectaAsiException(proveedor.nombreVisible, 'con un botón');
    }
    const oauth = this.autorizaciones.para(proveedor);
    if (!oauth.disponible()) {
      throw new ProveedorNoDisponibleException(proveedor.nombreVisible);
    }
    if (input.origen === null || !this.origenes.esPermitido(input.origen)) {
      throw new OrigenNoPermitidoException();
    }

    const estado = this.estados.firmar({
      negocioId: this.contexto.negocioActual(),
      proveedor: proveedor.clave,
      origen: input.origen,
      venceEl: new Date(ahora.getTime() + DURACION_DE_LA_AUTORIZACION_MS),
    });
    return { url: oauth.urlDeAutorizacion(estado) };
  }
}
