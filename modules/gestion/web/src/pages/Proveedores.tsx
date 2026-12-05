import { useMemo, useState } from 'react'
import {
  envasesProveedorApi,
  proveedoresApi,
  type EnvasesEnPoderMio,
  type Proveedor,
  type SaldoDelProveedor,
} from '../api/proveedores'
import { clp } from '../lib/format'
import { useFetch } from '../lib/useFetch'
import { coincideRut, formatearRut, normalizarRut } from '../lib/rut'
import { choqueDeRut, separarQuitados } from '../lib/proveedores-quitados'
import { toast } from '../lib/toast'
import { descargarCsv } from '../lib/exportar'
import { PISTA_CON_RUT, vacioDeLaBusqueda } from '../lib/vacio-de-la-busqueda'
import { useConfirmar } from '../components/Confirmar'
import {
  EsqueletoDeTabla,
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
  CampoRut,
} from '../components/ui'

/**
 * A quién le compras.
 *
 * El backend de compras ya existía entero (proveedores, facturas de compra,
 * gastos y categorías) y solo Gastos tenía pantalla. Esta es la primera mitad
 * de cablearlo: sin proveedores cargados no se puede registrar una factura de
 * compra, que es lo que ingresa mercadería al stock.
 */
export function Proveedores() {
  // Con los quitados: se ofrecen para volver a ponerlos, y el formulario avisa
  // si el RUT que se escribe es de uno de ellos antes de chocar con el servidor.
  const { data, loading, error, reload } = useFetch<Proveedor[]>(() =>
    proveedoresApi.listar({ incluirQuitados: true }),
  )
  const { enLista, quitados } = useMemo(() => separarQuitados(data ?? []), [data])
  const [verQuitados, setVerQuitados] = useState(false)
  const [q, setQ] = useState('')
  const [nuevo, setNuevo] = useState(false)
  const [editando, setEditando] = useState<Proveedor | null>(null)
  /** Los cajones que le dejaron al negocio y todavía no volvieron. */
  const envasesQ = useFetch<EnvasesEnPoderMio[]>(() => envasesProveedorApi.saldos())
  const [anotandoCajones, setAnotandoCajones] = useState(false)
  /**
   * CUÁNTO LE DEBES A CADA UNO Y QUÉ VENCE ESTA SEMANA. Antes esta pantalla era
   * una libreta de teléfonos y la deuda se sumaba a mano en Compras. Con el
   * servidor de antes del 19-10 no hay saldos: la pantalla sigue como era.
   */
  const saldosQ = useFetch<SaldoDelProveedor[] | null>(() => proveedoresApi.saldos().catch(() => null))
  const saldoDe = useMemo(
    () => new Map((saldosQ.data ?? []).map((s) => [s.proveedorId, s])),
    [saldosQ.data],
  )
  const deuda = useMemo(() => {
    const filas = saldosQ.data ?? []
    return {
      total: filas.reduce((suma, s) => suma + s.saldo, 0),
      vencido: filas.reduce((suma, s) => suma + s.vencido, 0),
      semana: filas.reduce((suma, s) => suma + s.venceEstaSemana, 0),
      urgentes: filas.filter((s) => s.vencido > 0 || s.venceEstaSemana > 0),
    }
  }, [saldosQ.data])
  const { confirmar, dialogo } = useConfirmar()

  const proveedores = useMemo(() => {
    const texto = q.trim().toLowerCase()
    const lista = enLista.filter((p) => {
      if (texto === '') return true
      // Los separadores del teléfono se ignoran: se busca "912345678" y el
      // proveedor lo tiene guardado como "+56 9 1234 5678".
      const digitos = texto.replace(/\D/g, '')
      return (
        p.nombre.toLowerCase().includes(texto) ||
        // Con o sin puntos, igual que en Clientes.
        coincideRut(p.rut, texto) ||
        (digitos !== '' && (p.telefono ?? '').replace(/\D/g, '').includes(digitos))
      )
    })
    return lista.sort((a, b) => a.nombre.localeCompare(b.nombre))
  }, [enLista, q])
  // Hay proveedores pero lo escrito no dejó ninguno: "no calza", como en Clientes.
  const sinCalce = vacioDeLaBusqueda(q, enLista.length > 0, PISTA_CON_RUT)

  /**
   * QUITAR VIVE DENTRO DE EDITAR. Estaba en rojo pegado a Editar en cada fila,
   * y un toque corrido sacaba al proveedor. Ahora se llega abriendo su ficha,
   * y se pregunta con el cuadro de la aplicación, no con la ventanita del
   * navegador.
   */
  async function desactivar(proveedor: Proveedor) {
    const sigue = await confirmar({
      titulo: `¿Desactivar a ${proveedor.nombre}?`,
      texto:
        'Sale de la lista de proveedores. Sus compras quedan guardadas y, si vuelves a comprarle, lo reactivas desde abajo.',
      boton: 'Sí, desactivar',
      peligro: true,
    })
    if (!sigue) return
    try {
      await proveedoresApi.desactivar(proveedor.id)
      toast('Proveedor desactivado')
      reload()
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo desactivar', 'error')
    }
  }

  /** Quitar a alguien por error, o volver a comprarle, ya tiene vuelta. */
  async function volverAPoner(proveedor: Proveedor) {
    try {
      await proveedoresApi.activar(proveedor.id)
      toast(`${proveedor.nombre} está activo de nuevo`)
      reload()
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo reactivar', 'error')
    }
  }

  return (
    <div>
      {dialogo}
      <PageHeader
        title="Proveedores"
        subtitle="A quién le compras. Los vas a necesitar para anotar tus compras."
        action={
          // Enteros: en el celular cada botón se partía en dos líneas.
          <div className="flex flex-wrap gap-2 [&>button]:whitespace-nowrap">
            <Button
              variant="ghost"
              disabled={proveedores.length === 0}
              onClick={() =>
                descargarCsv(
                  'proveedores',
                  [
                    { encabezado: 'Proveedor', valor: (p: Proveedor) => p.nombre },
                    { encabezado: 'RUT', valor: (p: Proveedor) => p.rut ?? '' },
                    { encabezado: 'Teléfono', valor: (p: Proveedor) => p.telefono ?? '' },
                    { encabezado: 'Correo', valor: (p: Proveedor) => p.email ?? '' },
                    { encabezado: 'Notas', valor: (p: Proveedor) => p.notas ?? '' },
                  ],
                  proveedores,
                )
              }
            >
              Bajar a Excel
            </Button>
            {/* Decía solo "Cajones" y nadie sabía qué hacía: anota los cajones
                y envases que deja el proveedor y los vacíos que se le devuelven. */}
            <Button variant="ghost" onClick={() => setAnotandoCajones(true)}>
              Cajones prestados
            </Button>
            <Button onClick={() => setNuevo(true)}>+ Nuevo proveedor</Button>
          </div>
        }
      />

      <div className="mb-4">
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar por nombre, RUT o teléfono"
          className="max-w-sm"
        />
      </div>

      {deuda.total > 0 && (
        <Card className="mb-4 p-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <div className="text-sm text-gris">Les debes</div>
              <div className="font-mono text-2xl font-medium tabular-nums">{clp(deuda.total)}</div>
            </div>
            <div>
              <div className="text-sm text-gris">Ya vencido</div>
              <div className={`font-mono text-2xl font-medium tabular-nums ${deuda.vencido > 0 ? 'text-error' : ''}`}>
                {clp(deuda.vencido)}
              </div>
            </div>
            <div>
              <div className="text-sm text-gris">Vence esta semana</div>
              <div className={`font-mono text-2xl font-medium tabular-nums ${deuda.semana > 0 ? 'text-alerta' : ''}`}>
                {clp(deuda.semana)}
              </div>
            </div>
          </div>
          {deuda.urgentes.length > 0 && (
            <ul className="mt-3 space-y-1 border-t border-linea pt-3 text-sm">
              {deuda.urgentes.map((s) => (
                <li key={s.proveedorId} className="flex flex-wrap justify-between gap-2">
                  <span className="font-medium">{s.nombre}</span>
                  <span className="text-gris">
                    {s.vencido > 0 && <span className="text-error">vencido {clp(s.vencido)}</span>}
                    {s.vencido > 0 && s.venceEstaSemana > 0 && ' · '}
                    {s.venceEstaSemana > 0 && <span className="text-alerta">esta semana {clp(s.venceEstaSemana)}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-xs text-gris">Se paga desde Compras, entera o en abonos.</p>
        </Card>
      )}

      {/* CAJONES AFUERA. El puesto de la feria los reclama y el que los pierde
          los paga: hasta acá vivían en la memoria del que va a la feria. */}
      {(envasesQ.data ?? []).some((e) => e.enPoderMio > 0) && (
        <Card className="mb-4 p-5">
          <div className="mb-2 flex items-center justify-between">
            <div>
              <div className="text-sm font-medium">Cajones que les debes</div>
              <div className="text-xs text-gris">
                Acumulado de todos los viajes: uno dejado en marzo sigue afuera hoy.
              </div>
            </div>
            <Button variant="ghost" onClick={() => setAnotandoCajones(true)}>
              Anotar viaje
            </Button>
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
            {(envasesQ.data ?? [])
              .filter((e) => e.enPoderMio > 0)
              .map((e) => (
                <span key={e.proveedorId}>
                  {e.proveedor} <span className="font-mono tabular-nums font-medium">{e.enPoderMio}</span>
                </span>
              ))}
          </div>
        </Card>
      )}

      {loading && <EsqueletoDeTabla />}
      {error !== null && <ErrorBox message={error} />}

      {data !== null && proveedores.length === 0 && sinCalce !== null && (
        <EmptyState message={sinCalce.titulo} hint={sinCalce.pista} />
      )}
      {data !== null && proveedores.length === 0 && sinCalce === null && (
        <EmptyState
          message={quitados.length > 0 ? 'No te queda ningún proveedor en la lista.' : 'Todavía no agregaste proveedores.'}
          hint={
            quitados.length > 0
              ? 'Los desactivados están abajo: puedes reactivarlos.'
              : 'Sirven para anotar las compras y saber a quién le debes.'
          }
          accion={{
            texto: quitados.length > 0 ? 'Agregar un proveedor' : 'Agregar el primer proveedor',
            onClick: () => setNuevo(true),
          }}
        />
      )}

      {proveedores.length > 0 && (
        <Card sinBorde className="overflow-x-auto">
          {/* EN EL CELULAR, UNA TARJETA POR PROVEEDOR. En columnas, las notas y los
              botones quedaban fuera de la pantalla y el teléfono en dos líneas. */}
          <ul className="divide-y divide-linea md:hidden">
            {proveedores.map((p) => (
              <li key={p.id} className="px-4 py-3">
                <div className="font-medium">{p.nombre}</div>
                <div className="mt-0.5 text-xs text-gris">
                  {[p.rut ? formatearRut(p.rut) : null, p.telefono, p.email].filter(Boolean).join(' · ')}
                </div>
                {p.notas && <div className="mt-0.5 text-xs text-gris">{p.notas}</div>}
                <LeDebes saldo={saldoDe.get(p.id)} />
                <div className="mt-2">
                  <Button variant="ghost" onClick={() => setEditando(p)}>
                    Editar
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          <table className="hidden w-full text-sm md:table">
            <thead className="border-b border-linea bg-bgsoft/70 text-left text-xs font-medium uppercase tracking-[0.06em] text-grisclaro">
              <tr>
                <th className="px-4 py-3 font-medium">Proveedor</th>
                <th className="px-4 py-3 font-medium">RUT</th>
                <th className="px-4 py-3 font-medium">Contacto</th>
                <th className="px-4 py-3 font-medium">Notas</th>
                <th className="px-4 py-3 text-right font-medium">Le debes</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-linea">
              {proveedores.map((p) => (
                <tr key={p.id} className="transition-colors hover:bg-bgsoft">
                  <td className="px-4 py-3 font-medium">{p.nombre}</td>
                  {/* Con puntos, como en el carnet y en Clientes. */}
                  <td className="whitespace-nowrap px-4 py-3 font-mono tabular-nums text-xs">
                    {p.rut ? formatearRut(p.rut) : ''}
                  </td>
                  <td className="px-4 py-3">
                    <div className="whitespace-nowrap">{p.telefono ?? ''}</div>
                    {p.email !== null && <div className="text-xs text-gris">{p.email}</div>}
                  </td>
                  <td className="max-w-xs px-4 py-3 text-xs text-gris">{p.notas ?? ''}</td>
                  <td className="px-4 py-3 text-right">
                    <LeDebes saldo={saldoDe.get(p.id)} />
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <Button variant="ghost" onClick={() => setEditando(p)}>
                      Editar
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {/* LOS DESACTIVADOS (en el código, "quitados"), A UN TOQUE. Antes no aparecían en ninguna parte, y
          crearlos de nuevo chocaba con su propio RUT: no había cómo volver a
          comprarles. Cerrado por defecto para no ensuciar la lista de siempre. */}
      {quitados.length > 0 && (
        <div className="mt-4">
          <Button variant="ghost" onClick={() => setVerQuitados((v) => !v)} aria-expanded={verQuitados}>
            {verQuitados
              ? 'Esconder los desactivados'
              : quitados.length === 1
                ? 'Ver el proveedor desactivado'
                : `Ver los ${quitados.length} proveedores desactivados`}
          </Button>
          {verQuitados && (
            <Card sinBorde className="mt-2">
              <div className="px-4 pt-3 text-xs text-gris">
                Desactivados. Conservan sus compras; si vuelves a comprarles, reactívalos.
              </div>
              <ul className="divide-y divide-linea">
                {quitados.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                    <div className="min-w-0">
                      <div className="font-medium">{p.nombre}</div>
                      {p.rut && <div className="font-mono text-xs tabular-nums text-gris">{formatearRut(p.rut)}</div>}
                    </div>
                    <Button variant="ghost" onClick={() => void volverAPoner(p)}>
                      Reactivar
                    </Button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}

      {nuevo && (
        <FormularioProveedor
          todos={data ?? []}
          onClose={() => setNuevo(false)}
          onGuardado={() => {
            setNuevo(false)
            reload()
          }}
        />
      )}
      {editando !== null && (
        <FormularioProveedor
          proveedor={editando}
          todos={data ?? []}
          onClose={() => setEditando(null)}
          onQuitar={() => {
            // Se cierra la ficha antes de preguntar: dos cuadros encimados no
            // se leen.
            const p = editando
            setEditando(null)
            void desactivar(p)
          }}
          onGuardado={() => {
            setEditando(null)
            reload()
          }}
        />
      )}
      {anotandoCajones && (
        <FormularioCajones
          proveedores={proveedores}
          onClose={() => setAnotandoCajones(false)}
          onGuardado={() => {
            setAnotandoCajones(false)
            envasesQ.reload()
          }}
        />
      )}
    </div>
  )
}

export function FormularioProveedor({
  proveedor,
  todos,
  onClose,
  onGuardado,
  onQuitar,
}: {
  proveedor?: Proveedor
  /** Todos, quitados incluidos: para avisar si el RUT ya es de otro. */
  todos: Proveedor[]
  onClose: () => void
  onGuardado: () => void
  /** Sacarlo de la lista. Solo al editar uno que ya existe. */
  onQuitar?: () => void
}) {
  // Prellenado con lo que ya estaba, y NO por comodidad: el backend reemplaza
  // la ficha completa, así que un campo que salga vacío se guarda vacío. Es el
  // mismo bug que tuvo la ficha de clientes.
  const [nombre, setNombre] = useState(proveedor?.nombre ?? '')
  const [rut, setRut] = useState(proveedor?.rut ? formatearRut(proveedor.rut) : '')
  const [telefono, setTelefono] = useState(proveedor?.telefono ?? '')
  const [email, setEmail] = useState(proveedor?.email ?? '')
  const [notas, setNotas] = useState(proveedor?.notas ?? '')
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  /**
   * EL RUT QUE YA ES DE OTRO, DICHO MIENTRAS SE ESCRIBE. Antes se mandaba igual
   * y la pantalla contestaba "El sistema tuvo un problema". Si es de un
   * quitado y se está creando, lo que sirve no es crearlo de nuevo sino volver
   * a ponerlo. Si se está corrigiendo otro, el aviso dice la salida que queda:
   * guardarlo sin RUT.
   */
  const choque = choqueDeRut(todos, rut, proveedor?.id)

  async function volverAPonerElQuitado() {
    if (choque === null) return
    setGuardando(true)
    setError(null)
    try {
      await proveedoresApi.activar(choque.proveedor.id)
      toast(`${choque.proveedor.nombre} está activo de nuevo`)
      onGuardado()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo reactivar')
    } finally {
      setGuardando(false)
    }
  }

  async function guardar() {
    setGuardando(true)
    setError(null)
    try {
      const limpio = (v: string) => (v.trim() === '' ? undefined : v.trim())
      const contacto =
        telefono.trim() === '' && email.trim() === '' && notas.trim() === ''
          ? null
          : {
              telefono: limpio(telefono),
              email: limpio(email) ?? null,
              notas: limpio(notas),
            }
      const cuerpo = { nombre: nombre.trim(), rut: rut.trim() ? normalizarRut(rut) : null, contacto }
      if (proveedor) await proveedoresApi.actualizar(proveedor.id, cuerpo)
      else await proveedoresApi.crear(cuerpo)
      toast(proveedor ? 'Proveedor actualizado' : 'Proveedor creado')
      onGuardado()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={proveedor ? 'Editar proveedor' : 'Nuevo proveedor'}>
      <div className="space-y-3">
        <Field label="Nombre">
          <Input
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            placeholder="Distribuidora Los Andes"
            autoFocus
          />
        </Field>
        <Field label="RUT">
          <CampoRut value={rut} onChange={setRut} placeholder="76.123.456-K" />
        </Field>
        {choque !== null && (
          <div
            role="alert"
            className="rounded-lg border border-alertalinea bg-alertabg px-4 py-3 text-sm leading-relaxed text-tinta"
          >
            {choque.mensaje}
            {/* Solo al crear: corrigiendo otro, reactivar al quitado le
                cerraba el formulario y le partía la deuda en dos. */}
            {choque.ofrecerVolverAPoner && (
              <div className="mt-2">
                <Button variant="ghost" onClick={() => void volverAPonerElQuitado()} disabled={guardando}>
                  Reactivar a {choque.proveedor.nombre}
                </Button>
              </div>
            )}
          </div>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Teléfono">
            <Input
              value={telefono}
              onChange={(e) => setTelefono(e.target.value)}
              placeholder="+56 9 1234 5678"
            />
          </Field>
          <Field label="Correo">
            <Input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="ventas@proveedor.cl"
            />
          </Field>
        </div>
        <Field label="Notas">
          <Input
            value={notas}
            onChange={(e) => setNotas(e.target.value)}
            placeholder="Entrega los martes"
          />
        </Field>
        {error !== null && <ErrorBox message={error} />}
        {/* Desactivar a la izquierda, lejos de Guardar: son las dos cosas que no
            se pueden confundir. */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          {proveedor && onQuitar ? (
            <Button variant="ghost" className="text-error" onClick={onQuitar} disabled={guardando}>
              Desactivar
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onClose}>
              Cancelar
            </Button>
            <Button onClick={() => void guardar()} disabled={guardando || nombre.trim() === '' || choque !== null}>
              {guardando ? 'Guardando' : 'Guardar'}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  )
}

/**
 * EL VIAJE A LA FERIA, VISTO DESDE LOS CAJONES.
 *
 * Los dos números juntos porque así pasa: llegan cajones llenos y se devuelven
 * los vacíos del viaje anterior, en el mismo momento y con la misma persona.
 */
function FormularioCajones({
  proveedores,
  onClose,
  onGuardado,
}: {
  proveedores: Proveedor[]
  onClose: () => void
  onGuardado: () => void
}) {
  const [proveedorId, setProveedorId] = useState(proveedores[0]?.id ?? '')
  const [recibidos, setRecibidos] = useState('')
  const [devueltos, setDevueltos] = useState('')
  const [nota, setNota] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)

  async function guardar() {
    setGuardando(true)
    setError(null)
    try {
      await envasesProveedorApi.registrar({
        proveedorId,
        recibidos: recibidos === '' ? undefined : Number(recibidos),
        devueltos: devueltos === '' ? undefined : Number(devueltos),
        nota: nota.trim() === '' ? undefined : nota.trim(),
      })
      toast('Cajones anotados')
      onGuardado()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo anotar')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title="Cajones prestados">
      <div className="space-y-3">
        <p className="text-[13px] text-gris">
          Los cajones, jabas o envases que te deja el proveedor y tienes que devolverle. Anota cuántos te dejó y
          cuántos vacíos le devolviste: así sabes cuántos le debes.
        </p>
        <Field label="Proveedor">
          <Select value={proveedorId} onChange={(e) => setProveedorId(e.target.value)}>
            {proveedores.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Cajones que te dejó">
            <Input
              value={recibidos}
              onChange={(e) => setRecibidos(e.target.value)}
              inputMode="numeric"
              placeholder="0"
            />
          </Field>
          <Field label="Vacíos que le devolviste">
            <Input
              value={devueltos}
              onChange={(e) => setDevueltos(e.target.value)}
              inputMode="numeric"
              placeholder="0"
            />
          </Field>
        </div>
        <Field label="Nota">
          <Input
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            placeholder="Quedaron 4 en la bodega"
          />
        </Field>
        {error !== null && <ErrorBox message={error} />}
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => void guardar()} disabled={guardando || proveedorId === ''}>
            {guardando ? 'Guardando' : 'Anotar'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

/** Lo que se le debe a un proveedor, en la fila: el saldo y, si hay, lo vencido o lo que vence pronto. */
function LeDebes({ saldo }: { saldo: SaldoDelProveedor | undefined }) {
  if (saldo === undefined || saldo.saldo <= 0) return null
  return (
    <div className="text-sm">
      <span className="font-mono tabular-nums font-medium">{clp(saldo.saldo)}</span>
      {saldo.vencido > 0 && <div className="text-xs text-error">vencido {clp(saldo.vencido)}</div>}
      {saldo.vencido === 0 && saldo.venceEstaSemana > 0 && (
        <div className="text-xs text-alerta">vence esta semana {clp(saldo.venceEstaSemana)}</div>
      )}
    </div>
  )
}
