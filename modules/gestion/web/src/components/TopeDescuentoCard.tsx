import { useEffect, useState, type FormEvent } from 'react'
import { configApi, type Configuracion } from '../api/config'
import { useAuth } from '../lib/auth'
import { useFetch } from '../lib/useFetch'
import { toast } from '../lib/toast'
import { Button, Card, ErrorBox, Field, Input, Loading } from './ui'

/**
 * EL DESCUENTO A MANO QUE EL CAJERO DA SOLO.
 *
 * Más que este porcentaje sobre un renglón, Vender pide la clave de un
 * administrador antes de cobrar, y queda en la bitácora quién lo autorizó. Sin
 * tope, el cajero podía regalar la mitad de la cuenta y el dueño solo veía la
 * caja con menos plata.
 *
 * Solo aparece si el backend ya lo tiene.
 */
export function TopeDescuentoCard() {
  const { refrescarConfig } = useAuth()
  const { data, loading, error, reload } = useFetch<Configuracion>(() => configApi.get())
  const [texto, setTexto] = useState('')
  const [guardando, setGuardando] = useState(false)

  useEffect(() => {
    setTexto(data?.topeDescuentoManual == null ? '' : String(data.topeDescuentoManual))
  }, [data])

  if (loading) return <Loading />
  if (error !== null) return <ErrorBox message={error} />
  if (data === null || data.topeDescuentoManual === undefined) return null

  const limpio = texto.trim()
  const porcentaje = limpio === '' ? null : Number(limpio.replace(',', '.'))
  const valido = porcentaje === null || (Number.isInteger(porcentaje) && porcentaje >= 1 && porcentaje <= 100)

  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (!valido) return
    setGuardando(true)
    try {
      await configApi.topeDescuento(porcentaje)
      toast(porcentaje === null ? 'Listo, el descuento a mano no pide clave' : `Listo, más del ${porcentaje}% pide clave`)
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
      <h2 className="font-semibold">Descuento a mano en Vender</h2>
      <p className="mt-1 mb-3 text-sm text-gris">
        Hasta este porcentaje el cajero hace el descuento solo. Si pone más, al cobrar se pide la clave de un
        administrador, y queda anotado en la bitácora. Déjalo vacío para no pedir clave nunca.
      </p>
      <form onSubmit={guardar} className="flex flex-wrap items-end gap-3">
        <Field label="Tope sin clave (%)">
          <Input
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            inputMode="numeric"
            placeholder="sin tope"
            className="w-28 font-mono tabular-nums"
            aria-invalid={!valido || undefined}
          />
        </Field>
        <Button type="submit" disabled={!valido || guardando}>
          {guardando ? 'Guardando' : 'Guardar'}
        </Button>
      </form>
      {!valido && <p className="mt-2 text-sm text-error">Escribe un número entero de 1 a 100, o déjalo vacío.</p>}
    </Card>
  )
}
