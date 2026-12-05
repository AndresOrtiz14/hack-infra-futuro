import { useEffect, useMemo, useState, type FormEvent, useRef } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { nuevaClaveDeIntento } from '../api/clave-de-intento'
import { fiadoApi, type CuentaCorriente, type Deudores, type Deudor, type MovimientoCuentaCorriente } from '../api/fiado'
import { ventasApi, type Venta } from '../api/ventas'
import { notasCreditoApi, type NotaCredito } from '../api/notas-credito'
import { papelDeLaNota, papelDeLaVenta, queSeDevolvio, queSeLlevo } from '../lib/que-se-llevo'
import { enlaceAVenta } from '../lib/abrir-venta'
import { clientesApi, type Cliente } from '../api/clientes'
import { cajaApi, type Cuenta } from '../api/caja'
import { tokens } from '../api/client'
import { useFetch } from '../lib/useFetch'
import { clp, fecha, fechaHora, hoyLocal, nombreMedio } from '../lib/format'
import {
  clientesParaVerCuenta,
  confirmacionDeAnulacion,
  enlaceDeWhatsapp,
  esPagoDeFiado,
  estadoDeCuentaEnTexto,
  lecturaDelMovimiento,
  pagosAnulados,
  sePuedeAnularElPago,
} from '../lib/cuenta-del-cliente'
import { useTerminos } from '../lib/terminologia'
import { useAuth } from '../lib/auth'
import { puedeVerLaRuta } from '../lib/permisos'
import { lecturaDelTope } from '../lib/tope-de-fiado'
import {
  antiguedadDeLaDeuda,
  buscarDeudores,
  diasSinPagarEnPalabras,
  nombreDelDeudor,
  ordenarDeudores,
  queMostrarEnFiado,
  type OrdenDeDeudores,
} from '../lib/deudores'
import { toast } from '../lib/toast'
import { useEsConsolidado, useSucursal } from '../lib/sucursal'
import { AvisoConsolidado } from '../components/SelectorSucursal'
import { elPagoEntraACajaAlEmpezar, mensajeDeErrorDePago } from '../lib/todos-los-locales'
import {
  intentoDelPagoDeFiado,
  mensajeAlAnularElPago,
  pagoDeFiadoPideClave,
  pagoDeMasDelServidor,
  pagoMayorQueLaDeuda,
  preguntaPorElPagoDeMas,
  type PagoDeMas,
} from '../lib/pago-de-fiado'
import type { IntentoDeGuardado } from '../lib/intento-de-guardado'
import {
  EsqueletoDeTabla,
  Badge,
  Button,
  CampoPesos,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Input,
  Modal,
  PageHeader,
  AccionDeFila,
  Select,
} from '../components/ui'

/**
 * Quién le debe plata al negocio.
 *
 * El backend ya cargaba la deuda con cada venta y la abonaba con cada cobro:
 * lo que no existía era la pantalla. El comerciante que fía llevaba la cuenta
 * en un cuaderno justamente porque el sistema no se la mostraba.
 */
export function Fiado() {
  const { data, error, reload } = useFetch<Deudores>(() => fiadoApi.deudores())
  const clientesQ = useFetch<Cliente[]>(() => clientesApi.listar())
  const [abonando, setAbonando] = useState<Deudor | null>(null)
  const [viendo, setViendo] = useState<Deudor | null>(null)
  const [cargandoDeuda, setCargandoDeuda] = useState(false)
  const t = useTerminos()
  const navigate = useNavigate()
  const { user, config } = useAuth()
  // El botón a Vender, solo a quien puede entrar ahí.
  const puedeVender = puedeVerLaRuta(user, '/pos', config?.modulosActivos)

  const nombreCliente = useMemo(() => {
    const map = new Map((clientesQ.data ?? []).map((c) => [c.id, c.nombre]))
    return (id: string) => nombreDelDeudor(map, id)
  }, [clientesQ.data])
  // Las filas se dibujan recién con los nombres: antes cada una decía "Cliente"
  // con sus botones ya activos, y el pago se anotaba en la fila equivocada.
  const vista = queMostrarEnFiado(
    { hay: data !== null, error },
    { hay: clientesQ.data !== null, error: clientesQ.error },
  )
  // EN «TODOS LOS LOCALES», DÓNDE SE LE FIÓ (24-10-2026). Parado en un local la
  // lista ya trae solo a los que se fiaron ahí.
  const enTodos = useEsConsolidado()
  const { local: localActivo } = useSucursal()
  const dondeSeFio = (d: Deudor): string | null => {
    if (!enTodos || !d.fiadoEn || d.fiadoEn.length === 0) return null
    const nombres = d.fiadoEn
      .map((id) => localActivo?.disponibles.find((s) => s.id === id)?.nombre)
      .filter((n): n is string => Boolean(n))
    return nombres.length > 0 ? `Fiado en ${nombres.join(', ')}` : null
  }
  const telefonoDe = useMemo(() => {
    const map = new Map((clientesQ.data ?? []).map((c) => [c.id, c.telefono]))
    return (id: string) => map.get(id) ?? null
  }, [clientesQ.data])
  // Todos los que tienen nombre, también los que ya saldaron: su historial sigue ahí.
  const paraVerCuenta = clientesParaVerCuenta(clientesQ.data ?? [])
  const topeDe = useMemo(() => {
    const map = new Map((clientesQ.data ?? []).map((c) => [c.id, c.topeFiado ?? null]))
    return (id: string) => map.get(id) ?? null
  }, [clientesQ.data])

  /**
   * El Consumidor final queda FUERA: es la contraparte anónima de las ventas de
   * mostrador, así que su saldo no es plata que alguien deba (no hay a quién
   * cobrarle) y encima es el más grande de todos, con lo que tapaba las deudas
   * de verdad. Su descuadre es un problema de cómo se registran los cobros, no
   * de cobranza.
   */
  const anonimo = useMemo(
    () => new Set((clientesQ.data ?? []).filter((c) => c.esConsumidorFinal).map((c) => c.id)),
    [clientesQ.data],
  )
  const [buscado, setBuscado] = useState('')
  /** Por lo que deben o por los días que llevan sin pagar (24-10-2026). */
  const [orden, setOrden] = useState<OrdenDeDeudores>('monto')
  const conNombre = (data?.deudores ?? []).filter((d) => !anonimo.has(d.clienteId))
  // Lo que se muestra en la lista: con el buscador, solo los que coinciden. El
  // total de arriba sigue siendo de todos.
  const enLaLista = buscarDeudores(conNombre, buscado, nombreCliente)

  // Los que deben arriba; los que tienen saldo a favor, al final: son otra cosa
  // y mezclarlos hace que la lista de cobranza no se pueda leer de un vistazo.
  const deben = conNombre.filter((d) => d.saldoDeudor > 0)
  const aFavor = conNombre.filter((d) => d.saldoDeudor < 0)
  // El total se recalcula sobre lo que se muestra: el del backend incluye al
  // anónimo y no cuadraría con la lista de abajo.
  const totalPorCobrar = deben.reduce((s, d) => s + d.saldoDeudor, 0)

  return (
    <div>
      <PageHeader
        title="Fiado"
        subtitle={`Lo que te deben tus ${t.cliente.pluralMin}.`}
        action={
          paraVerCuenta.length > 0 ? (
            <Button variant="ghost" onClick={() => setCargandoDeuda(true)}>
              Anotar deuda de antes
            </Button>
          ) : undefined
        }
      />

      {/* La plata de un pago entra a la caja de UN local: sin elegirlo, el pago
          fallaba con un mensaje que mandaba a una pantalla que no existe. */}
      <AvisoConsolidado accion="que un pago entre a la caja" />

      {vista.que === 'esqueleto' && <EsqueletoDeTabla />}
      {vista.que === 'error' && <ErrorBox message={vista.mensaje} />}
      {/* Un refresco que falló con la lista ya a la vista: se avisa sin borrarla. */}
      {vista.que === 'lista' && error && <ErrorBox message={error} />}

      {vista.que === 'lista' && data && (
        <>
          <Card className="mb-4 p-5">
            <div data-recorrido="fiado-total" data-ph-capture-attribute-elemento="fiado-total">
              <span className="text-xs text-gris">Total por cobrar</span>
              <div className="font-mono text-2xl font-medium tabular-nums">{clp(totalPorCobrar)}</div>
              <span className="text-xs text-grisclaro">
                {deben.length === 0
                  ? 'Nadie te debe nada.'
                  : `${deben.length} ${deben.length === 1 ? 'persona te debe' : 'personas te deben'}.`}
              </span>
            </div>
          </Card>

          <div className="mb-3 flex flex-wrap items-end gap-3">
            {conNombre.length > 5 && (
              <div className="w-full max-w-sm">
                <Field label="Buscar por nombre">
                  <Input value={buscado} onChange={(e) => setBuscado(e.target.value)} placeholder="Ej: José" />
                </Field>
              </div>
            )}
            {deben.length > 1 && (
              <div className="w-full sm:w-64">
                <Field label="Ordenar">
                  <Select value={orden} onChange={(e) => setOrden(e.target.value as OrdenDeDeudores)}>
                    <option value="monto">Los que deben más, arriba</option>
                    <option value="dias">Los que llevan más días sin pagar, arriba</option>
                  </Select>
                </Field>
              </div>
            )}
          </div>

          <Card>
            {deben.length === 0 && aFavor.length === 0 ? (
              <EmptyState
                message="Todavía nadie tiene fiado."
                hint="El fiado de un cliente empieza cuando en Vender le cobras con Fiado. Si ya te debían de antes, del cuaderno, anótalo con Anotar deuda de antes."
                accion={puedeVender ? { texto: 'Ir a Vender', onClick: () => navigate('/pos') } : undefined}
              />
            ) : (
              <>
              {/* EN EL CELULAR, UNA TARJETA POR CLIENTE. "Anotar pago", que es el
                  botón para lo que se viene a esta pantalla, quedaba cortado. */}
              <ul className="divide-y divide-linea md:hidden">
                {ordenarDeudores(enLaLista, orden).map((d, i) => {
                  const tope = lecturaDelTope(d.saldoDeudor, topeDe(d.clienteId))
                  return (
                    <li key={d.clienteId} className="px-4 py-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 font-medium">
                          {nombreCliente(d.clienteId)}
                          {d.saldoDeudor < 0 && (
                            <span className="ml-2">
                              <Badge tone="green">a favor</Badge>
                            </span>
                          )}
                          {diasSinPagarEnPalabras(d) && (
                            <div className="text-sm font-medium">{diasSinPagarEnPalabras(d)}</div>
                          )}
                          {antiguedadDeLaDeuda(d) && (
                            <div className="text-xs font-normal text-gris">{antiguedadDeLaDeuda(d)}</div>
                          )}
                          {dondeSeFio(d) && <div className="text-xs font-normal text-gris">{dondeSeFio(d)}</div>}
                        </div>
                        <div className="shrink-0 text-right">
                          <div className="font-mono text-base font-medium tabular-nums">
                            {clp(Math.abs(d.saldoDeudor))}
                          </div>
                          {tope && <div className={`text-xs ${tope.tono || 'text-gris'}`}>{tope.texto}</div>}
                        </div>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <AccionDeFila onClick={() => setViendo(d)}>Ver fiado</AccionDeFila>
                        {d.saldoDeudor > 0 && (
                          <AccionDeFila
                            tono="acento"
                            onClick={() => setAbonando(d)}
                            // El recorrido señala el primero: los demás son iguales.
                            data-recorrido={i === 0 ? 'fiado-pago' : undefined}
                            data-ph-capture-attribute-elemento={i === 0 ? 'fiado-pago' : undefined}
                          >
                            Anotar pago
                          </AccionDeFila>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ul>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-linea text-left text-xs font-medium text-gris">
                      <th className="px-4 py-2.5">{t.cliente.singular}</th>
                      <th className="px-4 py-2.5 text-right">Debe</th>
                      <th className="px-4 py-2.5"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {ordenarDeudores(enLaLista, orden).map((d, i) => {
                      const tope = lecturaDelTope(d.saldoDeudor, topeDe(d.clienteId))
                      return (
                        <tr key={d.clienteId} className="border-b border-linea last:border-0">
                          <td className="px-4 py-2.5 font-medium">
                            {nombreCliente(d.clienteId)}
                            {d.saldoDeudor < 0 && (
                              <span className="ml-2">
                                <Badge tone="green">a favor</Badge>
                              </span>
                            )}
                            {diasSinPagarEnPalabras(d) && (
                              <div className="text-sm font-medium">{diasSinPagarEnPalabras(d)}</div>
                            )}
                            {antiguedadDeLaDeuda(d) && (
                              <div className="text-xs font-normal text-gris">{antiguedadDeLaDeuda(d)}</div>
                            )}
                            {dondeSeFio(d) && <div className="text-xs font-normal text-gris">{dondeSeFio(d)}</div>}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <div className="font-mono font-medium tabular-nums">{clp(Math.abs(d.saldoDeudor))}</div>
                            {tope && <div className={`text-xs ${tope.tono || 'text-gris'}`}>{tope.texto}</div>}
                          </td>
                          <td className="px-4 py-2 text-right whitespace-nowrap">
                            <div className="inline-flex gap-1.5">
                              <AccionDeFila onClick={() => setViendo(d)}>Ver fiado</AccionDeFila>
                              {d.saldoDeudor > 0 && (
                                <AccionDeFila
                                  tono="acento"
                                  onClick={() => setAbonando(d)}
                                  data-recorrido={i === 0 ? 'fiado-pago' : undefined}
                                  data-ph-capture-attribute-elemento={i === 0 ? 'fiado-pago' : undefined}
                                >
                                  Anotar pago
                                </AccionDeFila>
                              )}
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              </>
            )}
          </Card>

          {/* EL QUE YA SALDÓ NO DESAPARECE. La lista de arriba es la de cobranza;
              acá se abre la hoja de cualquiera, también la del que está al día. */}
          {paraVerCuenta.length > 0 && (
            <div className="mt-4 max-w-sm">
              <Field label="Ver el fiado de cualquier cliente, también de los que están al día">
                <Select
                  value=""
                  onChange={(e) => {
                    const id = e.target.value
                    if (id === '') return
                    const deudor = conNombre.find((d) => d.clienteId === id)
                    setViendo(deudor ?? { clienteId: id, saldoDeudor: 0 })
                  }}
                >
                  <option value="">Elige un cliente</option>
                  {paraVerCuenta.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          )}
        </>
      )}

      {cargandoDeuda && (
        <DeudaDeAntesModal
          clientes={paraVerCuenta}
          onClose={() => setCargandoDeuda(false)}
          onCargada={() => {
            setCargandoDeuda(false)
            reload()
          }}
        />
      )}

      {abonando && (
        <AbonoModal
          key={abonando.clienteId}
          deudor={abonando}
          nombre={nombreCliente(abonando.clienteId)}
          onClose={() => setAbonando(null)}
          onAbonado={() => {
            setAbonando(null)
            reload()
          }}
        />
      )}

      {viendo && (
        <CuentaModal
          key={viendo.clienteId}
          clienteId={viendo.clienteId}
          nombre={nombreCliente(viendo.clienteId)}
          telefono={telefonoDe(viendo.clienteId)}
          onClose={() => setViendo(null)}
          // Anular un pago cambia lo que debe: la lista de atrás se refresca.
          onCambio={reload}
        />
      )}
    </div>
  )
}

/** Anota un pago del cliente contra su deuda. */
function AbonoModal({
  deudor,
  nombre,
  onClose,
  onAbonado,
}: {
  deudor: Deudor
  nombre: string
  onClose: () => void
  onAbonado: () => void
}) {
  const [monto, setMonto] = useState(String(deudor.saldoDeudor))
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  // Bajar la deuda sin que entre plata es perdonarla: pide la clave de un administrador.
  const [claveAdmin, setClaveAdmin] = useState('')
  const cuentasQ = useFetch<Cuenta[]>(() => cajaApi.cuentas())
  const [medioPago, setMedioPago] = useState('efectivo')
  /**
   * ¿La plata entra al cajón?
   *
   * Casi siempre sí, y por eso arranca encendido. Se puede apagar para los
   * abonos que NO son plata: un ajuste, una mercadería que devolvió, un
   * perdón de deuda. Meterlos a la caja inventaría un ingreso.
   */
  const consolidado = useEsConsolidado()
  const [entraACaja, setEntraACaja] = useState(() => elPagoEntraACajaAlEmpezar(consolidado))

  // Solo para saber si hay alguna cuenta: a cuál entra cada medio lo resuelve
  // el backend (C1): efectivo al cajón, débito a "Transbank por cobrar".
  const cuentas = (cuentasQ.data ?? []).filter((c) => c.activa)
  const valor = Number(monto)
  const excede = valor > deudor.saldoDeudor
  // Sin caja es una rebaja; por transferencia, nadie coteja que llegó (S18):
  // las dos piden la clave de un administrador.
  const pideClave = pagoDeFiadoPideClave(entraACaja, medioPago)

  /** El intento de pago: vive hasta que el pago entra bien, y corregir el monto es otro (#81). */
  const intento = useRef<IntentoDeGuardado | null>(null)
  /**
   * PAGA MÁS DE LO QUE DEBE: se pregunta antes de mandar, con los números
   * (auditoría del 03-11: un "5000" pegado detrás de la deuda se anotó como
   * $217.505.000 sin una palabra). También cuando el servidor lo frena porque
   * la deuda cambió en otro equipo: ahí con SUS números.
   */
  const [deMas, setDeMas] = useState<PagoDeMas | null>(null)
  const campoMonto = useRef<HTMLDivElement>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (guardando || !Number.isFinite(valor) || valor <= 0) return
    const pregunta = pagoMayorQueLaDeuda(Math.round(valor), deudor.saldoDeudor)
    if (pregunta !== null) {
      setDeMas(pregunta)
      return
    }
    await anotar(false)
  }

  async function anotar(aceptaSaldoAFavor: boolean) {
    if (guardando) return
    setGuardando(true)
    setError(null)
    setDeMas(null)
    let preguntaDelServidor: PagoDeMas | null = null
    try {
      const aCaja = entraACaja && cuentas.length > 0
      intento.current = intentoDelPagoDeFiado(intento.current, deudor.clienteId, Math.round(valor))
      await fiadoApi.cobrar(deudor.clienteId, {
        monto: Math.round(valor),
        // Solo el medio: la cuenta la resuelve el backend (C1).
        ...(aCaja ? { medioPago } : {}),
        ...(pagoDeFiadoPideClave(aCaja, medioPago) ? { clave: claveAdmin } : {}),
        // Sobrevive al reintento por error de red: el backend reconoce la
        // clave y no le baja la deuda dos veces al cliente.
        claveIdempotencia: intento.current.clave,
        ...(aceptaSaldoAFavor ? { aceptaSaldoAFavor: true } : {}),
      })
      toast(
        aCaja
          ? `Pago de ${clp(Math.round(valor))} anotado y entró a la caja`
          : `Pago de ${clp(Math.round(valor))} anotado`,
      )
      intento.current = null
      onAbonado()
    } catch (err) {
      preguntaDelServidor = aceptaSaldoAFavor ? null : pagoDeMasDelServidor(err)
      if (preguntaDelServidor !== null) setDeMas(preguntaDelServidor)
      else setError(mensajeDeErrorDePago(err instanceof Error ? err.message : 'No se pudo anotar el pago', consolidado))
    } finally {
      // La clave del administrador no se queda escrita: si falló, se tipea de
      // nuevo. Salvo cuando el servidor solo preguntó por el pago de más: el
      // "Sí" reenvía lo mismo, y "Corregir" la borra.
      if (preguntaDelServidor === null) setClaveAdmin('')
      setGuardando(false)
    }
  }

  /** Vuelve al monto, todo seleccionado: lo que se escriba lo reemplaza. */
  function corregir() {
    setDeMas(null)
    setClaveAdmin('')
    const campo = campoMonto.current?.querySelector('input')
    campo?.focus()
    campo?.select()
  }

  return (
    <Modal open onClose={onClose} title={`Pago de ${nombre}`}>
      <form onSubmit={submit} className="space-y-3" data-analitica-ocultar>
        <p className="text-sm text-gris">
          Debe <span className="font-medium text-tinta">{clp(deudor.saldoDeudor)}</span>.
        </p>

        <Field label="Cuánto paga">
          {/* "5.000" son cinco mil: el campo numérico lo leía 5. Abre con la
              deuda SELECCIONADA, como Abrir la caja: el pago entero es Enter, y
              lo que se escribe reemplaza la cifra en vez de pegarse detrás. */}
          <div ref={campoMonto}>
            <CampoPesos
              mayorQueCero
              autoFocus
              onFocus={(e) => e.currentTarget.select()}
              value={monto}
              onChange={(v) => {
                setMonto(v)
                setDeMas(null)
              }}
              required
            />
          </div>
        </Field>

        {/* Pagar de más se permite (queda a favor), pero se avisa: casi siempre
            es un error de tipeo. Al anotar, además, se pregunta. */}
        {excede && deMas === null && (
          <p className="text-xs text-alerta">
            Paga {clp(valor - deudor.saldoDeudor)} más de lo que debe: le queda a favor.
          </p>
        )}

        <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-linea p-3 text-sm">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={entraACaja}
            onChange={(e) => setEntraACaja(e.target.checked)}
          />
          <span>
            <span className="block font-medium">La plata entra a la caja</span>
            <span className="block text-xs text-gris">
              Déjalo apagado solo si no te pagó de verdad: un ajuste, mercadería que te devolvió, o
              deuda que le perdonas.
            </span>
          </span>
        </label>

        {/* El aviso va FUERA del bloque de medios: en el consolidado la casilla
            arranca apagada, y ahí es justo cuando hay que explicar por qué. */}
        {consolidado && (
          <p className="text-xs text-alerta">
            Estás viendo todos los locales juntos, así que el pago solo va a bajar la deuda. Si la
            plata la recibiste en un local, elígelo arriba para que entre a su caja.
          </p>
        )}

        {entraACaja && (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              {['efectivo', 'transferencia', 'debito', 'credito'].map((medio) => (
                <Button
                  key={medio}
                  type="button"
                  variant={medioPago === medio ? 'primary' : 'ghost'}
                  onClick={() => setMedioPago(medio)}
                >
                  {nombreMedio(medio)}
                </Button>
              ))}
            </div>
            {cuentas.length === 0 && !cuentasQ.loading && (
              <p className="text-xs text-alerta">
                No hay ninguna caja abierta, así que el pago solo va a bajar la deuda. Crea una en
                Caja.
              </p>
            )}
          </div>
        )}

        {/* Después de elegir el medio: la transferencia también la pide (S18). */}
        {pideClave && (
          <Field label="Clave de administrador">
            <Input
              type="password"
              autoComplete="off"
              value={claveAdmin}
              onChange={(e) => setClaveAdmin(e.target.value)}
              placeholder={
                entraACaja
                  ? 'Un pago por transferencia lo autoriza un administrador'
                  : 'Bajar la deuda sin plata la autoriza un administrador'
              }
              required
            />
          </Field>
        )}

        {error && <ErrorBox message={error} />}

        {deMas !== null ? (
          // El foco va a "Corregir": el Enter de costumbre no anota el pago de más.
          <div role="alert" className="space-y-3 rounded-lg border border-alertalinea bg-alertabg p-3">
            <p className="text-sm font-medium">{preguntaPorElPagoDeMas(deMas)}</p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="ghost" autoFocus onClick={corregir}>
                Corregir
              </Button>
              <Button type="button" variant="aviso" disabled={guardando} onClick={() => void anotar(true)}>
                {guardando ? 'Anotando' : 'Sí, le queda a favor'}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" disabled={guardando || !Number.isFinite(valor) || valor <= 0 || (pideClave && claveAdmin === '')}>
              {guardando ? 'Anotando' : `Anotar ${clp(Math.round(valor) || 0)}`}
            </Button>
          </div>
        )}
      </form>
    </Modal>
  )
}

/**
 * Cuántas ventas del fiado se miran solas al abrir la ventana. Las más nuevas
 * son las que el vecino pregunta; las más viejas se piden con un toque, para
 * no lanzar cien consultas por un cliente de años.
 */
const DETALLES_AL_ABRIR = 20

/**
 * LO QUE HAY DETRÁS DE CADA RENGLÓN: la venta de cada "Se llevó mercadería" y la
 * nota de crédito de cada "Devolución", pedidas recién cuando se abre la
 * ventana y de a cuatro, para no trabar el servidor con un cliente que tiene
 * muchas. `undefined` es "todavía no llega"; `null`, que no se pudo traer (sin
 * permiso para esa pantalla, o un documento que ya no está): ahí el renglón
 * queda como estaba, sin inventar nada.
 *
 * `origen` es el del movimiento ('venta' o 'nc') y `referenciaId` el id del
 * documento que lo cargó. Con `consultar` en `null` no se pide nada.
 */
function useDetallesDelFiado<T>(
  movimientos: readonly MovimientoCuentaCorriente[],
  origen: string,
  consultar: ((id: string) => Promise<T>) | null,
) {
  const [detalles, setDetalles] = useState<Record<string, T | null>>({})
  const [pedidasAMano, setPedidasAMano] = useState<string[]>([])
  const alAbrir = useMemo(
    () =>
      consultar === null
        ? []
        : movimientos.filter((m) => m.origen === origen).slice(0, DETALLES_AL_ABRIR).map((m) => m.referenciaId),
    [movimientos, origen, consultar],
  )
  const pedidas = useMemo(() => [...new Set([...alAbrir, ...pedidasAMano])], [alAbrir, pedidasAMano])

  useEffect(() => {
    let sigueAbierta = true
    const faltan = pedidas.filter((id) => !(id in detalles))
    if (faltan.length === 0 || consultar === null) return
    void (async () => {
      for (let i = 0; i < faltan.length; i += 4) {
        const tanda = faltan.slice(i, i + 4)
        const traidas = await Promise.all(tanda.map((id) => consultar(id).catch(() => null)))
        if (!sigueAbierta) return
        setDetalles((antes) => ({ ...antes, ...Object.fromEntries(tanda.map((id, j) => [id, traidas[j]])) }))
      }
    })()
    return () => {
      sigueAbierta = false
    }
    // Solo cuando cambia lo pedido: `detalles` crece con cada tanda que llega y
    // volver a correr por eso cortaría las tandas que siguen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pedidas])

  return {
    detalles,
    pedida: (id: string) => pedidas.includes(id),
    pedir: (id: string) => setPedidasAMano((antes) => (antes.includes(id) ? antes : [...antes, id])),
  }
}

/** El detalle del fiado de un cliente: qué se llevó y qué pagó, en orden. */
function CuentaModal({
  clienteId,
  nombre,
  telefono,
  onClose,
  onCambio,
}: {
  clienteId: string
  nombre: string
  telefono: string | null
  onClose: () => void
  onCambio: () => void
}) {
  const { data, loading, error, reload } = useFetch<CuentaCorriente>(() => fiadoApi.cuentaDe(clienteId), [
    clienteId,
  ])
  /**
   * EL PAGO MAL ANOTADO SE ANULA ACÁ (auditoría del 03-11, U04). Antes no había
   * cómo: para arreglar un pago de más había que cargarle una "deuda de antes"
   * y sacar la plata de la Caja a mano, y el historial quedaba diciendo algo
   * que no pasó. Lo autoriza un administrador, como la deuda de antes.
   */
  const [anulando, setAnulando] = useState<MovimientoCuentaCorriente | null>(null)
  const [claveAdmin, setClaveAdmin] = useState('')
  const [errorAnular, setErrorAnular] = useState<string | null>(null)
  const [guardandoAnulacion, setGuardandoAnulacion] = useState(false)

  async function anular(e: FormEvent) {
    e.preventDefault()
    if (anulando === null || guardandoAnulacion || claveAdmin === '') return
    setGuardandoAnulacion(true)
    setErrorAnular(null)
    try {
      await fiadoApi.anularPago(clienteId, anulando.referenciaId, claveAdmin)
      toast(`Pago de ${clp(anulando.monto)} anulado: volvió a la deuda`)
      setAnulando(null)
      reload()
      onCambio()
    } catch (err) {
      setErrorAnular(mensajeAlAnularElPago(err))
    } finally {
      // La clave del administrador no se queda escrita, salga bien o mal.
      setClaveAdmin('')
      setGuardandoAnulacion(false)
    }
  }

  const movimientos = useMemo(
    () =>
      [...(data?.movimientos ?? [])].sort(
        (a, b) => new Date(b.fecha).getTime() - new Date(a.fecha).getTime(),
      ),
    [data],
  )
  const anulados = useMemo(() => pagosAnulados(movimientos), [movimientos])
  const { user, config } = useAuth()
  const ventas = useDetallesDelFiado<Venta>(movimientos, 'venta', ventasApi.consultar)
  // Las notas se piden solo a quien puede verlas: al resto el servidor le
  // contesta que no, una vez por devolución.
  const verNotas = puedeVerLaRuta(user, '/notas-credito', config?.modulosActivos)
  const notas = useDetallesDelFiado<NotaCredito>(movimientos, 'nc', verNotas ? notasCreditoApi.consultar : null)
  // El "Boleta N° 816" lleva a esa venta en Mis ventas, a quien puede entrar ahí.
  const abreVentas = puedeVerLaRuta(user, '/ventas', config?.modulosActivos)

  return (
    <Modal open onClose={onClose} title={`Fiado de ${nombre}`}>
      {loading && <EsqueletoDeTabla />}
      {error && <ErrorBox message={error} />}
      {data && (
        <div className="space-y-3">
          <div className="rounded-lg bg-bgsoft px-3 py-2">
            <span className="text-xs text-gris">
              {data.saldoDeudor >= 0 ? 'Debe' : 'Tiene a favor'}
            </span>
            <div className="text-xl font-semibold">{clp(Math.abs(data.saldoDeudor))}</div>
            {diasSinPagarEnPalabras(data) && <div className="text-sm">{diasSinPagarEnPalabras(data)}</div>}
          </div>

          {anulando !== null ? (
            <form onSubmit={anular} className="space-y-3 rounded-lg border border-linea p-3" data-analitica-ocultar>
              <p className="text-sm font-medium">{confirmacionDeAnulacion(anulando)}</p>
              <Field label="Clave de administrador">
                <Input
                  type="password"
                  autoFocus
                  autoComplete="off"
                  value={claveAdmin}
                  onChange={(e) => setClaveAdmin(e.target.value)}
                  placeholder="Anular un pago lo autoriza un administrador"
                  required
                />
              </Field>
              {errorAnular && <ErrorBox message={errorAnular} />}
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setAnulando(null)
                    setClaveAdmin('')
                    setErrorAnular(null)
                  }}
                >
                  No anular
                </Button>
                <Button type="submit" variant="danger" disabled={guardandoAnulacion || claveAdmin === ''}>
                  {guardandoAnulacion ? 'Anulando' : 'Anular el pago'}
                </Button>
              </div>
            </form>
          ) : movimientos.length === 0 ? (
            <EmptyState message="Sin movimientos." />
          ) : (
            <div className="max-h-80 overflow-y-auto">
              <table className="w-full text-sm">
                <tbody>
                  {movimientos.map((m, i) => {
                    const esVenta = m.origen === 'venta'
                    const venta = esVenta ? ventas.detalles[m.referenciaId] : undefined
                    const esDevolucion = m.origen === 'nc' && verNotas
                    const nota = esDevolucion ? notas.detalles[m.referenciaId] : undefined
                    const devuelto = nota != null ? queSeDevolvio(nota) : null
                    const anulado = esPagoDeFiado(m) && anulados.has(m.referenciaId)
                    return (
                      <tr key={`${m.referenciaId}-${i}`} className="border-b border-linea last:border-0">
                        <td className="px-2 py-2">
                          <div>
                            {lecturaDelMovimiento(m)}
                            {anulado && (
                              <span className="ml-2">
                                <Badge>Anulado</Badge>
                              </span>
                            )}
                          </div>
                          {/* QUÉ FUE: lo que dice la venta que cargó el fiado. */}
                          {venta != null && venta.lineas.length > 0 && (
                            <div className="text-sm text-gris">{queSeLlevo(venta.lineas)}</div>
                          )}
                          {esVenta && venta === undefined && ventas.pedida(m.referenciaId) && (
                            <div className="text-xs text-grisclaro">Buscando qué se llevó…</div>
                          )}
                          {esVenta && venta === undefined && !ventas.pedida(m.referenciaId) && (
                            <button
                              type="button"
                              className="text-xs font-medium text-acento hover:underline"
                              onClick={() => ventas.pedir(m.referenciaId)}
                            >
                              Ver qué se llevó
                            </button>
                          )}
                          {/* Y LO QUE DEVOLVIÓ: lo que dice la nota de crédito que rebajó la deuda. */}
                          {devuelto !== null && <div className="text-sm text-gris">{devuelto}</div>}
                          {esDevolucion && nota === undefined && notas.pedida(m.referenciaId) && (
                            <div className="text-xs text-grisclaro">Buscando qué devolvió…</div>
                          )}
                          {esDevolucion && nota === undefined && !notas.pedida(m.referenciaId) && (
                            <button
                              type="button"
                              className="text-xs font-medium text-acento hover:underline"
                              onClick={() => notas.pedir(m.referenciaId)}
                            >
                              Ver qué devolvió
                            </button>
                          )}
                          <div className="text-xs text-grisclaro">
                            {fechaHora(m.fecha)}
                            {venta != null && (
                              <>
                                {' · '}
                                {abreVentas ? (
                                  <Link
                                    to={enlaceAVenta(venta.id)}
                                    // El área de toque crece sin agrandar la línea: un enlace de letra chica es difícil de acertar con el dedo.
                                    className="-my-3 inline-block py-3 font-medium text-acento hover:underline"
                                  >
                                    {papelDeLaVenta(venta)}
                                  </Link>
                                ) : (
                                  papelDeLaVenta(venta)
                                )}
                              </>
                            )}
                            {nota != null && ` · ${papelDeLaNota(nota)}`}
                          </div>
                          {sePuedeAnularElPago(m, anulados) && (
                            <button
                              type="button"
                              // El área de toque crece sin agrandar la línea, como el enlace a la venta.
                              className="-my-2 inline-block py-2 text-xs font-medium text-error hover:underline"
                              onClick={() => {
                                setErrorAnular(null)
                                setAnulando(m)
                              }}
                            >
                              Anular este pago
                            </button>
                          )}
                        </td>
                        <td
                          className={`px-2 py-2 text-right font-medium ${
                            anulado ? 'text-grisclaro line-through' : m.tipo === 'cargo' ? 'text-tinta' : 'text-ok'
                          }`}
                        >
                          {m.tipo === 'cargo' ? '+' : '−'}
                          {clp(m.monto)}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2 pt-1">
            {/* El estado de cuenta, para mostrárselo al vecino como se le
                mostraba la hoja del cuaderno. */}
            <a
              className="inline-flex min-h-11 items-center rounded-lg border border-linea bg-white px-4 py-2 text-sm font-medium text-tinta hover:border-grisclaro hover:bg-bgsoft"
              href={enlaceDeWhatsapp(telefono, textoDeLaCuenta(nombre, data))}
              target="_blank"
              rel="noreferrer"
            >
              Mandar por WhatsApp
            </a>
            <Button type="button" variant="ghost" onClick={() => imprimirCuenta(textoDeLaCuenta(nombre, data))}>
              Imprimir
            </Button>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cerrar
            </Button>
          </div>
        </div>
      )}
    </Modal>
  )
}

function textoDeLaCuenta(nombre: string, cuenta: CuentaCorriente): string {
  return estadoDeCuentaEnTexto({
    negocio: tokens.tenant ?? '',
    cliente: nombre,
    saldoDeudor: cuenta.saldoDeudor,
    movimientos: cuenta.movimientos,
    hoy: fecha(hoyLocal()),
  })
}

/**
 * Imprime el estado de cuenta en una ventana aparte, en hoja común: así no se
 * mezcla con la impresión del ticket del mostrador.
 */
function imprimirCuenta(texto: string) {
  const ventana = window.open('', '_blank', 'width=480,height=640')
  if (ventana === null) {
    toast('El navegador bloqueó la ventana para imprimir. Permite ventanas emergentes e inténtalo de nuevo.', 'error')
    return
  }
  const pre = ventana.document.createElement('pre')
  pre.textContent = texto
  pre.style.cssText = 'font: 14px/1.5 ui-monospace, monospace; white-space: pre-wrap; margin: 24px;'
  ventana.document.title = 'Estado de cuenta'
  ventana.document.body.appendChild(pre)
  ventana.focus()
  ventana.print()
}

/**
 * LA DEUDA QUE YA VENÍA DEL CUADERNO.
 *
 * Al estrenar el sistema, lo que el barrio ya debía no tenía dónde anotarse:
 * o se perdía o había que inventar ventas que nunca pasaron por el mostrador.
 * Es un cargo en el fiado del cliente, sin venta ni boleta.
 */
function DeudaDeAntesModal({
  clientes,
  onClose,
  onCargada,
}: {
  clientes: Cliente[]
  onClose: () => void
  onCargada: () => void
}) {
  const [clienteId, setClienteId] = useState('')
  const [monto, setMonto] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  // Anotar deuda sin venta la autoriza un administrador: si no, cualquiera
  // podía cargarle a un vecino una deuda inventada.
  const [claveAdmin, setClaveAdmin] = useState('')
  // La clave del intento: el doble toque no le carga la deuda dos veces al
  // vecino, y sobrevive al reintento por error de red.
  const claveIntento = useRef<string | null>(null)
  const valor = Math.round(Number(monto))

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (guardando || clienteId === '' || !Number.isFinite(valor) || valor <= 0) return
    setGuardando(true)
    setError(null)
    claveIntento.current ??= nuevaClaveDeIntento('deuda-de-antes')
    try {
      await fiadoApi.cargarDeudaVieja(clienteId, valor, claveIntento.current, claveAdmin)
      claveIntento.current = null
      toast(`Deuda de ${clp(valor)} anotada`)
      onCargada()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo anotar la deuda')
    } finally {
      setClaveAdmin('')
      setGuardando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title="Anotar deuda de antes">
      <form onSubmit={submit} className="space-y-3" data-analitica-ocultar>
        <p className="text-sm text-gris">
          Lo que el cliente ya te debía antes de usar el sistema, por ejemplo lo anotado en el cuaderno. Se suma a
          lo que debe en el fiado, sin hacer una venta ni una boleta.
        </p>
        <Field label="Cliente">
          <Select autoFocus value={clienteId} onChange={(e) => setClienteId(e.target.value)} required>
            <option value="">Elige un cliente</option>
            {clientes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Cuánto te debía">
          <CampoPesos mayorQueCero value={monto} onChange={setMonto} required />
        </Field>
        <Field label="Clave de administrador">
          <Input type="password" autoComplete="off" value={claveAdmin} onChange={(e) => setClaveAdmin(e.target.value)} required />
        </Field>

        {error && <ErrorBox message={error} />}

        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={guardando || clienteId === '' || !(valor > 0) || claveAdmin === ''}>
            {guardando ? 'Anotando' : `Anotar ${clp(valor > 0 ? valor : 0)}`}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
