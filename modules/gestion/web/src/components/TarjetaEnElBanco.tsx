import { useState, type FormEvent } from 'react'
import {
  cajaApi,
  type ConciliacionDeTarjeta,
  type Cuenta,
  type MedioDelDeposito,
  type TarjetaPorDia,
} from '../api/caja'
import { useFetch } from '../lib/useFetch'
import { diaHabilAnterior, porcentajeConComa, porcentajeDeComision } from '../lib/abono-de-tarjeta'
import {
  NOMBRE_DEL_MEDIO,
  depositoDelDia,
  diaConSemana,
  diasHabilesGuardados,
  estadoEnPalabras,
  guardarDiasHabiles,
  lleganSinUbicar,
  resumenDeLaTarjeta,
  type DepositoPropuesto,
} from '../lib/tarjeta-dia-por-dia'
import { clp, hoyLocal } from '../lib/format'
import { toast } from '../lib/toast'
import { Badge, Button, CampoPesos, Card, ErrorBox, Field, Input, Loading, Modal, Select } from './ui'
import { AutorizarConClave } from './AutorizarConClave'

/** Los motivos de siempre para anular un depósito mal anotado. */
const MOTIVOS_PARA_ANULAR_UN_DEPOSITO = ['Se anotó con el monto equivocado', 'Se anotó con los días equivocados', 'No era de esta máquina']

/**
 * LA TARJETA EN EL BANCO: anotar el depósito de la máquina, ver día por día
 * qué llegó y qué se atrasó, y la conciliación del mes. Vive aparte para que
 * la caja simple y la completa usen lo mismo (la simple no puede importar la
 * pantalla de la completa: la completa la importa a ella).
 */

/**
 * EL DEPÓSITO DEL BANCO (C4, en el código "abono de tarjeta"): la plata de la
 * tarjeta llegó al banco. En pantalla se dice "depósito del banco" y no
 * "abono", porque "abono" es la plata que deja el cliente en un encargo.
 *
 * Uno o dos días hábiles después de vender, Transbank deposita en el banco UN
 * número que ya trae la comisión descontada. Puede venir el débito y el
 * crédito por separado (el débito al día hábil siguiente, el crédito al otro)
 * o juntos: por eso se pregunta de qué es. Acá se registra tal cual: lo
 * abonado pasa de "Transbank por cobrar" al banco, y si se indica qué días
 * cubre, la diferencia con lo vendido con ese medio esos días queda como gasto
 * "Comisiones de tarjeta". No toca el cierre del día: el día cierra contra el
 * voucher, el mes contra el banco.
 */
export function DepositoDelBancoModal({
  porCobrar,
  bancos,
  inicial,
  onClose,
  onDone,
}: {
  porCobrar: Cuenta
  bancos: Cuenta[]
  /** Desde la tarjeta día por día: el día y el medio que se tocaron. */
  inicial?: DepositoPropuesto | null
  onClose: () => void
  onDone: () => void
}) {
  const [destinoId, setDestinoId] = useState(bancos.find((b) => b.tipo === 'banco')?.id ?? bancos[0]?.id ?? '')
  const [monto, setMonto] = useState('')
  const [fecha, setFecha] = useState(hoyLocal())
  const [medio, setMedio] = useState<MedioDelDeposito>(inicial?.medio ?? 'ambos')
  // Sin marcar si no se tocó un día: el abono de hoy no es de lo vendido hoy,
  // y un período mal puesto graba una comisión inventada como gasto.
  const [conPeriodo, setConPeriodo] = useState(inicial != null)
  const [desde, setDesde] = useState(() => inicial?.desde ?? diaHabilAnterior(hoyLocal()))
  const [hasta, setHasta] = useState(() => inicial?.hasta ?? diaHabilAnterior(hoyLocal()))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // La clave del intento en curso, como en la levantada. Si el intento falla
  // de verdad (el servidor lo revirtió), se genera una nueva.
  const [clave, setClave] = useState(() => `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`)

  // Lo vendido con tarjeta en el período, como referencia (y es lo que el
  // servidor va a conciliar si se manda el período): solo el medio elegido.
  const vendidoQ = useFetch<ConciliacionDeTarjeta | null>(
    () => (conPeriodo && desde && hasta ? cajaApi.conciliacionTarjeta(desde, hasta) : Promise.resolve(null)),
    [conPeriodo, desde, hasta],
  )
  const delPeriodo = vendidoQ.data?.vendido ?? null
  const vendido =
    delPeriodo === null ? null : medio === 'debito' ? delPeriodo.debito : medio === 'credito' ? delPeriodo.credito : delPeriodo.total
  const montoN = monto === '' ? null : Number(monto)
  const comision = conPeriodo && vendido !== null && montoN !== null ? vendido - montoN : null
  const seVaDeMas = montoN !== null && porCobrar.saldo !== null && montoN > porCobrar.saldo
  const abonoMayorQueVendido = comision !== null && comision < 0

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (saving || montoN === null || destinoId === '' || seVaDeMas || abonoMayorQueVendido) return
    setSaving(true)
    setError(null)
    try {
      const salida = await cajaApi.registrarAbonoTarjeta({
        montoAbonado: montoN,
        fecha,
        ...(conPeriodo ? { desde, hasta } : {}),
        medio,
        destinoId,
        origenId: porCobrar.id,
        clave,
      })
      const c = salida.abono.comision
      toast(
        c === null
          ? `Depósito del banco de ${clp(montoN)} anotado, sin comisión declarada.`
          : `Depósito del banco de ${clp(montoN)} anotado. Comisión: ${clp(c)}.`,
      )
      onDone()
    } catch (err) {
      setClave(`${Date.now()}-${Math.random().toString(36).slice(2, 10)}`)
      // A la vista y no en un aviso que se va: dice qué depósito ya cubre esos
      // días, y eso hay que poder leerlo mientras se corrigen las fechas.
      setError(err instanceof Error ? err.message : 'No se pudo anotar el depósito del banco')
    } finally {
      setSaving(false)
    }
  }

  if (bancos.length === 0) {
    return (
      <Modal open onClose={onClose} title="Anotar depósito del banco">
        <p className="text-sm text-gris">
          Necesitas una cuenta de banco a la que llegue la plata. Créala y vuelve a intentarlo.
        </p>
        <div className="flex justify-end pt-4">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cerrar
          </Button>
        </div>
      </Modal>
    )
  }

  return (
    <Modal open onClose={onClose} title="Anotar depósito del banco">
      <form onSubmit={submit} className="space-y-4">
        <div className="rounded-lg bg-bgsoft p-3 text-sm">
          <div className="flex justify-between">
            <span className="text-gris">Pendiente en {porCobrar.nombre}</span>
            <span className="font-mono tabular-nums font-medium">{clp(porCobrar.saldo)}</span>
          </div>
          <div className="mt-1 text-xs text-grisclaro">
            Lo de débito suele llegar al día hábil siguiente y lo de crédito al otro, con la comisión ya
            descontada. Anota lo que dice el banco, tal cual.
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Lo que depositó el banco">
            <CampoPesos mayorQueCero autoFocus value={monto} onChange={setMonto} required />
          </Field>
          <Field label="Fecha del depósito">
            <Input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} required />
          </Field>
        </div>
        {/* Tres botones y no un desplegable: se ve cuál está elegido y se toca con el dedo. */}
        <div>
          <div className="mb-1.5 text-sm font-medium">¿De qué es el depósito?</div>
          <div className="flex flex-wrap gap-2 text-sm font-medium" role="group" aria-label="De qué es el depósito">
            {(['debito', 'credito', 'ambos'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMedio(m)}
                aria-pressed={medio === m}
                className={`min-h-11 rounded-lg border px-4 transition-colors ${
                  medio === m ? 'border-acento bg-acento/10 text-acento' : 'border-linea text-gris hover:bg-bgsoft hover:text-tinta'
                }`}
              >
                {m === 'ambos' ? 'Los dos juntos' : NOMBRE_DEL_MEDIO[m]}
              </button>
            ))}
          </div>
        </div>
        <Field label="¿A qué banco llegó?">
          <Select value={destinoId} onChange={(e) => setDestinoId(e.target.value)}>
            {bancos.map((b) => (
              <option key={b.id} value={b.id}>
                {b.nombre}
              </option>
            ))}
          </Select>
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={conPeriodo}
            onChange={(e) => {
              setConPeriodo(e.target.checked)
              if (e.target.checked && !inicial) {
                setDesde(diaHabilAnterior(fecha))
                setHasta(diaHabilAnterior(fecha))
              }
            }}
          />
          Sé qué días cubre este depósito (así se calcula la comisión)
        </label>
        {conPeriodo && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Desde">
              <Input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} />
            </Field>
            <Field label="Hasta">
              <Input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} />
            </Field>
          </div>
        )}
        {conPeriodo && vendido !== null && (
          <div className="rounded-lg border border-linea p-3 text-sm">
            <div className="flex justify-between">
              <span className="text-gris">
                Vendido con {medio === 'debito' ? 'débito' : medio === 'credito' ? 'crédito' : 'tarjeta'} en esos días
              </span>
              <span className="font-mono tabular-nums">{clp(vendido)}</span>
            </div>
            {comision !== null && !abonoMayorQueVendido && (
              <div className="mt-1 flex justify-between">
                <span className="text-gris">Comisión que se lleva la máquina de tarjetas</span>
                <span className="font-mono tabular-nums font-medium">
                  {clp(comision)}
                  {vendido > 0 && <span className="text-xs text-grisclaro"> ({porcentajeDeComision(comision, vendido)})</span>}
                </span>
              </div>
            )}
          </div>
        )}
        {seVaDeMas && (
          <p className="text-sm font-medium text-error">
            En {porCobrar.nombre} hay {clp(porCobrar.saldo)}: el banco no puede haber depositado más que eso.
            Revisa si quedan cobros con tarjeta por anotar.
          </p>
        )}
        {abonoMayorQueVendido && (
          <p className="text-sm font-medium text-error">
            El depósito es mayor que lo vendido en esos días. Revisa el período o de qué es el depósito: el
            banco suele juntar varios días en uno solo.
          </p>
        )}
        {error !== null && <ErrorBox message={error} />}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={saving || montoN === null || seVaDeMas || abonoMayorQueVendido}>
            {saving ? 'Anotando' : 'Anotar depósito del banco'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/**
 * LA TARJETA DÍA POR DÍA: cada día con ventas de débito o crédito, si ya llegó
 * al banco y lo que se atrasó. Tocar "Ya llegó" en un día abre el depósito ya
 * lleno con ese día y ese medio: no hay que armar el período a mano.
 *
 * Los días de espera antes de marcar atrasado los elige cada uno (se guardan
 * en este equipo): con la máquina que deposita al día siguiente, 2 es lo
 * normal; con otra que demora más, se sube.
 */
export function TarjetaDiaPorDia({
  porCobrar,
  bancos,
  version,
  onCambio,
}: {
  porCobrar: Cuenta
  bancos: Cuenta[]
  version: number
  onCambio: () => void
}) {
  const [diasHabiles, setDiasHabiles] = useState<number | null>(() => diasHabilesGuardados())
  const q = useFetch<TarjetaPorDia>(() => cajaApi.tarjetaPorDia(diasHabiles ?? undefined), [diasHabiles, version])
  /** El día que se tocó, 'suelto' para un depósito sin día elegido, o null. */
  const [anotando, setAnotando] = useState<DepositoPropuesto | 'suelto' | null>(null)
  /** El depósito que se está anulando (con la clave de un administrador), o null. */
  const [anulando, setAnulando] = useState<{ id: string; fecha: string } | null>(null)
  const t = q.data ?? null

  function cambiarEspera(n: number) {
    setDiasHabiles(n)
    guardarDiasHabiles(n)
  }

  return (
    <Card className="mt-4 p-5">
      <div className="text-sm font-medium">La tarjeta, día por día</div>
      <div className="mt-0.5 text-xs text-gris">
        Lo vendido con débito y crédito cada día, y si ya llegó al banco. Cuando llegue un depósito, toca "Ya llegó"
        en el día.
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <Button variant="ghost" onClick={() => setAnotando('suelto')}>
          Anotar un depósito
        </Button>
        {t && (
          <label className="flex flex-wrap items-center gap-2 text-sm text-gris">
            <span className="whitespace-nowrap">Avisar si no llega en</span>
            <span className="w-20 shrink-0">
              <Select
                value={String(t.diasHabilesDeEspera)}
                onChange={(e) => cambiarEspera(Number(e.target.value))}
                aria-label="Días hábiles de espera"
              >
                {[1, 2, 3, 4, 5, 7, 10].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </Select>
            </span>
            <span className="whitespace-nowrap">días hábiles</span>
          </label>
        )}
      </div>
      {q.loading && !t && <Loading />}
      {/* Sin el detalle (un servidor anterior no lo tiene) el depósito se anota igual con el botón de arriba. */}
      {q.error && !t && <p className="mt-3 text-sm text-gris">No se pudo traer el detalle por día. Puedes anotar el depósito igual.</p>}
      {t && (
        <>
          <p className={`mt-3 text-sm ${t.atrasados > 0 ? 'font-medium text-error' : 'text-tinta'}`}>{resumenDeLaTarjeta(t)}</p>
          {lleganSinUbicar(t) && (
            <p className="mt-1 text-xs text-gris">
              En {porCobrar.nombre} no queda plata: lo que se ve sin llegar seguramente llegó en un depósito que se
              anotó sin decir qué días cubría.
            </p>
          )}
          {t.dias.length > 0 && (
            <div className="mt-3 max-h-96 space-y-1 overflow-y-auto">
              {t.dias.map((d) => (
                <div key={d.dia} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-linea px-3 py-2 text-sm">
                  <span className="w-24 font-medium">{diaConSemana(d.dia)}</span>
                  <div className="flex flex-1 flex-wrap justify-end gap-x-5 gap-y-1">
                    {(['debito', 'credito'] as const).map((m) => {
                      const delMedio = d[m]
                      if (!delMedio) return null
                      const dicho = estadoEnPalabras(delMedio)
                      const propuesto = depositoDelDia(d, m)
                      return (
                        <span key={m} className="flex items-center gap-2">
                          <span className="text-gris">{NOMBRE_DEL_MEDIO[m]}</span>
                          <span className="font-mono tabular-nums">{clp(delMedio.vendido)}</span>
                          <Badge tone={dicho.tono}>{dicho.texto}</Badge>
                          {propuesto && (
                            <button
                              type="button"
                              onClick={() => setAnotando(propuesto)}
                              className="min-h-11 whitespace-nowrap px-1 text-sm font-medium text-acento hover:underline"
                            >
                              Ya llegó
                            </button>
                          )}
                          {/* Un depósito mal anotado se anula (no se borra), y sus días quedan libres para el correcto. */}
                          {delMedio.deposito && (
                            <button
                              type="button"
                              onClick={() => setAnulando(delMedio.deposito)}
                              className="min-h-11 whitespace-nowrap px-1 text-sm text-gris underline underline-offset-2 hover:text-tinta"
                            >
                              Anular depósito
                            </button>
                          )}
                        </span>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
      {anulando && (
        <AutorizarConClave
          titulo={`Anular el depósito del ${diaConSemana(anulando.fecha)}`}
          texto={`Se anula el depósito entero, con todos los días que cubre. La plata vuelve a ${porCobrar.nombre} y su comisión sale de Gastos; después puedes anotar el depósito correcto.`}
          motivos={MOTIVOS_PARA_ANULAR_UN_DEPOSITO}
          boton="Anular el depósito"
          onAutorizar={async (motivo, clave) => {
            await cajaApi.anularAbonoTarjeta(anulando.id, clave, motivo)
            toast('Depósito anulado: la plata volvió a por cobrar')
            q.reload()
            onCambio()
          }}
          onClose={() => setAnulando(null)}
        />
      )}
      {anotando && (
        <DepositoDelBancoModal
          porCobrar={porCobrar}
          bancos={bancos}
          inicial={anotando === 'suelto' ? null : anotando}
          onClose={() => setAnotando(null)}
          onDone={() => {
            setAnotando(null)
            q.reload()
            onCambio()
          }}
        />
      )}
    </Card>
  )
}

/**
 * LA CONCILIACIÓN DE TARJETA (C4-RF3): el mes cierra contra el banco. Cuánto
 * se vendió con tarjeta, cuánto depositó el banco, cuánto se llevó la máquina de tarjetas (y
 * qué porcentaje es), y cuánto sigue por cobrar.
 */
export function ConciliacionDeTarjetaPanel({ version }: { version: number }) {
  const primerDia = `${hoyLocal().slice(0, 7)}-01`
  const [desde, setDesde] = useState(primerDia)
  const [hasta, setHasta] = useState(hoyLocal())
  const q = useFetch<ConciliacionDeTarjeta>(() => cajaApi.conciliacionTarjeta(desde, hasta), [desde, hasta, version])
  const c = q.data ?? null

  return (
    // Plegado: es la revisión de fin de mes contra el banco, no lo del día. Se
    // abre tocando el título, como los demás ajustes de esta pantalla.
    <Card className="mt-4 p-5">
      <details>
      {/* El título y la explicación van juntos en un solo bloque: la regla global
          pone los `summary` en fila y quedaban pegados ("Conciliación de
          tarjetaEl día cierra..."). */}
      <summary className="cursor-pointer select-none">
        <div>
          <span className="block text-sm font-medium">Conciliación de tarjeta</span>
          <span className="mt-0.5 block text-xs text-gris">
            El día cierra contra el voucher; el mes cierra contra el banco. Lo que se vendió, lo que
            llegó y lo que se llevó la máquina de tarjetas.
          </span>
        </div>
      </summary>
      <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
        <div className="flex items-end gap-2">
          <Field label="Desde">
            <Input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} className="text-xs" />
          </Field>
          <Field label="Hasta">
            <Input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} className="text-xs" />
          </Field>
        </div>
      </div>
      {q.loading && <Loading />}
      {q.error && <ErrorBox message={q.error} />}
      {c && (
        <>
          <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-5">
            <div>
              <div className="text-xs text-gris">Vendido con tarjeta</div>
              <div className="font-mono tabular-nums text-lg font-medium">{clp(c.vendido.total)}</div>
              <div className="text-xs text-grisclaro">
                Débito {clp(c.vendido.debito)} · Crédito {clp(c.vendido.credito)}
              </div>
            </div>
            <div>
              <div className="text-xs text-gris">Depositó el banco</div>
              <div className="font-mono tabular-nums text-lg font-medium">{clp(c.abonado)}</div>
            </div>
            <div>
              <div className="text-xs text-gris">Comisión</div>
              <div className="font-mono tabular-nums text-lg font-medium">{clp(c.comision)}</div>
              <div className="text-xs text-grisclaro">{porcentajeConComa(c.comisionEfectiva)} de lo vendido</div>
            </div>
            <div>
              <div className="text-xs text-gris">Pendiente de depósito</div>
              <div className="font-mono tabular-nums text-lg font-medium">
                {c.pendienteDeAbono === null ? '' : clp(c.pendienteDeAbono)}
              </div>
              <div className="text-xs text-grisclaro">{c.cuentaPorCobrar?.nombre ?? 'sin cuenta configurada'}</div>
            </div>
            <div>
              <div className="text-xs text-gris">Depósitos en el período</div>
              <div className="font-mono tabular-nums text-lg font-medium">{c.abonos.length}</div>
            </div>
          </div>
          {c.abonos.length > 0 && (
            <div className="mt-3 space-y-1">
              {c.abonos.map((a) => (
                <div
                  key={a.id}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border border-linea px-3 py-2 text-sm ${
                    a.estado === 'revertido' ? 'text-grisclaro line-through' : ''
                  }`}
                >
                  <div>
                    <span className="font-medium">{a.fecha.split('-').reverse().join('-')}</span>
                    {a.desde && a.hasta && (
                      <span className="ml-2 text-xs text-grisclaro">
                        cubre del {a.desde.split('-').reverse().join('-')} al {a.hasta.split('-').reverse().join('-')}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    {a.medio && a.medio !== 'ambos' && <Badge tone="gray">{NOMBRE_DEL_MEDIO[a.medio].toLowerCase()}</Badge>}
                    <span className="font-mono tabular-nums">{clp(a.montoAbonado)}</span>
                    {a.comision === null ? (
                      <Badge tone="gray">sin comisión declarada</Badge>
                    ) : (
                      <Badge tone="amber">comisión {clp(a.comision)}</Badge>
                    )}
                    {a.estado === 'revertido' && <Badge tone="red">revertido</Badge>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
      </details>
    </Card>
  )
}
