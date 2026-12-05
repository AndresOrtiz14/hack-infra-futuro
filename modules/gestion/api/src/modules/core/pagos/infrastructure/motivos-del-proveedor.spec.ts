import { MOTIVO_DE_RECHAZO_POR_DEFECTO } from '../domain/entities/intento-cobro-pos.entity';
import { elEnvioQuedoRechazado, traducirMotivoDelProveedor } from './motivos-del-proveedor';

describe('Lo que dice el proveedor, en palabras del cajero (NF-5)', () => {
  it.each([
    ['cc_rejected_insufficient_amount', 'Fondos insuficientes'],
    ['Transaction declined: insufficient funds', 'Fondos insuficientes'],
    ['Saldo insuficiente', 'Fondos insuficientes'],
    ['cc_rejected_bad_filled_date', 'Tarjeta vencida'],
    ['expired_card', 'Tarjeta vencida'],
    ['cc_rejected_bad_filled_security_code', 'El código de seguridad no es correcto'],
    ['wrong_pin', 'La clave de la tarjeta no es correcta'],
    ['cc_rejected_call_for_authorize', 'El banco pide que el cliente lo llame para autorizar el pago'],
    ['cc_rejected_card_disabled', 'La tarjeta está bloqueada'],
    ['rejected_high_risk', 'El banco rechazó el pago por seguridad'],
    ['cc_rejected_max_attempts', 'Demasiados intentos con esta tarjeta'],
    ['canceled_by_user', 'Se canceló en la máquina'],
    ['expired', 'Venció sin pagarse en la máquina'],
    ['cc_rejected_other_reason', 'El banco rechazó la tarjeta'],
  ])('"%s" se dice "%s"', (crudo, motivo) => {
    expect(traducirMotivoDelProveedor(crudo)).toBe(motivo);
  });

  it('lo que no reconoce no llega crudo a la pantalla', () => {
    expect(traducirMotivoDelProveedor('ERR_4411 unexpected processor state')).toBe(MOTIVO_DE_RECHAZO_POR_DEFECTO);
    expect(traducirMotivoDelProveedor('')).toBe(MOTIVO_DE_RECHAZO_POR_DEFECTO);
    expect(traducirMotivoDelProveedor(null)).toBe(MOTIVO_DE_RECHAZO_POR_DEFECTO);
  });

  it('un 4xx al enviar es un rechazo; un 5xx, un 408 o un corte no', () => {
    expect(elEnvioQuedoRechazado(400)).toBe(true);
    expect(elEnvioQuedoRechazado(401)).toBe(true);
    expect(elEnvioQuedoRechazado(409)).toBe(true);
    expect(elEnvioQuedoRechazado(429)).toBe(true);
    expect(elEnvioQuedoRechazado(408)).toBe(false);
    expect(elEnvioQuedoRechazado(500)).toBe(false);
    expect(elEnvioQuedoRechazado(503)).toBe(false);
  });
});
