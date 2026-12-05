import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { informesApi, type LoQueQuedo as Resultado } from '../api/informes'
import { useFetch } from '../lib/useFetch'
import { clp } from '../lib/format'
import { loQueQuedoEnPalabras } from '../lib/lo-que-quedo'
import { useSucursal } from '../lib/sucursal'
import { Card } from './ui'

/**
 * LO QUE QUEDÓ (19-10-2026): ventas sin IVA menos lo que costó la mercadería
 * menos los gastos. El Resumen decía "ventas menos gastos" y aclaraba que no
 * restaba la mercadería, que en un almacén es casi todo lo vendido: la cifra
 * salía siempre muy por encima de la verdad.
 *
 * `siFalla` es lo que se muestra si el servidor no lo sabe calcular (uno de
 * antes): el Resumen vuelve a su "ventas menos gastos" de siempre.
 */
export function LoQueQuedo({
  desde,
  hasta,
  compacto = false,
  siFalla = null,
  nota = null,
}: {
  desde: string
  hasta: string
  /** En la tarjeta del Resumen: solo el monto, sin la cuenta (ver `VistaDeLoQueQuedo`). */
  compacto?: boolean
  siFalla?: ReactNode
  /** Lo que se dice debajo, solo si el número llegó (sin número no hay de qué hablar). */
  nota?: ReactNode
}) {
  const { local } = useSucursal()
  const { data, error } = useFetch<Resultado>(
    () => informesApi.loQueQuedo(desde, hasta),
    [desde, hasta, local?.sucursalId],
  )
  if (error !== null) return <>{siFalla}</>
  if (data === null) return null
  return (
    <>
      <VistaDeLoQueQuedo data={data} compacto={compacto} />
      {nota}
    </>
  )
}

/**
 * Lo que se dibuja, ya con los datos. En la tarjeta del Resumen va SOLO EL
 * MONTO (04-11-2026): la cuenta (ventas, menos mercadería, menos gastos) no
 * cabía en un cuarto de pantalla y se cortaba palabra por palabra. La cuenta
 * entera sigue en Reportes, donde hay espacio.
 */
export function VistaDeLoQueQuedo({ data, compacto = false }: { data: Resultado; compacto?: boolean }) {
  const p = loQueQuedoEnPalabras(data)

  const cuenta = (
    <div className="mt-3 space-y-1.5 text-sm">
      {p.cuenta.map((c) => (
        <div key={c.texto} className="flex items-center justify-between gap-3">
          <span>{c.texto}</span>
          <span className="font-mono tabular-nums">{clp(c.monto)}</span>
        </div>
      ))}
    </div>
  )
  const aviso = p.avisoSinCosto && (
    <p className={compacto ? 'mt-1 text-xs text-gris' : 'mt-3 text-sm text-gris'}>
      {p.avisoSinCosto}{' '}
      {/* Por encima del enlace que cubre la ficha del Resumen (ver `FichaDelResumen`). */}
      <Link to="/productos" className="relative z-[2] text-acento underline">
        Ir a Productos
      </Link>
    </p>
  )
  // La mercadería anotada en Gastos no se resta (ya está en el costo de lo
  // vendido): se dice, para que la diferencia con "Gastos del mes" se entienda.
  const mercaderia = p.avisoMercaderia && (
    <p className={compacto ? 'mt-1 text-xs text-gris' : 'mt-3 text-sm text-gris'}>{p.avisoMercaderia}</p>
  )
  const generales = data.gastosGenerales > 0 && (
    <p className="mt-1 text-xs text-gris">
      Gastos generales del negocio: <span className="font-mono tabular-nums">{clp(data.gastosGenerales)}</span>, aparte
    </p>
  )

  if (compacto) {
    return (
      <div className="mt-2">
        <div className={`text-sm font-medium ${p.gano ? 'text-ok' : 'text-error'}`}>
          {p.titulo}: <span className="font-mono tabular-nums">{clp(p.monto)}</span>
        </div>
        {aviso}
        {mercaderia}
        {generales}
      </div>
    )
  }
  return (
    <Card className="mb-4 p-5">
      <h2 className="font-semibold">Lo que quedó</h2>
      <div className={`mt-1 font-mono tabular-nums text-3xl font-medium ${p.gano ? 'text-ok' : 'text-error'}`}>
        {p.gano ? '' : '-'}
        {clp(p.monto)}
      </div>
      <div className="text-sm text-gris">{p.gano ? 'Te quedaron en el período' : 'Perdiste en el período'}</div>
      {cuenta}
      {aviso}
      {mercaderia}
      {generales}
    </Card>
  )
}
