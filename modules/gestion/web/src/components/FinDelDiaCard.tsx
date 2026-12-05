import { useEffect, useState, type FormEvent } from 'react'
import { configApi, type Configuracion } from '../api/config'
import { useAuth } from '../lib/auth'
import { useFetch } from '../lib/useFetch'
import { toast } from '../lib/toast'
import { HORAS_DE_FIN_DEL_DIA, finDelDiaEnPalabras } from '../lib/dia-del-negocio'
import { Button, Card, ErrorBox, Field, Loading, Select } from './ui'

/**
 * A QUÉ HORA TERMINA EL DÍA DEL NEGOCIO (24-10-2026).
 *
 * La botillería que cierra a las 2 veía la noche del viernes partida en dos
 * días: lo de la madrugada aparecía como venta del sábado. Con las 05:00, el
 * Resumen, Reportes, el Excel y Mis ventas cuentan la noche entera en el
 * viernes. Las boletas, los folios y los libros del SII no cambian.
 *
 * Solo aparece si el servidor ya lo sabe.
 */
export function FinDelDiaCard() {
  const { refrescarConfig } = useAuth()
  const { data, loading, error, reload } = useFetch<Configuracion>(() => configApi.get())
  const [hora, setHora] = useState('00:00')
  const [guardando, setGuardando] = useState(false)

  useEffect(() => {
    if (data?.horaFinDelDia) setHora(data.horaFinDelDia)
  }, [data])

  if (loading) return <Loading />
  if (error !== null) return <ErrorBox message={error} />
  if (data === null || data.horaFinDelDia === undefined) return null

  // Una hora guardada que no está en la lista (la puso otro lado) se muestra igual.
  const horas: string[] = HORAS_DE_FIN_DEL_DIA.includes(data.horaFinDelDia as (typeof HORAS_DE_FIN_DEL_DIA)[number])
    ? [...HORAS_DE_FIN_DEL_DIA]
    : [...HORAS_DE_FIN_DEL_DIA, data.horaFinDelDia]

  async function guardar(e: FormEvent) {
    e.preventDefault()
    setGuardando(true)
    try {
      await configApi.finDelDia(hora)
      toast(`Listo, tu día termina ${finDelDiaEnPalabras(hora)}`)
      reload()
      void refrescarConfig()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo guardar', 'error')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Card className="p-5">
      <h2 className="font-semibold">A qué hora termina tu día</h2>
      <p className="mt-1 mb-3 text-sm text-gris">
        Si atiendes después de medianoche, elige una hora de la madrugada: lo que vendas antes de esa hora cuenta en
        el día anterior en el Resumen, Reportes, el Excel y Mis ventas. Las boletas y los libros para el SII siguen con
        su fecha de siempre.
      </p>
      <form onSubmit={guardar} className="flex flex-wrap items-end gap-3">
        <Field label="Mi día termina a las">
          <Select value={hora} onChange={(e) => setHora(e.target.value)} className="w-32 font-mono tabular-nums">
            {horas.map((h) => (
              <option key={h} value={h}>
                {h === '00:00' ? '00:00 (medianoche)' : h}
              </option>
            ))}
          </Select>
        </Field>
        <Button type="submit" disabled={guardando || hora === data.horaFinDelDia}>
          {guardando ? 'Guardando' : 'Guardar'}
        </Button>
      </form>
      <p className="mt-2 text-sm text-gris">Hoy tu día termina {finDelDiaEnPalabras(data.horaFinDelDia)}.</p>
    </Card>
  )
}
