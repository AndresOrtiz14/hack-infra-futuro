/** Un día del gráfico "Día a día". */
export interface DiaDelGrafico {
  /** 'YYYY-MM-DD' */
  dia: string
  total: number
}

/** Más de dos meses de días no se leen como barras: se muestran solo los que vendieron. */
const MAXIMO_DE_DIAS = 62

/**
 * TODOS LOS DÍAS DEL PERÍODO, TAMBIÉN LOS QUE NO VENDIERON.
 *
 * El reporte trae solo los días con ventas. Con eso, un mes con ventas un solo
 * día se dibujaba como un bloque de lado a lado, y un día sin ventas en medio
 * del mes simplemente no aparecía: justo lo que el dueño quiere ver. Se rellena
 * con ceros, salvo en rangos muy largos, donde tantas barras ya no se leen.
 */
export function diasDelPeriodo(desde: string, hasta: string, conVentas: readonly DiaDelGrafico[]): DiaDelGrafico[] {
  const inicio = aFecha(desde)
  const fin = aFecha(hasta)
  const largo = Math.round((fin.getTime() - inicio.getTime()) / 86_400_000) + 1
  if (!(largo > 0) || largo > MAXIMO_DE_DIAS) return [...conVentas]
  const porDia = new Map(conVentas.map((d) => [d.dia, d.total]))
  const dias: DiaDelGrafico[] = []
  for (let i = 0; i < largo; i++) {
    const f = new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate() + i)
    const dia = `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`
    dias.push({ dia, total: porDia.get(dia) ?? 0 })
  }
  return dias
}

function aFecha(iso: string): Date {
  const [a, m, d] = iso.slice(0, 10).split('-').map(Number)
  return new Date(a, m - 1, d)
}
