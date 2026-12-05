/**
 * LA GEOMETRÍA DE LOS GRÁFICOS, aparte del dibujo.
 *
 * Vive acá y no adentro del componente por la misma razón que `precios.ts`: un
 * gráfico que ubica mal un punto miente igual que un total mal sumado, y adentro
 * de un JSX no hay forma de testearlo. Acá sí.
 *
 * Todo trabaja en una caja de 100 x `alto` y el SVG la estira con
 * `preserveAspectRatio="none"`: así el mismo cálculo sirve para una tarjeta
 * angosta y para un panel ancho, sin recalcular nada al cambiar de tamaño.
 */

/** Un punto de la serie, ya ubicado en la caja del gráfico. */
export interface Punto {
  x: number
  y: number
}

/**
 * Dónde cae cada valor de la serie.
 *
 * El piso NO es el mínimo de la serie sino el CERO cuando todos los valores son
 * positivos, que es el caso de la plata: escalar desde el mínimo hace que dos
 * días parecidos se vean como un derrumbe.
 */
export function puntos(valores: readonly number[], alto = 32): Punto[] {
  if (valores.length === 0) return []
  const techo = Math.max(...valores, 0)
  const piso = Math.min(...valores, 0)
  const rango = techo - piso || 1
  const paso = valores.length === 1 ? 0 : 100 / (valores.length - 1)
  return valores.map((v, i) => ({
    x: valores.length === 1 ? 50 : i * paso,
    y: alto - ((v - piso) / rango) * alto,
  }))
}

/** La línea que une los puntos. Vacía si no hay serie. */
export function lineaSuave(ps: readonly Punto[]): string {
  if (ps.length === 0) return ''
  if (ps.length === 1) return `M0 ${ps[0].y} L100 ${ps[0].y}`
  // Curva de Bézier con los tiradores a media distancia horizontal: redondea
  // los quiebres sin inventar picos que la serie no tiene, que es lo que pasa
  // con las curvas que interpolan de más.
  let d = `M${ps[0].x} ${ps[0].y}`
  for (let i = 1; i < ps.length; i++) {
    const a = ps[i - 1]
    const b = ps[i]
    const medio = (a.x + b.x) / 2
    d += ` C${medio} ${a.y}, ${medio} ${b.y}, ${b.x} ${b.y}`
  }
  return d
}

/** La misma línea, cerrada contra el piso, para poder rellenarla. */
export function areaSuave(ps: readonly Punto[], alto = 32): string {
  if (ps.length === 0) return ''
  const linea = lineaSuave(ps)
  const ultimo = ps[ps.length - 1]
  return `${linea} L${ultimo.x} ${alto} L${ps[0].x} ${alto} Z`
}

/**
 * Cuánto mide cada barra, en porcentaje del alto disponible.
 *
 * Las barras se miden contra el MÁXIMO de la serie y no contra el total: lo que
 * se compara mirando es un día contra otro, no cada día contra la suma.
 *
 * Un valor mayor que cero nunca queda en cero pixeles: una barra invisible se
 * lee como "no vendiste nada", que es distinto de "vendiste poco".
 */
export function alturasDeBarras(valores: readonly number[], minimo = 3): number[] {
  const techo = Math.max(...valores, 0) || 1
  return valores.map((v) => (v <= 0 ? 0 : Math.max(minimo, (v / techo) * 100)))
}

/**
 * Las líneas horizontales de referencia, de arriba a abajo.
 *
 * Son la mitad de lo que hace legible un gráfico de barras y no cuestan tinta:
 * sin ellas hay que estimar a ojo si una barra es el doble que otra.
 */
export function lineasDeGrilla(cuantas = 4): number[] {
  return Array.from({ length: cuantas }, (_, i) => (i * 100) / (cuantas - 1))
}

/** Una porción de la rueda, en fracciones de vuelta (de 0 a 1). */
export interface Porcion {
  desde: number
  hasta: number
}

/**
 * Dónde empieza y termina cada porción de la rueda, partiendo arriba (las doce)
 * y en el sentido del reloj. Las proporciones se reparten sobre la vuelta
 * entera aunque no sumen exactamente 1 (el redondeo de los porcentajes).
 */
export function porcionesDeRueda(proporciones: readonly number[]): Porcion[] {
  const total = proporciones.reduce((s, p) => s + Math.max(0, p), 0)
  if (total <= 0) return proporciones.map(() => ({ desde: 0, hasta: 0 }))
  let acumulado = 0
  return proporciones.map((p) => {
    const desde = acumulado
    acumulado += Math.max(0, p) / total
    return { desde, hasta: acumulado }
  })
}

/**
 * El trazo de una porción de dona, en un cuadro de 100 × 100 con el centro en
 * (50, 50). Una porción que es la vuelta entera no cabe en un solo arco (el
 * arco de 360° no se dibuja): va como dos círculos, el de afuera hacia un lado
 * y el de adentro hacia el otro, así el hueco queda vacío y no hay costura.
 */
export function arcoDeDona(p: Porcion, exterior = 50, interior = 32): string {
  const vuelta = p.hasta - p.desde
  if (vuelta <= 0) return ''
  if (vuelta >= 0.9999) {
    const circulo = (r: number, sentido: 0 | 1) =>
      `M50 ${50 - r} A${r} ${r} 0 1 ${sentido} 50 ${50 + r} A${r} ${r} 0 1 ${sentido} 50 ${50 - r} Z`
    return `${circulo(exterior, 1)} ${circulo(interior, 0)}`
  }
  const punto = (f: number, r: number) => {
    const a = f * 2 * Math.PI - Math.PI / 2
    return `${Math.round((50 + r * Math.cos(a)) * 1000) / 1000} ${Math.round((50 + r * Math.sin(a)) * 1000) / 1000}`
  }
  const grande = vuelta > 0.5 ? 1 : 0
  return (
    `M${punto(p.desde, exterior)} A${exterior} ${exterior} 0 ${grande} 1 ${punto(p.hasta, exterior)} ` +
    `L${punto(p.hasta, interior)} A${interior} ${interior} 0 ${grande} 0 ${punto(p.desde, interior)} Z`
  )
}

/**
 * Qué tan intenso va el azul de cada porción: la primera, plena, y las demás
 * cada vez más claras. Un solo color, como en todos los gráficos: con seis
 * colores hay que ir a la leyenda por cada dato.
 */
export function intensidadesDeRueda(cuantas: number): number[] {
  if (cuantas <= 1) return [1]
  return Array.from({ length: cuantas }, (_, i) => Math.round((1 - (i / (cuantas - 1)) * 0.8) * 100) / 100)
}
