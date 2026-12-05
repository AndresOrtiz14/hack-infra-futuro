import { useEffect, useState } from 'react'
import { configApi, type Configuracion } from '../api/config'
import { useAuth } from '../lib/auth'
import { useFetch } from '../lib/useFetch'
import { toast } from '../lib/toast'
import { AVISO_DEL_CIRCUITO_CON_GUIA, circuitosQueSeOfrecen, type Circuito } from '../lib/circuito-de-despacho'
import { Card, ErrorBox, Loading } from './ui'

/**
 * CUÁNDO SALE LA MERCADERÍA DEL DEPÓSITO Y CUÁNDO SE EMITE EL DOCUMENTO.
 *
 * Son dos formas reales de trabajar y ninguna es "la correcta": la
 * distribuidora chica entrega y factura en el mismo acto, y la grande carga el
 * camión con guías y factura después en la oficina. Forzar una sola dejaba a la
 * mitad del rubro ajustando el stock a mano todos los días.
 *
 * Solo aparece si el negocio usa guías de despacho. Y desde el 29-11-2026,
 * solo si el negocio ya trabaja "con guía": esa forma está escondida hasta
 * arreglarla (ver `lib/circuito-de-despacho`), y con una sola forma no hay
 * nada que elegir.
 */
export function CircuitoDespachoCard() {
  const { config } = useAuth()
  const encendido = (config?.modulosActivos ?? []).includes('remitos')
  const { data, loading, error, reload } = useFetch<Configuracion>(() => configApi.get())
  const [circuito, setCircuito] = useState<Circuito>('al_entregar')
  const [guardando, setGuardando] = useState(false)

  useEffect(() => {
    if (data?.circuitoDespacho !== undefined && data.circuitoDespacho !== null) {
      setCircuito(data.circuitoDespacho)
    }
  }, [data])

  if (!encendido) return null
  if (loading) return <Loading />
  if (error !== null) return <ErrorBox message={error} />
  const ofrecidos = circuitosQueSeOfrecen(data?.circuitoDespacho)
  if (ofrecidos.length < 2) return null

  async function guardar(elegido: Circuito) {
    setCircuito(elegido)
    setGuardando(true)
    try {
      await configApi.circuitoDespacho(elegido)
      toast('Listo, así va a trabajar el reparto')
      reload()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo guardar', 'error')
    } finally {
      setGuardando(false)
    }
  }

  const opciones: Array<{ valor: Circuito; titulo: string; detalle: string }> = [
    {
      valor: 'al_entregar',
      titulo: 'Se factura al entregar',
      detalle:
        'El repartidor marca la entrega y ahí sale la boleta y baja el stock. Lo que vuelve rechazado nunca salió del depósito. Es lo más simple.',
    },
    {
      valor: 'con_guia',
      titulo: 'Sale con guía y se factura después',
      detalle:
        'Al cargar el camión sale una guía por pedido y ahí baja el stock. La factura se emite después en la oficina, y lo rechazado vuelve al depósito al cerrar la ruta.',
    },
  ]

  return (
    <Card className="p-5">
      <h2 className="font-semibold">Cómo sale la mercadería</h2>
      <p className="mt-1 mb-3 text-sm text-gris">
        Cuándo deja el depósito y cuándo se emite el documento. Cambia lo que hace el botón de la
        ruta, no lo que se cobra.
      </p>
      {circuito === 'con_guia' && <p className="mb-3 text-sm text-alerta">{AVISO_DEL_CIRCUITO_CON_GUIA}</p>}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {opciones
          .filter((o) => ofrecidos.includes(o.valor))
          .map((o) => (
          <button
            key={o.valor}
            type="button"
            disabled={guardando}
            onClick={() => void guardar(o.valor)}
            className={`rounded-lg border p-3 text-left transition disabled:opacity-50 ${
              circuito === o.valor
                ? 'border-acento bg-acento/5'
                : 'border-linea hover:border-acento'
            }`}
          >
            <div className="text-sm font-medium">{o.titulo}</div>
            <div className="mt-1 text-xs text-gris">{o.detalle}</div>
          </button>
        ))}
      </div>
    </Card>
  )
}
