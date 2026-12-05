import { useEffect, useState } from 'react'
import { cobroIntegradoApi, type CobroSinVenta } from '../api/cobro-integrado'
import { QUE_HACER_CON_LA_BANDEJA, detalleDelCobroSinVenta, resumenDeLaBandeja } from '../lib/cobros-sin-venta'
import { Card } from './ui'

/**
 * LOS COBROS SIN VENTA, EN LA CAJA: la máquina de tarjetas cobró y la venta no
 * quedó hecha (ver `lib/cobros-sin-venta`). El aviso al dueño trae a esta
 * pantalla, y esto es lo que tiene que encontrar.
 *
 * Sin permiso, sin conexión o con un servidor que todavía no tiene la bandeja,
 * no se muestra nada: la caja sigue como siempre.
 */
export function CobrosSinVenta() {
  const [cobros, setCobros] = useState<CobroSinVenta[]>([])

  useEffect(() => {
    let vigente = true
    cobroIntegradoApi
      .sinVenta()
      .then((lista) => vigente && setCobros(lista))
      .catch(() => vigente && setCobros([]))
    return () => {
      vigente = false
    }
  }, [])

  const resumen = resumenDeLaBandeja(cobros)
  if (resumen === null) return null

  return (
    <Card className="mb-4 border-alertalinea bg-alertabg p-4">
      <div className="text-sm font-medium text-alerta">{resumen.titulo}</div>
      <p className="mt-1 text-sm text-alerta">{QUE_HACER_CON_LA_BANDEJA}</p>
      <div className="mt-3 divide-y divide-alertalinea border-t border-alertalinea">
        {cobros.map((cobro) => {
          const detalle = detalleDelCobroSinVenta(cobro)
          return (
            <div key={cobro.id} className="py-2">
              <div className="text-sm font-medium">{detalle.linea}</div>
              <div className="text-sm">{detalle.motivo}</div>
              <div className="text-xs text-gris">{[detalle.venta, detalle.desde].filter(Boolean).join(' · ')}</div>
            </div>
          )
        })}
      </div>
    </Card>
  )
}
