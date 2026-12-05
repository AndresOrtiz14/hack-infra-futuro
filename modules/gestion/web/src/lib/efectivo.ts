/**
 * EL VUELTO EN EFECTIVO SE REDONDEA A $10.
 *
 * En Chile no circulan monedas de $1 ni de $5, así que un total de $1.234 no se
 * puede pagar en efectivo. La Ley 20.956 lo resuelve redondeando al múltiplo de
 * diez más cercano, y cuando queda justo en la mitad (termina en 5) se redondea
 * A FAVOR DEL CLIENTE, o sea para abajo.
 *
 * Sin esto, el cajero redondeaba de cabeza y a veces para el otro lado, y el
 * arqueo cerraba descuadrado por monedas TODOS los días: nadie sabía si faltaba
 * plata de verdad o eran los redondeos.
 *
 * EL DOCUMENTO NO CAMBIA. La boleta declara el total exacto, que es lo que el
 * SII tiene que recibir; lo que se redondea es la plata que entra al cajón, y
 * la diferencia queda anotada aparte en la caja.
 */
export function redondearAEfectivo(monto: number): number {
  const entero = Math.round(monto)
  const resto = ((entero % 10) + 10) % 10
  if (resto === 0) return entero
  // Hasta 5 baja, de 6 para arriba sube: el empate va a favor del cliente.
  return resto <= 5 ? entero - resto : entero + (10 - resto)
}

/** Lo que el redondeo le saca (negativo) o le suma (positivo) a la caja. */
export function diferenciaDeRedondeo(monto: number): number {
  return redondearAEfectivo(monto) - Math.round(monto)
}

/**
 * El vuelto de un pago en efectivo: sobre el total REDONDEADO, que es lo que el
 * cliente paga de verdad. `null` si no pagó con efectivo o no alcanza.
 *
 * Antes de cobrar la pantalla ya lo calculaba así, pero la tarjeta de "Cobrado"
 * y el ticket lo sacaban del total exacto: decía $1.710 antes de cobrar y $1.705
 * después, $5 que no existen en monedas.
 */
export function vueltoEnEfectivo(paga: number | null | undefined, total: number): number | null {
  if (paga == null || paga <= 0) return null
  const aCobrar = redondearAEfectivo(total)
  return paga >= aCobrar ? paga - aCobrar : null
}
