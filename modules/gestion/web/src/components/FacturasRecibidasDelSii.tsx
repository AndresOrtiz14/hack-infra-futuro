import { useState } from 'react'
import { facturasRecibidasApi, type FacturaRecibida } from '../api/facturas-recibidas'
import { useAuth } from '../lib/auth'
import {
  AYUDA_FACTURAS_RECIBIDAS,
  contarPorDecidir,
  facturasALaVista,
  loQueSeDecidio,
  motivoDelReclamo,
  plazoPorVencer,
  proveedorDeLaFactura,
  queDocumentoEs,
} from '../lib/facturas-recibidas'
import { clp, fecha, fechaHora } from '../lib/format'
import { toast } from '../lib/toast'
import { useFetch } from '../lib/useFetch'
import { Button, Card, Field, Input, Modal } from './ui'

/**
 * LAS FACTURAS QUE TE LLEGARON POR EL SII (F5.6 del ciclo fiscal, 03-12-2026).
 *
 * Va en Compras, junto a la casilla de facturas, y solo para el administrador
 * de un negocio que emite con el SII: aceptar o reclamar compromete al negocio
 * con su proveedor y queda en la bitácora. Si no hay ninguna (o el servidor
 * todavía no tiene la ruta), no se ve nada.
 */
export function FacturasRecibidasDelSii() {
  const { user, config } = useAuth()
  const puede = user?.esAdmin === true && (config?.modulosActivos ?? []).includes('fiscal')
  const [todas, setTodas] = useState(false)
  // Se piden todas y se filtran acá: así "Todas" queda a mano aunque no haya pendientes.
  const q = useFetch<FacturaRecibida[]>(
    () => (puede ? facturasRecibidasApi.listar(false).catch(() => []) : Promise.resolve([])),
    [puede],
  )
  const [decidiendo, setDecidiendo] = useState<string | null>(null)
  const [reclamando, setReclamando] = useState<FacturaRecibida | null>(null)
  const recibidas = q.data ?? []
  const facturas = facturasALaVista(recibidas, todas)
  // Si nunca llegó ninguna, no se ocupa lugar en Compras.
  if (!puede || recibidas.length === 0) return null

  async function aceptar(f: FacturaRecibida) {
    setDecidiendo(f.id)
    try {
      await facturasRecibidasApi.aceptar(f.id)
      toast(`${queDocumentoEs(f)} de ${proveedorDeLaFactura(f)} aceptada.`)
      q.reload()
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo aceptar la factura', 'error')
      q.reload()
    } finally {
      setDecidiendo(null)
    }
  }

  return (
    <Card className="mb-4 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold">Facturas que te llegaron por el SII</h2>
        <div className="flex gap-1 rounded-lg bg-bgsoft p-0.5 text-sm" role="group" aria-label="Qué facturas mostrar">
          <button
            type="button"
            aria-pressed={!todas}
            onClick={() => setTodas(false)}
            className={`rounded-md px-3 py-1 ${!todas ? 'bg-white font-semibold text-tinta shadow-sm' : 'text-gris'}`}
          >
            Por decidir ({contarPorDecidir(recibidas)})
          </button>
          <button
            type="button"
            aria-pressed={todas}
            onClick={() => setTodas(true)}
            className={`rounded-md px-3 py-1 ${todas ? 'bg-white font-semibold text-tinta shadow-sm' : 'text-gris'}`}
          >
            Todas
          </button>
        </div>
      </div>
      <p className="mt-1 text-xs leading-relaxed text-gris">{AYUDA_FACTURAS_RECIBIDAS}</p>
      {facturas.length === 0 && <p className="mt-3 text-sm text-gris">No tienes facturas por decidir.</p>}
      <ul className="mt-3 divide-y divide-linea">
        {facturas.map((f) => (
          <FilaDeFacturaRecibida
            key={f.id}
            factura={f}
            ocupado={decidiendo !== null}
            onAceptar={() => void aceptar(f)}
            onReclamar={() => setReclamando(f)}
          />
        ))}
      </ul>
      {reclamando !== null && (
        <ReclamarFactura
          factura={reclamando}
          onClose={() => setReclamando(null)}
          onReclamada={() => {
            setReclamando(null)
            q.reload()
          }}
        />
      )}
    </Card>
  )
}

/** Una factura: quién la manda, qué es, cuánto, cuándo llegó y hasta cuándo se puede reclamar. */
export function FilaDeFacturaRecibida({
  factura: f,
  ocupado,
  onAceptar,
  onReclamar,
  ahora = new Date(),
}: {
  factura: FacturaRecibida
  ocupado: boolean
  onAceptar: () => void
  onReclamar: () => void
  ahora?: Date
}) {
  const decidido = loQueSeDecidio(f, fecha)
  const porVencer = plazoPorVencer(f.plazoParaReclamar, ahora)
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
      <div className="min-w-0">
        <div className="font-medium">{proveedorDeLaFactura(f)}</div>
        <div className="text-gris">
          {queDocumentoEs(f)}
          {f.fechaEmision && ` · emitida el ${fecha(f.fechaEmision)}`}
          {f.montoTotal !== null && ` · ${clp(f.montoTotal)}`}
        </div>
        <div className="text-xs text-gris">Recibida el {fechaHora(f.recibidoEn)}</div>
        {decidido === null ? (
          <div className={`text-xs ${porVencer ? 'font-semibold text-alerta' : 'text-gris'}`}>
            Puedes reclamar hasta el {fecha(f.plazoParaReclamar)}
          </div>
        ) : (
          <div className="text-xs text-tinta">{decidido}</div>
        )}
      </div>
      {f.decision === 'pendiente' && (
        <div className="flex gap-2">
          <Button onClick={onAceptar} disabled={ocupado}>
            Aceptar
          </Button>
          <Button variant="ghost" onClick={onReclamar} disabled={ocupado}>
            Reclamar
          </Button>
        </div>
      )}
    </li>
  )
}

function ReclamarFactura({
  factura,
  onClose,
  onReclamada,
}: {
  factura: FacturaRecibida
  onClose: () => void
  onReclamada: () => void
}) {
  const [texto, setTexto] = useState('')
  const [enviando, setEnviando] = useState(false)
  const motivo = motivoDelReclamo(texto)

  async function reclamar() {
    if (motivo === null || enviando) return
    setEnviando(true)
    try {
      await facturasRecibidasApi.reclamar(factura.id, motivo)
      toast(`${queDocumentoEs(factura)} de ${proveedorDeLaFactura(factura)} reclamada.`)
      onReclamada()
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo reclamar la factura', 'error')
      setEnviando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={`Reclamar ${queDocumentoEs(factura)}`}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault()
          void reclamar()
        }}
      >
        <p className="text-sm text-gris">
          De {proveedorDeLaFactura(factura)}. El reclamo se le manda firmado al proveedor.
        </p>
        <Field label="¿Por qué la reclamas?">
          <Input
            autoFocus
            value={texto}
            maxLength={200}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Llegó la mitad de la mercadería"
          />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={motivo === null || enviando}>
            {enviando ? 'Reclamando' : 'Reclamar'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
