import { useMemo, useRef, useState, type FormEvent } from 'react'
import { intentoPara, type IntentoDeGuardado } from '../lib/intento-de-guardado'
import {
  serviciosApi,
  type ResumenDeServicios,
  type SaldoConCompania,
  type ServicioDeTerceros,
  type TipoComision,
} from '../api/servicios'
import { AutorizarConClave } from '../components/AutorizarConClave'
import { cajaApi, type Cuenta, type DestinoPorMedio } from '../api/caja'
import { cuentaParaMedio, cuentasParaPagar, ordenarCuentas } from '../lib/cuenta-sugerida'
import { useFetch } from '../lib/useFetch'
import { useAuth } from '../lib/auth'
import { puedeVer } from '../lib/permisos'
import { toast } from '../lib/toast'
import { clp, fechaHora, porcentaje } from '../lib/format'
import { comisionParaGuardar } from '../lib/comision-de-servicio'
import { MOTIVOS_DEL_PAGO_DE_MAS, elPagoPideClave, textoDelPagoDeMas } from '../lib/pago-a-compania'
import {
  Badge,
  Button,
  CampoCantidad,
  CampoPesos,
  Card,
  EmptyState,
  Field,
  Input,
  Loading,
  Modal,
  PageHeader,
  Select,
} from '../components/ui'

/**
 * RECARGAS Y PAGO DE CUENTAS.
 *
 * Plata que pasa por la caja y NO es venta del negocio: el cliente deja $5.000
 * para cargar el celular y casi todo eso es de la compañía. Lo único que gana
 * el almacén es la comisión.
 *
 * Antes la única forma de anotarlo era cargarlo como una venta, y eso le
 * declaraba al SII IVA por plata ajena todos los meses, además de inflar
 * "cuánto vendí" hasta que el margen dejaba de significar nada.
 */
export function Servicios() {
  const { user, config } = useAuth()
  /**
   * QUIÉN ADMINISTRA Y QUIÉN SOLO ANOTA (#36 de la lista del 29-11). La cajera
   * entra con el permiso de Vender: ve los servicios y anota la recarga. Crear
   * servicios, cambiar comisiones, lo de hoy y pagarle a la compañía son de
   * quien tiene Recargas (el servidor tampoco se los deja).
   */
  const administra = puedeVer(user, 'servicios_terceros', config?.modulosActivos)
  const serviciosQ = useFetch<ServicioDeTerceros[]>(() => serviciosApi.listar())
  const cuentasQ = useFetch<Cuenta[]>(() => cajaApi.cuentas())
  const [creando, setCreando] = useState(false)
  const [atendiendo, setAtendiendo] = useState<ServicioDeTerceros | null>(null)
  /** El servicio cuya comisión se corrige. */
  const [corrigiendo, setCorrigiendo] = useState<ServicioDeTerceros | null>(null)
  /** La operación mal anotada que se anula (clave de administrador). */
  const [anulando, setAnulando] = useState<ResumenDeServicios['detalle'][number] | null>(null)
  /** "Le pagué a la compañía". */
  const [pagando, setPagando] = useState<SaldoConCompania | null>(null)
  /**
   * LO QUE SE LE DEBE A CADA COMPAÑÍA, acumulado y no solo lo de hoy: lo del
   * día anterior que no se pagó desaparecía de la vista. Con un servidor de
   * antes no existe y no se muestra.
   */
  const saldosQ = useFetch<SaldoConCompania[] | null>(
    () => (administra ? serviciosApi.saldos().catch(() => null) : Promise.resolve(null)),
    [administra],
  )

  /** El día de hoy, que es el que le importa al que está en el mostrador. */
  const hoy = useMemo(() => {
    const desde = new Date()
    desde.setHours(0, 0, 0, 0)
    const hasta = new Date()
    hasta.setHours(23, 59, 59, 999)
    return { desde: desde.toISOString(), hasta: hasta.toISOString() }
  }, [])
  const resumenQ = useFetch<ResumenDeServicios | null>(
    () => (administra ? serviciosApi.resumen(hoy.desde, hoy.hasta) : Promise.resolve(null)),
    [hoy.desde, administra],
  )

  if (serviciosQ.loading) return <Loading />

  const servicios = serviciosQ.data ?? []
  const activos = servicios.filter((s) => s.activo)
  const cuentas = (cuentasQ.data ?? []).filter((c) => c.activa)
  const resumen = resumenQ.data

  async function cambiarEstado(servicio: ServicioDeTerceros) {
    try {
      await serviciosApi.cambiarEstado(servicio.id, !servicio.activo)
      serviciosQ.reload()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo cambiar', 'error')
    }
  }

  return (
    <div>
      <PageHeader
        title="Recargas y cuentas"
        subtitle="La plata entra a la caja, pero no es una venta: lo tuyo es la comisión."
        action={
          administra ? (
            <Button variant="ghost" onClick={() => setCreando(true)}>
              + Nuevo servicio
            </Button>
          ) : undefined
        }
      />

      {/* LO DEL DÍA, arriba de todo: es lo que el comerciante mira antes de
          gastarse la plata que tiene en la mano. */}
      {resumen !== null && resumen !== undefined && resumen.recibido > 0 && (
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Card className="p-4">
            <div className="text-xs uppercase tracking-wide text-grisclaro">Pasó por la caja</div>
            <div className="mt-1 font-mono tabular-nums text-2xl font-medium">{clp(resumen.recibido)}</div>
          </Card>
          <Card className="p-4">
            <div className="text-xs uppercase tracking-wide text-grisclaro">Ganaste</div>
            <div className="mt-1 font-mono tabular-nums text-2xl font-medium text-acento">
              {clp(resumen.comision)}
            </div>
          </Card>
          <Card className="p-4">
            <div className="text-xs uppercase tracking-wide text-grisclaro">Hay que rendir</div>
            <div className="mt-1 font-mono tabular-nums text-2xl font-medium">{clp(resumen.aRendir)}</div>
            <div className="mt-0.5 text-xs text-grisclaro">no es plata tuya</div>
          </Card>
        </div>
      )}

      {(saldosQ.data ?? []).length > 0 && (
        <Card className="mb-4">
          <div className="border-b border-linea px-4 py-3 text-sm font-medium text-gris">
            Lo que le debes a cada compañía
          </div>
          <div className="divide-y divide-linea">
            {(saldosQ.data ?? []).map((saldo) => (
              <div key={saldo.servicioId} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                <div>
                  <div className="text-sm">{saldo.nombre}</div>
                  <div className="text-xs text-grisclaro">
                    cobrado para ella {clp(saldo.aRendir)} · ya pagado {clp(saldo.rendido)}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className={`font-mono tabular-nums text-lg ${saldo.saldo > 0 ? 'font-medium' : 'text-gris'}`}>
                    {clp(saldo.saldo)}
                  </span>
                  {saldo.saldo > 0 && (
                    <Button variant="ghost" onClick={() => setPagando(saldo)}>
                      Le pagué
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {activos.length === 0 ? (
        <Card>
          <EmptyState
            message="Todavía no hay servicios."
            hint={
              administra
                ? 'Los típicos son la recarga de celular y el pago de cuentas.'
                : 'Los servicios los agrega el administrador.'
            }
            accion={administra ? { texto: 'Agregar el primer servicio', onClick: () => setCreando(true) } : undefined}
          />
        </Card>
      ) : (
        <div className="mb-4 flex flex-wrap gap-2">
          {activos.map((s) => (
            <button
              key={s.id}
              onClick={() => setAtendiendo(s)}
              className="rounded-lg border border-linea bg-white px-4 py-3 text-left transition hover:border-acento"
            >
              <div className="text-sm font-medium">{s.nombre}</div>
              <div className="text-xs text-grisclaro">
                {s.tipoComision === 'porcentaje' ? `${porcentaje(s.valor)} de comisión` : `${clp(s.valor)} fijo`}
              </div>
            </button>
          ))}
        </div>
      )}

      {administra && (
      <Card>
        <div className="border-b border-linea px-4 py-3 text-sm font-medium text-gris">
          Lo de hoy
        </div>
        {resumen === null || resumen === undefined || resumen.detalle.length === 0 ? (
          <EmptyState message="Todavía no hay movimientos hoy." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-linea text-left text-xs uppercase tracking-wide text-grisclaro">
                  <th className="px-4 py-2.5 font-medium">Servicio</th>
                  <th className="px-4 py-2.5 font-medium">Referencia</th>
                  <th className="px-4 py-2.5 text-right font-medium">Recibido</th>
                  <th className="px-4 py-2.5 text-right font-medium">Tuyo</th>
                  <th className="px-4 py-2.5 font-medium">Cuándo</th>
                  <th className="px-4 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {resumen.detalle.map((o) => (
                  <tr key={o.id} className={`border-b border-linea last:border-0 ${o.anulada ? 'text-grisclaro' : ''}`}>
                    <td className="px-4 py-2.5">
                      <span className={o.anulada ? 'line-through' : ''}>{o.servicio}</span>
                      {o.anulada && <div className="text-xs">Anulada: {o.motivoAnulacion ?? ''}</div>}
                    </td>
                    <td className="px-4 py-2.5 font-mono tabular-nums text-xs">{o.referencia ?? ''}</td>
                    <td className={`px-4 py-2.5 text-right font-mono tabular-nums ${o.anulada ? 'line-through' : ''}`}>
                      {clp(o.recibido)}
                    </td>
                    <td className={`px-4 py-2.5 text-right font-mono tabular-nums ${o.anulada ? 'line-through' : 'text-acento'}`}>
                      {clp(o.comision)}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-gris">{fechaHora(o.fecha)}</td>
                    <td className="px-4 py-2.5 text-right">
                      {/* La operación mal anotada se anula con la clave de un
                          administrador: antes no había cómo, y el arqueo y lo
                          que hay que rendir quedaban mal para siempre. */}
                      {o.anulada === false && (
                        <Button variant="ghost" onClick={() => setAnulando(o)}>
                          Anular
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      )}

      {administra && servicios.length > 0 && (
        <Card className="mt-4">
          <div className="border-b border-linea px-4 py-3 text-sm font-medium text-gris">
            Servicios que atiendes
          </div>
          <div className="divide-y divide-linea">
            {servicios.map((s) => (
              <div key={s.id} className="flex items-center justify-between px-4 py-2.5">
                <div>
                  <div className="text-sm">{s.nombre}</div>
                  <div className="text-xs text-grisclaro">
                    {s.tipoComision === 'porcentaje'
                      ? `${porcentaje(s.valor)} de comisión`
                      : `${clp(s.valor)} fijo`}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  {!s.activo && <Badge>apagado</Badge>}
                  <button
                    onClick={() => setCorrigiendo(s)}
                    className="min-h-11 text-sm text-gris hover:text-tinta hover:underline"
                  >
                    Cambiar comisión
                  </button>
                  <button
                    onClick={() => void cambiarEstado(s)}
                    className="text-sm text-gris hover:text-tinta hover:underline"
                  >
                    {s.activo ? 'Apagar' : 'Prender'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {creando && (
        <NuevoServicio
          onClose={() => setCreando(false)}
          onCreado={() => {
            setCreando(false)
            serviciosQ.reload()
          }}
        />
      )}

      {corrigiendo !== null && (
        <NuevoServicio
          servicio={corrigiendo}
          onClose={() => setCorrigiendo(null)}
          onCreado={() => {
            setCorrigiendo(null)
            serviciosQ.reload()
          }}
        />
      )}

      {anulando !== null && (
        <AutorizarConClave
          titulo="Anular la operación"
          texto={`${anulando.servicio} por ${clp(anulando.recibido)}. La plata sale de la caja y deja de contar para lo que hay que rendir. Queda en la bitácora.`}
          motivos={['Se anotó mal el monto', 'No se hizo la recarga', 'Se anotó dos veces']}
          boton="Anular la operación"
          onAutorizar={async (motivo, clave) => {
            await serviciosApi.anular(anulando.id, { motivo, clave })
            toast('La operación quedó anulada')
            resumenQ.reload()
            saldosQ.reload()
          }}
          onClose={() => setAnulando(null)}
        />
      )}

      {pagando !== null && (
        <PagoACompania
          saldo={pagando}
          cuentas={cuentas}
          onClose={() => setPagando(null)}
          onListo={() => {
            setPagando(null)
            saldosQ.reload()
          }}
        />
      )}

      {atendiendo !== null && (
        <AtenderServicio
          servicio={atendiendo}
          cuentas={cuentas}
          onClose={() => setAtendiendo(null)}
          onListo={() => {
            setAtendiendo(null)
            resumenQ.reload()
            saldosQ.reload()
          }}
        />
      )}
    </div>
  )
}

/**
 * Alta de un servicio, o corregir el que ya existe: las compañías cambian lo
 * que pagan, y antes la única salida era apagar el servicio y crear otro igual.
 * Lo ya anotado no cambia: cada operación guardó su comisión.
 */
function NuevoServicio({
  servicio,
  onClose,
  onCreado,
}: {
  servicio?: ServicioDeTerceros
  onClose: () => void
  onCreado: () => void
}) {
  const [nombre, setNombre] = useState(servicio?.nombre ?? '')
  const [tipoComision, setTipoComision] = useState<TipoComision>(servicio?.tipoComision ?? 'porcentaje')
  const [valor, setValor] = useState(String(servicio?.valor ?? '5'))
  const [guardando, setGuardando] = useState(false)

  async function guardar(e: FormEvent) {
    e.preventDefault()
    const comision = comisionParaGuardar(tipoComision, valor)
    if (comision === null) {
      toast('Escribe la comisión con números, por ejemplo 2,5', 'error')
      return
    }
    setGuardando(true)
    try {
      const datos = { nombre, tipoComision, valor: comision }
      if (servicio === undefined) await serviciosApi.crear(datos)
      else await serviciosApi.corregir(servicio.id, datos)
      toast(servicio === undefined ? 'Servicio guardado' : 'Comisión corregida. Lo ya anotado no cambia.')
      onCreado()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo guardar', 'error')
      setGuardando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={servicio === undefined ? 'Nuevo servicio' : `Comisión de ${servicio.nombre}`}>
      <form onSubmit={guardar} className="space-y-4">
        <Field label="Cómo se llama">
          <Input
            autoFocus
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            placeholder="Recarga Entel"
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Cómo te pagan">
            <Select
              value={tipoComision}
              onChange={(e) => setTipoComision(e.target.value as TipoComision)}
            >
              <option value="porcentaje">Un porcentaje</option>
              <option value="fijo">Un monto fijo</option>
            </Select>
          </Field>
          <Field label={tipoComision === 'porcentaje' ? 'Porcentaje' : 'Pesos por operación'}>
            {/* El porcentaje admite coma ("2,5"); los pesos, el punto de miles ("1.000"). */}
            {tipoComision === 'porcentaje' ? (
              <CampoCantidad value={valor} onChange={setValor} />
            ) : (
              <CampoPesos value={valor} onChange={setValor} />
            )}
          </Field>
        </div>
        <p className="text-xs text-grisclaro">
          La comisión es lo único que gana el negocio. El resto de la plata que entra hay que
          rendirla, y por eso no se anota como venta ni le paga IVA.
        </p>
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={guardando}>
            {guardando ? 'Guardando' : 'Guardar'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function AtenderServicio({
  servicio,
  cuentas,
  onClose,
  onListo,
}: {
  servicio: ServicioDeTerceros
  cuentas: Cuenta[]
  onClose: () => void
  onListo: () => void
}) {
  const [recibido, setRecibido] = useState('')
  const [referencia, setReferencia] = useState('')
  const [medioPago, setMedioPago] = useState('efectivo')
  const [cuentaId, setCuentaId] = useState('')
  const [guardando, setGuardando] = useState(false)
  // La clave del intento: el reintento por señal cortada no mete la plata dos veces.
  const intento = useRef<IntentoDeGuardado | null>(null)

  const monto = Math.round(Number(recibido) || 0)
  /** Lo mismo que calcula el servidor, para que el cajero lo vea antes. */
  const comision =
    servicio.tipoComision === 'porcentaje'
      ? Math.min(Math.round((monto * servicio.valor) / 100), monto)
      : Math.min(Math.round(servicio.valor), monto)
  // Mientras el cajero no elija, la caja sigue al medio: lo pagado en efectivo
  // entra al cajón y lo pagado con débito a "Transbank por cobrar". Antes era la
  // primera cuenta que llegaba, y una recarga en efectivo terminó en el Banco.
  const destinosQ = useFetch<DestinoPorMedio[]>(() => cajaApi.destinoPorMedio())
  const cuentasEnOrden = ordenarCuentas(cuentas)
  const cuentaElegida = cuentaId || cuentaParaMedio(cuentasEnOrden, destinosQ.data, medioPago, 'entra')?.id || ''

  async function registrar(e: FormEvent) {
    e.preventDefault()
    if (monto <= 0) {
      toast('Pon cuánto dejó el cliente', 'error')
      return
    }
    if (cuentaElegida === '') {
      toast('No hay una caja donde entre la plata', 'error')
      return
    }
    setGuardando(true)
    const datos = {
      recibido: monto,
      referencia: referencia.trim() || undefined,
      cuentaId: cuentaElegida,
      medioPago,
    }
    intento.current = intentoPara(intento.current, { servicio: servicio.id, ...datos }, 'recarga')
    try {
      const r = await serviciosApi.registrar(servicio.id, datos, intento.current.clave)
      toast(`Listo. Tuyo ${clp(r.comision)}, a rendir ${clp(r.aRendir)}`)
      onListo()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo anotar', 'error')
      setGuardando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={servicio.nombre}>
      <form onSubmit={registrar} className="space-y-4">
        <Field label="Cuánto dejó el cliente">
          <CampoPesos autoFocus value={recibido} onChange={setRecibido} placeholder="5.000" />
        </Field>
        <Field label="Referencia (opcional)">
          <Input
            value={referencia}
            onChange={(e) => setReferencia(e.target.value)}
            placeholder="el teléfono, el número de cuenta"
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Con qué pagó">
            <Select value={medioPago} onChange={(e) => setMedioPago(e.target.value)}>
              <option value="efectivo">Efectivo</option>
              <option value="debito">Débito</option>
              <option value="credito">Crédito</option>
              <option value="transferencia">Transferencia</option>
            </Select>
          </Field>
          <Field label="A qué caja entra">
            <Select value={cuentaElegida} onChange={(e) => setCuentaId(e.target.value)}>
              {cuentasEnOrden.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {monto > 0 && (
          <div className="rounded-lg bg-bgsoft px-3 py-2 text-sm">
            Entra {clp(monto)} a la caja. <span className="font-medium">Tuyo {clp(comision)}</span>
            <span className="text-gris"> · a rendir {clp(monto - comision)}</span>
          </div>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={guardando}>
            {guardando ? 'Anotando' : 'Anotar'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/** "Le pagué a la compañía": sale de una cuenta y baja lo que se le debe. */
function PagoACompania({
  saldo,
  cuentas,
  onClose,
  onListo,
}: {
  saldo: SaldoConCompania
  cuentas: Cuenta[]
  onClose: () => void
  onListo: () => void
}) {
  const [monto, setMonto] = useState(String(saldo.saldo))
  const [medioPago, setMedioPago] = useState('transferencia')
  const [cuentaId, setCuentaId] = useState('')
  const [guardando, setGuardando] = useState(false)
  const intento = useRef<IntentoDeGuardado | null>(null)
  const destinosQ = useFetch<DestinoPorMedio[]>(() => cajaApi.destinoPorMedio())
  const cuentasEnOrden = cuentasParaPagar(ordenarCuentas(cuentas))
  const cuentaElegida = cuentaId || cuentaParaMedio(cuentasEnOrden, destinosQ.data, medioPago, 'sale')?.id || ''
  const pesos = Math.round(Number(monto.replace(/\./g, '')) || 0)
  /** Más de lo que se debe: el servidor pidió la clave de un administrador, con este mensaje. */
  const [pideClave, setPideClave] = useState<string | null>(null)

  async function mandar(autorizacion?: { clave: string; motivo: string }) {
    const datos = { monto: pesos, cuentaId: cuentaElegida, medioPago }
    intento.current = intentoPara(intento.current, { servicio: saldo.servicioId, ...datos }, 'pago-compania')
    await serviciosApi.pagar(saldo.servicioId, datos, intento.current.clave, autorizacion)
    toast(`Anotado: le pagaste ${clp(pesos)} a ${saldo.nombre}`)
    onListo()
  }

  async function pagar(e: FormEvent) {
    e.preventDefault()
    if (pesos <= 0 || cuentaElegida === '') return
    setGuardando(true)
    try {
      await mandar()
    } catch (err) {
      setGuardando(false)
      if (elPagoPideClave(err)) {
        setPideClave(err.message)
        return
      }
      toast(err instanceof Error ? err.message : 'No se pudo anotar el pago', 'error')
    }
  }

  if (pideClave !== null) {
    return (
      <AutorizarConClave
        titulo={`Pagarle ${clp(pesos)} a ${saldo.nombre}`}
        texto={textoDelPagoDeMas(pideClave)}
        motivos={MOTIVOS_DEL_PAGO_DE_MAS}
        boton="Anotar el pago"
        onAutorizar={(motivo, clave) => mandar({ clave, motivo })}
        onClose={() => setPideClave(null)}
      />
    )
  }

  return (
    <Modal open onClose={onClose} title={`Le pagué a ${saldo.nombre}`}>
      <form onSubmit={pagar} className="space-y-4">
        <p className="text-sm text-gris">Le debes {clp(saldo.saldo)}. Anota lo que le pagaste y de dónde salió.</p>
        <Field label="Cuánto le pagaste">
          <CampoPesos autoFocus value={monto} onChange={setMonto} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Cómo le pagaste">
            <Select value={medioPago} onChange={(e) => setMedioPago(e.target.value)}>
              <option value="transferencia">Transferencia</option>
              <option value="efectivo">Efectivo</option>
              <option value="debito">Débito</option>
            </Select>
          </Field>
          <Field label="De qué cuenta salió">
            <Select value={cuentaElegida} onChange={(e) => setCuentaId(e.target.value)}>
              {cuentasEnOrden.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={guardando || pesos <= 0 || cuentaElegida === ''}>
            {guardando ? 'Anotando' : 'Anotar el pago'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
