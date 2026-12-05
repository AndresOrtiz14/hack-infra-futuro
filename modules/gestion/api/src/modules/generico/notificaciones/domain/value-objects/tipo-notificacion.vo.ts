import { ValueObject } from '@shared/domain/value-object';
import { TipoNotificacionInvalidaException } from '../../notificaciones.exceptions';

/**
 * Catálogo cerrado de tipos de notificación del SaaS. Remapea los TIPOS del
 * Django de referencia (`core/models.py` Notificacion: cobro/remito/revision/
 * sistema) a las alertas que Gestio necesita: stock, vencimientos fiscales
 * (CAF, certificado SII), trial comercial y cobros. El detalle del mapeo está
 * en el spec.md del módulo.
 */
export const CODIGOS_TIPO_NOTIFICACION = [
  // 02-12-2026: la caja instalada subió una venta fiada de quien no tiene el permiso de Fiado.
  'fiado_sin_permiso',
  'stock_bajo',
  'caf_por_vencer',
  'certificado_por_vencer',
  // O5-RF3: a un tipo de documento le quedan folios para pocos días.
  'folios_por_acabarse',
  // El pedido automático de folios: el sistema le pidió folios al SII solo, o
  // lo intentó y no pudo.
  'folios_pedidos_solos',
  'pedido_de_folios_fallido',
  // Punto 2 (19-10-2026): el SII no aceptó una boleta, factura o nota. Uno por envío.
  'documento_rechazado',
  'trial_por_vencer',
  'cobro_registrado',
  // O3-CA3: la tarjeta rechazó el cobro del plan.
  'cobro_rechazado',
  // Se viene el cobro del plan anual: faltan siete días o menos (11-10-2026).
  'cobro_anual_por_venir',
  // C5 del cierre de caja: pasó la hora de cierre del local y el turno sigue abierto.
  'caja_sin_cerrar',
  // M0-RF6 del cobro integrado: la máquina aprobó un cobro y la venta no quedó hecha.
  'cobro_sin_venta',
  // Un envío al SII quedó sin respuesta: sus folios esperan que un administrador lo revise.
  'envio_en_duda',
  // F4.4 del 01-12: el SII recibió un envío y en dos días no dijo si lo acepta;
  // dejamos de preguntar solos y hay que volver a consultarlo.
  'envio_sin_veredicto',
  // Punto 4b (19-10-2026): al recibir un traspaso entre locales faltó mercadería.
  'traspaso_con_faltante',
  // Re-auditoría del 19-10: se anuló un traspaso que ya venía en camino; el
  // local que lo esperaba tiene que saber que no llega.
  'traspaso_anulado',
  // Re-auditoría del 19-10: contaron o ajustaron el stock con una diferencia
  // grande (más de $20.000 a costo o más del 10 %): plata que aparece o desaparece.
  'diferencia_grande_en_stock',
  // 24-10-2026: el día antes, los encargos que se retiran mañana, para tenerlos listos.
  'encargos_de_manana',
  // 28-11-2026: la caja instalada subió una venta con lo que ella cobró, y no
  // con el total de las promociones de ahora.
  'venta_por_revisar',
  // 28-11-2026: se descartó una venta de la caja instalada cuya boleta ya salió
  // impresa con su folio: ese folio no llegó al SII.
  'folio_sin_enviar',
  // Hallazgo R2.4 del ciclo fiscal (02-12-2026): la caja subió una boleta ya
  // impresa con un precio bajo la lista, más allá del tope del descuento.
  'venta_bajo_la_lista',
  // Hallazgo H4 de la revisión del hallazgo D (03-12-2026): la caja instalada
  // subió ventas sin boleta en un negocio que emite con el SII, sin la clave de
  // nadie. Uno por caja y por día, con cuántas van y por cuánto.
  'venta_sin_boleta_de_la_caja',
  'sistema',
] as const;

export type CodigoTipoNotificacion = (typeof CODIGOS_TIPO_NOTIFICACION)[number];

/**
 * LO FISCAL Y LO DE PLATA ES DE QUIEN ADMINISTRA (19-10-2026). El cajero no
 * tiene qué hacer con el certificado, los folios o la tarjeta del plan, y si
 * los ve los marca como leídos sin que el dueño se entere. La migración
 * `CadaUnoLeeSusAvisos` rellena los avisos que ya existían con esta misma lista.
 */
const SOLO_ADMINISTRADORES: readonly CodigoTipoNotificacion[] = [
  // Fiar es dinero, y darle o no el permiso a alguien lo decide el que administra.
  'fiado_sin_permiso',
  'caf_por_vencer',
  'certificado_por_vencer',
  'folios_por_acabarse',
  'folios_pedidos_solos',
  'pedido_de_folios_fallido',
  'trial_por_vencer',
  'cobro_registrado',
  'cobro_rechazado',
  'cobro_anual_por_venir',
  'cobro_sin_venta',
  // Mercadería que se perdió en el camino entre dos locales: plata, y la
  // decisión (reclamar, descontar, recontar) es del que administra.
  'traspaso_con_faltante',
  // Una diferencia grande al contar o ajustar es plata, y la pregunta "¿qué
  // pasó acá?" la hace el que administra.
  'diferencia_grande_en_stock',
  // Una venta que quedó con lo que cobró la caja y no con las promos de hoy: dinero.
  'venta_por_revisar',
  // Un folio en el papel del cliente que no llegó al SII: lo anula el que administra.
  'folio_sin_enviar',
  // Un cajero cobró bajo la lista sin la clave de nadie: la pregunta es del
  // que administra, no del cajero que lo hizo.
  'venta_bajo_la_lista',
  // Una venta sin boleta que nadie autorizó, en un negocio que emite: lo
  // mismo, la pregunta es del que administra.
  'venta_sin_boleta_de_la_caja',
];

interface TipoNotificacionProps {
  codigo: CodigoTipoNotificacion;
}

/** Tipo de una notificación interna (define ícono/color en el panel y la campanita). */
export class TipoNotificacion extends ValueObject<TipoNotificacionProps> {
  private constructor(props: TipoNotificacionProps) {
    super(props);
  }

  /** RN-02: solo acepta códigos del catálogo cerrado. */
  static desdeCodigo(codigo: string): TipoNotificacion {
    if (!(CODIGOS_TIPO_NOTIFICACION as readonly string[]).includes(codigo)) {
      throw new TipoNotificacionInvalidaException(codigo);
    }
    return new TipoNotificacion({ codigo: codigo as CodigoTipoNotificacion });
  }

  /** El catálogo completo (útil para filtros de la bandeja en la UI). */
  static todos(): TipoNotificacion[] {
    return CODIGOS_TIPO_NOTIFICACION.map((codigo) => new TipoNotificacion({ codigo }));
  }

  get codigo(): CodigoTipoNotificacion {
    return this.props.codigo;
  }

  /** Si por su tipo el aviso es solo para administradores (fiscal y plata). */
  get esDeAdministracion(): boolean {
    return SOLO_ADMINISTRADORES.includes(this.props.codigo);
  }

  override toString(): string {
    return this.codigo;
  }
}
