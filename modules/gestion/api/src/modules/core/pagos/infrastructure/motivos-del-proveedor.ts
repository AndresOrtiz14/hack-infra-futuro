import { MOTIVO_DE_RECHAZO_POR_DEFECTO } from '../domain/entities/intento-cobro-pos.entity';

/**
 * LO QUE DICE EL PROVEEDOR, EN PALABRAS DEL CAJERO (NF-5).
 *
 * Los proveedores rechazan con códigos (`cc_rejected_insufficient_amount`) o
 * con textos propios, en inglés o en otro español. Nada de eso llega a la
 * pantalla: se reconoce el caso y se dice en español chileno lo que la persona
 * puede hacer con eso. Lo que no se reconoce cae en una frase genérica; el texto
 * crudo queda solo en el log del adaptador.
 *
 * El orden importa: "tarjeta vencida" se mira antes que "venció sin pagarse", y
 * los rechazos genéricos van al final.
 */
const REGLAS: ReadonlyArray<{ patron: RegExp; motivo: string }> = [
  { patron: /insufficient|insuficiente|sin saldo|saldo insuficiente/i, motivo: 'Fondos insuficientes' },
  { patron: /expired_card|card_expired|bad_filled_date|tarjeta vencida|tarjeta expirada/i, motivo: 'Tarjeta vencida' },
  { patron: /security_code|cvv|c[oó]digo de seguridad/i, motivo: 'El código de seguridad no es correcto' },
  { patron: /\bpin\b|clave incorrecta|wrong_pin|invalid_pin/i, motivo: 'La clave de la tarjeta no es correcta' },
  { patron: /call_for_authori[sz]e|llamar al banco|contact.*issuer/i, motivo: 'El banco pide que el cliente lo llame para autorizar el pago' },
  { patron: /card_disabled|blocked|bloquead|inhabilitad/i, motivo: 'La tarjeta está bloqueada' },
  { patron: /high_risk|fraud|fraude/i, motivo: 'El banco rechazó el pago por seguridad' },
  { patron: /max_attempts|demasiados intentos/i, motivo: 'Demasiados intentos con esta tarjeta' },
  { patron: /cancel/i, motivo: 'Se canceló en la máquina' },
  { patron: /timeout|timed_out|expired|expir|venci/i, motivo: 'Venció sin pagarse en la máquina' },
  { patron: /rejected|rechaz|declined|denied|denegad/i, motivo: 'El banco rechazó la tarjeta' },
];

/** El motivo para la persona. Nunca devuelve el texto crudo del proveedor. */
export function traducirMotivoDelProveedor(crudo: string | null | undefined): string {
  if (crudo === null || crudo === undefined || crudo.trim() === '') {
    return MOTIVO_DE_RECHAZO_POR_DEFECTO;
  }
  for (const regla of REGLAS) {
    if (regla.patron.test(crudo)) {
      return regla.motivo;
    }
  }
  return MOTIVO_DE_RECHAZO_POR_DEFECTO;
}

/**
 * ¿Un error HTTP del ENVÍO dice que el proveedor no tomó el cobro? Un 4xx sí
 * (credencial mala, máquina ocupada, datos que no acepta): no hay cobro. Un
 * 5xx, un 408 o cualquier corte no: puede que la máquina lo tenga.
 */
export function elEnvioQuedoRechazado(status: number): boolean {
  return status >= 400 && status < 500 && status !== 408;
}
