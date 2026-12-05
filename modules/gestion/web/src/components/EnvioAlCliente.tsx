import { useEffect, useState, type FormEvent } from 'react'
import { dteApi, type EnvioAlCliente as Envio } from '../api/dte'
import { pareceCorreo, queMostrarDelEnvio } from '../lib/envio-al-cliente'
import { toast } from '../lib/toast'
import { Button, Field, Input } from './ui'

/**
 * LA FACTURA QUE SE LE MANDA AL CLIENTE, en el detalle de la venta.
 *
 * Dice si ya le llegó (a qué correo y cuándo), y si no, por qué: si falta el
 * correo de intercambio, se escribe acá mismo y queda en la ficha del cliente.
 * También deja volver a mandarla cuando el cliente dice que no le llegó, y
 * abrir la copia cedible, que es la que se imprime para ceder la factura.
 *
 * Con un servidor anterior la consulta no existe y no se dibuja nada.
 */
export function EnvioAlCliente({
  ventaId,
  aceptada,
  esFactura,
}: {
  ventaId: string
  /** Si el SII ya aceptó el documento (la venta quedó congelada). */
  aceptada: boolean
  /** La copia cedible es solo de la factura. */
  esFactura: boolean
}) {
  const [envio, setEnvio] = useState<Envio | null>(null)
  const [correo, setCorreo] = useState('')
  const [mandando, setMandando] = useState(false)

  useEffect(() => {
    let vigente = true
    setEnvio(null)
    void dteApi.envioAlCliente(ventaId).then((e) => {
      if (vigente) setEnvio(e)
    })
    return () => {
      vigente = false
    }
  }, [ventaId])

  const que = queMostrarDelEnvio(envio, aceptada)
  if (que === null) return null

  async function mandar(e?: FormEvent) {
    e?.preventDefault()
    if (que?.pideCorreo && !pareceCorreo(correo)) return
    setMandando(true)
    try {
      const nuevo = await dteApi.mandarAlCliente(ventaId, que?.pideCorreo ? correo.trim() : undefined)
      setEnvio(nuevo)
      if (nuevo.estado === 'enviado') toast(`Listo, se le mandó a ${nuevo.correo ?? 'su correo'}`)
      else toast(nuevo.motivo ?? 'No se pudo mandar. Vuelve a intentarlo en un rato.', 'error')
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo mandar. Vuelve a intentarlo en un rato.', 'error')
    } finally {
      setMandando(false)
    }
  }

  async function abrirCedible() {
    try {
      await dteApi.abrirCopiaCedible(ventaId)
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo abrir la copia cedible.', 'error')
    }
  }

  const caja =
    que.tono === 'bien'
      ? 'border-linea bg-white'
      : que.tono === 'aviso'
        ? 'border-alertalinea bg-alertabg'
        : 'border-linea bg-white'

  return (
    <div role="status" className={`mb-4 rounded-lg border p-3 ${caja}`}>
      <p className="text-sm text-tinta">{que.texto}</p>
      {que.pideCorreo ? (
        <form className="mt-3 space-y-3" onSubmit={(e) => void mandar(e)}>
          <Field label="Correo de intercambio del cliente">
            <Input
              type="email"
              value={correo}
              placeholder="dte@empresa.cl"
              onChange={(e) => setCorreo(e.target.value)}
            />
          </Field>
          <p className="text-sm text-gris">Es la casilla donde el cliente recibe sus facturas. Si no la sabe, sirve su correo de siempre.</p>
          <div className="flex flex-wrap gap-2 [justify-content:flex-end]">
            <Button type="submit" disabled={mandando || !pareceCorreo(correo)}>
              {mandando ? 'Mandando...' : que.boton}
            </Button>
          </div>
        </form>
      ) : (
        (que.puedeMandar || (esFactura && aceptada)) && (
          <div className="mt-3 flex flex-wrap gap-2 [justify-content:flex-end]">
            {esFactura && aceptada && (
              <Button variant="ghost" onClick={() => void abrirCedible()}>
                Copia cedible
              </Button>
            )}
            {que.puedeMandar && (
              <Button variant={que.tono === 'bien' ? 'ghost' : undefined} onClick={() => void mandar()} disabled={mandando}>
                {mandando ? 'Mandando...' : que.boton}
              </Button>
            )}
          </div>
        )
      )}
    </div>
  )
}
