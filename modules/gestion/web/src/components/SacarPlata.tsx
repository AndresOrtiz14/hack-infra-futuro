import { useRef, useState, type FormEvent } from 'react'
import { cajaApi, type Cuenta, type DestinoPorMedio } from '../api/caja'
import { useFetch } from '../lib/useFetch'
import { clp } from '../lib/format'
import { toast } from '../lib/toast'
import { intentoDespuesDelError, intentoPara, type IntentoDeGuardado } from '../lib/intento-de-guardado'
import { cuentaParaLevantar } from '../lib/cuenta-sugerida'
import { DESTINOS_DE_LA_PLATA, sacarPlata, type DestinoDeLaPlata } from '../lib/sacar-plata'
import { Button, CampoPesos, Field, Input, Modal, Select } from './ui'

/**
 * SACAR PLATA DEL CAJÓN: UN SOLO BOTÓN QUE PREGUNTA A DÓNDE VA (ver
 * `lib/sacar-plata`). Lo usan la caja simple y la completa.
 *
 * A ciegas (quien no es administrador) no se muestra cuánto hay en el cajón ni
 * se apaga el botón al pasarse: el servidor rechaza sin decir cuánto queda.
 */
export function SacarPlata({
  caja,
  hayEnElCajon,
  aCiegas,
  destinos,
  configuracion,
  sugerencia = 0,
  inicial = null,
  onClose,
  onListo,
}: {
  caja: { id: string; nombre: string; fondoFijo?: number | null }
  /**
   * Lo que debería haber en el cajón (el arqueo, o el saldo de la caja). `null`
   * cuando el servidor no lo manda (quien saca no es administrador).
   */
  hayEnElCajon: number | null
  aCiegas: boolean
  /** Las otras cuentas activas del negocio, para "pasarla a otra cuenta". */
  destinos: Cuenta[]
  configuracion?: DestinoPorMedio[] | null
  /** Cuánto sobra del fondo fijo, si el negocio lo usa. */
  sugerencia?: number
  /** Con qué destino abre (el aviso de "hay mucho efectivo" abre en "otra cuenta"). */
  inicial?: DestinoDeLaPlata | null
  onClose: () => void
  onListo: () => void
}) {
  const [destino, setDestino] = useState<DestinoDeLaPlata | null>(inicial)
  const [monto, setMonto] = useState(inicial === 'cuenta' && sugerencia > 0 && !aCiegas ? String(sugerencia) : '')
  const [motivo, setMotivo] = useState('')
  const [categoriaId, setCategoriaId] = useState('')
  const [destinoId, setDestinoId] = useState(cuentaParaLevantar(destinos, configuracion)?.id ?? destinos[0]?.id ?? '')
  const [guardando, setGuardando] = useState(false)
  // La clave del intento: si la respuesta se pierde y se vuelve a apretar lo
  // mismo, el servidor lo reconoce y no saca la plata dos veces. Si se cambia
  // el monto o el destino, es otro retiro con otra clave: con la de antes, el
  // servidor contestaba el primero y el aviso decía la cifra nueva (24-10-2026).
  const intento = useRef<IntentoDeGuardado | null>(null)
  const categoriasQ = useFetch(() => (destino === 'gasto' ? cajaApi.categoriasDeGasto() : Promise.resolve([])), [destino])
  const categorias = categoriasQ.data ?? []

  const montoN = monto === '' ? null : Number(monto)
  const seVaDeMas = !aCiegas && montoN !== null && hayEnElCajon !== null && montoN > hayEnElCajon
  const listo =
    montoN !== null &&
    montoN > 0 &&
    !seVaDeMas &&
    (destino === 'gasto'
      ? categoriaId !== '' && motivo.trim().length >= 2
      : destino === 'cuenta'
        ? destinoId !== ''
        : motivo.trim() !== '')

  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (guardando || !listo || montoN === null || destino === null) return
    setGuardando(true)
    try {
      const que: Parameters<typeof sacarPlata>[2] =
        destino === 'gasto'
          ? {
              destino,
              monto: montoN,
              categoriaId,
              categoria: categorias.find((c) => c.id === categoriaId)?.nombre ?? 'Gasto',
              descripcion: motivo.trim(),
            }
          : destino === 'cuenta'
            ? {
                destino,
                monto: montoN,
                destinoId,
                nombreDestino: destinos.find((d) => d.id === destinoId)?.nombre ?? 'la otra cuenta',
                motivo: motivo.trim(),
              }
            : { destino, monto: montoN, motivo: motivo.trim() }
      intento.current = intentoPara(intento.current, { caja: caja.id, ...que }, 'sacar')
      const dicho = await sacarPlata(cajaApi, caja.id, que, intento.current.clave)
      intento.current = null
      toast(dicho)
      onListo()
    } catch (err) {
      intento.current = intentoDespuesDelError(intento.current, err)
      toast(err instanceof Error ? err.message : 'No se pudo sacar la plata', 'error')
    } finally {
      setGuardando(false)
    }
  }

  if (destino === null) {
    return (
      <Modal open onClose={onClose} title="Sacar plata">
        <p className="mb-3 text-[15px] text-gris">¿A dónde va la plata?</p>
        <div className="space-y-2">
          {DESTINOS_DE_LA_PLATA.map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => setDestino(d.id)}
              className="block w-full rounded-lg border border-linea px-4 py-3 text-left hover:bg-bgsoft"
            >
              <span className="block font-medium">{d.titulo}</span>
              <span className="block text-sm text-gris">{d.detalle}</span>
            </button>
          ))}
        </div>
        <div className="flex justify-end pt-4">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
        </div>
      </Modal>
    )
  }

  const titulo = DESTINOS_DE_LA_PLATA.find((d) => d.id === destino)?.titulo ?? 'Sacar plata'
  return (
    <Modal open onClose={onClose} title={titulo}>
      <form onSubmit={guardar} className="space-y-4">
        {!aCiegas && hayEnElCajon !== null && (
          <div className="flex justify-between rounded-lg bg-bgsoft p-3 text-sm">
            <span className="text-gris">Hay en el cajón</span>
            <span className="font-mono font-medium tabular-nums">{clp(hayEnElCajon)}</span>
          </div>
        )}
        {destino === 'cuenta' && destinos.length === 0 ? (
          <p className="text-sm text-gris">
            Esta es tu única cuenta. Crea una cuenta de banco o una caja fuerte con la caja con banco y tarjetas (se
            elige al pie de la Caja): así la plata se sigue viendo en el sistema.
          </p>
        ) : (
          <>
            {destino === 'cuenta' && (
              <Field label="¿A dónde va?">
                <Select value={destinoId} onChange={(e) => setDestinoId(e.target.value)}>
                  {destinos.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.nombre}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Field label="¿Cuánto?">
              <CampoPesos mayorQueCero autoFocus value={monto} onChange={setMonto} required />
            </Field>
            {destino === 'cuenta' && sugerencia > 0 && !aCiegas && (
              <p className="-mt-2 text-xs text-gris">
                Te sugerimos {clp(sugerencia)}: es lo que sobra de tu fondo fijo de {clp(caja.fondoFijo ?? 0)}.
              </p>
            )}
            {destino === 'gasto' && (
              <Field label="¿En qué se gastó?">
                <Select value={categoriaId} onChange={(e) => setCategoriaId(e.target.value)} required>
                  <option value="">Elige la categoría</option>
                  {categorias.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre}
                    </option>
                  ))}
                </Select>
                {!categoriasQ.loading && categorias.length === 0 && (
                  <p className="mt-1 text-xs text-alerta">
                    Todavía no hay categorías de gasto. Pídele a quien administra que las cree en Gastos, o usa
                    "Otro retiro".
                  </p>
                )}
              </Field>
            )}
            <Field
              label={
                destino === 'gasto' ? '¿Qué se pagó?' : destino === 'cuenta' ? 'Para qué (opcional)' : '¿Para qué?'
              }
            >
              <Input
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
                placeholder={
                  destino === 'gasto'
                    ? 'Ej: boleta de la luz, el pan'
                    : destino === 'cuenta'
                      ? 'Ej: depósito del mediodía'
                      : 'Ej: lo que se llevó el dueño, propina'
                }
                maxLength={150}
                required={destino !== 'cuenta'}
              />
            </Field>
            {seVaDeMas && (
              <p className="text-sm font-medium text-error">
                En el cajón debería haber {clp(hayEnElCajon)}: no puedes sacar más que eso.
              </p>
            )}
          </>
        )}
        <div className="flex justify-between gap-2 pt-1">
          {inicial === null ? (
            <Button type="button" variant="ghost" onClick={() => setDestino(null)}>
              Volver
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" disabled={guardando || !listo}>
              {guardando ? 'Anotando' : montoN && montoN > 0 ? `Sacar ${clp(montoN)}` : 'Sacar plata'}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  )
}
