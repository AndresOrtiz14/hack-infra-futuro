import { useEffect, useState } from 'react'
import { configApi, type Configuracion } from '../api/config'
import { useAuth } from '../lib/auth'
import { useFetch } from '../lib/useFetch'
import { toast } from '../lib/toast'
import { Card, ErrorBox, Loading } from './ui'

/**
 * SI CADA COMPRA RECALCULA SOLA EL COSTO DEL PRODUCTO.
 *
 * Encendido, la factura del proveedor recalcula el costo por promedio
 * ponderado: compraste 10 kg a $800 y te quedaban 5 kg que te habían costado
 * $600, el kilo te cuesta $733. Es lo que hace que el margen de los reportes
 * signifique algo, porque hasta ahora el costo se escribía una vez a mano y
 * nadie lo volvía a mirar.
 *
 * Se puede apagar porque hay negocios que lo administran a mano —le suman el
 * flete, o lo dejan fijo por temporada— y para esos una compra que les pisa el
 * número es un estorbo, no una ayuda.
 *
 * Solo aparece si el negocio carga compras: al que no las registra, esta
 * pregunta no le significa nada.
 */
export function CostoAutomaticoCard() {
  const { config } = useAuth()
  // La clave del módulo de compras es 'gastos', no 'compras': el módulo se
  // llama "Gastos y compras" y la ruta /compras ya resuelve contra esa clave
  // (lib/permisos.ts). Con 'compras' esta tarjeta no se le mostraba a nadie.
  const encendido = (config?.modulosActivos ?? []).includes('gastos')
  const { data, loading, error, reload } = useFetch<Configuracion>(() => configApi.get())
  const [activo, setActivo] = useState(true)
  const [guardando, setGuardando] = useState(false)

  useEffect(() => {
    if (data?.elCostoLoActualizaLaCompra !== undefined) {
      setActivo(data.elCostoLoActualizaLaCompra)
    }
  }, [data])

  if (!encendido) return null
  if (loading) return <Loading />
  if (error !== null) return <ErrorBox message={error} />

  async function guardar(elegido: boolean) {
    setActivo(elegido)
    setGuardando(true)
    try {
      await configApi.costoAutomatico(elegido)
      toast(
        elegido
          ? 'Listo, cada compra va a actualizar el costo'
          : 'Listo, el costo lo manejas tú',
      )
      reload()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo guardar', 'error')
    } finally {
      setGuardando(false)
    }
  }

  const opciones: Array<{ valor: boolean; titulo: string; detalle: string }> = [
    {
      valor: true,
      titulo: 'Cada compra lo actualiza',
      detalle:
        'Al cargar la factura, el costo se recalcula con lo que acabas de pagar y lo que te quedaba. Es lo que hace que el margen de tus reportes sea real.',
    },
    {
      valor: false,
      titulo: 'Lo manejo yo',
      detalle:
        'El costo queda como lo dejaste y ninguna compra lo cambia. Sirve si le sumas el flete o lo dejas fijo por temporada.',
    },
  ]

  return (
    <Card className="p-5">
      <h2 className="font-semibold">De dónde sale el costo de tus productos</h2>
      <p className="mt-1 mb-3 text-sm text-gris">
        El costo es con lo que se mide cuánto te deja cada venta. Cambiar esto no toca los costos
        que ya tienes cargados: rige de la próxima compra en adelante.
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {opciones.map((o) => (
          <button
            key={String(o.valor)}
            type="button"
            disabled={guardando}
            onClick={() => void guardar(o.valor)}
            className={`rounded-lg border p-3 text-left transition disabled:opacity-50 ${
              activo === o.valor ? 'border-acento bg-acento/5' : 'border-linea hover:border-acento'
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
