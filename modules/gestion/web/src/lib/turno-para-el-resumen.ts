import { cajaApi, cajaPreferida, type Cuenta } from '../api/caja'

/** `enCajon` en null: quien mira no es administrador y el servidor no se lo manda (cuenta a ciegas). */
export type TurnoParaLaFicha = { abierta: true; enCajon: number | null } | { abierta: false; contadoAlCerrar: number | null }

/**
 * CÓMO ESTÁ LA CAJA DEL LOCAL, para la ficha del Resumen: abierta con lo que
 * debería haber en el cajón (el mismo número de Caja), o cerrada con lo que se
 * contó al cerrar. null si no hay caja. Las decisiones de qué se muestra están
 * en `fichaDeCaja` (`diferencia-al-abrir.ts`), que sí se prueba.
 */
export async function turnoParaLaFicha(cuentas: Cuenta[]): Promise<TurnoParaLaFicha | null> {
  const turno = await cajaApi.turnoDelLocal()
  // Sin arqueo, el turno se cerró entre las dos preguntas: se muestra como cerrada.
  const arqueo = turno ? await cajaApi.arqueo(turno.id) : null
  if (arqueo) return { abierta: true, enCajon: arqueo.enCajon }
  const caja = cajaPreferida(cuentas)
  if (!caja) return null
  const ultimo = (await cajaApi.historial(caja.id, 3)).find((c) => c.estado === 'cerrado')
  return { abierta: false, contadoAlCerrar: ultimo?.resumen?.saldoFinal ?? null }
}
