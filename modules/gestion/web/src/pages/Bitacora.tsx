import { useEffect, useState } from 'react'
import { auditoriaApi, type FiltrosDeBitacora, type RegistroDeAuditoria } from '../api/auditoria'
import { sucursalesApi, type Sucursal } from '../api/sucursales'
import { usuariosApi, type Usuario } from '../api/usuarios'
import { descargarCsv } from '../lib/exportar'
import { FILAS_POR_ARCHIVO, columnasDeLaBitacora, juntarParaElArchivo } from '../lib/exportar-bitacora'
import { fechaHora } from '../lib/format'
import { loQuePaso, quienYDonde, TIPOS_DE_LA_BITACORA } from '../lib/historial-de-cambios'
import { useSucursal } from '../lib/sucursal'
import { toast } from '../lib/toast'
import { useFetch } from '../lib/useFetch'
import { Button, Card, EmptyState, ErrorBox, EsqueletoDeTabla, Field, Input, PageHeader, Select } from '../components/ui'

/** Cuántas filas trae cada "Ver más". */
const POR_PAGINA = 50

/**
 * LA BITÁCORA DEL NEGOCIO: quién hizo qué, dónde y cuándo, lo último primero.
 *
 * Es del administrador (decisión del 18-10): la ruta va con `soloAdmin` y el
 * servidor responde 403 a cualquier otro. Lo que cada persona hace en el día
 * es información del dueño, no del mostrador.
 *
 * Estando parado en un local muestra lo de ese local, igual que el resto del
 * sistema; desde "Todos los locales" se ve todo y se puede elegir uno.
 */
export function Bitacora() {
  const [filtros, setFiltros] = useState<FiltrosDeBitacora>({})
  const [registros, setRegistros] = useState<RegistroDeAuditoria[]>([])
  const [siguiente, setSiguiente] = useState<string | null>(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [descargando, setDescargando] = useState(false)
  /**
   * Lo que no entró en el archivo anterior (#93): desde dónde sigue y qué
   * número de archivo le toca. `null` si se bajó todo.
   */
  const [resto, setResto] = useState<{ desde: string; parte: number } | null>(null)
  const { local } = useSucursal()
  const enUnLocal = local?.alcance === 'una'

  const personasQ = useFetch<Usuario[]>(() => usuariosApi.listar())
  const localesQ = useFetch<Sucursal[]>(() => sucursalesApi.listar())
  const locales = localesQ.data ?? []

  // Cada cambio de filtro empieza desde arriba. La respuesta vieja que llega
  // tarde no pisa a la nueva: solo vale la de la última consulta.
  useEffect(() => {
    let vigente = true
    // Con otros filtros, lo que quedaba por bajar ya no es de esta consulta.
    setResto(null)
    setCargando(true)
    setError(null)
    auditoriaApi
      .listar(filtros, undefined, POR_PAGINA)
      .then((pagina) => {
        if (!vigente) return
        setRegistros(pagina.registros)
        setSiguiente(pagina.siguiente)
      })
      .catch((e: unknown) => {
        if (vigente) setError(e instanceof Error ? e.message : 'No pudimos leer la bitácora.')
      })
      .finally(() => {
        if (vigente) setCargando(false)
      })
    return () => {
      vigente = false
    }
  }, [filtros, local?.sucursalId])

  async function verMas() {
    if (!siguiente) return
    setCargando(true)
    try {
      const pagina = await auditoriaApi.listar(filtros, siguiente, POR_PAGINA)
      setRegistros((antes) => [...antes, ...pagina.registros])
      setSiguiente(pagina.siguiente)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No pudimos traer más filas.', 'error')
    } finally {
      setCargando(false)
    }
  }

  /**
   * Baja TODO lo que calza con los filtros, no solo lo que está en pantalla,
   * de a 10.000 filas por archivo para no colgar el navegador. Si hay más, lo
   * dice y deja bajar el resto en otro archivo (#93): antes se cortaba ahí sin
   * avisar.
   */
  async function descargar(siguiente?: { desde: string; parte: number }) {
    setDescargando(true)
    try {
      const { registros: filas, sigueDesde } = await juntarParaElArchivo(
        (cursor, limite) => auditoriaApi.listar(filtros, cursor, limite),
        siguiente?.desde,
      )
      const parte = siguiente?.parte ?? 1
      descargarCsv(parte === 1 && sigueDesde === null ? 'bitacora' : `bitacora-parte-${parte}`, columnasDeLaBitacora(), filas)
      setResto(sigueDesde === null ? null : { desde: sigueDesde, parte: parte + 1 })
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No pudimos armar el archivo.', 'error')
    } finally {
      setDescargando(false)
    }
  }

  const cambiar = (campo: keyof FiltrosDeBitacora) => (valor: string) =>
    setFiltros((antes) => ({ ...antes, [campo]: valor || undefined }))

  return (
    <div>
      <PageHeader
        title="Bitácora"
        subtitle="Quién anuló, sacó plata, ajustó el stock o cambió un precio, en qué local y a qué hora."
        action={
          <Button variant="ghost" onClick={() => void descargar()} disabled={descargando || registros.length === 0}>
            {descargando ? 'Armando el archivo' : 'Descargar a Excel'}
          </Button>
        }
      />

      {resto !== null && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-alertalinea bg-alertabg p-4 text-sm">
          <p>
            El archivo trae {FILAS_POR_ARCHIVO.toLocaleString('es-CL')} filas y hay más. Baja lo que sigue en
            otro archivo, o acota las fechas.
          </p>
          <Button variant="ghost" onClick={() => void descargar(resto)} disabled={descargando}>
            {descargando ? 'Armando el archivo' : `Bajar lo que sigue (archivo ${resto.parte})`}
          </Button>
        </div>
      )}

      <Card className="mb-4 p-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Field label="Desde">
            <Input type="date" value={filtros.desde ?? ''} onChange={(e) => cambiar('desde')(e.target.value)} />
          </Field>
          <Field label="Hasta">
            <Input type="date" value={filtros.hasta ?? ''} onChange={(e) => cambiar('hasta')(e.target.value)} />
          </Field>
          <Field label="Persona">
            <Select value={filtros.usuarioId ?? ''} onChange={(e) => cambiar('usuarioId')(e.target.value)}>
              <option value="">Todas</option>
              {(personasQ.data ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nombre?.trim() || p.username}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Tipo">
            <Select value={filtros.que ?? ''} onChange={(e) => cambiar('que')(e.target.value)}>
              <option value="">Todo</option>
              {TIPOS_DE_LA_BITACORA.map((t) => (
                <option key={t.valor} value={t.valor}>
                  {t.nombre}
                </option>
              ))}
            </Select>
          </Field>
          {/* El local se elige solo mirando todos los locales: parado en uno,
              el servidor muestra lo de ese y el filtro no haría nada. Con un
              solo local tampoco hay nada que elegir. */}
          {locales.length > 1 && !enUnLocal && (
            <Field label="Local">
              <Select value={filtros.sucursalId ?? ''} onChange={(e) => cambiar('sucursalId')(e.target.value)}>
                <option value="">Todos</option>
                {locales.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.nombre}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>
        {locales.length > 1 && enUnLocal && (
          <p className="mt-3 text-xs text-gris">
            Estás viendo lo de este local. Para ver todos, elige "Todos los locales" arriba.
          </p>
        )}
      </Card>

      {error !== null && <ErrorBox message={error} />}

      <Card sinBorde>
        {cargando && registros.length === 0 ? (
          <EsqueletoDeTabla filas={6} columnas={4} />
        ) : registros.length === 0 && error === null ? (
          <EmptyState
            message="Todavía no hay nada anotado"
            hint="Aquí aparece lo que se anula, la plata que se saca, los ajustes de stock y los cambios de precio."
          />
        ) : (
          <>
            {/* En el teléfono, una tarjeta por fila: la tabla no entra. */}
            <ul className="divide-y divide-linea md:hidden">
              {registros.map((r) => (
                <li key={r.id} className="px-4 py-3 text-sm">
                  <div className="font-medium">{loQuePaso(r)}</div>
                  <div className="mt-0.5 text-xs text-gris">{quienYDonde(r)}</div>
                  <div className="mt-0.5 font-mono text-xs tabular-nums text-grisclaro">{fechaHora(r.occurredOn)}</div>
                </li>
              ))}
            </ul>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-linea text-left text-xs font-medium text-gris">
                    <th className="px-4 py-2.5">Cuándo</th>
                    <th className="px-4 py-2.5">Qué pasó</th>
                    <th className="px-4 py-2.5">Persona</th>
                    <th className="px-4 py-2.5">Local</th>
                  </tr>
                </thead>
                <tbody>
                  {registros.map((r) => (
                    <tr key={r.id} className="border-b border-linea align-top last:border-0">
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono tabular-nums text-gris">
                        {fechaHora(r.occurredOn)}
                      </td>
                      {/* El detalle ya dice qué pasó ("Sacó $12.500 del cajón: ...");
                          el título genérico encima solo lo repetía. */}
                      <td className="px-4 py-2.5 font-medium">{loQuePaso(r)}</td>
                      <td className="px-4 py-2.5">{r.usuarioNombre ?? 'El sistema'}</td>
                      <td className="px-4 py-2.5 text-gris">{r.sucursalNombre ?? ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {siguiente && (
              <div className="flex justify-center border-t border-linea p-3">
                <Button variant="ghost" onClick={() => void verMas()} disabled={cargando}>
                  {cargando ? 'Trayendo' : 'Ver más'}
                </Button>
              </div>
            )}
          </>
        )}
      </Card>
    </div>
  )
}
