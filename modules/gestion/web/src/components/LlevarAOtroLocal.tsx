import { useRef, useState, type FormEvent } from 'react'
import { cajaApi, type Cuenta } from '../api/caja'
import { useFetch } from '../lib/useFetch'
import { clp } from '../lib/format'
import { toast } from '../lib/toast'
import { intentoDespuesDelError, intentoPara, type IntentoDeGuardado } from '../lib/intento-de-guardado'
import { Button, CampoPesos, Field, Input, Modal, Select } from './ui'

/**
 * LLEVAR PLATA DE UN LOCAL A OTRO (24-10-2026): el sencillo que se lleva al
 * Norte, o la recaudación que se junta en un local. Sale de esta caja y entra
 * en la del otro local, como un solo movimiento. Pide la clave de un
 * administrador, porque saca efectivo de un cajón, y queda en la bitácora.
 */
export function LlevarAOtroLocal({ origen, onClose, onDone }: { origen: Cuenta; onClose: () => void; onDone: () => void }) {
  const cajasQ = useFetch(() => cajaApi.cajasDeOtrosLocales())
  const cajas = cajasQ.data ?? []
  const [destinoId, setDestinoId] = useState('')
  const [monto, setMonto] = useState('')
  const [motivo, setMotivo] = useState('')
  const [claveAdmin, setClaveAdmin] = useState('')
  const [saving, setSaving] = useState(false)
  // La clave del intento: si la respuesta se pierde y se vuelve a apretar lo
  // mismo, se lleva UNA vez. Si se cambia el monto o el local, es otro traslado
  // con otra clave: con la de antes, el servidor contestaba el primero y el
  // aviso decía la cifra nueva (24-10-2026).
  const intento = useRef<IntentoDeGuardado | null>(null)
  const destino = destinoId || cajas[0]?.id || ''
  const listo = monto !== '' && destino !== '' && motivo.trim().length >= 3 && claveAdmin !== ''

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (saving || !listo) return
    setSaving(true)
    const datos = { origenId: origen.id, destinoId: destino, monto: Number(monto), motivo: motivo.trim() }
    intento.current = intentoPara(intento.current, datos, 'traslado')
    try {
      const r = await cajaApi.llevarAOtroLocal({ ...datos, claveAdmin, claveDeTraslado: intento.current.clave })
      intento.current = null
      toast(`Llevaste ${clp(datos.monto)} de ${r.localOrigen} a ${r.localDestino}`)
      onDone()
    } catch (err) {
      intento.current = intentoDespuesDelError(intento.current, err)
      setClaveAdmin('')
      toast(err instanceof Error ? err.message : 'No se pudo llevar la plata', 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={`Llevar plata de ${origen.nombre} a otro local`}>
      {cajasQ.loading ? (
        <p className="text-sm text-gris">Buscando las cajas de los otros locales…</p>
      ) : cajas.length === 0 ? (
        <>
          <p className="text-sm text-gris">No hay otro local abierto con caja para llevarle plata.</p>
          <div className="flex justify-end pt-4">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cerrar
            </Button>
          </div>
        </>
      ) : (
        <form onSubmit={submit} className="space-y-4" data-analitica-ocultar>
          <Field label="¿A qué local va?">
            <Select value={destino} onChange={(e) => setDestinoId(e.target.value)}>
              {cajas.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.local} · {c.nombre}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="¿Cuánto?">
            <CampoPesos mayorQueCero autoFocus value={monto} onChange={setMonto} required />
          </Field>
          <Field label="¿Por qué? (obligatorio)">
            <Input
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Ej: sencillo para el otro local"
              maxLength={120}
              required
            />
          </Field>
          <Field label="Clave de administrador">
            <Input
              type="password"
              autoComplete="off"
              value={claveAdmin}
              onChange={(e) => setClaveAdmin(e.target.value)}
              placeholder="La de un administrador del negocio"
              required
            />
          </Field>
          <p className="text-sm text-gris">
            Sale de esta caja como efectivo y entra en la del otro local. Cada cierre lo cuenta en su local.
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" disabled={saving || !listo}>
              {saving ? 'Llevando' : 'Llevar la plata'}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  )
}
