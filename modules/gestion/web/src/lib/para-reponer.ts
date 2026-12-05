import { cantidad } from './format'

/**
 * UN PRODUCTO DE "PARA REPONER" EN EL RESUMEN, COMO SE LEE EN EL MOSTRADOR.
 *
 * Con coma y con la unidad: decía "faltan 0.75" y "mínimo 1.5". En Chile "1.5"
 * se lee mil quinientos, y sin el "kg" no se sabe si son kilos o unidades. Es
 * la misma cantidad que Stock escribe "1,5 kg", y las dos pantallas tienen que
 * decir lo mismo.
 *
 * BAJO CERO SE EXPLICA, NO SE ORDENA. Debajo de "faltan 10" decía "cuenta y
 * ajusta" y nadie entendía qué contar ni por qué. Lo que pasó es que se vendió
 * más de lo que había anotado: eso se dice, y al lado el mínimo, como en los
 * demás renglones.
 */
export function lecturaParaReponer(
  s: { cantidad: number; stockMinimo: number },
  unidad?: string | null,
): { detalle: string; aviso: string } {
  return {
    detalle:
      s.cantidad < 0
        ? `vendiste más de lo anotado · mínimo ${cantidad(s.stockMinimo, unidad)}`
        : `mínimo ${cantidad(s.stockMinimo, unidad)}`,
    aviso:
      s.cantidad < 0
        ? `faltan ${cantidad(-s.cantidad, unidad)}`
        : s.cantidad === 0
          ? 'sin stock'
          : `quedan ${cantidad(s.cantidad, unidad)}`,
  }
}
