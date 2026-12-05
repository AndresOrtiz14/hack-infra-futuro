import { InternoSinAutorizarException } from '../../ventas.exceptions';
import { ComprobanteVentaRepository } from '../../domain/repositories/comprobante-venta.repository';
import { ClaveDeAdminPort } from '../ports/clave-de-admin.port';
import { administradorDeLaClave } from './autorizar-descuento.use-case';
import { VIGENCIA_DE_LA_AUTORIZACION_MS } from './tope-de-descuento';

/**
 * VENDER SIN BOLETA PIDE LA CLAVE DE UN ADMINISTRADOR, SI EL NEGOCIO EMITE CON
 * EL SII (28-11-2026, F7 de la auditoría del 12-11).
 *
 * El comprobante interno (`ticket`) existe para el comercio que emite sus
 * documentos en otro sistema: registra la venta, descuenta el stock y mueve la
 * caja, pero no va al SII. En un negocio que SÍ emite con HiGestio, es una
 * venta sin boleta, y cualquier cajero la elegía con un toque y el servidor la
 * aceptaba de cualquiera.
 *
 * Ahora, en ese negocio, la venta interna tiene que traer una autorización
 * vigente que un administrador dio con su clave (`autorizar-interno`), igual
 * que el descuento sobre el tope: se gasta una vez, en el intento de cobro que
 * la usó, y queda en la bitácora quién la dio. El negocio que no emite con el
 * SII sigue como siempre: para él, el interno es su único documento.
 */

/** ¿Este negocio emite sus documentos con el SII desde acá? Lo sabe tenancy (módulo `fiscal`). */
export abstract class EmisionConElSiiPort {
  abstract estaEncendida(): Promise<boolean>;
}

/** Dónde quedan las autorizaciones de vender sin boleta que dio un administrador. */
export abstract class AutorizacionesDeInternoPort {
  /**
   * Guarda la autorización y devuelve su id, que la pantalla manda con la
   * venta. `autorizadoPor`: el administrador que escribió la clave (H10 del
   * 03-12-2026); sin él, queda la persona de la sesión.
   */
  abstract registrar(autorizadoPor?: string | null): Promise<string>;

  /**
   * La gasta para ese intento de cobro, si es del negocio, de vender sin
   * boleta, está vigente desde `vigenteDesde` y nadie más la usó (o la usó ese
   * mismo intento, que es el reintento). Atómico: dos ventas no gastan la misma.
   * Devuelve quién la dio, o `null` si no sirve.
   */
  abstract usar(id: string, usadaPor: string, vigenteDesde: Date): Promise<{ autorizadoPor: string | null } | null>;
}

/**
 * Por qué pasó una venta interna en un negocio que emite: con la autorización
 * de un administrador (`autorizadoPor`, quien escribió la clave) o porque la
 * sesión es de uno (`porAdministrador`). Es lo que anota la bitácora.
 */
export interface InternoAutorizado {
  autorizadoPor: string | null;
  porAdministrador: boolean;
}

/** Un administrador autoriza, con su clave, UNA venta sin boleta. */
export class AutorizarInternoUseCase {
  constructor(
    private readonly claves: ClaveDeAdminPort,
    private readonly autorizaciones: AutorizacionesDeInternoPort,
  ) {}

  async execute(
    input: { clave: string },
  ): Promise<{ autorizado: true; autorizacionId: string; administrador?: string }> {
    // A nombre del administrador que escribió la clave, no del cajero de la
    // sesión (H10 del 03-12-2026). Su nombre va en la respuesta para que la
    // bitácora diga quién autorizó (flujos del 02-12-2026).
    const admin = await administradorDeLaClave(this.claves, input.clave);
    const autorizacionId = await this.autorizaciones.registrar(admin.id);
    return { autorizado: true, autorizacionId, ...(admin.nombre !== null ? { administrador: admin.nombre } : {}) };
  }
}

export class RevisarComprobanteInterno {
  constructor(
    private readonly emision: EmisionConElSiiPort,
    private readonly autorizaciones: AutorizacionesDeInternoPort,
    /** Para reconocer el reintento de una venta que ya entró. Sin él, todo se revisa. */
    private readonly comprobantes?: ComprobanteVentaRepository,
  ) {}

  /**
   * Lanza si la venta es interna, el negocio emite con el SII y no trae una
   * autorización que sirva. `usadaPor` identifica el intento de cobro: el
   * reintento del mismo cobro pasa con la misma autorización, otra venta no.
   *
   * EL REINTENTO DE UNA VENTA QUE YA ENTRÓ NO SE VUELVE A JUZGAR (hallazgo E de
   * la revisión del 30-11), igual que con el descuento: si `claveIdempotencia`
   * ya tiene una venta en este negocio, pasa sin mirar la autorización. Pasada
   * la media hora, la autorización vencía y el reintento se rechazaba: la caja
   * mostraba "no subió" una venta que sí estaba. Con esa clave no se crea otra
   * venta: el borrador devuelve la que ya existe.
   *
   * SOLO SI LA QUE YA ENTRÓ ES UN INTERNO (hallazgo H9 del 03-12-2026). Antes
   * bastaba con que la clave tuviera una venta: un retiro que intentó con
   * boleta y falló, pedido después como interno, pasaba sin clave.
   *
   * EL ADMINISTRADOR CONECTADO NO ESCRIBE SU PROPIA CLAVE (hallazgo H11 del
   * 03-12-2026), como en la venta sin costo: con `esAdmin`, pasa. Devuelve
   * `porAdministrador` para que la bitácora lo anote igual.
   *
   * Devuelve por qué pasó la venta interna, o nada si no hubo que autorizarla
   * (no es interna, el negocio no emite, o es el reintento de una que entró).
   */
  async revisar(
    tipoDocumento: string,
    autorizacion: { id?: string | null; usadaPor: string; claveIdempotencia?: string | null; esAdmin?: boolean },
    ahora: Date = new Date(),
  ): Promise<InternoAutorizado | undefined> {
    if (tipoDocumento !== 'ticket') return undefined;
    if (!(await this.emision.estaEncendida())) return undefined;
    const clave = (autorizacion.claveIdempotencia ?? '').trim();
    if (clave !== '' && this.comprobantes !== undefined) {
      const yaEntro = await this.comprobantes.buscarPorClave(clave);
      if (yaEntro !== null && yaEntro.tipoDocumento.codigo === 'ticket') return undefined;
    }
    if (autorizacion.esAdmin === true) return { autorizadoPor: null, porAdministrador: true };
    const id = (autorizacion.id ?? '').trim();
    if (id === '') throw new InternoSinAutorizarException(false);
    const desde = new Date(ahora.getTime() - VIGENCIA_DE_LA_AUTORIZACION_MS);
    const usada = await this.autorizaciones.usar(id, autorizacion.usadaPor, desde);
    if (usada === null) throw new InternoSinAutorizarException(true);
    return { autorizadoPor: usada.autorizadoPor, porAdministrador: false };
  }
}
