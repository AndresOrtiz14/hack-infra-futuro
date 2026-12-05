import { useMemo, useState, type FormEvent } from 'react'
import { cobroDeLaNota, notasDebitoApi, seCobraAlEmitir, type LineaND, type NotaDebito } from '../api/notas-debito'
import type { MedioPago } from '../api/caja'
import { ventasApi, type Venta } from '../api/ventas'
import { useEsConsolidado, useSucursal } from '../lib/sucursal'
import {
  borradoresDelLocal,
  localPropuestoParaLaNota,
  nombreDelLocal,
  type LocalConNombre,
} from '../lib/gastos-y-notas-por-local'
import { useFetch } from '../lib/useFetch'
import {
  borradorDeLaVenta,
  elegirVenta,
  opcionesDeVenta,
  origenesQueFaltan,
  ventasDeLasNotas,
  ventasParaNombrar,
  ventasQueSePuedenCorregir,
} from '../lib/notas'
import { ElegirLaVenta, ListaDeNotas } from '../components/Notas'
import { ventasQueCalzan } from '../lib/nota-sobre-que-venta'
import { useConfirmar } from '../components/Confirmar'
import { cantidad as cantidadConUnidad, clp, fecha as fechaFmt } from '../lib/format'
import { toast } from '../lib/toast'
import {
  EsqueletoDeTabla,
  Button,
  CampoPesos,
  ErrorBox,
  Field,
  Input,
  Loading,
  Modal,
  PageHeader,
  Select,
} from '../components/ui'
import { Ticket, imprimirTicket, type DatosTicket } from '../components/Ticket'
import { Historial } from '../components/Historial'
import { ENTIDADES } from '../lib/historial-de-cambios'
import { useAuth } from '../lib/auth'
import { cabeceraDelTicket } from '../lib/datos-negocio'
import { emisorApi, type Emisor } from '../api/emisor'
import { dteApi } from '../api/dte'
import { documentoDeOrigen } from '../lib/notas'
import { numeroDeNota } from '../lib/numero-de-nota'
import { papelDeLaNota } from '../lib/papel-de-la-nota'
import { origenEnPalabras } from '../lib/nota-sobre-que-venta'
import { emisorDelLocal, localParaElPapel } from '../lib/direccion-del-local'
import {
  lineasDeLaNotaDeDebito,
  renglonesQueCobran,
  totalDeLosRenglones,
  type RenglonDeNotaDeDebito,
} from '../lib/renglones-de-la-nota-de-debito'

/**
 * COBRAR DE MÁS SOBRE UN DOCUMENTO YA EMITIDO.
 *
 * Es el reverso de la nota de crédito, y la diferencia importa: la de crédito
 * devuelve plata de una venta y por eso tiene tope; esta COBRA algo nuevo
 * encima, así que no lo tiene. Los casos reales son tres: un interés por pagar
 * fuera de plazo, un flete que no se había cargado, y un precio que salió más
 * barato de lo que correspondía y el cliente aceptó corregir.
 *
 * Por eso los renglones NO se copian de la venta como en la nota de crédito: lo
 * que se cobra es un concepto nuevo, y se escribe a mano. Todo lo demás (la
 * lista, elegir la venta, descartar el borrador) es lo mismo y vive en
 * `lib/notas.ts` y `components/Notas.tsx`.
 */
export function NotasDebito() {
  const { data, loading, error, reload } = useFetch<NotaDebito[]>(() => notasDebitoApi.listar())
  // Para poder decir SOBRE QUÉ venta es cada nota: el listado trae el id, y un
  // uuid no le dice nada a nadie.
  const ventasQ = useFetch<Venta[]>(() => ventasParaNombrar())
  /**
   * Y las viejas que no están entre esas, traídas de a una por id: si no, la
   * nota sobre una venta que ya salió de las recientes muestra un guión donde
   * va el documento de origen. La consulta se rehace solo cuando cambia QUÉ
   * falta, no en cada recarga de la lista.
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
  /** La nota que se está mirando, para verla y reimprimir su papel, como la de crédito (24-10-2026). */
  const [verId, setVerId] = useState<string | null>(null)
  /** El borrador sobre una venta al contado que se va a emitir y cobrar: falta elegir con qué paga. */
  const [porCobrar, setPorCobrar] = useState<NotaDebito | null>(null)
  // El cuadro de la aplicación, como en Notas de crédito: la ventanita del
  // navegador decía "Aceptar" y no qué pasaba al apretarlo.
  const { confirmar, dialogo } = useConfirmar()
  /**
   * EN "TODOS LOS LOCALES", COMO EN LAS NOTAS DE CRÉDITO: cada nota dice de qué
   * local es, la nueva pide elegir dónde se hace, y el borrador se emite parado
   * en su local (el servidor no la hace ni la emite desde "Todos los locales").
   */
  const { local } = useSucursal()
  const consolidado = useEsConsolidado()
  const locales: LocalConNombre[] = local?.disponibles ?? []
  const abiertos = (local?.disponibles ?? []).filter((l) => l.activa)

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
        title="Notas de débito"
        subtitle="Cobran de más sobre una venta ya emitida: un interés, un flete, una diferencia de precio."
        action={<Button onClick={() => setModal(true)}>+ Nueva nota de débito</Button>}
      />

      {dialogo}
      {loading && <EsqueletoDeTabla />}
      {error && <ErrorBox message={error} />}

      {data && (
        <ListaDeNotas
          notas={data}
          ventas={ventasDeLaLista}
          trabajando={trabajando}
          vacio={{
            message: 'Todavía no hiciste notas de débito.',
            hint: 'Se usan para cobrar algo que quedó fuera de una venta ya emitida, como un interés por mora o un flete.',
            accion: { texto: 'Hacer una nota de débito', onClick: () => setModal(true) },
          }}
          onEmitir={(n) => {
            // Sobre una venta al contado se cobra al emitirla: primero se elige con qué paga.
            const nota = (data ?? []).find((x) => x.id === n.id)
            const venta = ventasDeLaLista.find((v) => v.id === nota?.comprobanteId)
            if (nota !== undefined && seCobraAlEmitir(venta)) {
              setPorCobrar(nota)
              return
            }
            void accion(n.id, () => notasDebitoApi.emitir(n.id, consolidado ? n.sucursalId : undefined), 'Nota de débito emitida')
          }}
          nombrarLocal={consolidado ? (n) => nombreDelLocal(n.sucursalId, locales) : undefined}
          onVer={(n) => setVerId(n.id)}
          nombrarOrigen={origenEnPalabras}
          onDescartar={(n) => {
            void (async () => {
              const sigue = await confirmar({
                titulo: '¿Descartar el borrador?',
                texto: 'La nota se borra y la venta queda como está. No se cobra nada.',
                boton: 'Sí, descartar',
                peligro: true,
              })
              if (sigue) await accion(n.id, () => notasDebitoApi.anular(n.id), 'Borrador descartado')
            })()
          }}
        />
      )}

      {verId !== null && <VerLaNotaDeDebito id={verId} ventas={ventasDeLaLista} onClose={() => setVerId(null)} />}

      {porCobrar !== null && (
        <EmitirYCobrar
          nota={porCobrar}
          venta={ventasDeLaLista.find((v) => v.id === porCobrar.comprobanteId) ?? null}
          local={consolidado ? (porCobrar.sucursalId ?? null) : null}
          onClose={() => setPorCobrar(null)}
          onListo={() => {
            setPorCobrar(null)
            reload()
          }}
        />
      )}

      {modal && (
        <NuevaNDModal
          borradores={(data ?? []).filter((nd) => nd.estado === 'borrador')}
          consolidado={consolidado}
          abiertos={abiertos}
          onClose={() => setModal(false)}
          onCreated={() => {
            setModal(false)
            reload()
          }}
        />
      )}
    </div>
  )
}

/**
 * UNA NOTA DE DÉBITO YA EMITIDA, ABIERTA (24-10-2026), como la de crédito: qué
 * se cobró, sobre qué venta, quién la hizo, y el papel para reimprimir. Antes
 * la fila no tenía nada que tocar y el cliente que pedía su copia se iba sin
 * ella.
 */
function VerLaNotaDeDebito({ id, ventas, onClose }: { id: string; ventas: Venta[]; onClose: () => void }) {
  const { config } = useAuth()
  const notaQ = useFetch<NotaDebito>(() => notasDebitoApi.consultar(id), [id])
  const emisorQ = useFetch<Emisor | null>(() => emisorApi.get())
  const { local } = useSucursal()
  const [ticket, setTicket] = useState<DatosTicket | null>(null)
  const [imprimiendo, setImprimiendo] = useState(false)
  const nota = notaQ.data
  const origen = nota?.comprobanteId ? documentoDeOrigen(nota.comprobanteId, ventas) : ''
  const origenEnPantalla = nota?.comprobanteId ? origenEnPalabras(nota.comprobanteId, ventas) : ''

  async function imprimir() {
    if (!nota) return
    setImprimiendo(true)
    try {
      // El folio y el timbre se le preguntan a fiscal, igual que en la de crédito.
      const papel = await dteApi.paraElPapel(nota.id, { intentos: 1 })
      setTicket({
        ...cabeceraDelTicket(config),
        emisor: emisorDelLocal(emisorQ.data ?? null, localParaElPapel(local)),
        ...papelDeLaNota(nota, {
          documentoDeOrigen: origen,
          tipoDte: papel.tipoDte,
          folio: papel.folio,
          timbrePng: papel.timbrePng,
          tipo: 'debito',
        }),
      })
      imprimirTicket()
    } catch {
      toast('No pudimos armar el papel de la nota. Prueba de nuevo.', 'error')
    } finally {
      setImprimiendo(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={nota ? `Nota de débito ${numeroDeNota(nota.correlativo)}` : 'Nota de débito'}
      ancho="lg"
    >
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
              <span>Se cobró</span>
              <span className="font-mono tabular-nums">{clp(nota.totales?.total ?? 0)}</span>
            </div>
          </div>

          {/* Quién la emitió o la anuló, y en qué local. */}
          <Historial entidad={ENTIDADES.notaDebito} objetoId={nota.id} />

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

/** Los medios con que se cobra la nota, como en el mostrador. */
const MEDIOS_DE_LA_NOTA: Array<{ valor: MedioPago; nombre: string }> = [
  { valor: 'efectivo', nombre: 'Efectivo' },
  { valor: 'debito', nombre: 'Débito' },
  { valor: 'credito', nombre: 'Crédito' },
  { valor: 'transferencia', nombre: 'Transferencia' },
]

/** "¿Con qué te paga?": lo que se elige para cobrar la nota sobre una venta al contado. */
function ConQuePaga({ medio, onCambiar }: { medio: MedioPago; onCambiar: (m: MedioPago) => void }) {
  return (
    <Field label="¿Con qué te paga?">
      <Select value={medio} onChange={(e) => onCambiar(e.target.value as MedioPago)}>
        {MEDIOS_DE_LA_NOTA.map((m) => (
          <option key={m.valor} value={m.valor}>
            {m.nombre}
          </option>
        ))}
      </Select>
      <span className="mt-1 block text-xs text-grisclaro">
        La venta se pagó al contado: lo de más se cobra ahora y entra a la caja, no queda como deuda.
      </span>
    </Field>
  )
}

/**
 * Emite la nota y la cobra contra ella misma. Si el cobro no entra (se cortó
 * la conexión), la nota ya está emitida y queda en el fiado del cliente, para
 * cobrarla desde ahí: se dice, no se esconde.
 */
async function emitirYCobrar(datos: {
  notaId: string
  clienteId: string
  medio: MedioPago
  local: string | null
  /** Lo de más, por si la nota no se puede volver a leer. */
  totalEstimado: number
}): Promise<'cobrada' | 'sin-cobro'> {
  await notasDebitoApi.emitir(datos.notaId, datos.local)
  try {
    const nota = await notasDebitoApi.consultar(datos.notaId).catch(() => null)
    const total = nota?.totales?.total ?? datos.totalEstimado
    await notasDebitoApi.cobrar(
      cobroDeLaNota({ notaId: datos.notaId, clienteId: datos.clienteId, total, medioPago: datos.medio }),
      datos.local,
    )
    return 'cobrada'
  } catch {
    return 'sin-cobro'
  }
}

const AVISO_SIN_COBRO =
  'La nota se emitió, pero el cobro no entró a la caja. Quedó en el fiado del cliente: cóbrala desde ahí.'

function EmitirYCobrar({
  nota,
  venta,
  local,
  onClose,
  onListo,
}: {
  nota: NotaDebito
  venta: Venta | null
  local: string | null
  onClose: () => void
  onListo: () => void
}) {
  const [medio, setMedio] = useState<MedioPago>('efectivo')
  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const total = nota.totales?.total ?? 0

  async function confirmar() {
    if (!venta) return
    setTrabajando(true)
    setError(null)
    try {
      const r = await emitirYCobrar({ notaId: nota.id, clienteId: venta.clienteId, medio, local, totalEstimado: total })
      if (r === 'cobrada') toast(`Nota de débito emitida y cobrada · ${clp(total)}`)
      else toast(AVISO_SIN_COBRO, 'error')
      onListo()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo emitir')
    } finally {
      setTrabajando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title="Emitir y cobrar la nota de débito">
      <div className="space-y-3">
        <div className="flex items-baseline justify-between">
          <span className="font-medium">Se cobra de más</span>
          <span className="font-mono tabular-nums text-2xl font-semibold">{clp(total)}</span>
        </div>
        <ConQuePaga medio={medio} onCambiar={setMedio} />
        {error !== null && <ErrorBox message={error} />}
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="button" onClick={() => void confirmar()} disabled={trabajando || !venta}>
            {trabajando ? 'Emitiendo' : 'Emitir y cobrar'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

type Renglon = RenglonDeNotaDeDebito

const RENGLON_VACIO: Renglon = { descripcion: '', monto: '', tasaIva: '19' }

/** Los motivos de verdad, para no tener que escribirlos cada vez. */
const MOTIVOS = ['Interés por mora', 'Flete no cobrado', 'Diferencia de precio', 'Otro']

function NuevaNDModal({
  borradores,
  consolidado,
  abiertos,
  onClose,
  onCreated,
}: {
  /** Notas ya creadas y sin emitir, para no apilar duplicados al reintentar. */
  borradores: NotaDebito[]
  /** Mirando "Todos los locales": hay que elegir en qué local se hace la nota. */
  consolidado: boolean
  /** Los locales abiertos, para elegir dónde se hace. */
  abiertos: LocalConNombre[]
  onClose: () => void
  onCreated: () => void
}) {
  // Solo sobre ventas que el SII ya vio: recargar un borrador no tiene sentido.
  const ventasQ = useFetch<Venta[]>(() => ventasQueSePuedenCorregir())
  const emitidas = useMemo(() => ventasQ.data ?? [], [ventasQ.data])
  const [ventaId, setVentaId] = useState('')
  /** Lo escrito para encontrar la venta: el número del documento o lo que pagó. */
  const [busqueda, setBusqueda] = useState('')
  const [motivo, setMotivo] = useState(MOTIVOS[0])
  const [motivoLibre, setMotivoLibre] = useState('')
  const [renglones, setRenglones] = useState<Renglon[]>([{ ...RENGLON_VACIO }])
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  /** Con qué paga lo de más, cuando la venta fue al contado (ver `seCobraAlEmitir`). */
  const [medio, setMedio] = useState<MedioPago>('efectivo')

  const eleccion = elegirVenta<Venta>({
    elegida: ventaId,
    recientes: emitidas,
    cargando: ventasQ.loading,
  })
  const venta = eleccion.estado === 'elegida' ? eleccion.venta : null

  /**
   * EN QUÉ LOCAL SE HACE, solo desde "Todos los locales". Se propone el local
   * de la venta (viene en su detalle, que se pide solo en ese caso) y se puede
   * cambiar. Parado en un local, la nota queda en ese local sin preguntar.
   */
  const detalleQ = useFetch<Venta | null>(
    () => (consolidado && venta ? ventasApi.consultar(venta.id).catch(() => null) : Promise.resolve(null)),
    [consolidado, venta?.id],
  )
  const localDeLaVenta = detalleQ.data?.id === venta?.id ? detalleQ.data?.sucursalId : undefined
  const [localElegido, setLocalElegido] = useState<{ ventaId: string; local: string } | null>(null)
  const localDeLaNota = !consolidado
    ? null
    : localElegido !== null && localElegido.ventaId === venta?.id
      ? localElegido.local
      : localPropuestoParaLaNota(localDeLaVenta, abiertos)
  const faltaElLocal = consolidado && !localDeLaNota

  /**
   * ENCONTRAR LA VENTA ESCRIBIENDO, igual que en Notas de crédito. Con cientos
   * de ventas el desplegable solo no servía: había que bajar a ojo hasta dar con
   * la del flete. Ahora va de la más nueva a la más vieja y se filtra por el
   * número del documento o por el monto, que es lo que uno recuerda. Si calza
   * una sola, queda elegida sin abrir la lista.
   */
  const todasLasOpciones = opcionesDeVenta(emitidas)
  const filtradas = ventasQueCalzan(todasLasOpciones, busqueda, venta?.id)

  function buscar(texto: string) {
    setBusqueda(texto)
    const r = ventasQueCalzan(todasLasOpciones, texto, venta?.id)
    if (r.unica !== null && r.unica.id !== venta?.id) {
      setVentaId(r.unica.id)
      setError(null)
    }
  }

  const total = totalDeLosRenglones(renglones)
  const textoMotivo = motivo === 'Otro' ? motivoLibre.trim() : motivo
  const completo = !!venta && textoMotivo !== '' && renglonesQueCobran(renglones).length > 0

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!venta) {
      setError('Elige sobre qué venta va la nota.')
      return
    }
    if (faltaElLocal) {
      setError('Elige en qué local se hace la nota.')
      return
    }
    setError(null)
    setSaving(true)
    try {
      const lineas: LineaND[] = lineasDeLaNotaDeDebito(renglones)

      // Crear y emitir son DOS llamadas: si la segunda falla (sin CAF falla
      // siempre) el borrador ya quedó guardado, y reintentar crearía uno nuevo
      // cada vez. Si ya hay uno para esta venta, se reusa.
      // Solo los borradores del local donde se va a hacer: uno de otro local el
      // servidor no lo emite desde acá.
      const existente = borradorDeLaVenta(borradoresDelLocal(borradores, localDeLaNota), venta.id)
      const id =
        existente?.id ??
        (
          await notasDebitoApi.crear({
            comprobanteId: venta.id,
            // El recargo corrige los MONTOS del documento, no lo anula.
            CodigoReferenciaSii: 'corrige_montos',
            motivo: textoMotivo,
            fecha: new Date().toISOString(),
            lineas,
          }, localDeLaNota)
        ).id
      try {
        if (seCobraAlEmitir(venta)) {
          // Venta al contado: se emite y se cobra ahí mismo, no queda como deuda.
          const r = await emitirYCobrar({
            notaId: id,
            clienteId: venta.clienteId,
            medio,
            local: localDeLaNota,
            totalEstimado: total,
          })
          if (r === 'sin-cobro') toast(AVISO_SIN_COBRO, 'error')
          else toast(`Nota de débito emitida y cobrada · ${clp(total)}`)
        } else {
          await notasDebitoApi.emitir(id, localDeLaNota)
        }
      } catch (err) {
        setError(
          `${err instanceof Error ? err.message : 'No se pudo emitir'}. La nota quedó como borrador: reinténtalo desde la lista.`,
        )
        onCreated()
        return
      }
      onCreated()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open onClose={onClose} title="Nueva nota de débito">
      <form onSubmit={submit} className="space-y-3">
        {eleccion.estado === 'elegida' && todasLasOpciones.length > 1 && (
          <Field label="Busca la venta">
            <Input
              value={busqueda}
              onChange={(e) => buscar(e.target.value)}
              placeholder="Número del documento o monto, por ejemplo 4500"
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
          label="Sobre qué venta"
          eleccion={eleccion}
          opciones={filtradas.opciones}
          sinVentas={{
            message: 'No hay ventas emitidas',
            hint: 'La nota de débito cobra sobre un documento que el SII ya recibió.',
          }}
          onElegir={(id) => {
            setVentaId(id)
            setError(null)
          }}
        />

        {venta && (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Motivo">
                <Select value={motivo} onChange={(e) => setMotivo(e.target.value)}>
                  {MOTIVOS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </Select>
              </Field>
              {motivo === 'Otro' && (
                <Field label="Cuál">
                  <Input
                    value={motivoLibre}
                    onChange={(e) => setMotivoLibre(e.target.value)}
                    placeholder="Recargo por horario especial"
                  />
                </Field>
              )}
            </div>

            {consolidado && (
              <Field label="¿En qué local se hace la nota?">
                <Select
                  value={localDeLaNota ?? ''}
                  onChange={(e) => setLocalElegido({ ventaId: venta.id, local: e.target.value })}
                >
                  <option value="">Elige el local</option>
                  {abiertos.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.nombre}
                      {l.id === localDeLaVenta ? ' (donde se vendió)' : ''}
                    </option>
                  ))}
                </Select>
                <span className="mt-1 block text-xs text-grisclaro">Ahí queda la nota y ahí se cobra lo de más.</span>
              </Field>
            )}

            <div className="space-y-2">
              {renglones.map((r, i) => (
                <div key={i} className="grid grid-cols-12 items-end gap-2">
                  <div className="col-span-7">
                    <Input
                      value={r.descripcion}
                      onChange={(e) =>
                        setRenglones((prev) =>
                          prev.map((x, j) => (j === i ? { ...x, descripcion: e.target.value } : x)),
                        )
                      }
                      aria-label="Qué se cobra"
                      placeholder="Interés por 15 días de mora"
                    />
                  </div>
                  <div className="col-span-4">
                    <CampoPesos
                      value={r.monto}
                      onChange={(digitos) =>
                        setRenglones((prev) => prev.map((x, j) => (j === i ? { ...x, monto: digitos } : x)))
                      }
                      aria-label="Monto"
                      placeholder="Monto"
                    />
                  </div>
                  <div className="col-span-1 text-right">
                    {renglones.length > 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => setRenglones((p) => p.filter((_, j) => j !== i))}
                      >
                        ×
                      </Button>
                    )}
                  </div>
                </div>
              ))}
              <Button
                type="button"
                variant="ghost"
                onClick={() => setRenglones((p) => [...p, { ...RENGLON_VACIO }])}
              >
                + Otro concepto
              </Button>
            </div>

            <div className="flex items-baseline justify-between border-t border-linea pt-3">
              <span className="font-medium">Se cobra de más</span>
              <span className="font-mono tabular-nums text-2xl font-semibold">{clp(total)}</span>
            </div>
            {seCobraAlEmitir(venta) ? (
              <ConQuePaga medio={medio} onCambiar={setMedio} />
            ) : (
              venta.formaPago === 'credito' && (
                <p className="text-xs text-grisclaro">La venta fue fiada: lo de más se suma a lo que debe el cliente.</p>
              )
            )}
            <p className="text-xs text-grisclaro">
              La nota de débito no tiene tope: a diferencia de la de crédito, no devuelve plata de la
              venta sino que cobra algo nuevo encima.
            </p>
          </>
        )}

        {error !== null && <ErrorBox message={error} />}
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={saving || !completo || faltaElLocal}>
            {saving ? 'Emitiendo' : seCobraAlEmitir(venta) ? 'Emitir y cobrar' : 'Emitir nota de débito'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
