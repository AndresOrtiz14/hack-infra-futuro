import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { nuevaClaveDeIntento } from '../api/clave-de-intento'
import { ventasSinCobroApi, type MedioParaCobrar, type VentaSinCobro } from '../api/ventas-sin-cobro'
import { enlaceAVenta } from '../lib/abrir-venta'
import { cobrosPendientes } from '../lib/cobros-pendientes'
import { textoDeCerrarIgual, type CierreConVentasSinCobro } from '../lib/cerrar-con-ventas-sin-cobro'
import { clp, fechaHora } from '../lib/format'
import { toast } from '../lib/toast'
import {
  avisarQueCambioLaBandeja,
  esDeAhora,
  medioQueSeIntento,
  nombreDeLaVenta,
  sePuedeDejarCobradaEnSuDia,
  separarBandeja,
  useVentasSinCobro,
  ventasALaVista,
  type FrenoDelCierre,
} from '../lib/ventas-sin-cobro'
import { AutorizarConClave } from './AutorizarConClave'
import { Button, Card, Field, Modal, Select } from './ui'

/**
 * LAS VENTAS EMITIDAS CUYO DINERO NO ENTRÓ A LA CAJA, según el SERVIDOR.
 *
 * Antes esta lista vivía en el navegador que vendió: otro equipo no la veía, la
 * respuesta perdida al emitir no quedaba anotada y "Ya estaba cobrada" la
 * borraba sin rastro, con la deuda escondida en Consumidor final. Ahora la
 * pone el servidor, y cada venta sale de la lista de una de dos maneras, las
 * dos anotadas: se cobra (y el cierre espera ese dinero) o un administrador la
 * deja para anular con nota de crédito.
 *
 * En Vender se ven las de ahora, con su botón, y las de turnos anteriores solo
 * se cuentan: son del administrador, en Caja. En Caja el administrador las ve
 * todas; el cajero, igual que en Vender (`ventasALaVista`).
 */
export function CobrosPendientes({
  onResuelto,
  enCaja = false,
  esAdmin = false,
}: {
  onResuelto?: () => void
  enCaja?: boolean
  esAdmin?: boolean
}) {
  const { bandeja } = useVentasSinCobro()
  const [revisando, setRevisando] = useState<VentaSinCobro | null>(null)

  if (bandeja === null) return null
  const separada = separarBandeja(bandeja.ventas)
  const { porAnular } = separada
  const { enLista, soloSeCuentan } = ventasALaVista(separada, { enCaja, esAdmin })
  const total = enLista.reduce((s, v) => s + v.pendiente, 0)

  if (enLista.length === 0 && (soloSeCuentan?.cantidad ?? 0) === 0 && (!enCaja || porAnular.cantidad === 0)) return null

  function resuelto() {
    setRevisando(null)
    // Una sola lectura para todas las bandejas en pantalla (hallazgo H del 30-11).
    avisarQueCambioLaBandeja()
    onResuelto?.()
  }

  return (
    <>
      {enLista.length > 0 && (
        <Card className="mb-4 border-errorlinea bg-errorbg p-4">
          <div className="text-sm font-medium text-error">
            {enLista.length === 1
              ? 'Hay 1 venta emitida cuyo dinero no entró a la caja'
              : `Hay ${enLista.length} ventas emitidas cuyo dinero no entró a la caja`}{' '}
            ({clp(total)})
          </div>
          <p className="mt-1 text-sm text-error">
            La venta salió, pero su cobro no quedó registrado. Cóbrala o anúlala antes de cerrar la caja.
          </p>
          <div className="mt-3 divide-y divide-errorlinea border-t border-errorlinea">
            {enLista.map((v) => (
              <div key={v.ventaId} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <div className="text-sm font-medium">
                    {nombreDeLaVenta(v)} · {clp(v.pendiente)}
                  </div>
                  <div className="text-xs text-error">
                    {fechaHora(v.fecha)}
                    {v.vendedor ? ` · vendió ${v.vendedor}` : ''}
                    {enCaja && !esDeAhora(v) ? ' · de un turno ya cerrado' : ''}
                  </div>
                </div>
                <Button variant="ghost" onClick={() => setRevisando(v)}>
                  Revisar
                </Button>
              </div>
            ))}
          </div>
        </Card>
      )}

      {soloSeCuentan !== null && soloSeCuentan.cantidad > 0 && (
        <p className="mb-4 rounded-lg bg-alertabg px-3 py-2 text-sm text-alerta">
          {soloSeCuentan.cantidad === 1
            ? `Hay 1 venta de un turno anterior sin cobro (${clp(soloSeCuentan.monto)}).`
            : `Hay ${soloSeCuentan.cantidad} ventas de turnos anteriores sin cobro (${clp(soloSeCuentan.monto)}).`}{' '}
          {enCaja ? 'Las revisa un administrador.' : 'Las revisa un administrador en Caja.'}
        </p>
      )}

      {enCaja && porAnular.cantidad > 0 && (
        <Card className="mb-4 p-4">
          <div className="text-sm font-medium">
            {porAnular.cantidad === 1
              ? `1 venta por anular con nota de crédito (${clp(porAnular.monto)})`
              : `${porAnular.cantidad} ventas por anular con nota de crédito (${clp(porAnular.monto)})`}
          </div>
          <p className="mt-1 text-sm text-gris">
            Un administrador dejó constancia de que no se cobraron. Salen de esta lista cuando emites la nota de crédito.
          </p>
          <div className="mt-3 divide-y divide-linea border-t border-linea">
            {porAnular.ventas.map((v) => (
              <div key={v.ventaId} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <div className="text-sm font-medium">
                    {nombreDeLaVenta(v)} · {clp(v.pendiente)}
                  </div>
                  <div className="truncate text-xs text-gris">
                    {v.seAnula?.motivo}
                    {v.seAnula?.por ? ` · ${v.seAnula.por}` : ''}
                  </div>
                </div>
                <Link to={enlaceAVenta(v.ventaId)} className="shrink-0 text-sm font-medium text-acento hover:underline">
                  Emitir la nota
                </Link>
              </div>
            ))}
          </div>
        </Card>
      )}

      {revisando && <RevisarVenta venta={revisando} onClose={() => setRevisando(null)} onResuelto={resuelto} />}
    </>
  )
}

const MEDIOS: Array<{ medio: MedioParaCobrar; nombre: string }> = [
  { medio: 'efectivo', nombre: 'Efectivo' },
  { medio: 'debito', nombre: 'Débito' },
  { medio: 'credito', nombre: 'Crédito' },
  { medio: 'transferencia', nombre: 'Transferencia' },
]

const MOTIVOS = ['Salió dos veces', 'El cliente no pagó', 'Fue una prueba']

const MOTIVOS_EN_SU_DIA = ['Se cobró y no se registró', 'Se cobró y se contó en el cierre de ese día']

export function RevisarVenta({
  venta,
  onClose,
  onResuelto,
}: {
  venta: VentaSinCobro
  onClose: () => void
  onResuelto: () => void
}) {
  // Parte sin elegir y es obligatorio (hallazgo F del 30-11): partir en Efectivo
  // hacía que el cajón esperara billetes de una venta pagada con débito. Si este
  // mostrador anotó con qué se intentó cobrar, parte en ese.
  const [medio, setMedio] = useState<MedioParaCobrar | ''>(
    () => medioQueSeIntento(venta.ventaId, cobrosPendientes.listar()) ?? '',
  )
  const [guardando, setGuardando] = useState(false)
  const [anulando, setAnulando] = useState(false)
  const [enSuDia, setEnSuDia] = useState(false)
  /**
   * La clave del intento vive mientras esta ventana siga abierta: si se aprieta
   * dos veces o el wifi corta y se reintenta, el servidor devuelve el cobro que
   * ya entró en vez de cobrar de nuevo. Cambiar el medio es otro intento.
   */
  const claveIntento = useRef<{ medio: MedioParaCobrar; clave: string } | null>(null)
  const deAntes = !esDeAhora(venta)

  async function cobrar() {
    if (guardando || medio === '') return
    setGuardando(true)
    if (claveIntento.current?.medio !== medio) {
      claveIntento.current = { medio, clave: nuevaClaveDeIntento('venta-sin-cobro') }
    }
    try {
      await ventasSinCobroApi.cobrar(venta.ventaId, medio, claveIntento.current.clave)
      toast(`Cobro registrado: ${clp(venta.pendiente)} entraron a la caja`)
      onResuelto()
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo registrar el cobro', 'error')
    } finally {
      setGuardando(false)
    }
  }

  if (enSuDia) {
    return (
      <AutorizarConClave
        titulo="Se cobró en su día"
        texto={`${nombreDeLaVenta(venta)} por ${clp(venta.pendiente)}. Queda saldada en la cuenta del cliente sin entrar dinero a la caja de hoy ni cambiar ningún cierre. Queda en la bitácora con tu motivo.`}
        motivos={MOTIVOS_EN_SU_DIA}
        boton="Dejarla como cobrada"
        onAutorizar={async (motivo, clave) => {
          await ventasSinCobroApi.cobradaEnSuDia(venta.ventaId, clave, motivo)
          toast('Quedó como cobrada en su día. La caja de hoy no cambia.')
          onResuelto()
        }}
        onClose={onClose}
      />
    )
  }

  if (anulando) {
    return (
      <AutorizarConClave
        titulo="Anular una venta que no se cobró"
        texto={`${nombreDeLaVenta(venta)} por ${clp(venta.pendiente)}. Queda en la bitácora con tu motivo, y sale de la lista cuando emitas la nota de crédito.`}
        motivos={MOTIVOS}
        boton="Dejarla para anular"
        onAutorizar={async (motivo, clave) => {
          await ventasSinCobroApi.anular(venta.ventaId, clave, motivo)
          toast('Quedó para anular. Emite la nota de crédito desde Mis ventas.')
          onResuelto()
        }}
        onClose={onClose}
      />
    )
  }

  return (
    <Modal open onClose={onClose} title="Revisar la venta sin cobro">
      <div className="space-y-4">
        <div className="rounded-lg bg-bgsoft p-3 text-sm">
          <div className="flex justify-between gap-3">
            <span className="text-gris">{nombreDeLaVenta(venta)}</span>
            <span className="font-mono tabular-nums font-medium">{clp(venta.pendiente)}</span>
          </div>
          <div className="mt-1 text-xs text-grisclaro">
            Emitida el {fechaHora(venta.fecha)}
            {venta.vendedor ? ` · vendió ${venta.vendedor}` : ''}
            {venta.cobrado > 0 ? ` · ya entraron ${clp(venta.cobrado)} de ${clp(venta.total)}` : ''}
          </div>
        </div>

        {deAntes && (
          <p className="rounded-lg bg-alertabg px-3 py-2 text-sm text-alerta">
            Es de un turno que ya se cerró. Si el dinero entró ese día, ya se contó en ese cierre: cobrarla ahora hace que
            el cierre de hoy lo espere.
          </p>
        )}

        <div>
          <div className="mb-1.5 text-sm font-medium">Si se cobró, o el cliente paga ahora</div>
          <p className="mb-2 text-sm text-gris">
            Regístralo: el dinero está en el cajón (o en la máquina) y el cierre lo va a esperar.
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-40 flex-1">
              <Field label="Con qué se pagó">
                <Select value={medio} onChange={(e) => setMedio(e.target.value as MedioParaCobrar | '')}>
                  {medio === '' && (
                    <option value="" disabled>
                      Elige con qué se pagó
                    </option>
                  )}
                  {MEDIOS.map((m) => (
                    <option key={m.medio} value={m.medio}>
                      {m.nombre}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <Button onClick={() => void cobrar()} disabled={guardando || medio === ''}>
              {guardando ? 'Registrando' : `Registrar el cobro de ${clp(venta.pendiente)}`}
            </Button>
          </div>
        </div>

        {sePuedeDejarCobradaEnSuDia(venta) && (
          <div className="border-t border-linea pt-3">
            <div className="mb-1.5 text-sm font-medium">Si se cobró ese día</div>
            <p className="mb-2 text-sm text-gris">
              El dinero entró a la caja de ese turno y ya se contó en su cierre. Queda saldada sin entrar dinero a la caja
              de hoy. Lo hace un administrador, con su clave.
            </p>
            <Button variant="ghost" onClick={() => setEnSuDia(true)}>
              Se cobró en su día
            </Button>
          </div>
        )}

        <div className="border-t border-linea pt-3">
          <div className="mb-1.5 text-sm font-medium">Si no se cobró</div>
          <p className="mb-2 text-sm text-gris">
            Por ejemplo, la venta salió dos veces. Un administrador la deja para anular con nota de crédito, con su clave.
          </p>
          <Button variant="danger" onClick={() => setAnulando(true)}>
            No se cobró: anularla
          </Button>
        </div>

        <div className="flex justify-end pt-1">
          <Button variant="ghost" onClick={onClose}>
            Después
          </Button>
        </div>
      </div>
    </Modal>
  )
}

/**
 * EL AVISO DEL CIERRE. Con ventas de este turno sin cobro, dice que el cierre
 * no sigue y por qué; las de turnos anteriores solo se cuentan.
 */
export function AvisoDeVentasSinCobro({ freno }: { freno: FrenoDelCierre }) {
  const { delTurno, deAntes } = freno
  if (delTurno.cantidad === 0 && deAntes.cantidad === 0) return null
  return (
    <div className="space-y-2">
      {delTurno.cantidad > 0 && (
        <div className="rounded-lg bg-errorbg p-3 text-sm text-error" role="alert">
          {delTurno.cantidad === 1
            ? `Tienes 1 venta sin cobro por ${clp(delTurno.monto)}: cóbrala o anúlala antes de cerrar.`
            : `Tienes ${delTurno.cantidad} ventas sin cobro por ${clp(delTurno.monto)}: cóbralas o anúlalas antes de cerrar.`}{' '}
          Están en el aviso rojo de Caja.
        </div>
      )}
      {deAntes.cantidad > 0 && (
        <div className="rounded-lg bg-alertabg p-3 text-sm text-alerta">
          {deAntes.cantidad === 1
            ? `Hay 1 venta de un turno anterior sin cobro (${clp(deAntes.monto)}).`
            : `Hay ${deAntes.cantidad} ventas de turnos anteriores sin cobro (${clp(deAntes.monto)}).`}{' '}
          No frenan este cierre, pero un administrador tiene que revisarlas.
        </div>
      )}
    </div>
  )
}

/**
 * EL SERVIDOR FRENÓ EL CIERRE (409 `HAY_VENTAS_SIN_COBRO`) y quien cierra es
 * administrador: puede cerrar igual. El mensaje del servidor ya salió donde
 * salen los errores del cierre; acá va solo el botón, que repite el cierre con
 * la marca. A la cajera no se le dibuja nada: tiene que cobrarlas o anularlas.
 */
export function CerrarIgualConVentasSinCobro({
  sinCobro,
  cerrando,
  onCerrarIgual,
}: {
  sinCobro: CierreConVentasSinCobro | null
  cerrando: boolean
  onCerrarIgual: () => void
}) {
  if (sinCobro === null || !sinCobro.puedeCerrarIgual) return null
  return (
    <div className="space-y-2 rounded-lg bg-errorbg p-3 text-sm text-error" role="alert">
      <p>{sinCobro.mensaje}</p>
      <Button type="button" variant="danger" disabled={cerrando} onClick={onCerrarIgual}>
        {textoDeCerrarIgual(sinCobro)}
      </Button>
    </div>
  )
}
