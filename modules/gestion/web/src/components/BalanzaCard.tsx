import { useEffect, useState } from 'react'
import { configApi, type Configuracion } from '../api/config'
import { useAuth } from '../lib/auth'
import { leerEtiquetaDeBalanza, type PrefijoBalanza } from '../lib/balanza'
import { clp } from '../lib/format'
import { useFetch } from '../lib/useFetch'
import { toast } from '../lib/toast'
import { Card, ErrorBox, Loading } from './ui'

type Formato = 'peso' | 'precio' | null

/**
 * QUÉ TRAE ADENTRO LA ETIQUETA QUE IMPRIME LA BALANZA, Y CÓMO EMPIEZA.
 *
 * Evita el error más caro del mostrador que pesa: el cajero mirando la pantalla
 * de la balanza y tipeando la coma en el lugar equivocado, con lo que cobra
 * diez veces de más o diez veces de menos sin que nada avise.
 *
 * No se puede adivinar ninguna de las dos cosas: `01234` puede ser 1,234 kg o
 * $1.234, y la etiqueta puede empezar con uno o dos dígitos fijos. Por eso la
 * forma se elige pasando una etiqueta de verdad: la tarjeta muestra cómo se lee
 * de cada manera, y el dueño elige la que dice lo mismo que el papel.
 *
 * Solo aparece si el negocio lleva stock.
 */
export function BalanzaCard() {
  const { config } = useAuth()
  const encendido = (config?.modulosActivos ?? []).includes('inventario')
  const { data, loading, error, reload } = useFetch<Configuracion>(() => configApi.get())
  const [formato, setFormato] = useState<Formato>(null)
  const [prefijo, setPrefijo] = useState<PrefijoBalanza>(2)
  const [prueba, setPrueba] = useState('')

  useEffect(() => {
    setFormato(data?.formatoBalanza ?? null)
    setPrefijo(data?.prefijoBalanza === 1 ? 1 : 2)
  }, [data])

  if (!encendido) return null
  if (loading) return <Loading />
  if (error !== null) return <ErrorBox message={error} />

  async function guardar(elegido: Formato, elegidoPrefijo: PrefijoBalanza) {
    setFormato(elegido)
    setPrefijo(elegidoPrefijo)
    try {
      await configApi.formatoBalanza(elegido, elegidoPrefijo)
      toast(elegido === null ? 'Listo, las etiquetas se leen como códigos comunes' : 'Listo')
      reload()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo guardar', 'error')
    }
  }

  const opciones: Array<{ valor: Formato; titulo: string; detalle: string }> = [
    {
      valor: null,
      titulo: 'No peso nada',
      detalle: 'Las etiquetas que empiezan con 2 se leen como cualquier otro código de barras.',
    },
    {
      valor: 'peso',
      titulo: 'Trae el peso',
      detalle: 'La etiqueta dice cuántos gramos. El mostrador arma la línea con ese peso y el precio por kilo.',
    },
    {
      valor: 'precio',
      titulo: 'Trae el precio',
      detalle: 'La balanza ya hizo la cuenta y la etiqueta dice cuánto cobrar. El mostrador cobra ese total y descuenta los kilos.',
    },
  ]

  const formas: Array<{ valor: PrefijoBalanza; titulo: string; ejemplo: string }> = [
    { valor: 2, titulo: 'Empieza con dos dígitos fijos', ejemplo: '20 00012 00640 1, como sale de fábrica la mayoría' },
    { valor: 1, titulo: 'Empieza con un dígito fijo', ejemplo: '2 00012 00640 0 3' },
  ]

  const codigoDePrueba = prueba.trim()
  const pasoUnaEtiqueta = /^2\d{12}$/.test(codigoDePrueba)

  function comoSeLee(valor: PrefijoBalanza): string {
    const etiqueta = leerEtiquetaDeBalanza(codigoDePrueba, formato, valor)
    if (etiqueta === null) return 'No se lee'
    const cuanto =
      etiqueta.peso !== null
        ? `${etiqueta.peso.toLocaleString('es-CL', { minimumFractionDigits: 3 })} kg`
        : clp(etiqueta.precio)
    return `Producto ${etiqueta.codigoProducto}, ${cuanto}`
  }

  return (
    <Card className="p-5">
      <h2 className="font-semibold">Etiquetas de la balanza</h2>
      <p className="mt-1 mb-3 text-sm text-gris">
        Si pesas el producto, la etiqueta que imprime tu balanza puede entrar sola al escanearla.
        Elige qué trae adentro: lo dice el manual de tu balanza, o se ve pesando algo conocido.
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {opciones.map((o) => (
          <button
            key={String(o.valor)}
            type="button"
            onClick={() => void guardar(o.valor, prefijo)}
            className={`rounded-lg border p-3 text-left transition ${
              formato === o.valor ? 'border-acento bg-acento/5' : 'border-linea hover:border-acento'
            }`}
          >
            <div className="text-sm font-medium">{o.titulo}</div>
            <div className="mt-1 text-xs text-gris">{o.detalle}</div>
          </button>
        ))}
      </div>

      {formato !== null && (
        <div className="mt-5 border-t border-linea pt-4">
          <h3 className="text-sm font-semibold">Cómo empieza la etiqueta</h3>
          <p className="mt-1 mb-3 text-sm text-gris">
            Pasa por la pistola una etiqueta de tu balanza y elige la forma que dice el mismo{' '}
            {formato === 'peso' ? 'peso' : 'precio'} que el papel.
          </p>
          <label htmlFor="etiqueta-de-prueba" className="sr-only">
            Etiqueta de prueba
          </label>
          <input
            id="etiqueta-de-prueba"
            value={prueba}
            onChange={(e) => setPrueba(e.target.value)}
            inputMode="numeric"
            autoComplete="off"
            placeholder="Pasa una etiqueta por la pistola"
            className="mb-3 w-full rounded-lg border border-linea px-3 py-2.5 text-sm sm:max-w-sm"
          />
          {codigoDePrueba !== '' && !pasoUnaEtiqueta && (
            <p className="mb-3 text-sm text-gris">
              Eso no es una etiqueta de balanza: tiene que tener 13 números y empezar con 2.
            </p>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {formas.map((f) => (
              <button
                key={f.valor}
                type="button"
                onClick={() => void guardar(formato, f.valor)}
                className={`rounded-lg border p-3 text-left transition ${
                  prefijo === f.valor ? 'border-acento bg-acento/5' : 'border-linea hover:border-acento'
                }`}
              >
                <div className="text-sm font-medium">{f.titulo}</div>
                <div className="mt-1 text-xs text-gris">Como {f.ejemplo}.</div>
                {pasoUnaEtiqueta && (
                  <div className="mt-2 text-sm font-medium tabular-nums">Tu etiqueta: {comoSeLee(f.valor)}</div>
                )}
              </button>
            ))}
          </div>
        </div>
      )}
    </Card>
  )
}
