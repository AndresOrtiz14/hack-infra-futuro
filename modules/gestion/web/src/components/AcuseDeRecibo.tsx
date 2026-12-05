import { useState } from 'react'
import { comprasApi, type RecepcionDeFactura } from '../api/proveedores'
import { toast } from '../lib/toast'
import { cantidad } from '../lib/format'
import { Button, ErrorBox, Modal } from './ui'

/**
 * QUÉ DE ESTA FACTURA ENTRÓ DE VERDAD AL INVENTARIO.
 *
 * Cargar la factura y que la mercadería entre son dos cosas distintas, y la
 * segunda pasaba en silencio: si el producto de un renglón no tenía ficha de
 * stock, el ingreso lo anotaba en el log del servidor —que nadie lee— y seguía.
 * La factura quedaba con su total y su deuda; la mercadería no estaba en
 * ninguna parte.
 *
 * SE ABRE DESDE DOS LADOS a propósito. Apenas se registra la compra, si algo
 * quedó afuera: es el momento en que todavía hay alguien mirando. Y desde la
 * lista de facturas cuando sea, porque el que carga veinte facturas seguidas un
 * lunes no va a resolver los pendientes en el momento, y sin poder volver el
 * aviso serviría una sola vez.
 */
export function AcuseDeRecibo({
  recepcion,
  onCambio,
  onCerrar,
  titulo,
}: {
  recepcion: RecepcionDeFactura
  /** Se llama con el acuse actualizado cada vez que un reintento cambia algo. */
  onCambio: (actualizado: RecepcionDeFactura) => void
  onCerrar: () => void
  titulo: string
}) {
  const [reintentando, setReintentando] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const todoAdentro = recepcion.resumen.pendientes === 0

  /**
   * Volver a intentar un renglón, después de haber arreglado el motivo en la
   * ficha del producto. Es inofensivo: si ya había entrado, no entra de nuevo.
   */
  async function reintentar(indice: number) {
    setReintentando(indice)
    setError(null)
    try {
      const actualizado = await comprasApi.reintentarRecepcion(recepcion.facturaId, indice)
      onCambio(actualizado)
      if (actualizado.resumen.pendientes === 0) toast('Listo, entró todo al stock.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo reintentar')
    } finally {
      setReintentando(null)
    }
  }

  return (
    <Modal open onClose={onCerrar} title={titulo} ancho="lg">
      <div className="space-y-3">
        <div
          className={`rounded-lg border p-3 text-sm ${
            todoAdentro ? 'border-linea' : 'border-alertalinea bg-alertabg'
          }`}
        >
          <p className="font-medium text-tinta">
            Entraron al stock {recepcion.resumen.entraron} de {recepcion.resumen.lineas}{' '}
            {recepcion.resumen.lineas === 1 ? 'renglón' : 'renglones'}.
          </p>
          <p className="mt-1 text-gris">
            {todoAdentro
              ? 'Toda la mercadería de esta compra está en tu stock.'
              : 'La compra está anotada y la deuda con el proveedor también. Lo que falta es que esta mercadería aparezca en tu stock.'}
          </p>
        </div>

        <ul className="space-y-2">
          {recepcion.lineas.map((linea) => (
            <li
              key={linea.indice}
              className={`rounded-lg border p-3 text-sm ${
                linea.entro ? 'border-linea' : 'border-alertalinea bg-alertabg'
              }`}
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-medium text-tinta">{linea.descripcion}</span>
                <span className="font-mono text-xs tabular-nums text-gris">
                  {linea.entro
                    ? linea.enBultos
                      ? `${cantidad(linea.cantidadFacturada)} en bultos entraron como ${cantidad(linea.cantidadIngresada ?? 0)}`
                      : `entraron ${cantidad(linea.cantidadIngresada ?? 0)}`
                    : `${cantidad(linea.cantidadFacturada)} sin entrar`}
                </span>
              </div>
              {linea.motivo !== null && (
                <>
                  <p className="mt-1 text-xs leading-relaxed text-gris">{linea.motivo}</p>
                  <div className="mt-2">
                    <Button
                      variant="ghost"
                      disabled={reintentando === linea.indice}
                      onClick={() => void reintentar(linea.indice)}
                    >
                      {reintentando === linea.indice ? 'Probando' : 'Ya lo arreglé, prueba de nuevo'}
                    </Button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>

        {error !== null && <ErrorBox message={error} />}
        <div className="flex justify-end pt-1">
          <Button onClick={onCerrar}>Entendido</Button>
        </div>
      </div>
    </Modal>
  )
}
