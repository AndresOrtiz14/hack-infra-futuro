import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { notasCreditoApi, type NotaCredito } from '../api/notas-credito'
import { ventasApi, type Venta } from '../api/ventas'
import { clientesApi, type Cliente } from '../api/clientes'
import { useFetch } from '../lib/useFetch'
import { sePuedeAnular } from '../lib/estado-venta'
import {
  elegirVenta,
  opcionesDeVenta,
  origenesQueFaltan,
  ventasDeLasNotas,
  ventasParaNombrar,
  ventasQueSePuedenCorregir,
} from '../lib/notas'
import {
  admiteDecimales,
  avisoEnElDesplegable,
  borradorDelPedido,
  cantidadEnTexto,
  codigoDeReferencia,
  devuelveTodo,
  formasDeDevolver,
  leerCantidad,
  lineasDeLaNota,
  montoQueSeDevuelve,
  porQueNoAdmiteNota,
  queHacerConLosBorradores,
  saldoPorDevolver,
  type BorradorGuardado,
  type FormaDevolucion,
  type PedidoDeNota,
} from '../lib/nota-de-credito'
import { ElegirLaVenta, ListaDeNotas } from '../components/Notas'
import { useConfirmar } from '../components/Confirmar'
import { origenEnPalabras, ventasQueCalzan } from '../lib/nota-sobre-que-venta'
import { Ticket, imprimirTicket, type DatosTicket } from '../components/Ticket'
import { useAuth } from '../lib/auth'
import { cabeceraDelTicket } from '../lib/datos-negocio'
import { emisorApi, type Emisor } from '../api/emisor'
import { dteApi } from '../api/dte'
import { documentoDeOrigen } from '../lib/notas'
import { numeroDeNota } from '../lib/numero-de-nota'
import { comoSeDevolvio, papelDeLaNota } from '../lib/papel-de-la-nota'
import { fecha as fechaFmt } from '../lib/format'
import { cantidad as cantidadConUnidad, clp } from '../lib/format'
import { toast } from '../lib/toast'
import { useEsConsolidado, useSucursal } from '../lib/sucursal'
import { emisorDelLocal, localParaElPapel } from '../lib/direccion-del-local'
import {
  borradoresDelLocal,
  localPropuestoParaLaNota,
  nombreDelLocal,
  type LocalConNombre,
} from '../lib/gastos-y-notas-por-local'
import { EsqueletoDeTabla, Button, ErrorBox, Field, Input, Loading, Modal, PageHeader, Select } from '../components/ui'
import { QueEsEsto } from '../components/QueEsEsto'
import { Historial } from '../components/Historial'
import { ENTIDADES } from '../lib/historial-de-cambios'

export function NotasCredito() {
  const { data, loading, error, reload } = useFetch<NotaCredito[]>(() => notasCreditoApi.listar())
  // Para poder decir SOBRE QUÉ venta es cada nota: el listado trae
  // `comprobanteId`, pero un uuid no le dice nada a nadie en el mostrador.
  const ventasQ = useFetch<Venta[]>(() => ventasParaNombrar())
  /**
   * Y LAS VIEJAS QUE NO ESTÁN ENTRE ESAS, traídas de a una por id.
   *
   * Desde que la nota se puede hacer sobre una venta que no está entre las
   * recientes, esa nota quedaba con un guión donde va el documento de origen:
   * la única fila que no se podía leer era justo la que el arreglo hizo
   * posible. La consulta se rehace solo cuando cambia QUÉ falta, y no cada vez
   * que se recarga la lista, para que los nombres no parpadeen al emitir.
   */
  const faltan = origenesQueFaltan(data ?? [], ventasQ.data ?? []).join(',')
  const origenesQ = useFetch<Venta[]>(
    () => ventasDeLasNotas(data ?? [], ventasQ.data ?? []),
    [faltan],
  )
  const ventasDeLaLista = useMemo(
    () => [...(ventasQ.data ?? []), ...(origenesQ.data ?? [])],
    [ventasQ.data, origenesQ.data],
  )
  const [trabajando, setTrabajando] = useState<string | null>(null)
  const [modal, setModal] = useState(false)
  /** La nota que se está mirando, para verla e imprimir su papel. */
  const [verId, setVerId] = useState<string | null>(null)
  const [params, setParams] = useSearchParams()
  const ventaInicial = params.get('venta') ?? undefined
  const { confirmar, dialogo } = useConfirmar()
  const hayBorradores = (data ?? []).some((n) => n.estado === 'borrador')
  /**
   * EN "TODOS LOS LOCALES" CADA NOTA DICE DE QUÉ LOCAL ES, y la nueva pide
   * elegir dónde se hace la devolución: ahí vuelve la mercadería y de ahí sale
   * la plata. Parado en un local la nota queda en ese local, sin preguntar.
   */
  const { local } = useSucursal()
  const consolidado = useEsConsolidado()
  const locales: LocalConNombre[] = local?.disponibles ?? []
  const abiertos = (local?.disponibles ?? []).filter((l) => l.activa)

  // Llegada desde "Mis ventas · Anular con nota de crédito": abre el modal
  // con esa venta ya elegida.
  useEffect(() => {
    if (ventaInicial) setModal(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ventaInicial])

  async function accion(id: string, fn: () => Promise<unknown>, mensaje: string) {
    if (trabajando) return
    setTrabajando(id)
    try {
      await fn()
      toast(mensaje)
      reload()
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo', 'error')
    } finally {
      setTrabajando(null)
    }
  }

  return (
    <div>
      <PageHeader
        title="Notas de crédito"
        subtitle="Anulan o corrigen una venta emitida ante el SII."
        action={<Button onClick={() => setModal(true)}>+ Nueva nota de crédito</Button>}
      />
      <QueEsEsto termino="nota_credito" className="-mt-2 mb-3" />
      {dialogo}

      {/* QUÉ ES UN BORRADOR. Había notas "sin emitir" de hace dos meses, con
          Emitir y Descartar al lado, y nadie sabía si la plata se había
          devuelto o no. Se explica solo cuando hay alguno. */}
      {hayBorradores && (
        <p className="mb-3 text-[13px] text-gris">
          Las que dicen sin emitir son borradores: notas que se prepararon pero no llegaron al SII, así que la venta
          sigue como estaba. Emitir la manda al SII ahora. Descartar la borra y no pasa nada más.
        </p>
      )}

      {loading && <EsqueletoDeTabla />}
      {error && <ErrorBox message={error} />}

      {data && (
        <ListaDeNotas
          notas={data}
          ventas={ventasDeLaLista}
          trabajando={trabajando}
          vacio={{
            message: 'Todavía no hiciste notas de crédito.',
            hint: 'Sirven para anular una venta o devolver una parte. Se hacen sobre un documento ya emitido.',
            accion: { texto: 'Hacer una nota de crédito', onClick: () => setModal(true) },
          }}
          onEmitir={(n) =>
            // Desde "Todos los locales" el borrador se emite en su local: el
            // servidor no emite una nota fuera del local donde se hizo.
            void accion(
              n.id,
              () => notasCreditoApi.emitir(n.id, consolidado ? n.sucursalId : undefined),
              'Nota de crédito emitida',
            )
          }
          onDescartar={(n) => {
            void (async () => {
              const sigue = await confirmar({
                titulo: '¿Descartar el borrador?',
                texto: 'La nota se borra y la venta queda como está. No se devuelve nada.',
                boton: 'Sí, descartar',
                peligro: true,
              })
              if (sigue) await accion(n.id, () => notasCreditoApi.anular(n.id), 'Borrador descartado')
            })()
          }}
          onVer={(n) => setVerId(n.id)}
          nombrarOrigen={origenEnPalabras}
          nombrarLocal={consolidado ? (n) => nombreDelLocal(n.sucursalId, locales) : undefined}
        />
      )}

      {verId !== null && (
        <VerLaNota id={verId} ventas={ventasDeLaLista} onClose={() => setVerId(null)} />
      )}

      <NuevaNCModal
        key={ventaInicial ?? 'sin-venta'}
        open={modal}
        ventaInicial={ventaInicial}
        borradores={(data ?? []).filter((nc) => nc.estado === 'borrador')}
        consolidado={consolidado}
        abiertos={abiertos}
        onClose={() => {
          setModal(false)
          if (ventaInicial) setParams({}, { replace: true })
        }}
        onCreated={() => {
          setModal(false)
          if (ventaInicial) setParams({}, { replace: true })
          reload()
        }}
        onBorradorGuardado={reload}
      />
    </div>
  )
}

/**
 * UNA NOTA YA EMITIDA, ABIERTA.
 *
 * Qué se devolvió, cómo se le devolvió la plata y el papel para el cliente que
 * se la lleva. Hasta ahora la fila de la lista no tenía nada que tocar: la nota
 * existía en el sistema y de la devolución no quedaba nada escrito.
 */
function VerLaNota({
  id,
  ventas,
  onClose,
}: {
  id: string
  ventas: Venta[]
  onClose: () => void
}) {
  const { config } = useAuth()
  const notaQ = useFetch<NotaCredito>(() => notasCreditoApi.consultar(id), [id])
  const emisorQ = useFetch<Emisor | null>(() => emisorApi.get())
  const { local } = useSucursal()
  const [ticket, setTicket] = useState<DatosTicket | null>(null)
  const [imprimiendo, setImprimiendo] = useState(false)
  const nota = notaQ.data
  // El papel lleva el nombre corto del documento (es lo que va en la
  // referencia tributaria); en pantalla se dice en palabras.
  const origen = nota ? documentoDeOrigen(nota.comprobanteId, ventas) : ''
  const origenEnPantalla = nota ? origenEnPalabras(nota.comprobanteId, ventas) : ''
  const devolucion = comoSeDevolvio(typeof nota?.formaDevolucion === 'string' ? nota.formaDevolucion : undefined)

  async function imprimir() {
    if (!nota) return
    setImprimiendo(true)
    try {
      // El folio y el timbre se le preguntan a fiscal, igual que en Mis ventas:
      // la nota recibe su folio cuando el documento se emite, no antes.
      const papel = await dteApi.paraElPapel(nota.id, { intentos: 1 })
      setTicket({
        ...cabeceraDelTicket(config),
        emisor: emisorDelLocal(emisorQ.data ?? null, localParaElPapel(local)),
        ...papelDeLaNota(nota, {
          documentoDeOrigen: origen,
          tipoDte: papel.tipoDte,
          folio: papel.folio,
          timbrePng: papel.timbrePng,
        }),
        detalleDelPago: devolucion,
      })
      imprimirTicket()
    } catch {
      toast('No pudimos armar el papel de la nota. Prueba de nuevo.', 'error')
    } finally {
      setImprimiendo(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={nota ? `Nota de crédito ${numeroDeNota(nota.correlativo)}` : 'Nota de crédito'} ancho="lg">
      {notaQ.loading && <Loading label="Abriendo la nota" />}
      {notaQ.error !== null && <ErrorBox message={notaQ.error} />}
      {nota && (
        <div className="space-y-4">
          <div className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
            <div>
              <span className="text-gris">Sobre </span>
              {origenEnPantalla || <span className="text-grisclaro">la venta de origen</span>}
            </div>
            <div className="sm:text-right">
              <span className="text-gris">Fecha </span>
              {fechaFmt(nota.fecha)}
            </div>
            {nota.motivo && (
              <div className="sm:col-span-2">
                <span className="text-gris">Motivo </span>
                {nota.motivo}
              </div>
            )}
            {devolucion && <div className="sm:col-span-2 text-gris">{devolucion}</div>}
          </div>

          <div className="divide-y divide-linea rounded-lg border border-linea">
            {(nota.lineas ?? []).map((l, i) => (
              <div key={i} className="flex items-start justify-between gap-3 px-3 py-2 text-sm">
                <div className="min-w-0">
                  <div className="font-medium">{l.descripcion}</div>
                  <div className="text-xs text-gris">
                    {cantidadConUnidad(l.cantidad, l.unidadMedida)} · {clp(l.precioUnitarioBruto ?? l.precioUnitario ?? 0)}
                  </div>
                </div>
                <div className="shrink-0 font-mono tabular-nums">
                  {clp(l.subtotal ?? Math.round((l.precioUnitarioBruto ?? l.precioUnitario ?? 0) * l.cantidad))}
                </div>
              </div>
            ))}
            <div className="flex items-center justify-between px-3 py-2 font-medium">
              <span>Se devolvió</span>
              <span className="font-mono tabular-nums">{clp(nota.totales?.total ?? 0)}</span>
            </div>
          </div>

          {/* Quién la emitió o la anuló, y en qué local. */}
          <Historial entidad={ENTIDADES.notaCredito} objetoId={nota.id} />

          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              Cerrar
            </Button>
            <Button onClick={() => void imprimir()} disabled={imprimiendo}>
              {imprimiendo ? 'Armando el papel' : 'Imprimir'}
            </Button>
          </div>
        </div>
      )}
      <Ticket datos={ticket} />
    </Modal>
  )
}

function NuevaNCModal({
  open,
  ventaInicial,
  borradores,
  consolidado,
  abiertos,
  onClose,
  onCreated,
  onBorradorGuardado,
}: {
  open: boolean
  ventaInicial?: string
  /** Notas ya creadas y sin emitir, para no apilar duplicados al reintentar. */
  borradores: NotaCredito[]
  /** Mirando "Todos los locales": hay que elegir el local de la devolución. */
  consolidado: boolean
  /** Los locales abiertos, para elegir dónde se hace la devolución. */
  abiertos: LocalConNombre[]
  onClose: () => void
  onCreated: () => void
  /** La nota quedó guardada sin emitir: se refresca la lista y la ventana sigue abierta. */
  onBorradorGuardado: () => void
}) {
  // Solo las que se pueden devolver, y solo las recientes: el que devuelve
  // busca la venta de hoy o de la semana pasada.
  const ventasQ = useFetch<Venta[]>(() => ventasQueSePuedenCorregir())
  const emitidas = useMemo(() => ventasQ.data ?? [], [ventasQ.data])
  /**
   * LA VENTA QUE LLEGÓ POR LA URL, TRAÍDA POR ID.
   *
   * Don Claudio ya tiene 195 ventas y el desplegable se arma con las últimas
   * 300: apenas pase de ahí, la venta de marzo que se quiere anular no está en
   * la lista. Antes se caía en `emitidas[0]` y la nota se hacía sobre la última
   * venta del día. Ahora se le pregunta al servidor por ESA venta.
   */
  const pedidaQ = useFetch<Venta | null>(
    () => (ventaInicial ? ventasApi.consultar(ventaInicial).catch(() => null) : Promise.resolve(null)),
    [ventaInicial],
  )
  /**
   * Quién es el cliente, para saber si "queda a favor" tiene dónde quedar. Si
   * no se puede saber, se ofrece solo lo seguro (efectivo).
   */
  const clientesQ = useFetch<Cliente[]>(() => clientesApi.listar().catch(() => []))
  /**
   * Si faltan folios de nota de crédito, se dice al elegir la venta, antes de
   * devolver el dinero. Si no se puede saber (un servidor anterior), no frena:
   * el servidor igual se niega a emitirla.
   */
  const foliosQ = useFetch<{ hayFolios: boolean } | null>(() => notasCreditoApi.folios().catch(() => null))
  const folios = { faltan: foliosQ.data?.hayFolios === false }
  // Una venta que no está emitida no admite nota de crédito (el backend la
  // rechaza), así que vale igual que si no existiera: se dice, no se elige.
  const traida = pedidaQ.data != null && sePuedeAnular(pedidaQ.data.estado) ? pedidaQ.data : null
  const [ventaId, setVentaId] = useState('')
  /** Lo escrito para encontrar la venta: el número de la boleta o lo que pagó. */
  const [busqueda, setBusqueda] = useState('')
  const [motivo, setMotivo] = useState('')
  /**
   * Cuánto se devuelve de cada línea, por id de línea, TAL COMO SE ESCRIBIÓ:
   * "0," a medio escribir tiene que poder quedarse en el campo. Arranca en la
   * cantidad completa (el caso más común sigue siendo anular todo), pero se
   * puede bajar o poner en cero: "me llevé seis cervezas y te devuelvo dos".
   */
  const [devolver, setDevolver] = useState<Record<string, string>>({})
  /** Lo que eligió la persona, y para qué venta: al cambiar de venta se vuelve a proponer. */
  const [formaElegida, setFormaElegida] = useState<{ ventaId: string; forma: FormaDevolucion } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  /**
   * SI LO DEVUELTO VUELVE AL ESTANTE (29-11-2026). Parte marcada, que es lo de
   * siempre. Desmarcada, lo que volvió roto o vencido va a merma y no al stock.
   */
  const [vuelveAlEstante, setVuelveAlEstante] = useState(true)
  /**
   * Los borradores que esta ventana creó y que la lista todavía no trae: si se
   * reintenta antes de que la lista se refresque, igual se reconocen.
   */
  const propios = useRef(new Map<string, BorradorGuardado>())

  const eleccion = elegirVenta<Venta>({
    elegida: ventaId,
    pedida: ventaInicial,
    recientes: emitidas,
    traida,
    cargando: ventasQ.loading || pedidaQ.loading,
    // La que el SII todavía no acepta o la que ya se devolvió entera no se
    // propone sola: son las dos que fallan siempre.
    sirve: (v) => porQueNoAdmiteNota(v, folios) === null,
  })
  const venta = eleccion.estado === 'elegida' ? eleccion.venta : null
  const bloqueo = venta ? porQueNoAdmiteNota(venta, folios) : null
  const saldo = venta ? saldoPorDevolver(venta) : 0

  /**
   * CON QUÉ SE PAGÓ LA VENTA, para proponer por dónde devolver la plata. El
   * medio viene solo en el detalle y no en la lista, así que se pide al elegir
   * la venta (la que llegó por la URL ya es el detalle).
   */
  const pagoQ = useFetch<Venta | null>(
    () =>
      venta === null || venta.medioPago !== undefined
        ? Promise.resolve(venta)
        : ventasApi.consultar(venta.id).catch(() => null),
    [venta?.id],
  )
  /** La venta con el medio de pago ya resuelto, que es lo que mira la devolución. */
  const ventaConPago = pagoQ.data?.id === venta?.id ? pagoQ.data : venta

  // Al cambiar de venta se reinicia la selección a "todo", salvo que ya se haya
  // devuelto una parte: ahí se parte de cero y se elige lo que queda.
  useEffect(() => {
    if (!venta) return
    const yaDevuelta = (venta.acreditado ?? 0) > 0
    setDevolver(Object.fromEntries(venta.lineas.map((l) => [l.id, yaDevuelta ? '0' : cantidadEnTexto(l.cantidad)])))
  }, [venta])

  const cantidades = Object.fromEntries(
    (venta?.lineas ?? []).map((l) => [l.id, leerCantidad(devolver[l.id] ?? '', true) ?? 0]),
  )
  const totalADevolver = (venta?.lineas ?? []).reduce((s, l) => s + montoQueSeDevuelve(l, cantidades[l.id] ?? 0), 0)
  const esParcial = !!venta && !devuelveTodo(venta, cantidades)
  const pasaElSaldo = !!venta && totalADevolver > saldo

  const cliente = venta ? (clientesQ.data ?? []).find((c) => c.id === venta.clienteId) : undefined
  const formas = formasDeDevolver(ventaConPago ?? {}, cliente)
  const formaDevolucion: FormaDevolucion =
    formaElegida !== null &&
    formaElegida.ventaId === venta?.id &&
    formas.opciones.some((o) => o.id === formaElegida.forma)
      ? formaElegida.forma
      : formas.porDefecto
  const opcionElegida = formas.opciones.find((o) => o.id === formaDevolucion) ?? formas.opciones[0]

  /**
   * DÓNDE SE HACE LA DEVOLUCIÓN, solo desde "Todos los locales". Se propone el
   * local de la venta (viene en el detalle) y se puede cambiar: el cliente pudo
   * haber comprado en un local y devolver en otro.
   */
  const [localElegido, setLocalElegido] = useState<{ ventaId: string; local: string } | null>(null)
  const localDeLaNota = !consolidado
    ? null
    : localElegido !== null && localElegido.ventaId === venta?.id
      ? localElegido.local
      : localPropuestoParaLaNota(ventaConPago?.sucursalId, abiertos)
  const faltaElLocal = consolidado && !localDeLaNota

  /**
   * ENCONTRAR LA VENTA ESCRIBIENDO. El desplegable traía trescientas ventas sin
   * orden claro; ahora va de la más nueva a la más vieja y se filtra por el
   * número de la boleta o por el monto, que es lo que el cliente recuerda.
   * Si calza una sola, queda elegida sin tener que abrir la lista.
   */
  const todasLasOpciones = opcionesDeVenta(emitidas, traida)
  const filtradas = ventasQueCalzan(todasLasOpciones, busqueda, venta?.id)

  function buscar(texto: string) {
    setBusqueda(texto)
    const r = ventasQueCalzan(todasLasOpciones, texto, venta?.id)
    if (r.unica !== null && r.unica.id !== venta?.id) {
      setVentaId(r.unica.id)
      setError(null)
    }
  }

  function cerrar() {
    propios.current.clear()
    setError(null)
    setBusqueda('')
    onClose()
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!venta) {
      setError('Elige sobre qué venta va la nota.')
      return
    }
    if (bloqueo) {
      setError(bloqueo)
      return
    }
    if (faltaElLocal) {
      setError('Elige en qué local se hace la devolución.')
      return
    }
    setError(null)
    setSaving(true)
    const pedido: PedidoDeNota = {
      comprobanteId: venta.id,
      // Anular es para devolver todo; una parte corrige los montos.
      CodigoReferenciaSii: codigoDeReferencia(venta, cantidades),
      motivo: motivo.trim() || (esParcial ? 'Devolución parcial' : 'Anulación de la venta'),
      formaDevolucion,
      lineas: lineasDeLaNota(venta, cantidades),
    }
    // Crear y emitir son DOS llamadas: si la segunda falla el borrador ya quedó
    // guardado. Se reusa SOLO si es lo mismo que se pide ahora; los intentos
    // anteriores de esta venta con otra cantidad u otra forma se descartan.
    let id: string
    try {
      // Los propios van aunque la lista ya no los traiga como borrador: si la
      // respuesta de emitir se perdió pero la nota salió, reintentar lo mismo
      // la reconoce (el servidor contesta la misma) en vez de hacer otra.
      const plan = queHacerConLosBorradores(
        borradoresDelLocal([...borradores, ...propios.current.values()], localDeLaNota),
        pedido,
      )
      for (const viejo of plan.descartar) {
        await notasCreditoApi.anular(viejo)
        propios.current.delete(viejo)
      }
      if (plan.descartar.length > 0) onBorradorGuardado()
      id =
        plan.reusar ??
        (await notasCreditoApi.crear({ ...pedido, fecha: new Date().toISOString() }, localDeLaNota)).id
      propios.current.set(id, { ...borradorDelPedido(id, pedido), ...(localDeLaNota ? { sucursalId: localDeLaNota } : {}) })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la nota')
      setSaving(false)
      return
    }
    try {
      await notasCreditoApi.emitir(id, localDeLaNota, { vuelveAlEstante })
    } catch (err) {
      // LA VENTANA SE QUEDA ABIERTA. Antes se cerraba igual que cuando sale
      // bien, y el cajero le decía al cliente que la devolución estaba hecha.
      const motivoDelError = (err instanceof Error ? err.message : 'No se pudo emitir').replace(/\.\s*$/, '')
      setError(
        `La nota de crédito no salió: ${motivoDelError}. Quedó guardada sin emitir: puedes reintentar acá mismo o descartarla desde la lista.`,
      )
      onBorradorGuardado()
      setSaving(false)
      return
    }
    propios.current.delete(id)
    setSaving(false)
    setVentaId('')
    setBusqueda('')
    setMotivo('')
    setVuelveAlEstante(true)
    toast('Nota de crédito emitida')
    onCreated()
  }

  return (
    <Modal open={open} onClose={cerrar} title="Nueva nota de crédito">
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-gris">
          Devuelve una venta entera o solo parte de ella.
        </p>
        {(eleccion.estado === 'elegida' || eleccion.estado === 'no-esta') && todasLasOpciones.length > 1 && (
          <Field label="Busca la venta">
            <Input
              value={busqueda}
              onChange={(e) => buscar(e.target.value)}
              placeholder="Número de la boleta o monto, por ejemplo 4500"
              inputMode="search"
            />
            {busqueda.trim() !== '' && (
              <span className="mt-1 block text-xs text-gris">
                {filtradas.calzan === 0
                  ? 'Ninguna venta calza con eso. Revisa el número o el monto.'
                  : filtradas.calzan === 1
                    ? 'Una venta calza: quedó elegida abajo.'
                    : `${filtradas.calzan} ventas calzan: elige la tuya abajo.`}
              </span>
            )}
          </Field>
        )}
        <ElegirLaVenta
          label="Venta a anular"
          eleccion={eleccion}
          opciones={filtradas.opciones}
          sinVentas={{
            message: 'No hay ventas emitidas',
            hint: 'La nota de crédito devuelve plata de un documento que el SII ya recibió.',
          }}
          aviso={avisoEnElDesplegable}
          onElegir={(id) => {
            setVentaId(id)
            setError(null)
          }}
        />
        {venta && bloqueo && <ErrorBox message={bloqueo} />}
        {venta && !bloqueo && (
          <div>
            <span className="mb-1 block text-xs font-medium text-gris">Qué se devuelve</span>
            {(venta.acreditado ?? 0) > 0 && (
              <p className="mb-2 text-sm text-gris">
                Ya se devolvieron {clp(venta.acreditado ?? 0)} de esta venta. Queda por devolver hasta {clp(saldo)}.
              </p>
            )}
            <div className="divide-y divide-linea rounded-lg border border-linea">
              {venta.lineas.map((l) => {
                const cant = cantidades[l.id] ?? 0
                const unitario = l.precioUnitarioBruto ?? l.precioUnitario
                const conDecimales = admiteDecimales(l)
                return (
                  <div key={l.id} className="flex items-center gap-2 px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <div className="line-clamp-2 text-sm [overflow-wrap:anywhere]">{l.descripcion}</div>
                      <div className="text-xs text-grisclaro">
                        vendido {cantidadConUnidad(l.cantidad, l.unidadMedida)} · {clp(unitario)} c/u
                        {(l.descuento ?? 0) > 0 && ` · descuento ${clp(l.descuento ?? 0)}`}
                      </div>
                    </div>
                    {/* Texto y no `type="number"`: el navegador frenaba 0,5 y
                        botaba la coma, así que lo vendido por kilo no se podía
                        devolver. Input crudo y no el componente `Input`: su
                        clase base es `w-full` y le gana a cualquier ancho. */}
                    <input
                      type="text"
                      inputMode={conDecimales ? 'decimal' : 'numeric'}
                      value={devolver[l.id] ?? ''}
                      onChange={(e) => {
                        const texto = e.target.value
                        const n = leerCantidad(texto, conDecimales)
                        if (n === null) return
                        // Nunca más de lo que se vendió: acreditar de más sería
                        // devolverle al cliente plata que no pagó.
                        const valor = n > l.cantidad ? cantidadEnTexto(l.cantidad) : texto
                        setDevolver((prev) => ({ ...prev, [l.id]: valor }))
                      }}
                      aria-label={`Cantidad a devolver de ${l.descripcion}`}
                      className="w-16 shrink-0 rounded-lg border border-linea py-1 text-center font-mono tabular-nums text-sm outline-none focus:border-acento"
                    />
                    <div className="min-w-[74px] shrink-0 whitespace-nowrap text-right font-mono tabular-nums text-sm">
                      {clp(montoQueSeDevuelve(l, cant))}
                    </div>
                  </div>
                )
              })}
            </div>
            <div className="mt-2 flex items-center justify-between text-sm">
              <button
                type="button"
                onClick={() =>
                  setDevolver(Object.fromEntries(venta.lineas.map((l) => [l.id, cantidadEnTexto(l.cantidad)])))
                }
                className="text-xs font-medium text-acento hover:underline"
              >
                Devolver todo
              </button>
              <span>
                <span className="text-gris">Se acredita </span>
                <span className="font-mono tabular-nums font-medium">{clp(totalADevolver)}</span>
                {esParcial && <span className="ml-1 text-xs text-gris">(parcial)</span>}
              </span>
            </div>
            {pasaElSaldo && (
              <p className="mt-1 text-sm text-error">
                Es más de lo que queda por devolver de esta venta ({clp(saldo)}).
              </p>
            )}
          </div>
        )}
        {venta && !bloqueo && venta.lineas.some((l) => l.productoId) && (
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={vuelveAlEstante}
              onChange={(e) => setVuelveAlEstante(e.target.checked)}
            />
            <span>
              Lo devuelto vuelve al estante
              <span className="block text-xs text-grisclaro">
                Desmárcalo si volvió roto o vencido: va a merma y no al stock.
              </span>
            </span>
          </label>
        )}
        {venta && !bloqueo && (
          <div>
            <span className="mb-1 block text-xs font-medium text-gris">Cómo se le devuelve</span>
            {formas.opciones.length > 1 ? (
              <div className="flex rounded-lg bg-white p-0.5 shadow-[0_0_0_1px_var(--color-linea)]">
                {formas.opciones.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    aria-pressed={formaDevolucion === o.id}
                    onClick={() => setFormaElegida({ ventaId: venta.id, forma: o.id })}
                    className={`flex-1 rounded-lg px-3 py-1.5 text-sm transition ${
                      formaDevolucion === o.id ? 'bg-bgsoft font-semibold text-tinta' : 'text-gris'
                    }`}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            ) : (
              <span className="block text-sm text-tinta">{opcionElegida.label}</span>
            )}
            <span className="mt-1 block text-xs text-grisclaro">{opcionElegida.ayuda}</span>
          </div>
        )}
        {venta && !bloqueo && consolidado && (
          <Field label="¿En qué local se hace la devolución?">
            <Select
              value={localDeLaNota ?? ''}
              onChange={(e) => setLocalElegido({ ventaId: venta.id, local: e.target.value })}
            >
              <option value="">Elige el local</option>
              {abiertos.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.nombre}
                  {l.id === ventaConPago?.sucursalId ? ' (donde se vendió)' : ''}
                </option>
              ))}
            </Select>
            <span className="mt-1 block text-xs text-grisclaro">
              Ahí vuelve la mercadería y de ahí sale la plata.
            </span>
          </Field>
        )}
        <Field label="Motivo">
          <Input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Devolución de mercadería" />
        </Field>
        {error && <ErrorBox message={error} />}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={cerrar}>
            Cancelar
          </Button>
          {/* Mientras no se sabe cómo se pagó, no se emite con la forma equivocada. */}
          <Button
            type="submit"
            disabled={
              saving ||
              venta === null ||
              bloqueo !== null ||
              totalADevolver <= 0 ||
              pasaElSaldo ||
              pagoQ.loading ||
              faltaElLocal
            }
          >
            {saving ? 'Emitiendo' : 'Emitir nota de crédito'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
