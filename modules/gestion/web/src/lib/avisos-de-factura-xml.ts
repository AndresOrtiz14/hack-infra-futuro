/**
 * LOS AVISOS DE UNA FACTURA SUBIDA EN XML, UNO POR UNO Y POR GRAVEDAD.
 *
 * El servidor los manda como una lista de frases largas, y la pantalla los
 * juntaba en un solo cuadro amarillo: la garantía de los envases (que solo
 * informa) quedaba al mismo nivel que la guía de despacho (que puede sumar el
 * stock dos veces), y lo grave se perdía entre lo que no lo es. Acá cada aviso
 * se clasifica, se acorta y se ordena: primero lo que puede dejar el stock o
 * la plata mal, después lo que conviene revisar, al final lo que solo informa.
 *
 * SE CLASIFICA POR EL CÓDIGO que manda el servidor (`GUIA_YA_INGRESADA`,
 * `RUT_SIN_CARGAR`...), que no cambia aunque cambie la frase. Las respuestas de
 * antes del código traen solo la frase, y para esas se reconoce por sus
 * palabras, como antes. Una frase que no se reconoce no se pierde: va tal
 * cual, como "revisar".
 */

export type GravedadDelAviso = 'peligro' | 'revisar' | 'informa'

export interface AvisoDeFactura {
  texto: string
  gravedad: GravedadDelAviso
}

/** Un aviso como lo manda el servidor desde que trae código. */
export interface AvisoDelServidor {
  codigo: string
  gravedad?: string
  texto: string
}

const GRAVEDADES: readonly GravedadDelAviso[] = ['peligro', 'revisar', 'informa']
/** Dentro de cada gravedad, la guía y lo cargado a mano van antes que el resto. */
const ORDEN_DE_LA_GRAVEDAD: Record<GravedadDelAviso, number> = { peligro: 1, revisar: 3, informa: 4 }

/** Lo que sigue a "Viene a nombre de", para no perder a nombre de quién viene. */
function aNombreDe(texto: string): string | null {
  const m = /Viene a nombre de (.+?)\.?$/.exec(texto)
  return m === null ? null : m[1]
}

/** El monto entre paréntesis del primer "($12.345)" de la frase. */
function montoEntreParentesis(texto: string): string | null {
  const m = /\((\$[\d.]+)\)/.exec(texto)
  return m === null ? null : m[1]
}

/** La guía en palabras cortas, con cuántas y cuáles. `null` si la frase no es la de la guía. */
function textoDeLaGuia(t: string): string | null {
  const guia = /junta (la guía de despacho|(\d+) guías de despacho)(?: \(([^)]+)\))?/.exec(t)
  if (guia === null) return null
  const folios = guia[3] !== undefined ? ` ${guia[3]}` : ''
  return guia[2] !== undefined
    ? `Trae ${guia[2]} guías de despacho${folios}. Si esa mercadería ya entró cuando llegó, no la confirmes: el stock se sumaría dos veces.`
    : `Trae la guía de despacho${folios}. Si esa mercadería ya entró cuando llegó, no la confirmes: el stock se sumaría dos veces.`
}

function textoDelRut(t: string): string {
  const quien = aNombreDe(t)
  return `Falta el RUT de tu negocio en Configuración: no podemos comprobar que la factura venga a tu nombre.${quien !== null ? ` Viene a nombre de ${quien}.` : ''}`
}

function textoDeLosEnvases(t: string): string {
  const monto = montoEntreParentesis(t)
  const cuanto = monto !== null ? ` (${monto})` : ''
  return /se le paga aparte/.test(t)
    ? `Garantía de envases${cuanto}: se le paga aparte al proveedor y no va al costo.`
    : `Garantía de envases${cuanto}: no es mercadería y no va al costo.`
}

/**
 * Con código: la gravedad no depende de la frase. Si la frase cambió y ya no
 * se puede acortar, va la del servidor tal cual, con la gravedad correcta.
 */
function porCodigo(a: AvisoDelServidor): AvisoDeFactura & { orden: number } {
  const t = a.texto.trim()
  switch (a.codigo) {
    case 'GUIA_YA_INGRESADA':
      return { gravedad: 'peligro', orden: 0, texto: textoDeLaGuia(t) ?? t }
    case 'CARGADA_A_MANO':
      return { gravedad: 'peligro', orden: 1, texto: t }
    case 'RUT_SIN_CARGAR':
      return { gravedad: 'revisar', orden: 2, texto: textoDelRut(t) }
    case 'GARANTIA_DE_ENVASES':
      return { gravedad: 'informa', orden: 4, texto: textoDeLosEnvases(t) }
  }
  // Un código que esta pantalla todavía no conoce: manda la gravedad que dice
  // el servidor, y si no trae una que se entienda, se revisa.
  const gravedad = GRAVEDADES.find((g) => g === a.gravedad) ?? 'revisar'
  return { gravedad, orden: ORDEN_DE_LA_GRAVEDAD[gravedad], texto: t }
}

/** Sin código (respuestas de antes): se reconoce por las palabras de la frase. */
function porLaFrase(original: string): AvisoDeFactura & { orden: number } {
  const t = original.trim()

  // LA GUÍA DE DESPACHO, lo más grave: si la mercadería ya entró con la guía,
  // confirmar la factura la suma otra vez al stock.
  const guia = textoDeLaGuia(t)
  if (guia !== null) return { gravedad: 'peligro', orden: 0, texto: guia }

  // La misma compra ya anotada a mano: igual de grave, el texto ya es corto.
  if (/cargaste a mano/.test(t)) return { gravedad: 'peligro', orden: 1, texto: t }

  // EL RUT DEL NEGOCIO QUE FALTA: no impide cargar, pero no se puede comprobar
  // que la factura sea de este negocio.
  if (/no tiene su RUT anotado en Configuración/.test(t)) {
    return { gravedad: 'revisar', orden: 2, texto: textoDelRut(t) }
  }

  // LA GARANTÍA DE LOS ENVASES solo informa: no entra al costo.
  if (/garantía de los envases/.test(t)) return { gravedad: 'informa', orden: 4, texto: textoDeLosEnvases(t) }

  // Lo que el sistema ya resolvió solo y solo cuenta qué hizo.
  if (
    /Se repartió entre todos|no facturables?|se guarda en pesos enteros|no tenía RUT|quitado de tu lista|descuenta \$/.test(t)
  ) {
    return { gravedad: 'informa', orden: 4, texto: t }
  }

  // Montos que no calzan o impuestos que no se sabe si son costo: a revisar.
  return { gravedad: 'revisar', orden: 3, texto: t }
}

/** Un aviso del servidor, con su gravedad y en palabras cortas. */
export function avisoDeFactura(original: string | AvisoDelServidor): AvisoDeFactura & { orden: number } {
  return typeof original === 'string' ? porLaFrase(original) : porCodigo(original)
}

/**
 * Todos los avisos, clasificados y del más grave al que solo informa. Recibe
 * los `avisos` con código si el servidor los manda, o las `advertencias` de
 * siempre si es uno de antes.
 */
export function avisosDeFactura(advertencias: readonly (string | AvisoDelServidor)[]): AvisoDeFactura[] {
  return advertencias
    .map((a, i) => ({ ...avisoDeFactura(a), i }))
    .sort((a, b) => a.orden - b.orden || a.i - b.i)
    .map(({ texto, gravedad }) => ({ texto, gravedad }))
}
