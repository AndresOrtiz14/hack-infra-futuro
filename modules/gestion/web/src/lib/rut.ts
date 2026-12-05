/**
 * EL RUT CHILENO.
 *
 * Espejo del value object `Rut` del backend: mismo cálculo de dígito
 * verificador (módulo 11). Está acá para poder decirle a la persona que se
 * equivocó **mientras escribe**, en vez de mandarle el formulario al servidor
 * y devolverle un 409 críptico.
 *
 * POR QUÉ IMPORTA TANTO: un RUT mal tipeado en el emisor no se nota nunca. La
 * venta sale, el ticket se imprime, y semanas después el SII rechaza el sobre
 * entero con un error que no dice qué campo estaba mal. Y en el cliente, un
 * RUT malo es una factura que su contador no puede usar.
 */

/** Deja solo dígitos y la K, en mayúscula. */
function limpiar(valor: string): string {
  return valor.replace(/[^0-9kK]/g, '').toUpperCase()
}

/** El dígito que le corresponde a un cuerpo de RUT, por módulo 11. */
export function digitoVerificador(cuerpo: string): string {
  let suma = 0
  let multiplicador = 2
  for (let i = cuerpo.length - 1; i >= 0; i--) {
    suma += Number(cuerpo[i]) * multiplicador
    multiplicador = multiplicador === 7 ? 2 : multiplicador + 1
  }
  const resto = 11 - (suma % 11)
  if (resto === 11) return '0'
  if (resto === 10) return 'K'
  return String(resto)
}

/** `true` si el RUT existe de verdad: cuerpo razonable y dígito que cuadra. */
export function rutValido(valor: string): boolean {
  const limpio = limpiar(valor)
  if (limpio.length < 2) return false
  const cuerpo = limpio.slice(0, -1)
  const dv = limpio.slice(-1)
  // Un cuerpo con menos de 6 dígitos no es un RUT de nadie, y con más de 8
  // tampoco: es un número mal pegado.
  if (!/^\d{6,8}$/.test(cuerpo)) return false
  return digitoVerificador(cuerpo) === dv
}

/**
 * Como se escribe en Chile: 12.345.678-9.
 *
 * Se formatea MIENTRAS se escribe, porque es como la gente lo lee para
 * revisarlo. Sin los puntos, comparar el de la pantalla con el del carnet
 * obliga a contar dígitos.
 */
export function formatearRut(valor: string): string {
  const limpio = limpiar(valor)
  if (limpio.length <= 1) return limpio
  const cuerpo = limpio.slice(0, -1)
  const dv = limpio.slice(-1)
  const conPuntos = cuerpo.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${conPuntos}-${dv}`
}

/** Sin puntos y con guion, que es como lo espera el SII y como se guarda. */
export function normalizarRut(valor: string): string {
  const limpio = limpiar(valor)
  if (limpio.length <= 1) return limpio
  return `${limpio.slice(0, -1)}-${limpio.slice(-1)}`
}

/**
 * SI ESE RUT ES DE UNA PERSONA O DE UNA EMPRESA, mirando el número.
 *
 * En Chile los RUT de personas naturales van por debajo de los 50 millones y
 * los de personas jurídicas de ahí para arriba. Es una convención del SII, no
 * una ley de la física: sirve para AVISAR, nunca para bloquear.
 *
 * Para qué: la confusión más común del alta es elegir "Empresa" y escribir el
 * RUT propio, o al revés. Sin esto no se nota hasta que el SII rechaza el
 * primer documento, semanas después.
 *
 * `null` cuando todavía no hay un RUT que mirar.
 */
export function pareceDePersona(valor: string): boolean | null {
  if (!rutValido(valor)) return null
  const cuerpo = Number(limpiar(valor).slice(0, -1))
  return cuerpo < 50_000_000
}

/**
 * ¿Lo que se tipeó en un buscador es parte de este RUT?
 *
 * Los RUT se guardan sin puntos ("77123456-9") y se muestran con puntos
 * ("77.123.456-9"): el que copia el de la pantalla, o el del carnet, tiene que
 * encontrarlo igual. Se comparan solo los dígitos y la K.
 */
export function coincideRut(rut: string | null | undefined, texto: string): boolean {
  const buscado = limpiar(texto)
  if (!rut || buscado === '') return false
  return limpiar(rut).includes(buscado)
}

