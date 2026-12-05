/** Checksum EAN-8/13 (espejo del backend): solo códigos reales van a la base. */
export function esEanValido(codigo: string): boolean {
  if (!/^\d{8}$|^\d{13}$/.test(codigo)) return false
  const digitos = codigo.split('').map(Number)
  const verificador = digitos.pop() as number
  let suma = 0
  digitos.reverse().forEach((n, i) => {
    suma += n * (i % 2 === 0 ? 3 : 1)
  })
  return (10 - (suma % 10)) % 10 === verificador
}
