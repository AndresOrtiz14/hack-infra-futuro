import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Badge, Button, CampoCantidad, Card, EmptyState, ErrorBox, Field, Input, Modal, PageHeader, Select } from '../components/ui'
import { AvisoDeGuiasElectronicas, GuiaAnteElSii } from '../components/GuiaAnteElSii'
import { guiasApi, type EstadoGuiaElectronica } from '../api/guias'
import { POR_QUE_EL_TRASPASO_SALIO_INTERNO } from '../lib/guia-electronica'
import { SelectorDeProducto } from '../components/SelectorDeProducto'
import { GuiaImprimible, imprimirGuia, type DatosGuia } from '../components/GuiaImprimible'
import { Historial } from '../components/Historial'
import { useConfirmar } from '../components/Confirmar'
import { PedirClaveDeAdmin } from '../components/PedirClaveDeAdmin'
import { detalleDelError } from '../api/error-con-detalle'
import { traspasosApi, type LocalDelTraspaso, type Traspaso } from '../api/traspasos'
import { productosApi, type Producto } from '../api/productos'
import { nuevaClaveDeIntento } from '../api/clave-de-intento'
import { useAuth } from '../lib/auth'
import { useSucursal } from '../lib/sucursal'
import { useFetch } from '../lib/useFetch'
import { useLocalesDelNegocio } from '../lib/useLocalesDelNegocio'
import { avisarQueCambiaronLosTraspasos } from '../lib/usePorRecibir'
import { toast } from '../lib/toast'
import { clp, fecha, hora } from '../lib/format'
import { leerCantidad } from '../lib/numero-escrito'
import { sePesaOMide } from '../lib/unidades'
import { cabeceraDelTicket, emisorDelPapel } from '../lib/datos-negocio'
import { ENTIDADES } from '../lib/historial-de-cambios'
import {
  ESTADO_DEL_TRASPASO,
  anularPideClave,
  cantidadLeible,
  deDondeAdonde,
  claveParaElContenido,
  faltanteEscrito,
  firmaDelArmado,
  lineasRecibidas,
  loQuePuede,
  esPideClave,
  seOfrecenTraspasos,
} from '../lib/traspasos'

type Vista = 'por-recibir' | 'abiertos' | 'todos'

const TONO: Record<Traspaso['estado'], 'green' | 'gray' | 'red' | 'amber'> = {
  borrador: 'gray',
  enviado: 'amber',
  recibido: 'green',
  recibido_con_diferencias: 'red',
  anulado: 'gray',
}

/**
 * TRASPASO ENTRE LOCALES: mandar mercadería de un local a otro.
 *
 * Sale de un local, queda "en camino" y entra al otro cuando alguien de allá
 * la recibe. Lo que no llega queda como merma del que recibe. Se llega desde
 * Stock (botón Traspasos), y solo aparece con más de un local abierto.
 */
export function Traspasos() {
  const { user, config } = useAuth()
  const { local } = useSucursal()
  const esAdmin = user?.esAdmin === true
  const locales = useLocalesDelNegocio()
  const ofrecido = seOfrecenTraspasos(locales?.length ?? 0, config?.modulosActivos)
  const [vista, setVista] = useState<Vista>('abiertos')
  const lista = useFetch(() => (ofrecido ? traspasosApi.listar(vista) : Promise.resolve([])), [vista, ofrecido])
  const porRecibir = useFetch(
    () => (ofrecido ? traspasosApi.cuantosPorRecibir() : Promise.resolve({ cantidad: 0 })),
    [ofrecido],
  )
  const [armando, setArmando] = useState(false)
  const [recibiendo, setRecibiendo] = useState<Traspaso | null>(null)
  const [abierto, setAbierto] = useState<string | null>(null)
  const [guia, setGuia] = useState<DatosGuia | null>(null)
  const [ocupado, setOcupado] = useState<string | null>(null)
  /** El traspaso en camino que se está por anular: pide la clave de un administrador. */
  const [anulandoConClave, setAnulandoConClave] = useState<Traspaso | null>(null)
  const { confirmar, dialogo } = useConfirmar()
  /** Si la guía del traspaso va al SII como traslado interno (24-10-2026). */
  const guiasQ = useFetch<EstadoGuiaElectronica | null>(() => (ofrecido ? guiasApi.estado() : Promise.resolve(null)), [ofrecido])

  function recargar() {
    lista.reload()
    porRecibir.reload()
    avisarQueCambiaronLosTraspasos()
  }

  /**
   * SE ABRE EN "POR RECIBIR" SI HAY ALGO ESPERANDO: el que entra desde el
   * número del menú viene justamente a recibir. Solo la primera vez: si la
   * persona eligió otra pestaña, se respeta.
   */
  const [eligioPestana, setEligioPestana] = useState(false)
  useEffect(() => {
    if (!eligioPestana && (porRecibir.data?.cantidad ?? 0) > 0) setVista('por-recibir')
  }, [porRecibir.data, eligioPestana])

  async function anularConClave(t: Traspaso, clave: string) {
    const r = await traspasosApi.anular(t.id, clave)
    setAnulandoConClave(null)
    toast(r.resultado === 'ya-estaba' ? 'Ya estaba anulado: no se movió nada de nuevo' : 'Traspaso anulado')
    recargar()
  }

  async function hacer(t: Traspaso, accion: 'enviar' | 'enviarYRecibir' | 'anular') {
    // Lo que ya salió no se anula con un toque: lo autoriza un administrador
    // con su clave, que es la pregunta y la confirmación a la vez.
    if (accion === 'anular' && anularPideClave(t)) {
      setAnulandoConClave(t)
      return
    }
    const preguntas = {
      enviar: {
        titulo: `Enviar el traspaso N° ${t.numero}`,
        texto: `La mercadería sale de ${t.origen.nombre ?? 'este local'} ahora y queda en camino hasta que la reciban en ${t.destino.nombre ?? 'el otro local'}.`,
        boton: 'Sí, enviar',
      },
      enviarYRecibir: {
        titulo: `Enviar y recibir de una el N° ${t.numero}`,
        texto: `Sale de ${t.origen.nombre ?? 'un local'} y entra completo a ${t.destino.nombre ?? 'el otro'} en este mismo momento. Úsalo cuando llevas tú la mercadería y llegó todo.`,
        boton: 'Sí, enviar y recibir',
      },
      anular: {
        titulo: `Anular el traspaso N° ${t.numero}`,
        texto:
          t.estado === 'enviado'
            ? `La mercadería vuelve al stock de ${t.origen.nombre ?? 'donde salió'}. Hazlo solo si no salió o volvió entera.`
            : 'El traspaso queda anulado. No se movió nada de stock.',
        boton: 'Sí, anular',
        peligro: true,
      },
    }
    if (!(await confirmar(preguntas[accion]))) return
    setOcupado(t.id)
    try {
      const r =
        accion === 'enviar'
          ? await traspasosApi.enviar(t.id)
          : accion === 'anular'
            ? await traspasosApi.anular(t.id)
            : await traspasosApi.enviarYRecibir(t.id)
      if (r.resultado === 'ya-estaba') toast('Ya estaba hecho: no se movió nada de nuevo')
      else toast(accion === 'anular' ? 'Traspaso anulado' : accion === 'enviar' ? 'Traspaso enviado' : 'Traspaso recibido')
      recargar()
    } catch (e) {
      // Lo enviaron justo mientras se anulaba el borrador: ahora pide la clave.
      if (accion === 'anular' && esPideClave(detalleDelError(e).codigo)) {
        setAnulandoConClave({ ...t, estado: 'enviado' })
        recargar()
      } else {
        toast(e instanceof Error ? e.message : 'No se pudo. Vuelve a intentarlo.', 'error')
      }
    } finally {
      setOcupado(null)
    }
  }

  function imprimir(t: Traspaso) {
    setGuia({
      ...cabeceraDelTicket(config),
      ...emisorDelPapel(config),
      titulo: 'GUÍA INTERNA DE TRASPASO',
      local: t.origen.nombre,
      numero: t.numero,
      fecha: t.enviadoEl ?? t.creadoEl,
      etiquetaCliente: 'Va a',
      cliente: t.destino.nombre ?? 'Otro local',
      direccionEntrega: t.destino.direccion,
      nota: t.nota,
      items: t.lineas.map((l) => ({
        // La unidad solo en lo que se pesa o se mide ("Harina (kg)"): lo que
        // se cuenta por unidad iba con un "()" vacío al lado.
        descripcion: `${l.descripcion}${sePesaOMide(l.unidad) ? ` (${l.unidad})` : ''}`,
        cantidad: l.enviada,
      })),
      total: null,
      pie: 'Traspaso entre locales del mismo negocio. Documento interno: no es una guía electrónica y no tiene valor tributario.',
    })
    imprimirGuia()
  }

  if (config !== null && locales !== null && !ofrecido) {
    return (
      <div>
        <PageHeader title="Traspasos entre locales" />
        <Card>
          <EmptyState
            message="Para mandar mercadería de un local a otro necesitas dos locales abiertos."
            hint="Los locales se abren en Configuración. Si ya tienes dos, pídele al administrador que encienda Traspaso entre locales en Configuración, Módulos."
          />
        </Card>
      </div>
    )
  }

  const traspasos = lista.data ?? []
  const nPorRecibir = porRecibir.data?.cantidad ?? 0

  return (
    <div>
      <PageHeader
        title="Traspasos entre locales"
        subtitle="Lo que mandas sale de tu local y queda en camino hasta que alguien del otro local lo recibe. Si algo no llega, se anota como merma del local que recibe."
        action={
          <div className="flex flex-wrap gap-2">
            <Link
              to="/inventario"
              className="inline-flex min-h-11 items-center rounded-lg border border-linea bg-white px-4 py-2 text-sm font-medium text-tinta hover:bg-bgsoft"
            >
              Volver a Stock
            </Link>
            <Button onClick={() => setArmando(true)}>Mandar mercadería</Button>
          </div>
        }
      />

      <AvisoDeGuiasElectronicas estado={guiasQ.data ?? null} />

      <div className="mb-3 flex max-w-full overflow-x-auto rounded-lg bg-white p-0.5 shadow-[0_0_0_1px_var(--color-linea)] [&>button]:shrink-0 [&>button]:whitespace-nowrap">
        {(
          [
            ['por-recibir', `Por recibir${nPorRecibir > 0 ? ` (${nPorRecibir})` : ''}`],
            ['abiertos', 'En curso'],
            ['todos', 'Todos'],
          ] as Array<[Vista, string]>
        ).map(([v, nombre]) => (
          <button
            key={v}
            onClick={() => {
              setEligioPestana(true)
              setVista(v)
            }}
            className={`min-h-11 rounded-lg px-3 py-1.5 text-sm transition ${vista === v ? 'bg-bgsoft font-semibold text-tinta' : 'text-gris'}`}
          >
            {nombre}
          </button>
        ))}
      </div>

      {lista.error && <ErrorBox message={lista.error} />}
      {!lista.loading && traspasos.length === 0 && (
        <Card>
          <EmptyState
            message={
              vista === 'por-recibir'
                ? 'No hay nada en camino hacia este local.'
                : vista === 'abiertos'
                  ? 'No hay traspasos sin enviar ni en camino.'
                  : 'Todavía no hay traspasos.'
            }
            hint="Para mandar mercadería a otro local, toca Mandar mercadería."
          />
        </Card>
      )}

      <div className="space-y-3">
        {traspasos.map((t) => {
          const puede = loQuePuede(t, esAdmin, local)
          const conCosto = t.costo > 0
          return (
            <Card key={t.id} className="p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-semibold">N° {t.numero}</span>
                    <span className="text-base">{deDondeAdonde(t)}</span>
                    <Badge tone={TONO[t.estado]}>{ESTADO_DEL_TRASPASO[t.estado]}</Badge>
                  </div>
                  <p className="mt-1 text-sm text-gris">
                    {t.lineas.length} {t.lineas.length === 1 ? 'producto' : 'productos'}, {cantidadLeible(t.unidades)} en total
                    {conCosto ? `, ${clp(t.costo)} al costo` : ''}
                  </p>
                  <p className="mt-0.5 text-sm text-gris">{quienYCuando(t)}</p>
                  {t.nota && <p className="mt-0.5 text-sm text-tinta">Nota: {t.nota}</p>}
                  {t.estado !== 'borrador' && <GuiaAnteElSii origenId={t.id} estado={guiasQ.data ?? null} porQueInterna={POR_QUE_EL_TRASPASO_SALIO_INTERNO} />}
                </div>
                <div className="flex flex-wrap gap-2">
                  {puede.recibir && (
                    <Button disabled={ocupado === t.id} onClick={() => setRecibiendo(t)}>
                      Recibir
                    </Button>
                  )}
                  {puede.enviar && (
                    <Button disabled={ocupado === t.id} onClick={() => void hacer(t, 'enviar')}>
                      Enviar
                    </Button>
                  )}
                  {puede.enviarYRecibir && (
                    <Button variant="ghost" disabled={ocupado === t.id} onClick={() => void hacer(t, 'enviarYRecibir')}>
                      Enviar y recibir de una
                    </Button>
                  )}
                  <Button variant="ghost" onClick={() => imprimir(t)}>
                    Imprimir guía
                  </Button>
                  <Button variant="ghost" onClick={() => setAbierto(abierto === t.id ? null : t.id)} aria-expanded={abierto === t.id}>
                    {abierto === t.id ? 'Ocultar detalle' : 'Ver detalle'}
                  </Button>
                  {puede.anular && (
                    <Button variant="danger" disabled={ocupado === t.id} onClick={() => void hacer(t, 'anular')}>
                      Anular
                    </Button>
                  )}
                </div>
              </div>
              {abierto === t.id && (
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-gris">
                        <th className="py-1 pr-3 font-medium">Producto</th>
                        <th className="whitespace-nowrap py-1 pr-3 text-right font-medium">Se mandó</th>
                        <th className="py-1 text-right font-medium">Llegó</th>
                      </tr>
                    </thead>
                    <tbody>
                      {t.lineas.map((l) => (
                        <tr key={l.numeroLinea} className="border-t border-linea">
                          <td className="py-1.5 pr-3">{l.descripcion}</td>
                          <td className="py-1.5 pr-3 text-right font-mono tabular-nums">{cantidadLeible(l.enviada)}</td>
                          <td
                            className={`py-1.5 text-right font-mono tabular-nums ${l.recibida !== null && l.recibida < l.enviada ? 'text-error' : ''}`}
                          >
                            {l.recibida === null ? '' : cantidadLeible(l.recibida)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <Historial entidad={ENTIDADES.traspaso} objetoId={t.id} />
                </div>
              )}
            </Card>
          )
        })}
      </div>

      {armando && (
        <ArmarTraspaso
          esAdmin={esAdmin}
          abiertos={locales ?? []}
          onClose={() => setArmando(false)}
          onListo={() => {
            setArmando(false)
            setEligioPestana(true)
            setVista('abiertos')
            recargar()
          }}
        />
      )}
      {recibiendo && (
        <RecibirTraspaso
          traspaso={recibiendo}
          onClose={() => setRecibiendo(null)}
          onListo={() => {
            setRecibiendo(null)
            recargar()
          }}
        />
      )}
      <GuiaImprimible datos={guia} />
      {dialogo}
      {anulandoConClave && (
        <PedirClaveDeAdmin
          titulo={`Anular el traspaso N° ${anulandoConClave.numero}`}
          verbo="Anular"
          onClose={() => setAnulandoConClave(null)}
          onConfirmar={(clave) => anularConClave(anulandoConClave, clave)}
        >
          Este traspaso ya salió: la mercadería vuelve al stock de {anulandoConClave.origen.nombre ?? 'donde salió'} y{' '}
          {anulandoConClave.destino.nombre ?? 'el otro local'} deja de esperarlo (le llega un aviso). Hazlo solo si no
          salió o volvió entera. Lo autoriza un administrador con su clave.
        </PedirClaveDeAdmin>
      )}
    </div>
  )
}

/** "Envió María P. el 19-10 a las 14:32", con el último paso que se dio. */
function quienYCuando(t: Traspaso): string {
  const cuando = (iso: string) => `el ${fecha(iso)} a las ${hora(iso)}`
  const quien = (p: Traspaso['enviadoPor']) => (p?.nombre ? ` ${p.nombre}` : '')
  if (t.anuladoEl) return `Anuló${quien(t.anuladoPor)} ${cuando(t.anuladoEl)}`
  if (t.recibidoEl) return `Recibió${quien(t.recibidoPor)} ${cuando(t.recibidoEl)}`
  if (t.enviadoEl) return `Envió${quien(t.enviadoPor)} ${cuando(t.enviadoEl)}`
  return `Lo armó${quien(t.creadoPor)} ${cuando(t.creadoEl)}, todavía no sale`
}

interface LineaEnArmado {
  productoId: string
  cantidad: string
}

/** El formulario para mandar mercadería: a qué local, qué productos y cuánto. */
function ArmarTraspaso({
  esAdmin,
  abiertos,
  onClose,
  onListo,
}: {
  esAdmin: boolean
  /** Todos los locales abiertos del negocio (ver `useLocalesDelNegocio`). */
  abiertos: LocalDelTraspaso[]
  onClose: () => void
  onListo: () => void
}) {
  const { local } = useSucursal()
  const aca = local?.alcance === 'una' ? local.sucursalId : null
  // Quien no es administrador manda desde su local; el admin en "Todos los
  // locales" elige de dónde sale.
  const [origen, setOrigen] = useState<string>(aca ?? '')
  const destinos = abiertos.filter((s) => s.id !== origen)
  const [destino, setDestino] = useState<string>(destinos.length === 1 ? destinos[0].id : '')
  const [lineas, setLineas] = useState<LineaEnArmado[]>([{ productoId: '', cantidad: '' }])
  const [nota, setNota] = useState('')
  // Una clave por contenido: el reintento con lo mismo no arma dos traspasos,
  // y lo corregido después de un envío fallido no reusa el borrador de antes.
  const claves = useRef(new Map<string, string>())
  // El borrador que este formulario ya dejó guardado, para avisar si después
  // se corrige: ese queda en la lista sin enviar.
  const [guardadoAntes, setGuardadoAntes] = useState<{ numero: number; firma: string } | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const productosQ = useFetch<Producto[]>(() => productosApi.listar(), [])
  const productos = useMemo(() => (productosQ.data ?? []).filter((p) => p.activo), [productosQ.data])

  function quitar(i: number) {
    setLineas((ls) => ls.filter((_, j) => j !== i))
  }

  function cambiar(i: number, cambio: Partial<LineaEnArmado>) {
    setLineas((ls) => {
      const nuevas = ls.map((l, j) => (j === i ? { ...l, ...cambio } : l))
      // Siempre queda un renglón vacío al final para seguir agregando.
      const ultima = nuevas[nuevas.length - 1]
      return ultima.productoId !== '' ? [...nuevas, { productoId: '', cantidad: '' }] : nuevas
    })
  }

  async function guardar(que: 'guardar' | 'enviar' | 'deUna') {
    setError(null)
    if (!origen) return setError('Elige de qué local sale la mercadería.')
    if (!destino) return setError('Elige a qué local va.')
    const elegidas = lineas.filter((l) => l.productoId !== '')
    if (elegidas.length === 0) return setError('Agrega al menos un producto con su cantidad.')
    const conCantidad: Array<{ productoId: string; cantidad: number }> = []
    for (const l of elegidas) {
      const n = leerCantidad(l.cantidad)
      const nombre = productos.find((p) => p.id === l.productoId)?.nombre ?? 'un producto'
      if (n === null || n <= 0) return setError(`Escribe cuánto mandas de ${nombre}.`)
      if (conCantidad.some((c) => c.productoId === l.productoId)) {
        return setError(`${nombre} está dos veces: déjalo una sola vez con la cantidad total.`)
      }
      conCantidad.push({ productoId: l.productoId, cantidad: n })
    }
    const firma = firmaDelArmado(origen, destino, conCantidad)
    const clave = claveParaElContenido(claves.current, firma, () => nuevaClaveDeIntento('traspaso'))
    setGuardando(true)
    try {
      const creado = await traspasosApi.crear({
        ...(esAdmin ? { origenId: origen } : {}),
        destinoId: destino,
        lineas: conCantidad,
        nota: nota.trim() || undefined,
        claveIdempotencia: clave,
      })
      const id = creado.traspaso?.id
      if (creado.traspaso) setGuardadoAntes({ numero: creado.traspaso.numero, firma })
      if (id && que === 'enviar') await traspasosApi.enviar(id)
      if (id && que === 'deUna') await traspasosApi.enviarYRecibir(id)
      toast(
        que === 'guardar'
          ? `Traspaso N° ${creado.traspaso?.numero ?? ''} guardado sin enviar`
          : que === 'enviar'
            ? `Traspaso N° ${creado.traspaso?.numero ?? ''} enviado: queda en camino`
            : `Traspaso N° ${creado.traspaso?.numero ?? ''} enviado y recibido`,
      )
      // Lo corregido es otro traspaso: el borrador de antes quedó en la lista.
      if (guardadoAntes && guardadoAntes.firma !== firma && guardadoAntes.numero !== creado.traspaso?.numero) {
        toast(`El N° ${guardadoAntes.numero} quedó sin enviar con lo de antes: si no sirve, anúlalo en la lista.`)
      }
      onListo()
    } catch (e) {
      // Si se guardó y no se pudo enviar (no alcanza el stock), queda sin
      // enviar en la lista, con su botón: no se pierde lo escrito.
      setError(e instanceof Error ? e.message : 'No se pudo guardar. Vuelve a intentarlo.')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title="Mandar mercadería a otro local" ancho="lg">
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Sale de">
            {esAdmin ? (
              <Select value={origen} onChange={(e) => setOrigen(e.target.value)}>
                <option value="">Elige el local</option>
                {abiertos.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre}
                  </option>
                ))}
              </Select>
            ) : (
              <div className="flex min-h-11 items-center text-sm">{abiertos.find((s) => s.id === origen)?.nombre ?? 'Tu local'}</div>
            )}
          </Field>
          <Field label="Va a">
            <Select value={destino} onChange={(e) => setDestino(e.target.value)}>
              <option value="">Elige el local</option>
              {destinos.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nombre}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <div className="space-y-2">
          <div className="text-sm font-medium">Qué mandas</div>
          {lineas.map((l, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-[1fr_8rem_auto]">
              <SelectorDeProducto
                productos={productos}
                value={l.productoId}
                onChange={(productoId) => cambiar(i, { productoId })}
                etiqueta={`Producto ${i + 1}`}
              />
              {l.productoId !== '' && (
                <div className="flex gap-2 sm:contents">
                  {/* Al elegir el producto, el cursor salta a la cantidad: es lo que sigue. */}
                  <CampoCantidad
                    autoFocus
                    aria-label={`Cantidad del producto ${i + 1}`}
                    placeholder="Cantidad"
                    value={l.cantidad}
                    onChange={(cantidad) => cambiar(i, { cantidad })}
                  />
                  <Button variant="ghost" aria-label={`Quitar el producto ${i + 1}`} onClick={() => quitar(i)}>
                    Quitar
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>

        <Field label="Nota para el papel (opcional)">
          <Input value={nota} maxLength={500} placeholder="Quién lo lleva, en qué caja va" onChange={(e) => setNota(e.target.value)} />
        </Field>

        {error && <ErrorBox message={error} />}

        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" disabled={guardando} onClick={() => void guardar('guardar')}>
            Guardar sin enviar
          </Button>
          {esAdmin && (
            <Button variant="ghost" disabled={guardando} onClick={() => void guardar('deUna')}>
              Enviar y recibir de una
            </Button>
          )}
          <Button disabled={guardando} onClick={() => void guardar('enviar')}>
            Enviar ahora
          </Button>
        </div>
      </div>
    </Modal>
  )
}

/** Recibir: cuánto llegó de cada cosa. Vacío es que llegó todo. */
function RecibirTraspaso({ traspaso, onClose, onListo }: { traspaso: Traspaso; onClose: () => void; onListo: () => void }) {
  const [escrito, setEscrito] = useState<Record<number, string>>({})
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const falta = faltanteEscrito(traspaso.lineas, escrito)

  async function recibir() {
    const leido = lineasRecibidas(traspaso.lineas, escrito)
    if ('error' in leido) return setError(leido.error)
    setGuardando(true)
    setError(null)
    try {
      const r = await traspasosApi.recibir(traspaso.id, leido.lineas)
      toast(
        r.resultado === 'ya-estaba'
          ? 'Este traspaso ya se había recibido: no se movió nada de nuevo'
          : leido.lineas.length > 0
            ? 'Recibido. Lo que faltó quedó como merma y se le avisó al administrador'
            : 'Recibido completo',
      )
      onListo()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo recibir. Vuelve a intentarlo.')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={`Recibir el traspaso N° ${traspaso.numero}`} ancho="lg">
      <div className="space-y-4">
        <p className="text-sm text-gris">
          Viene de {traspaso.origen.nombre ?? 'otro local'}. Cuenta lo que llegó. Si llegó todo, deja los campos vacíos y
          toca Recibir.
        </p>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-gris">
              <th className="py-1 pr-3 font-medium">Producto</th>
              <th className="whitespace-nowrap py-1 pr-3 text-right font-medium">Se mandó</th>
              <th className="py-1 font-medium">Llegó</th>
            </tr>
          </thead>
          <tbody>
            {traspaso.lineas.map((l) => (
              <tr key={l.numeroLinea} className="border-t border-linea">
                <td className="py-2 pr-3">{l.descripcion}</td>
                <td className="py-2 pr-3 text-right font-mono tabular-nums">{cantidadLeible(l.enviada)}</td>
                <td className="w-32 py-2">
                  <CampoCantidad
                    aria-label={`Cuánto llegó de ${l.descripcion}`}
                    placeholder={cantidadLeible(l.enviada)}
                    value={escrito[l.numeroLinea] ?? ''}
                    onChange={(v) => setEscrito((e) => ({ ...e, [l.numeroLinea]: v }))}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {falta > 0 && (
          <p className="rounded-lg border border-alertalinea bg-alertabg p-3 text-sm text-tinta">
            Faltan {cantidadLeible(falta)} en total. Eso queda anotado como merma de {traspaso.destino.nombre ?? 'este local'} y se le
            avisa al administrador.
          </p>
        )}
        {error && <ErrorBox message={error} />}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            No, vuelvo
          </Button>
          <Button disabled={guardando} onClick={() => void recibir()}>
            {falta > 0 ? 'Recibir con lo que falta' : 'Recibir'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
