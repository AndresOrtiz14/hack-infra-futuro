import { useState } from 'react'
import { cajasInstaladasApi, type CajaInstalada } from '../api/cajas-instaladas'
import { useAuth } from '../lib/auth'
import { botonDeAnular, filaDeLaCaja, loQuePasaAlAnular, textoDelResultado } from '../lib/cajas-instaladas'
import { toast } from '../lib/toast'
import { useFetch } from '../lib/useFetch'
import { PedirClaveDeAdmin } from './PedirClaveDeAdmin'
import { Button, ErrorBox } from './ui'

/**
 * LAS CAJAS INSTALADAS, junto a los folios (30-10-2026).
 *
 * Cada computador con la caja instalada se aparta folios de boleta para
 * vender sin internet, y lo apartado no vuelve al lote. Si el computador se
 * perdió o se reinstaló, sus folios sin usar quedan colgando: acá se ven, caja
 * por caja, y se anulan con la clave de un administrador.
 *
 * Si el servidor todavía no tiene la ruta, o el negocio nunca instaló una caja,
 * la sección no aparece.
 */
export function CajasInstaladas() {
  const { user } = useAuth()
  const { data, loading, error, reload } = useFetch<CajaInstalada[] | null>(() => cajasInstaladasApi.listar())
  const [anulando, setAnulando] = useState<CajaInstalada | null>(null)
  const [resultado, setResultado] = useState<string | null>(null)

  if (loading) return null
  // Al que no administra no se le muestra un error de algo que no puede tocar.
  if (error !== null && user?.esAdmin !== true) return null
  const cajas = data ?? []
  // Sin la ruta en el servidor, o sin ninguna caja instalada: nada que mostrar.
  if (error === null && cajas.length === 0 && resultado === null) return null

  async function anular(caja: CajaInstalada, clave: string) {
    const r = await cajasInstaladasApi.anular({ dispositivoId: caja.dispositivoId, clave })
    const texto = textoDelResultado(r)
    setAnulando(null)
    setResultado(texto)
    toast(r.anulados > 0 ? 'Folios anulados' : 'No había folios sin usar')
    reload()
  }

  return (
    <section aria-label="Cajas instaladas" className="mt-4 space-y-3 border-t border-linea pt-4">
      <div className="text-sm font-medium">Cajas instaladas</div>
      <p className="text-xs leading-relaxed text-gris">
        Cada computador con la caja instalada aparta folios de boleta para vender sin internet. Si uno se perdió o se
        reinstaló, anula los que no usó: así ningún papel puede salir con ellos.
      </p>
      {error !== null && <ErrorBox message={error} />}
      {resultado !== null && (
        <p role="status" className="rounded-lg border border-linea bg-bgsoft px-3 py-2 text-xs leading-relaxed">
          {resultado}
        </p>
      )}

      {cajas.length > 0 && (
      <ul className="divide-y divide-linea rounded-xl border border-linea">
        {cajas.map((caja) => {
          const fila = filaDeLaCaja(caja)
          const boton = botonDeAnular(caja)
          return (
            <li key={caja.dispositivoId} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 space-y-0.5">
                <div className="text-sm font-medium">
                  {fila.titulo} <span className="font-normal text-gris">· {fila.local}</span>
                </div>
                <div className="text-xs tabular-nums">{fila.sinUsar}</div>
                <div className="text-xs text-gris">
                  {fila.usados}
                  {fila.anulados !== null && ` · ${fila.anulados}`}
                </div>
                <div className="text-xs text-gris">{fila.ultimoUso}</div>
              </div>
              {boton !== null && (
                <Button variant="danger" className="shrink-0" onClick={() => setAnulando(caja)}>
                  {boton}
                </Button>
              )}
            </li>
          )
        })}
      </ul>
      )}

      {anulando !== null && (
        <PedirClaveDeAdmin
          titulo={botonDeAnular(anulando) ?? 'Anular los folios sin usar'}
          verbo="Sí, anularlos"
          onClose={() => setAnulando(null)}
          onConfirmar={(clave) => anular(anulando, clave)}
        >
          <div className="space-y-2">
            {loQuePasaAlAnular(anulando).map((linea) => (
              <p key={linea}>{linea}</p>
            ))}
          </div>
        </PedirClaveDeAdmin>
      )}
    </section>
  )
}
