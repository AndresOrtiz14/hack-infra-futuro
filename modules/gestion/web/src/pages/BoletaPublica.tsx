import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { clp, fechaHora } from '../lib/format'
import { ENCABEZADO_DE_MONTOS, cantidadDelRenglon, siLaConsultaFalla } from '../lib/boleta-publica'
import { formatearRut } from '../lib/rut'

/**
 * LA CONSULTA PÚBLICA DE LA BOLETA: lo que ve el comprador con su enlace.
 *
 * Es la única pantalla del sistema pensada para alguien que NO es usuario de
 * ningún negocio: llega con un enlace, mira su documento y se va. Por eso no
 * hay login, no hay menú, no hay color del tenant (no hay tenant: la consulta
 * es por documento) y no se le pide nada.
 *
 * Muestra EL DOCUMENTO tal como viajó al SII, nunca la venta del negocio: si la
 * pantalla armara el detalle por su cuenta, cualquier diferencia haría que el
 * papel y la pantalla dijeran cosas distintas.
 */

interface BoletaPublica {
  tipoDocumento: string
  folio: number
  fechaEmision: string
  estado: 'informada' | 'en_proceso' | 'rechazada'
  emisor: { razonSocial: string; rut: string }
  detalles: { nombre: string; cantidad: number; monto: number }[]
  totales: { neto: number; exento: number; iva: number; total: number }
}

const BASE = import.meta.env.VITE_API_URL ?? '/api'

const ESTADOS: Record<BoletaPublica['estado'], { texto: string; clase: string }> = {
  informada: { texto: 'Informado al SII', clase: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  en_proceso: { texto: 'En proceso de envío al SII', clase: 'bg-amber-50 text-amber-700 border-amber-200' },
  rechazada: { texto: 'Con observaciones ante el SII', clase: 'bg-red-50 text-red-700 border-red-200' },
}

export function BoletaPublica() {
  const { id } = useParams<{ id: string }>()
  const [boleta, setBoleta] = useState<BoletaPublica | null>(null)
  const [estado, setEstado] = useState<'cargando' | 'lista' | 'no_encontrada' | 'espera'>('cargando')
  const [espera, setEspera] = useState('')

  useEffect(() => {
    if (!id) {
      setEstado('no_encontrada')
      return
    }
    fetch(`${BASE}/publico/boletas/${id}`)
      .then(async (res) => {
        if (!res.ok) {
          const fallo = siLaConsultaFalla(res.status, await res.json().catch(() => null))
          if (fallo.tipo === 'espera') {
            setEspera(fallo.mensaje)
            setEstado('espera')
            return
          }
          throw new Error('no encontrada')
        }
        setBoleta((await res.json()) as BoletaPublica)
        setEstado('lista')
      })
      .catch(() => setEstado('no_encontrada'))
  }, [id])

  return (
    <div className="min-h-screen bg-neutral-100 px-4 py-10">
      <div className="mx-auto w-full max-w-lg">
        {estado === 'cargando' && (
          <p className="text-center text-sm text-neutral-500">Buscando el documento…</p>
        )}

        {estado === 'no_encontrada' && (
          <div className="rounded-xl border border-neutral-200 bg-white p-8 text-center">
            <h1 className="text-lg font-semibold text-neutral-900">No encontramos este documento</h1>
            <p className="mt-2 text-sm text-neutral-600">
              Revisa que el enlace esté completo, tal como te llegó. Si el problema sigue,
              consulta directamente en el comercio donde compraste.
            </p>
          </div>
        )}

        {estado === 'espera' && (
          <div className="rounded-xl border border-neutral-200 bg-white p-8 text-center">
            <h1 className="text-lg font-semibold text-neutral-900">Espera un momento</h1>
            <p className="mt-2 text-sm text-neutral-600">{espera}</p>
          </div>
        )}

        {estado === 'lista' && boleta && (
          <div className="overflow-hidden rounded-xl border border-neutral-200 bg-white">
            <div className="border-b border-neutral-200 p-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h1 className="text-lg font-semibold text-neutral-900">{boleta.tipoDocumento}</h1>
                  <p className="mt-1 text-sm text-neutral-600">
                    Folio N° {boleta.folio}
                    {boleta.fechaEmision ? ` · ${fechaHora(boleta.fechaEmision)}` : ''}
                  </p>
                </div>
                <span
                  className={`whitespace-nowrap rounded-full border px-3 py-1 text-xs font-medium ${ESTADOS[boleta.estado].clase}`}
                >
                  {ESTADOS[boleta.estado].texto}
                </span>
              </div>
              <p className="mt-4 text-sm text-neutral-700">
                {boleta.emisor.razonSocial}
                <span className="text-neutral-600"> · RUT {formatearRut(boleta.emisor.rut)}</span>
              </p>
            </div>

            <div className="p-6">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-neutral-200 text-xs text-neutral-600">
                    <th className="pb-2 text-left font-medium">Detalle</th>
                    <th className="pb-2 text-right font-medium">{ENCABEZADO_DE_MONTOS}</th>
                  </tr>
                </thead>
                <tbody>
                  {boleta.detalles.map((d, i) => (
                    <tr key={i} className="border-b border-neutral-100 last:border-0">
                      <td className="py-2 pr-2 text-neutral-800">
                        {d.nombre}
                        {cantidadDelRenglon(d.cantidad) !== null && (
                          <span className="text-neutral-600"> {cantidadDelRenglon(d.cantidad)}</span>
                        )}
                      </td>
                      <td className="py-2 text-right tabular-nums text-neutral-800">{clp(d.monto)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="mt-4 space-y-1 border-t border-neutral-200 pt-4 text-sm">
                {boleta.totales.neto > 0 && (
                  <div className="flex justify-between text-neutral-600">
                    <span>Neto</span>
                    <span className="tabular-nums">{clp(boleta.totales.neto)}</span>
                  </div>
                )}
                {boleta.totales.exento > 0 && (
                  <div className="flex justify-between text-neutral-600">
                    <span>Exento</span>
                    <span className="tabular-nums">{clp(boleta.totales.exento)}</span>
                  </div>
                )}
                {boleta.totales.iva > 0 && (
                  <div className="flex justify-between text-neutral-600">
                    <span>IVA</span>
                    <span className="tabular-nums">{clp(boleta.totales.iva)}</span>
                  </div>
                )}
                <div className="flex justify-between pt-1 text-base font-semibold text-neutral-900">
                  <span>Total</span>
                  <span className="tabular-nums">{clp(boleta.totales.total)}</span>
                </div>
              </div>
            </div>

            <div className="border-t border-neutral-200 bg-neutral-50 px-6 py-4 text-xs text-neutral-500">
              Documento tributario electrónico emitido según la normativa del SII. Puedes
              verificarlo también en www.sii.cl.
            </div>
          </div>
        )}

        <p className="mt-6 text-center text-xs text-neutral-400">Consulta provista por HiGestio</p>
      </div>
    </div>
  )
}
