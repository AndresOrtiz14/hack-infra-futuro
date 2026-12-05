import { useMemo, useState, type FormEvent } from 'react'
import {
  clientesApi,
  type Cliente,
  type CorregirClienteInput,
} from '../api/clientes'
import { preciosClienteApi, type PrecioEspecial } from '../api/precios-cliente'
import { productosApi, type Producto } from '../api/productos'
import { clp, fechaHora } from '../lib/format'
import { buscadorDe } from '../lib/buscar'
import { useFetch } from '../lib/useFetch'
import { coincideRut, formatearRut, normalizarRut } from '../lib/rut'
import { toast } from '../lib/toast'
import { descargarCsv } from '../lib/exportar'
import {
  COLUMNAS_DEL_EXCEL_DE_CLIENTES,
  filtroDeLasUltimasCompras,
  quienPonePreciosEspeciales,
  ultimasComprasDe,
} from '../lib/ficha-del-cliente'
import { useAuth } from '../lib/auth'
import { PISTA_CON_RUT, vacioDeLaBusqueda } from '../lib/vacio-de-la-busqueda'
import { fiadoApi, type CuentaCorriente } from '../api/fiado'
import { diasSinPagarEnPalabras } from '../lib/deudores'
import { ventasApi, type Venta } from '../api/ventas'
import {
  COLUMNAS_DEL_NOMBRE_DE_CLIENTE,
  PLANTILLA_DE_CLIENTES,
  filaDeCliente,
} from '../lib/carga-inicial'
import { CargaDesdePlanilla } from '../components/CargaDesdePlanilla'
import { NuevoClienteModal } from '../components/NuevoClienteModal'
import { useTerminos } from '../lib/terminologia'
import { cierreDeLaFicha, topeEscrito } from '../lib/guardar-ficha-de-cliente'
import { del, nuevo as nuevoTermino } from '../lib/genero-del-termino'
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
  CampoRut,
} from '../components/ui'

/**
 * EL INTERRUPTOR DE LOS PRECIOS ESPECIALES.
 *
 * La pantalla está hecha y el backend guarda el precio, pero el mostrador no lo
 * lee: al vender se cobra el precio de lista igual. El único servicio que
 * consulta el precio del cliente (ConsultaPrecioProductoService) no lo llama
 * nadie desde ventas, y por eso la tabla catalogo_precios_clientes está en cero
 * filas. Dejarlo a la vista es ofrecerle al comerciante un acuerdo de precio que
 * después no se va a aplicar, y eso se descubre recién cuando el cliente mira la
 * boleta y reclama.
 *
 * Queda apagado, no borrado: la pantalla y la API siguen acá. El día que la
 * venta lea el precio del cliente, esto vuelve con cambiar el interruptor.
 */
const MUESTRA_PRECIOS_ESPECIALES: boolean = false

export function Clientes() {
  const { data, loading, error, reload } = useFetch<Cliente[]>(() => clientesApi.listar())
  const [vista, setVista] = useState<'activos' | 'inactivos'>('activos')
  const [q, setQ] = useState('')
  const [nuevo, setNuevo] = useState(false)
  const [importando, setImportando] = useState(false)
  const t = useTerminos()
  const [sel, setSel] = useState<Cliente | null>(null)

  /** El nombre, sin tildes y en cualquier orden: "jose perez" encuentra a "Pérez José". */
  const porNombre = useMemo(() => buscadorDe(data ?? [], (c) => ({ nombre: c.nombre })), [data])

  const clientes = useMemo(() => {
    let list = (data ?? []).filter((c) => (vista === 'activos' ? c.activo : !c.activo))
    const t = q.trim().toLowerCase()
    if (t) {
      // Los separadores del teléfono se ignoran: se busca "912345678" y el
      // cliente lo tiene guardado como "+56 9 1234 5678".
      const soloDigitos = t.replace(/\D/g, '')
      const calzaElNombre = porNombre.filtro(q)
      list = list.filter(
        (c) =>
          calzaElNombre(c) ||
          // Con o sin puntos: en pantalla se ve "77.123.456-9" y se guarda sin puntos.
          coincideRut(c.rut, t) ||
          (soloDigitos !== '' && (c.telefono ?? '').replace(/\D/g, '').includes(soloDigitos)),
      )
    }
    return list.sort((a, b) => {
      if (a.esConsumidorFinal !== b.esConsumidorFinal) return a.esConsumidorFinal ? -1 : 1
      return a.nombre.localeCompare(b.nombre)
    })
  }, [data, vista, q, porNombre])

  const inactivos = useMemo(() => (data ?? []).filter((c) => !c.activo).length, [data])
  const enLaVista = vista === 'activos' ? (data ?? []).length - inactivos : inactivos
  const sinCalce = vacioDeLaBusqueda(q, enLaVista > 0, PISTA_CON_RUT)

  return (
    <div>
      <PageHeader
        title={t.cliente.plural}
        subtitle={`Tu cartera. Para emitir factura, completa los datos de factura ${del(t.cliente)}.`}
        action={
          // Enteros: en el celular cada botón se partía en dos líneas.
          <div className="flex flex-wrap gap-2 [&>button]:whitespace-nowrap">
            <Button
              variant="ghost"
              disabled={clientes.length === 0}
              onClick={() => descargarCsv('clientes', COLUMNAS_DEL_EXCEL_DE_CLIENTES, clientes)}
            >
              Bajar a Excel
            </Button>
            <Button variant="ghost" onClick={() => setImportando(true)}>
              Subir mi lista
            </Button>
            <Button onClick={() => setNuevo(true)}>+ {nuevoTermino(t.cliente)}</Button>
          </div>
        }
      />

      {loading && <EsqueletoDeTabla />}
      {error && <ErrorBox message={error} />}

      {data && (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <div className="flex rounded-lg bg-white p-0.5 shadow-[0_0_0_1px_var(--color-linea)]">
              <button
                onClick={() => setVista('activos')}
                className={`rounded-lg px-3 py-1.5 text-sm transition ${
                  vista === 'activos' ? 'bg-bgsoft font-semibold text-tinta' : 'text-gris'
                }`}
              >
                Activos
              </button>
              <button
                onClick={() => setVista('inactivos')}
                className={`rounded-lg px-3 py-1.5 text-sm transition ${
                  vista === 'inactivos' ? 'bg-bgsoft font-semibold text-tinta' : 'text-gris'
                }`}
              >
                Inactivos{inactivos > 0 ? ` (${inactivos})` : ''}
              </button>
            </div>
            <div className="min-w-[220px] flex-1">
              <Input
                placeholder="Buscar por nombre, RUT o teléfono"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
          </div>

          <Card>
            {clientes.length === 0 && sinCalce !== null ? (
              // Hay clientes, pero lo escrito no dejó ninguno: decir "todavía no
              // tienes clientes" hacía crear de nuevo a la vecina y el fiado
              // quedaba en dos fichas. Es "no calza", igual que en Productos.
              <EmptyState message={sinCalce.titulo} hint={sinCalce.pista} />
            ) : clientes.length === 0 ? (
              <EmptyState
                message={
                  vista === 'activos'
                    ? `Todavía no tienes ${t.cliente.pluralMin}.`
                    : `No hay ${t.cliente.pluralMin} desactivados.`
                }
                hint={
                  vista === 'activos'
                    ? 'Anota a los que fían o a los que les haces factura. Para vender no hace falta.'
                    : undefined
                }
                accion={
                  vista === 'activos'
                    ? { texto: `Agregar el primer ${t.cliente.min}`, onClick: () => setNuevo(true) }
                    : undefined
                }
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-linea text-left text-xs font-medium text-gris">
                      <th className="px-4 py-2.5">Cliente</th>
                      {/* En el celular el RUT y el teléfono van debajo del nombre: en
                          columnas, el teléfono quedaba fuera de la pantalla. */}
                      <th className="hidden px-4 py-2.5 sm:table-cell">RUT</th>
                      {/* El teléfono no se veía en ninguna pantalla: para
                          llamar a un cliente había que abrir su ficha. */}
                      <th className="hidden px-4 py-2.5 sm:table-cell">Teléfono</th>
                      <th className="hidden px-4 py-2.5 sm:table-cell">Correo</th>
                      <th className="px-4 py-2.5">
                        <span className="sr-only">Abrir la ficha</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {clientes.map((c) => (
                      <tr
                        key={c.id}
                        onClick={() => !c.esConsumidorFinal && setSel(c)}
                        className={`border-b border-linea last:border-0 ${
                          c.esConsumidorFinal ? '' : 'cursor-pointer hover:bg-bgsoft'
                        }`}
                      >
                        <td className="px-4 py-2.5 font-medium">
                          {c.nombre}
                          {c.esConsumidorFinal && (
                            <span className="ml-2">
                              <Badge>ventas sin identificar</Badge>
                            </span>
                          )}
                          {/* LAS NOTAS A LA VISTA: "paga a 30 días", "no fiarle".
                              Se guardaban, pero no se veían en ninguna parte. */}
                          {c.notas && c.notas.trim() !== '' && (
                            <div className="truncate text-xs font-normal text-gris" title={c.notas}>
                              {c.notas}
                            </div>
                          )}
                          {(c.rut || c.telefono) && (
                            <div className="text-xs font-normal text-gris sm:hidden">
                              {c.rut && <span className="font-mono tabular-nums">{formatearRut(c.rut)}</span>}
                              {c.rut && c.telefono && ' · '}
                              {c.telefono && (
                                <a
                                  href={`tel:${c.telefono.replace(/[^+\d]/g, '')}`}
                                  onClick={(e) => e.stopPropagation()}
                                  className="inline-flex min-h-11 items-center hover:text-acento hover:underline"
                                >
                                  {c.telefono}
                                </a>
                              )}
                            </div>
                          )}
                        </td>
                        {/* Con puntos, como en el carnet y en el resto del sistema. */}
                        <td className="hidden whitespace-nowrap px-4 py-2.5 font-mono tabular-nums text-xs text-gris sm:table-cell">
                          {c.rut ? formatearRut(c.rut) : ''}
                        </td>
                        <td className="hidden whitespace-nowrap px-4 py-2.5 text-gris sm:table-cell">
                          {c.telefono ? (
                            // Enlace de llamada: en la tablet del mostrador se
                            // toca y marca, que es para lo que se busca. Con 44
                            // px de alto: con 19 px el dedo caía en la fila y
                            // abría la ficha en vez de llamar.
                            <a
                              href={`tel:${c.telefono.replace(/[^+\d]/g, '')}`}
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex min-h-11 items-center hover:text-acento hover:underline"
                            >
                              {c.telefono}
                            </a>
                          ) : (
                            ''
                          )}
                        </td>
                        <td className="hidden px-4 py-2.5 text-xs text-gris sm:table-cell">
                          {c.email ?? ''}
                        </td>
                        {/* NADA DECÍA QUE LA FILA SE TOCA. La fila entera abre
                            la ficha, pero eso solo lo descubría el que tocaba
                            por accidente: el botón lo dice a la vista. */}
                        <td className="px-2 py-1 text-right">
                          {!c.esConsumidorFinal && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                setSel(c)
                              }}
                              className="min-h-11 rounded-lg px-3 text-[13px] font-medium text-acento hover:bg-bgsoft"
                            >
                              Editar
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}

      {importando && (
        <SubirMiCartera onClose={() => setImportando(false)} onImportado={reload} />
      )}

      <NuevoClienteModal
        open={nuevo}
        onClose={() => setNuevo(false)}
        onCreated={() => {
          setNuevo(false)
          reload()
        }}
      />
      {sel && (
        <EditarClienteModal
          key={sel.id}
          cliente={sel}
          onClose={() => setSel(null)}
          onChanged={() => {
            setSel(null)
            reload()
          }}
        />
      )}
    </div>
  )
}

function EditarClienteModal({
  cliente,
  onClose,
  onChanged,
}: {
  cliente: Cliente
  onClose: () => void
  onChanged: () => void
}) {
  // Todo sale del listado, que ahora sí trae la ficha completa. Antes el
  // teléfono y el correo arrancaban vacíos aunque el cliente los tuviera, y al
  // guardar se los borraba.
  const [nombre, setNombre] = useState(cliente.nombre)
  const [rut, setRut] = useState(cliente.rut ? formatearRut(cliente.rut) : '')
  const [razonSocial, setRazonSocial] = useState(cliente.razonSocial ?? '')
  const [giro, setGiro] = useState(cliente.giro ?? '')
  const [direccion, setDireccion] = useState(cliente.direccionFiscal ?? '')
  const [comuna, setComuna] = useState(cliente.comuna ?? '')
  const [ciudad, setCiudad] = useState(cliente.ciudad ?? '')
  const [dirContacto, setDirContacto] = useState(cliente.direccion ?? '')
  const [notas, setNotas] = useState(cliente.notas ?? '')
  const [telefono, setTelefono] = useState(cliente.telefono ?? '')
  const [email, setEmail] = useState(cliente.email ?? '')
  const [correoIntercambio, setCorreoIntercambio] = useState(cliente.correoIntercambio ?? '')
  const [confirmando, setConfirmando] = useState(false)
  const [saving, setSaving] = useState(false)
  /**
   * Hasta cuánto se le fía. Vacío es SIN TOPE, y 0 es "a este no se le fía
   * nada": son decisiones distintas y el comerciante las distingue.
   */
  const [tope, setTope] = useState(
    cliente.topeFiado === null || cliente.topeFiado === undefined ? '' : String(cliente.topeFiado),
  )
  // Cambiar el tope lo autoriza un administrador: lo pedía el mismo cajero que iba a fiar.
  const [claveTope, setClaveTope] = useState('')
  const topeEscritoAhora = topeEscrito(tope)
  const cambiaElTope = topeEscritoAhora !== undefined && topeEscritoAhora !== (cliente.topeFiado ?? null)

  const facturable =
    rut.trim() !== '' &&
    razonSocial.trim() !== '' &&
    giro.trim() !== '' &&
    direccion.trim() !== '' &&
    comuna.trim() !== ''

  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (saving) return
    setSaving(true)
    try {
      // Solo lo que de verdad cambió, en una sola llamada. Un campo vacío que
      // antes tenía dato se manda como null: eso es borrarlo a propósito, y es
      // lo único que lo distingue de "no lo toqué".
      const cambios: CorregirClienteInput = {}
      const distinto = (valor: string, actual: string | null) => valor.trim() !== (actual ?? '')
      const oNull = (valor: string) => valor.trim() || null

      if (nombre.trim() && distinto(nombre, cliente.nombre)) cambios.nombre = nombre.trim()
      if (distinto(rut, cliente.rut)) cambios.rut = oNull(rut.trim() ? normalizarRut(rut) : '')
      if (distinto(razonSocial, cliente.razonSocial)) cambios.razonSocial = oNull(razonSocial)
      if (distinto(giro, cliente.giro)) cambios.giro = oNull(giro)
      if (distinto(direccion, cliente.direccionFiscal)) cambios.direccion = oNull(direccion)
      if (distinto(comuna, cliente.comuna)) cambios.comuna = oNull(comuna)
      if (distinto(ciudad, cliente.ciudad)) cambios.ciudad = oNull(ciudad)
      // Un servidor anterior no conoce el campo: solo se manda si cambió.
      if (distinto(correoIntercambio, cliente.correoIntercambio ?? null)) cambios.correoIntercambio = oNull(correoIntercambio)
      if (distinto(notas, cliente.notas)) cambios.notas = notas.trim()

      const contacto: NonNullable<CorregirClienteInput['contacto']> = {}
      if (distinto(dirContacto, cliente.direccion)) contacto.direccion = oNull(dirContacto)
      if (distinto(telefono, cliente.telefono)) contacto.telefono = oNull(telefono)
      if (distinto(email, cliente.email)) contacto.email = oNull(email)
      if (Object.keys(contacto).length > 0) cambios.contacto = contacto

      // El tope va por su propio camino: no es un dato de la ficha comercial
      // sino una decisión sobre cuánta plata se le presta.
      const topeNuevo = topeEscrito(tope)
      const topeCambiado = topeNuevo !== undefined && topeNuevo !== (cliente.topeFiado ?? null)
      if (topeCambiado) await clientesApi.fijarTopeFiado(cliente.id, topeNuevo, claveTope)

      const fichaCambiada = Object.keys(cambios).length > 0
      if (fichaCambiada) await clientesApi.corregir(cliente.id, cambios)

      const cierre = cierreDeLaFicha({ topeCambiado, fichaCambiada })
      if (cierre.aviso !== null) toast(cierre.aviso)
      if (cierre.recargar) onChanged()
      else onClose()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo guardar', 'error')
    } finally {
      setClaveTope('')
      setSaving(false)
    }
  }

  async function toggleActivo() {
    if (cliente.activo && !confirmando) {
      setConfirmando(true)
      return
    }
    try {
      await (cliente.activo
        ? clientesApi.desactivar(cliente.id)
        : clientesApi.reactivar(cliente.id))
      toast(cliente.activo ? 'Cliente desactivado' : 'Cliente reactivado')
      onChanged()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo cambiar el estado', 'error')
    }
  }

  return (
    <Modal open onClose={onClose} title={cliente.nombre} ancho="lg">
      <form onSubmit={guardar} className="space-y-4">
          {/* LO QUE PASA CON ESTE CLIENTE, antes que sus datos: cuánto debe y
              qué compró. Antes la ficha era solo un formulario, y para saber
              si debía había que ir a Fiado y buscarlo. */}
          <MovimientosDelCliente cliente={cliente} />

          <Field label="Notas">
            <textarea
              value={notas}
              onChange={(e) => setNotas(e.target.value)}
              rows={2}
              placeholder="Paga a 30 días, avisar antes de despachar..."
              className="w-full rounded-lg border border-linea bg-white px-3 py-2 text-sm outline-none focus:border-acento"
            />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Nombre">
              <Input value={nombre} onChange={(e) => setNombre(e.target.value)} required />
            </Field>
            <Field label="RUT">
              <CampoRut value={rut} onChange={setRut} placeholder="12.345.678-5" />
            </Field>
          </div>

          <div className="rounded-lg border border-linea p-3">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-sm font-medium">Datos de factura</span>
              {facturable ? (
                <Badge tone="green">listo para factura</Badge>
              ) : (
                <Badge>incompletos</Badge>
              )}
            </div>
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <Field label="Razón social">
                  <Input value={razonSocial} onChange={(e) => setRazonSocial(e.target.value)} />
                </Field>
                <Field label="Giro">
                  <Input value={giro} onChange={(e) => setGiro(e.target.value)} placeholder="Restaurante" />
                </Field>
              </div>
              <Field label="Dirección">
                <Input value={direccion} onChange={(e) => setDireccion(e.target.value)} />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Comuna">
                  <Input value={comuna} onChange={(e) => setComuna(e.target.value)} />
                </Field>
                <Field label="Ciudad">
                  <Input value={ciudad} onChange={(e) => setCiudad(e.target.value)} placeholder="opcional" />
                </Field>
              </div>
              {/* A DÓNDE LE LLEGAN SUS FACTURAS. La ley obliga a mandarle el XML a esta
                  casilla; sin ella, sale a su correo de contacto. */}
              <Field label="Correo de intercambio">
                <Input
                  type="email"
                  value={correoIntercambio}
                  onChange={(e) => setCorreoIntercambio(e.target.value)}
                  placeholder="dte@empresa.cl"
                />
                <p className="mt-1 text-xs text-grisclaro">
                  Donde recibe sus facturas electrónicas. Si lo dejas vacío, se las mandamos a su correo de contacto.
                </p>
              </Field>
            </div>
          </div>

          <div className="rounded-lg border border-linea p-3">
            <span className="mb-3 block text-sm font-medium">Contacto</span>
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <Field label="Teléfono">
                  <Input value={telefono} onChange={(e) => setTelefono(e.target.value)} placeholder="+56 9 1234 5678" />
                </Field>
                <Field label="Correo">
                  <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="opcional" />
                </Field>
              </div>
              <Field label="Dirección de entrega">
                <Input
                  value={dirContacto}
                  onChange={(e) => setDirContacto(e.target.value)}
                  placeholder="si es distinta de la de la factura"
                />
              </Field>
              {/* HASTA CUÁNTO SE LE FÍA. Con el tope puesto, el mostrador
                  frena la venta a crédito que lo pasa y dice cuánto debe: es
                  tener la conversación "ya me debes mucho" a tiempo. */}
              <Field label="Hasta cuánto le fías">
                <CampoPesos value={tope} onChange={setTope} placeholder="sin tope" />
                <p className="mt-1 text-xs text-grisclaro">
                  Vacío es sin tope. Con 0 no se le fía nada. Al pasarse, el mostrador avisa y no
                  emite hasta que le cobres o le subas el tope.
                </p>
              </Field>
              {cambiaElTope && (
                <Field label="Clave de administrador, para cambiar el tope">
                  <Input
                    type="password"
                    autoComplete="off"
                    data-analitica-ocultar
                    value={claveTope}
                    onChange={(e) => setClaveTope(e.target.value)}
                    required
                  />
                </Field>
              )}
            </div>
          </div>

          {/* LOS PRECIOS ESPECIALES, APAGADOS. En una distribuidora es media
              negociación, pero hoy el mostrador no los lee: ver
              MUESTRA_PRECIOS_ESPECIALES arriba. El tope de fiado y los datos
              para la factura se quedan donde estaban. */}
          {MUESTRA_PRECIOS_ESPECIALES && <PreciosDelCliente clienteId={cliente.id} />}

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={toggleActivo}
              className={`text-sm font-medium ${
                cliente.activo
                  ? confirmando
                    ? 'text-error'
                    : 'text-gris hover:text-error'
                  : 'text-acento hover:underline'
              }`}
            >
              {cliente.activo
                ? confirmando
                  ? 'Confirmar desactivación'
                  : 'Desactivar cliente'
                : 'Reactivar cliente'}
            </button>
            <div className="flex gap-2">
              <Button type="button" variant="ghost" onClick={onClose}>
                Cancelar
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Guardando' : 'Guardar'}
              </Button>
            </div>
          </div>
      </form>
    </Modal>
  )
}

/**
 * CUÁNTO DEBE Y QUÉ COMPRÓ, arriba de la ficha.
 *
 * Lee la libreta (fiado) y las ventas con los permisos de quien mira: si la
 * persona no tiene alguno de esos módulos, esa parte simplemente no aparece.
 */
function MovimientosDelCliente({ cliente }: { cliente: Cliente }) {
  // La cuenta entera y no solo el saldo: trae también cuántos días lleva sin pagar.
  const cuentaQ = useFetch<CuentaCorriente | null>(() => fiadoApi.cuentaDe(cliente.id).catch(() => null))
  const comprasQ = useFetch<Venta[] | null>(() =>
    ventasApi
      .listar(filtroDeLasUltimasCompras(cliente))
      .then((ventas) => ultimasComprasDe(ventas, cliente.id))
      .catch(() => null),
  )
  const deuda = cuentaQ.data?.saldoDeudor ?? null
  const sinPagar = cuentaQ.data ? diasSinPagarEnPalabras(cuentaQ.data) : null
  const compras = comprasQ.data
  if ((deuda === null || deuda === undefined) && (compras === null || compras === undefined || compras.length === 0)) {
    return null
  }
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      <div className="rounded-lg border border-linea p-3">
        <div className="text-xs text-gris">Debe (fiado)</div>
        <div className={`font-mono text-xl tabular-nums ${deuda && deuda > 0 ? 'font-medium text-error' : ''}`}>
          {clp(deuda ?? 0)}
        </div>
        {sinPagar && <div className="text-sm">{sinPagar}</div>}
        {cliente.topeFiado !== null && cliente.topeFiado !== undefined && (
          <div className="text-xs text-gris">tope {clp(cliente.topeFiado)}</div>
        )}
      </div>
      <div className="rounded-lg border border-linea p-3 sm:col-span-2">
        <div className="mb-1 text-xs text-gris">Últimas compras</div>
        {compras === null || compras === undefined || compras.length === 0 ? (
          <p className="text-sm text-gris">Todavía no tiene compras a su nombre.</p>
        ) : (
          <div className="divide-y divide-linea">
            {compras.map((v) => (
              <div key={v.id} className="flex items-center justify-between gap-2 py-1 text-sm">
                <span className="text-gris">{fechaHora(v.fecha)}</span>
                <span className="text-xs text-gris">
                  {v.tipoDocumento} {v.folioAsignado ?? v.folio ?? v.correlativo}
                </span>
                <span className="font-mono tabular-nums">{clp(v.totales?.total ?? 0)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

/**
 * SUBIR LA CARTERA DE CLIENTES.
 *
 * El mismo recorrido que la de productos (plantilla, vista previa, importar), y
 * por el mismo motivo: el que sube cien clientes necesita saber cuáles no
 * entran y por qué antes de guardar. Lo único distinto es por qué se los
 * reconoce: por RUT, que es el identificador de verdad de quien factura.
 */
function SubirMiCartera({ onClose, onImportado }: { onClose: () => void; onImportado: () => void }) {
  const t = useTerminos()
  return (
    <CargaDesdePlanilla
      titulo={`Subir mi lista de ${t.cliente.pluralMin}`}
      cosas={{ singular: t.cliente.min, plural: t.cliente.pluralMin }}
      plantilla={PLANTILLA_DE_CLIENTES}
      columnasDelNombre={COLUMNAS_DEL_NOMBRE_DE_CLIENTE}
      tituloDelNombre="Cliente"
      instrucciones={
        <p>
          Con el nombre alcanza. El RUT, el contacto y los datos de factura, si los tienes. A los que
          ya están cargados se les completa el contacto; los datos de factura que cargaste a mano no
          se tocan.
        </p>
      }
      preparar={filaDeCliente}
      simular={clientesApi.simularImportacion}
      importar={clientesApi.importar}
      pantalla={`${t.cliente.plural}, subir mi lista`}
      onClose={onClose}
      onImportado={onImportado}
    />
  )
}

/**
 * QUÉ PRECIO LE HAGO A ESTE CLIENTE.
 *
 * Va acá, dentro de su ficha, y no en una pantalla aparte: el precio especial
 * se acuerda hablando con el cliente, y es donde uno lo va a buscar. La columna
 * del precio de lista está al lado para que la comparación no haya que hacerla
 * de memoria.
 */
function PreciosDelCliente({ clienteId }: { clienteId: string }) {
  const { user } = useAuth()
  /** `null` si puede ponerlos y quitarlos; si no, lo que se le dice en su lugar. */
  const soloLosVe = quienPonePreciosEspeciales(user)
  const preciosQ = useFetch<PrecioEspecial[]>(() => preciosClienteApi.listar(clienteId), [clienteId])
  const productosQ = useFetch<Producto[]>(() => productosApi.listar())
  const [productoId, setProductoId] = useState('')
  const [precio, setPrecio] = useState('')
  const [guardando, setGuardando] = useState(false)

  const especiales = preciosQ.data ?? []
  const productos = productosQ.data ?? []
  const yaTiene = new Set(especiales.map((e) => e.productoId))
  const disponibles = productos.filter((p) => !yaTiene.has(p.id))
  const elegido = productos.find((p) => p.id === productoId)

  async function fijar() {
    const monto = Math.round(Number(precio))
    if (productoId === '' || !Number.isFinite(monto) || monto <= 0) {
      toast('Elige el producto y ponle un precio', 'error')
      return
    }
    setGuardando(true)
    try {
      await preciosClienteApi.fijar(clienteId, productoId, monto)
      setProductoId('')
      setPrecio('')
      preciosQ.reload()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo guardar', 'error')
    } finally {
      setGuardando(false)
    }
  }

  async function quitar(id: string) {
    try {
      await preciosClienteApi.quitar(clienteId, id)
      preciosQ.reload()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo quitar', 'error')
    }
  }

  return (
    <div className="rounded-lg border border-linea p-3">
      <div className="mb-1 text-sm font-medium">Precios especiales</div>
      <p className="mb-2 text-xs text-grisclaro">
        Lo que paga este cliente cuando es distinto del precio de lista. Se aplica solo al vender.
      </p>

      {especiales.length > 0 && (
        <table className="mb-3 w-full text-sm">
          <thead>
            <tr className="border-b border-linea text-left text-xs uppercase tracking-wide text-grisclaro">
              <th className="py-1.5 font-medium">Producto</th>
              <th className="py-1.5 text-right font-medium">Lista</th>
              <th className="py-1.5 text-right font-medium">Le haces</th>
              <th className="py-1.5 text-right font-medium">Diferencia</th>
              <th className="py-1.5" />
            </tr>
          </thead>
          <tbody>
            {especiales.map((e) => (
              <tr key={e.productoId} className="border-b border-linea last:border-0">
                <td className="py-1.5">{e.nombre}</td>
                <td className="py-1.5 text-right font-mono tabular-nums text-gris">{clp(e.precioLista)}</td>
                <td className="py-1.5 text-right font-mono tabular-nums font-medium">{clp(e.precio)}</td>
                <td className="py-1.5 text-right font-mono tabular-nums text-xs">
                  {e.diferencia === 0 ? (
                    <span className="text-grisclaro">igual</span>
                  ) : e.diferencia > 0 ? (
                    <span className="text-acento">{clp(e.diferencia)} menos</span>
                  ) : (
                    /* Un precio especial MÁS caro suele ser un error de tipeo, y
                       sin marcarlo el cliente lo descubre en la factura. */
                    <span className="text-error">{clp(-e.diferencia)} más</span>
                  )}
                </td>
                <td className="py-1.5 text-right">
                  {soloLosVe === null && (
                    <button
                      type="button"
                      onClick={() => void quitar(e.productoId)}
                      aria-label={`Quitar el precio especial de ${e.nombre}`}
                      className="text-gris hover:text-error"
                    >
                      ×
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {soloLosVe !== null ? (
        <p className="text-xs text-grisclaro">{soloLosVe}</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          <select
            value={productoId}
            onChange={(e) => {
              setProductoId(e.target.value)
              // Arranca en el precio de lista: casi siempre se baja un poco desde
              // ahí, y tipearlo de cero invita a equivocarse de cifra.
              const p = productos.find((x) => x.id === e.target.value)
              setPrecio(p === undefined ? '' : String(p.precio))
            }}
            className="min-w-48 flex-1 rounded-lg border border-linea bg-white px-3 py-2 text-sm outline-none focus:border-acento"
            aria-label="Producto"
          >
            <option value="">Agregar un producto</option>
            {disponibles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre} · {clp(p.precio)}
              </option>
            ))}
          </select>
          <CampoPesos
            value={precio}
            onChange={setPrecio}
            placeholder="precio"
            className="w-28 text-right font-mono tabular-nums"
            aria-label="Precio para este cliente"
          />
          <Button type="button" variant="ghost" onClick={() => void fijar()} disabled={guardando}>
            Fijar
          </Button>
        </div>
      )}
      {soloLosVe === null && elegido !== undefined && Number(precio) > 0 && Number(precio) > elegido.precio && (
        <p className="mt-2 text-xs text-error">
          Le estarías cobrando más caro que el precio de lista.
        </p>
      )}
    </div>
  )
}
