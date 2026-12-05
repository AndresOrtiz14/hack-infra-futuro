import { useEffect, useState, type FormEvent } from 'react'
import { ventasApi, type FormaDevolucion, type Venta } from '../api/ventas'
import { dteApi } from '../api/dte'
import { clp } from '../lib/format'
import { toast } from '../lib/toast'
import {
  advertenciaSinCambios,
  avisoDelReenvio,
  clienteParaCorregir,
  devolucionSugerida,
  faltaParaMandar,
  FORMAS_DE_DEVOLUCION,
  lineaDelReenvio,
  papelDespuesDelReenvio,
  queDijoElSii,
  quedanSinCambios,
  receptorParaMandar,
  type ClienteCorregido,
} from '../lib/boleta-rechazada'
import { Button, CampoRut, Field, Input } from './ui'

type Paso = 'elegir' | 'corregir' | 'sinCambios' | 'anular' | 'reenviada'

// Las filas de botones de los formularios van a la derecha con
// `[justify-content:flex-end]` y no con `justify-end`: el modal pega abajo, con
// fondo blanco, la última fila `.justify-end` de un formulario (index.css), y
// acá el formulario vive dentro del recuadro rosado, no al pie del modal.

/**
 * LA BOLETA QUE EL SII NO ACEPTÓ, EN SU DETALLE (punto 2, decisiones del 18-10).
 *
 * Antes la venta decía "rechazada" y nada más: no había botón para arreglarla
 * en ninguna pantalla. Acá se dice qué dijo el SII y se ofrecen los tres
 * caminos, cada uno con su pregunta en el mismo lugar (sin ventanas encima):
 *
 * - corregir los datos del cliente y volver a mandarla;
 * - volver a mandarla igual, con advertencia y hasta dos veces;
 * - anular la venta devolviendo la plata (pregunta cómo).
 *
 * Los tres gastan o devuelven algo (un folio, la plata): si quien está no es
 * administrador, se pide la clave de uno.
 */
export function BoletaNoAceptada({
  venta,
  esAdmin,
  alTerminar,
  alImprimir,
}: {
  venta: Venta
  esAdmin: boolean
  /** Después de mandar o anular: recargar la lista y el detalle. */
  alTerminar: () => void
  /**
   * Imprime el papel de la venta con el folio nuevo. Si viene, después de
   * mandarla de nuevo se ofrece: el papel que se llevó el cliente tiene el
   * folio que quedó anulado.
   */
  alImprimir?: () => Promise<void> | void
}) {
  const [paso, setPaso] = useState<Paso>('elegir')
  const [cliente, setCliente] = useState<ClienteCorregido>(() => clienteParaCorregir(venta.receptor))
  const [forma, setForma] = useState<FormaDevolucion>(() => devolucionSugerida(venta))
  const [clave, setClave] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [reenvio, setReenvio] = useState<string | null>(null)
  const quedan = quedanSinCambios(venta)
  const esFactura = venta.tipoDocumento === 'factura'
  const falta = faltaParaMandar(venta.tipoDocumento, cliente)

  async function mandar(conCliente: boolean) {
    setEnviando(true)
    try {
      const r = await ventasApi.reenviar(venta.id, conCliente ? receptorParaMandar(cliente) : null, esAdmin ? null : clave)
      toast(avisoDelReenvio(r))
      if (alImprimir === undefined) {
        alTerminar()
      } else {
        // Se queda abierto para ofrecer el papel nuevo.
        setReenvio(avisoDelReenvio(r))
        setPaso('reenviada')
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo mandar. Vuelve a intentarlo en un rato.', 'error')
    } finally {
      setEnviando(false)
    }
  }

  async function anular(e: FormEvent) {
    e.preventDefault()
    setEnviando(true)
    try {
      await ventasApi.anularRechazada(venta.id, { formaDevolucion: forma, ...(esAdmin ? {} : { clave }) })
      toast(`Venta anulada: se repuso el stock y se devolvieron ${clp(venta.totales.total)}`)
      alTerminar()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo anular. Vuelve a intentarlo.', 'error')
    } finally {
      setEnviando(false)
    }
  }

  const faltaLaClave = !esAdmin && clave === ''
  /** La clave de un administrador, cuando quien está no lo es. */
  const campoDeClave = !esAdmin && (
    <Field label="Clave de un administrador">
      <Input type="password" autoComplete="off" value={clave} onChange={(e) => setClave(e.target.value)} required />
    </Field>
  )

  const campo = (dato: keyof ClienteCorregido, etiqueta: string, ejemplo: string) => (
    <Field label={etiqueta}>
      <Input
        value={cliente[dato]}
        placeholder={ejemplo}
        onChange={(e) => setCliente((c) => ({ ...c, [dato]: e.target.value }))}
      />
    </Field>
  )

  return (
    <div role="status" className="mb-4 rounded-lg border border-errorlinea bg-errorbg p-3">
      <p className="text-sm font-medium text-tinta">{queDijoElSii(venta)}</p>
      <p className="mt-1 text-sm text-tinta">
        La venta ya se cobró: lo que falló es la {esFactura ? 'factura' : 'boleta'}. Corrige los datos del cliente y
        mándala de nuevo, o anula la venta y devuelve la plata.
      </p>

      {paso === 'elegir' && (
        <>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button onClick={() => setPaso('corregir')}>Corregir datos del cliente y volver a enviar</Button>
            <Button variant="ghost" disabled={quedan === 0} onClick={() => setPaso('sinCambios')}>
              Volver a enviar sin cambios
            </Button>
            <Button variant="danger" onClick={() => setPaso('anular')}>
              Anular la venta
            </Button>
          </div>
          {quedan === 0 && (
            <p className="mt-2 text-sm text-gris">
              Ya se mandó dos veces sin cambios: corrige los datos del cliente o anula la venta.
            </p>
          )}
        </>
      )}

      {paso === 'corregir' && (
        <form
          className="mt-3 space-y-3"
          data-analitica-ocultar
          onSubmit={(e) => {
            e.preventDefault()
            if (falta === null && !faltaLaClave) void mandar(true)
          }}
        >
          <Field label="RUT del cliente">
            <CampoRut autoFocus value={cliente.rut} placeholder="12.345.678-5" onChange={(rut) => setCliente((c) => ({ ...c, rut }))} />
          </Field>
          {campo('razonSocial', esFactura ? 'Razón social' : 'Nombre o razón social', 'Juana Pérez')}
          {esFactura && (
            <>
              {campo('giro', 'Giro', 'Almacén de abarrotes')}
              {campo('direccion', 'Dirección', 'Los Aromos 450')}
              {campo('comuna', 'Comuna', 'Concepción')}
              {campo('ciudad', 'Ciudad', 'Concepción')}
            </>
          )}
          {falta !== null && cliente.rut.trim() !== '' && <p className="text-sm text-gris">{falta}</p>}
          <p className="text-sm text-gris">Se manda con un folio nuevo; el anterior queda anulado.</p>
          {campoDeClave}
          <div className="flex flex-wrap gap-2 [justify-content:flex-end]">
            <Button type="button" variant="ghost" onClick={() => setPaso('elegir')}>
              No, vuelvo
            </Button>
            <Button type="submit" disabled={enviando || falta !== null || faltaLaClave}>
              {enviando ? 'Mandando...' : 'Mandar con estos datos'}
            </Button>
          </div>
        </form>
      )}

      {paso === 'sinCambios' && (
        <div role="alert" className="mt-3 rounded-lg border border-alertalinea bg-alertabg p-3" data-analitica-ocultar>
          <p className="text-sm text-tinta">{advertenciaSinCambios(venta)}</p>
          {campoDeClave && <div className="mt-3">{campoDeClave}</div>}
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => setPaso('elegir')}>
              No, vuelvo
            </Button>
            <Button onClick={() => void mandar(false)} disabled={enviando || faltaLaClave}>
              {enviando ? 'Mandando...' : 'Sí, mandar igual'}
            </Button>
          </div>
        </div>
      )}

      {paso === 'reenviada' && reenvio !== null && (
        <div className="mt-3 rounded-lg border border-linea bg-white p-3">
          <p className="text-sm text-tinta">{reenvio}</p>
          <p className="mt-1 text-sm text-gris">{papelDespuesDelReenvio(venta.tipoDocumento)}</p>
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={alTerminar}>
              Listo
            </Button>
            <Button
              disabled={enviando}
              onClick={async () => {
                setEnviando(true)
                try {
                  await alImprimir?.()
                } finally {
                  setEnviando(false)
                }
              }}
            >
              Imprimir con el folio nuevo
            </Button>
          </div>
        </div>
      )}

      {paso === 'anular' && (
        <form className="mt-3 space-y-3" onSubmit={anular} data-analitica-ocultar>
          <p className="text-sm text-tinta">
            Se anula la venta de {clp(venta.totales.total)}: lo vendido vuelve al stock y se devuelve la plata. No se
            puede deshacer.
          </p>
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-medium text-tinta">¿Cómo le devuelves la plata?</legend>
            {FORMAS_DE_DEVOLUCION.map((f) => (
              <label key={f.id} className="flex min-h-11 items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="forma-de-devolucion"
                  className="h-5 w-5"
                  checked={forma === f.id}
                  onChange={() => setForma(f.id)}
                />
                {f.nombre}
              </label>
            ))}
          </fieldset>
          {campoDeClave}
          <div className="flex flex-wrap gap-2 [justify-content:flex-end]">
            <Button type="button" variant="ghost" onClick={() => setPaso('elegir')}>
              No, vuelvo
            </Button>
            <Button type="submit" variant="danger" disabled={enviando || faltaLaClave}>
              {enviando ? 'Anulando...' : `Sí, anular y devolver ${clp(venta.totales.total)}`}
            </Button>
          </div>
        </form>
      )}
    </div>
  )
}

/**
 * "Enviada de nuevo · folio 4590 · el 4567 quedó anulado", en el detalle de
 * una venta que se volvió a mandar al SII. No dibuja nada si salió con su
 * primer folio, o si el servidor no lo sabe decir.
 */
export function ReenvioDeLaBoleta({ ventaId }: { ventaId: string }) {
  const [linea, setLinea] = useState<string | null>(null)
  useEffect(() => {
    let vigente = true
    setLinea(null)
    void dteApi.deLaVenta(ventaId).then((dte) => {
      if (vigente) setLinea(lineaDelReenvio(dte))
    })
    return () => {
      vigente = false
    }
  }, [ventaId])
  if (linea === null) return null
  return <p className="mb-3 text-sm text-gris">{linea}</p>
}
