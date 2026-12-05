import { ClaveDeAdminPort } from '../ports/clave-de-admin.port';
import { ErrorDeVentas } from '../../ventas.exceptions';
import { AutorizacionesDeDescuentoPort } from './tope-de-descuento';

/**
 * La clave que se tipeó no es la de ningún administrador activo.
 *
 * Mismo código que el de la caja (`CLAVE_INCORRECTA`): no es un 401, porque la
 * sesión está bien y equivocarse al tipear no puede echar al cajero.
 */
export class ClaveDeAdminIncorrectaException extends ErrorDeVentas {
  readonly code = 'CLAVE_INCORRECTA';

  constructor() {
    super('Esa no es una clave de administrador. Pídele a quien administra que la escriba');
  }
}

/**
 * QUIÉN ESCRIBIÓ LA CLAVE: su id (para guardarlo en la autorización) y su
 * nombre (para la bitácora, que si no queda a nombre del cajero de la sesión).
 * Lanza si la clave no es de ningún administrador. Sin `quienAutoriza`, solo
 * confirma, y no se sabe quién fue.
 */
export async function administradorDeLaClave(
  claves: ClaveDeAdminPort,
  clave: string,
): Promise<{ id: string | null; nombre: string | null }> {
  if (claves.quienAutoriza === undefined) {
    if (!(await claves.confirmar(clave))) throw new ClaveDeAdminIncorrectaException();
    return { id: null, nombre: null };
  }
  const id = await claves.quienAutoriza(clave);
  if (id === null) throw new ClaveDeAdminIncorrectaException();
  const nombre = claves.nombreDe === undefined ? null : await claves.nombreDe(id).catch(() => null);
  return { id, nombre };
}

export interface AutorizarDescuentoInput {
  clave: string;
  /** El mayor % que se autoriza: la venta podrá llevar hasta ese. */
  porcentaje?: number;
  monto?: number;
  sobre?: string;
}

/**
 * UN DESCUENTO A MANO MÁS GRANDE QUE EL TOPE DEL NEGOCIO, autorizado por un
 * administrador sobre el mostrador del cajero.
 *
 * El carrito vive en la pantalla hasta que se cobra, así que acá se decide si
 * la clave sirve y, si sirve, QUEDA GUARDADO el porcentaje autorizado: la venta
 * lo trae de vuelta (`autorizacionDescuentoId`) y el servidor revisa que
 * alcance (ver `tope-de-descuento.ts`). El endpoint deja en la bitácora qué
 * descuento se autorizó y sobre qué.
 */
export class AutorizarDescuentoUseCase {
  constructor(
    private readonly claves: ClaveDeAdminPort,
    private readonly autorizaciones?: AutorizacionesDeDescuentoPort,
  ) {}

  async execute(
    input: AutorizarDescuentoInput,
  ): Promise<{ autorizado: true; autorizacionId?: string; administrador?: string }> {
    // A nombre del administrador que escribió la clave, no del cajero de la
    // sesión (flujos del 02-12-2026, como H10 en vender sin boleta).
    const admin = await administradorDeLaClave(this.claves, input.clave);
    const delAdmin = admin.nombre !== null ? { administrador: admin.nombre } : {};
    if (this.autorizaciones === undefined) return { autorizado: true, ...delAdmin };
    const autorizacionId = await this.autorizaciones.registrar({
      porcentaje: Math.max(0, Math.min(100, input.porcentaje ?? 0)),
      monto: Math.max(0, Math.round(input.monto ?? 0)),
      sobre: (input.sobre ?? '').slice(0, 200),
      ...(admin.id !== null ? { autorizadoPor: admin.id } : {}),
    });
    return { autorizado: true, autorizacionId, ...delAdmin };
  }
}
