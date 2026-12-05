import { EventPublisher } from '@shared/application/event-publisher';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { ComprobanteVentaRepository } from '../../domain/repositories/comprobante-venta.repository';
import {
  MAXIMO_REENVIOS_SIN_CAMBIOS,
  UMBRAL_BOLETA_NOMINATIVA_CLP_POR_DEFECTO,
} from '../../domain/entities/comprobante-venta.entity';
import { ReceptorFiscal } from '../../domain/value-objects/receptor-fiscal.vo';
import { ComprobanteNoEncontradoException } from '../../ventas.exceptions';
import { ReenvioAlSiiPort } from '../ports/reenvio-al-sii.port';
import { ClaveDeAdminPort } from '../ports/clave-de-admin.port';
import { ClaveDeAdminIncorrectaException } from '../mostrador/autorizar-descuento.use-case';

export interface ReceptorCorregidoInput {
  rut: string;
  razonSocial?: string | null;
  giro?: string | null;
  direccion?: string | null;
  comuna?: string | null;
  ciudad?: string | null;
}

export interface ReenviarAlSiiInput {
  documentoId: string;
  /** Los datos del cliente corregidos. Sin esto se manda igual que antes. */
  receptor?: ReceptorCorregidoInput | null;
  /** Si la sesión es de un administrador: entonces no hace falta la clave. */
  esAdmin?: boolean;
  /** La clave de un administrador, cuando quien lo manda no lo es. */
  clave?: string | null;
}

/** Quién pide el reenvío: un administrador, o alguien con la clave de uno. */
export interface PermisoDeReenvio {
  esAdmin?: boolean;
  clave?: string | null;
}

export interface ReenviarAlSiiOutput {
  folioNuevo: number;
  folioAnulado: number;
  conCambios: boolean;
  /** Cuántas veces más se puede mandar sin cambios. */
  reenviosSinCambiosQuedan: number;
}

/**
 * "VOLVER A ENVIAR AL SII" EN MIS VENTAS (punto 2, decisiones del 18-10).
 *
 * El orden importa y es a propósito:
 *  1. La venta revisa si se puede (rechazada, receptor válido, tope de dos sin
 *     cambios), sin cambiar nada. Si no, no se gasta folio.
 *  2. Fiscal manda el documento con folio nuevo. Si no hay folios, o si otro
 *     toque ya lo mandó, la venta queda como estaba y la persona lo sabe ahí.
 *  3. Recién ahí se guarda la venta, de vuelta en "esperando al SII".
 *
 * Si el paso 3 fallara después del 2, el documento ya salió: `dte.reemitido`
 * saca a la venta de rechazada igual (ver `DteVeredictoHandler`).
 *
 * LO HACE UN ADMINISTRADOR, o un cajero con la clave de uno (re-auditoría del
 * 19-10). No mueve plata ni stock, pero gasta un folio y anula otro ante el
 * SII, que no se deshace: el "reemitir" de fiscal ya lo pedía y este camino,
 * que hace lo mismo, no. Igual que anular la boleta rechazada.
 */
export class ReenviarAlSiiUseCase {
  constructor(
    private readonly comprobantes: ComprobanteVentaRepository,
    private readonly sii: ReenvioAlSiiPort,
    private readonly publisher: EventPublisher,
    private readonly umbralBoletaNominativaClp: number = UMBRAL_BOLETA_NOMINATIVA_CLP_POR_DEFECTO,
    /** Opcional en las pruebas del caso de uso; en la app siempre está, y entonces se exige. */
    private readonly claves?: ClaveDeAdminPort,
  ) {}

  /** Lanza si quien lo pide no es administrador ni trae la clave de uno. */
  async revisarPermiso(permiso: PermisoDeReenvio): Promise<void> {
    if (this.claves === undefined || permiso.esAdmin === true) return;
    const clave = (permiso.clave ?? '').trim();
    if (clave === '' || !(await this.claves.confirmar(clave))) {
      throw new ClaveDeAdminIncorrectaException();
    }
  }

  async execute(input: ReenviarAlSiiInput): Promise<ReenviarAlSiiOutput> {
    await this.revisarPermiso(input);
    return this.yaAutorizado(input);
  }

  /** El reenvío, con el permiso ya revisado (lo usa "volver a enviar todas", que lo revisa una vez). */
  async yaAutorizado(input: ReenviarAlSiiInput): Promise<ReenviarAlSiiOutput> {
    const venta = await this.comprobantes.buscarPorId(UniqueEntityId.desde(input.documentoId));
    if (venta === null) {
      throw new ComprobanteNoEncontradoException(input.documentoId);
    }
    const corregido =
      input.receptor === undefined || input.receptor === null
        ? null
        : ReceptorFiscal.crear({
            rut: Rut.crear(input.receptor.rut),
            razonSocial: limpio(input.receptor.razonSocial),
            giro: limpio(input.receptor.giro),
            direccion: limpio(input.receptor.direccion),
            comuna: limpio(input.receptor.comuna),
            ciudad: limpio(input.receptor.ciudad),
          });

    // Primero se pregunta, sin cambiar nada: si no se puede, no se le pide
    // nada a fiscal y no se gasta folio.
    const { conCambios, receptor } = venta.revisarReenvio(corregido, this.umbralBoletaNominativaClp);
    const resultado = await this.sii.reenviar(
      venta.id.toString(),
      conCambios
        ? {
            rut: receptor.rut.valor,
            razonSocial: receptor.razonSocial,
            giro: receptor.giro,
            direccion: receptor.direccion,
            comuna: receptor.comuna,
            ciudad: receptor.ciudad,
          }
        : null,
    );

    venta.reenviar(corregido, this.umbralBoletaNominativaClp);
    await this.comprobantes.guardar(venta);
    await this.publisher.publish(venta.pullDomainEvents());
    return {
      ...resultado,
      conCambios,
      reenviosSinCambiosQuedan: Math.max(0, MAXIMO_REENVIOS_SIN_CAMBIOS - venta.reenviosSinCambios),
    };
  }
}

function limpio(valor: string | null | undefined): string | null {
  const texto = (valor ?? '').trim();
  return texto === '' ? null : texto;
}
