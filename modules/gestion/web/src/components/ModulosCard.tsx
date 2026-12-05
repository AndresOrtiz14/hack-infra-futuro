import { useEffect, useState } from 'react'
import { dondeSeVe } from '../lib/donde-se-ve'
import { nombreDelModulo } from '../lib/nombre-del-modulo'
import { modulosApi, type CategoriaConModulos, type ModuloDelNegocio } from '../api/modulos'
import { preparacionFiscalApi } from '../api/preparacion-fiscal'
import { useFetch } from '../lib/useFetch'
import { useAuth } from '../lib/auth'
import { toast } from '../lib/toast'
import { hayCambiosEnModulos } from '../lib/modulos-con-cambios'
import { apagaLaEmision, PREGUNTA_PARA_APAGAR_LA_EMISION } from '../lib/apagar-la-emision'
import { mensajeDeTraspasosEnCamino } from '../lib/traspasos-en-camino-al-apagar'
import { loQueFaltaParaEmitir, type LoQueFalta } from '../lib/preparacion-fiscal'
import { QueFaltaParaEmitir } from './PuestaEnMarchaFiscal'
import { useConfirmar } from './Confirmar'
import { Button, Card, ErrorBox, Loading } from './ui'

/**
 * Qué módulos usa el negocio.
 *
 * El preset del rubro deja de ser "el pack" y pasa a ser lo que siempre debió
 * ser: qué viene marcado por defecto. Acá se prende y apaga lo que se quiera,
 * con dos límites: lo que el plan no incluye no se puede encender, y lo que
 * otro módulo necesita se enciende o se apaga en cascada.
 */
/**
 * CADA MÓDULO, UNA SOLA VEZ.
 *
 * Desde el 24-10-2026 el servidor manda los siete grupos del día (Vender,
 * Cobrar y clientes, SII y papeles...), con cada módulo en uno solo. Antes
 * los agrupaba por el rubro que los usaba y el mismo módulo salía dos o tres
 * veces; esto queda por si responde un servidor de antes: se deja en el primer
 * grupo donde aparece, y un grupo que se queda sin módulos no se dibuja.
 */
function sinRepetir(categorias: CategoriaConModulos[]): CategoriaConModulos[] {
  const vistos = new Set<string>()
  return categorias
    .map((categoria) => ({
      ...categoria,
      modulos: categoria.modulos.filter((m) => {
        if (vistos.has(m.clave)) return false
        vistos.add(m.clave)
        return true
      }),
    }))
    .filter((categoria) => categoria.modulos.length > 0)
}

export function ModulosCard() {
  const { refrescarConfig } = useAuth()
  const { data, loading, error, reload } = useFetch<CategoriaConModulos[]>(() => modulosApi.listar())
  const [activos, setActivos] = useState<Set<string>>(new Set())
  const [guardando, setGuardando] = useState(false)
  /** Lo que quedó guardado la última vez: contra esto se mide si hay cambios. */
  const [guardados, setGuardados] = useState<Set<string>>(new Set())
  /** Lo que faltaba la última vez que se intentó encender la emisión y el servidor dijo que no. */
  const [faltaParaEmitir, setFaltaParaEmitir] = useState<LoQueFalta[]>([])
  const { confirmar, dialogo } = useConfirmar()
  /** Por qué el servidor no dejó apagar Traspasos (hay mercadería en camino), o `null`. */
  const [traspasosEnCamino, setTraspasosEnCamino] = useState<string | null>(null)

  useEffect(() => {
    if (data === null) return
    const delServidor = new Set(data.flatMap((c) => c.modulos.filter((m) => m.activo).map((m) => m.clave)))
    setActivos(delServidor)
    setGuardados(delServidor)
    setFaltaParaEmitir([])
    setTraspasosEnCamino(null)
  }, [data])

  const todos: ModuloDelNegocio[] = (data ?? []).flatMap((c) => c.modulos)
  const sucio = hayCambiosEnModulos(guardados, activos)

  /**
   * Prende o apaga, arrastrando lo que corresponda.
   *
   * La cascada se calcula acá además de en el backend para que el usuario VEA
   * lo que va a pasar antes de guardar: apagar Ventas tiene que apagar Notas de
   * crédito delante de sus ojos, no sorprenderlo después de guardar.
   */
  function alternar(modulo: ModuloDelNegocio) {
    setActivos((previos) => {
      const nuevos = new Set(previos)
      if (nuevos.has(modulo.clave)) {
        nuevos.delete(modulo.clave)
        let cambio = true
        while (cambio) {
          cambio = false
          for (const m of todos) {
            if (nuevos.has(m.clave) && m.requiere.some((r) => !nuevos.has(r))) {
              nuevos.delete(m.clave)
              cambio = true
            }
          }
        }
      } else {
        nuevos.add(modulo.clave)
        const agregar = (clave: string) => {
          const m = todos.find((x) => x.clave === clave)
          if (m === undefined || nuevos.has(clave)) return
          nuevos.add(clave)
          m.requiere.forEach(agregar)
        }
        modulo.requiere.forEach(agregar)
      }
      return nuevos
    })
  }

  async function guardar() {
    // APAGAR LA EMISIÓN SE ESCRIBE (ver `lib/apagar-la-emision`): con un clic
    // de más todas las ventas quedaban sin boleta.
    if (apagaLaEmision(guardados, activos) && !(await confirmar(PREGUNTA_PARA_APAGAR_LA_EMISION))) return
    setGuardando(true)
    setFaltaParaEmitir([])
    setTraspasosEnCamino(null)
    try {
      await modulosApi.definir([...activos])
      toast('Módulos actualizados')
      // Lo guardado pasa a ser lo marcado, y se relee por si el servidor
      // encendió algo más en cascada.
      setGuardados(new Set(activos))
      reload()
      // El menú lateral se arma con los módulos: se refresca la configuración
      // de la sesión en vez de recargar la página entera (que dejaba la pantalla
      // en blanco un segundo y volvía arriba de todo).
      await refrescarConfig()
      setGuardando(false)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo guardar', 'error')
      // APAGAR TRASPASOS CON MERCADERÍA EN CAMINO. El aviso de arriba se va
      // solo: el mensaje queda junto a la casilla, que es donde se apagó.
      setTraspasosEnCamino(mensajeDeTraspasosEnCamino(e))
      // ENCENDER LA EMISIÓN SIN ESTAR LISTO. El servidor la rechaza, y el
      // mensaje solo no dice dónde se arregla cada cosa: se pregunta qué falta
      // y se muestra al lado de la casilla, con un enlace a cada paso.
      const yaEstaba = todos.some((m) => m.clave === 'fiscal' && m.activo)
      if (activos.has('fiscal') && !yaEstaba) {
        try {
          setFaltaParaEmitir(loQueFaltaParaEmitir(await preparacionFiscalApi.consultar()))
        } catch {
          // Sin respuesta queda el aviso de arriba, que es lo que había.
        }
      }
      setGuardando(false)
    }
  }

  return (
    <Card className="p-5">
      <div className="mb-1 flex items-center justify-between">
        <h2 className="font-semibold">Módulos</h2>
        <Button onClick={() => void guardar()} disabled={!sucio || guardando}>
          {guardando ? 'Guardando' : 'Guardar módulos'}
        </Button>
      </div>
      {/* Antes decía "lo que apagues desaparece del menú", y no es cierto para
          la mitad: hay módulos que no son una pantalla del menú sino algo que
          aparece adentro de otra. Por eso cada uno dice dónde se ve. */}
      <p className="mb-4 text-xs text-gris">
        Enciende lo que usas y apaga lo que no. Varios no son una pantalla del menú: aparecen
        dentro de otra, y cada uno te dice dónde.
      </p>

      {loading && <Loading />}
      {error !== null && <ErrorBox message={error} />}

      {sinRepetir(data ?? []).map((categoria) => (
        <div key={categoria.categoria} className="mb-4 last:mb-0">
          <div className="mb-2 text-xs font-medium text-grisclaro">{categoria.nombre}</div>
          <div className="divide-y divide-linea">
            {categoria.modulos.map((m) => {
              const encendido = activos.has(m.clave)
              const bloqueado = !m.disponible || !m.apagable
              return (
                <div key={m.clave}>
                  <label
                    className={`flex items-start gap-3 py-3 ${bloqueado ? '' : 'cursor-pointer'}`}
                  >
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={encendido}
                      disabled={bloqueado}
                      onChange={() => alternar(m)}
                    />
                    <span className="flex-1">
                      <span className="block text-sm font-medium">{nombreDelModulo(m.clave, m.nombre)}</span>
                      <span className="block text-xs text-gris">{m.descripcion}</span>
                      {/* DÓNDE SE VE, que es otra cosa que la descripción: esa
                          dice QUÉ es el módulo, esta dice en qué pantalla
                          aparece cuando lo enciendes. Va con fondo propio y
                          tinta plena para que no se lea como la segunda línea de
                          la descripción, que es gris y corrida. */}
                      {dondeSeVe(m.dondeSeVe) !== null && (
                        <span className="mt-1.5 inline-block rounded-md bg-bgsoft px-2 py-1 text-xs text-tinta">
                          {dondeSeVe(m.dondeSeVe)}
                        </span>
                      )}
                      {!m.disponible && (
                        <span className="block text-xs text-gris">
                          Viene con el plan {m.planQueLoTrae}.
                        </span>
                      )}
                      {m.disponible && !m.apagable && (
                        <span className="block text-xs text-gris">Siempre encendido: no se apaga.</span>
                      )}
                    </span>
                  </label>
                  {/* Afuera de la casilla: un enlace dentro de un label la marcaría al tocarlo. */}
                  {m.clave === 'traspasos' && traspasosEnCamino !== null && (
                    <div className="pb-3 pl-7">
                      <ErrorBox message={traspasosEnCamino} />
                    </div>
                  )}
                  {m.clave === 'fiscal' && faltaParaEmitir.length > 0 && (
                    <div className="pb-3 pl-7">
                      <QueFaltaParaEmitir faltan={faltaParaEmitir} />
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      ))}

      {/* CON CAMBIOS, EL GUARDAR TAMBIÉN VA ABAJO Y PEGADO. La lista mide seis
          pantallas y el botón estaba solo arriba: el que prendía un módulo del
          final tenía que volver a subir para guardarlo. */}
      {sucio && (
        <div className="sticky -bottom-4 -mx-5 -mb-5 mt-4 flex flex-wrap items-center justify-between gap-2 rounded-b-xl border-t border-linea bg-white px-5 py-3 shadow-[0_-8px_16px_-12px_rgba(26,34,49,.25)] lg:-bottom-8">
          <span className="text-xs text-gris">
            Tienes cambios sin guardar.{' '}
            <button className="underline" onClick={() => reload()}>
              Descartar
            </button>
          </span>
          <Button onClick={() => void guardar()} disabled={guardando}>
            {guardando ? 'Guardando' : 'Guardar módulos'}
          </Button>
        </div>
      )}
      {dialogo}
    </Card>
  )
}
