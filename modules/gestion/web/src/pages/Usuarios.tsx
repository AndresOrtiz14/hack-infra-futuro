import { useState, type FormEvent } from 'react'
import { accionesDeUsuario, porQueNoSeDesactiva } from '../lib/acciones-de-usuario'
import { nombreDelModulo } from '../lib/nombre-del-modulo'
import { usuariosApi, modulosOtorgables, type FiadoPorCostumbre, type Usuario } from '../api/usuarios'
import { sucursalesApi, type Sucursal } from '../api/sucursales'
import {
  dondeTrabaja,
  hayQueElegirLocal,
  localInicial,
  nombreDeLaCasaMatriz,
  opcionesDeLocal,
  otrosLocalesIniciales,
  otrosLocalesPosibles,
  sinLocalAsignado,
  sucursalParaGuardar,
} from '../lib/local-de-la-persona'
import { marcarLeidoElAvisoDeFiado, textoDelAvisoDeFiado, yaLeyoElAvisoDeFiado } from '../lib/aviso-de-fiado'
import { empresaDelSubdominio } from '../api/config'
import { useAuth } from '../lib/auth'
import { useFetch } from '../lib/useFetch'
import { MiClaveModal } from '../components/MiClaveModal'
import { useConfirmar } from '../components/Confirmar'
import { toast } from '../lib/toast'
import {
  PERFILES,
  calzaCon,
  datosParaPasarle,
  partirDe,
  perfilDelUsuario,
  permisosDelPerfil,
  seccionesParaElegir,
  type Perfil,
} from '../lib/perfiles-de-usuario'
import {
  EsqueletoDeTabla,
  Badge,
  Button,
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
 * CÓMO SE NOMBRA A UNA PERSONA EN LOS TÍTULOS. Decían "Editar a admin": el
 * usuario con que entra, que es un dato técnico, en vez de "DON MARCELO", que
 * es como el dueño la conoce. El usuario va como dato debajo, donde importa.
 */
function nombreDe(u: Pick<Usuario, 'nombre' | 'username'>): string {
  return u.nombre?.trim() || u.username
}

/** El almacenamiento del navegador, o nada: en algunos modos privados solo tocarlo ya falla. */
function almacenLocal(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

/**
 * A QUIÉN SE LE DIO FIADO SIN QUE EL DUEÑO LO MARCARA (ver `lib/aviso-de-fiado`).
 *
 * Fiar desde el mostrador pasó a pedir el permiso de Fiado. El que ya fiaba lo
 * recibió solo, para no perderlo de un día para otro, y el dueño se entera acá
 * con nombre y con la salida al lado: el botón Permisos de esa persona.
 */
function AvisoDeFiado({ personas, onLeido }: { personas: FiadoPorCostumbre[]; onLeido: () => void }) {
  const texto = textoDelAvisoDeFiado(personas.map((p) => p.nombre))
  if (texto === null) return null
  return (
    <Card className="mb-4 border-acento/40 p-4">
      <p className="text-sm font-semibold">Fiar desde el mostrador ahora pide el permiso de Fiado</p>
      <p className="mt-1 text-sm leading-relaxed text-gris">{texto}</p>
      <Button variant="ghost" className="mt-3" onClick={onLeido}>
        Entendido
      </Button>
    </Card>
  )
}

/**
 * A QUIÉN LE FALTA SU LOCAL. Con más de un local, quien no es administrador
 * trabaja en uno solo; mientras nadie le asigne el suyo, el sistema la deja en
 * el local principal (nunca en "Todos los locales"). El dueño se entera acá,
 * con nombre y con la salida al lado: Editar.
 */
function AvisoDeLocalPorAsignar({ personas, casaMatriz }: { personas: Usuario[]; casaMatriz: string }) {
  if (personas.length === 0) return null
  const nombres = personas.map((p) => nombreDe(p)).join(', ')
  return (
    <Card className="mb-4 border-acento/40 p-4">
      <p className="text-sm font-semibold">
        {personas.length === 1 ? 'A una persona le falta su local' : `A ${personas.length} personas les falta su local`}
      </p>
      <p className="mt-1 text-sm leading-relaxed text-gris">
        {nombres}. Mientras no le asignes uno con Editar, lo que haga queda en {casaMatriz}.
      </p>
    </Card>
  )
}

/**
 * "LOCAL DONDE TRABAJA". Solo aparece con más de un local abierto. "Todos los
 * locales" se ofrece solo al administrador: quien no lo es y mira todos ve la
 * caja, el stock y las ventas de cada local.
 */
function SelectorDeLocal({
  locales,
  esAdmin,
  valor,
  onCambio,
}: {
  locales: Sucursal[]
  esAdmin: boolean
  valor: string
  onCambio: (valor: string) => void
}) {
  const opciones = opcionesDeLocal(locales, esAdmin)
  return (
    <Field label="Local donde trabaja">
      <Select value={valor} onChange={(e) => onCambio(e.target.value)} required={!esAdmin}>
        {!esAdmin && (
          <option value="" disabled>
            Elige un local
          </option>
        )}
        {opciones.map((o) => (
          <option key={o.valor} value={o.valor}>
            {o.etiqueta}
          </option>
        ))}
      </Select>
      <span className="mt-1 block text-sm text-gris">
        {esAdmin
          ? 'Con «Todos los locales» puede cambiarse de local y ver el negocio entero.'
          : 'Vende, cobra y mueve stock solo en este local.'}
      </span>
    </Field>
  )
}

/**
 * "TAMBIÉN TRABAJA EN" (24-10-2026): los otros locales de una persona, además
 * del principal. Con varios, elige en cuál trabaja al entrar o desde el
 * selector de arriba, sin volver a entrar. Solo aparece con un local
 * principal elegido y otro local abierto donde sumarla.
 */
function OtrosLocales({
  locales,
  principal,
  valor,
  onCambio,
}: {
  locales: Sucursal[]
  principal: string
  valor: string[]
  onCambio: (valor: string[]) => void
}) {
  const posibles = otrosLocalesPosibles(locales, principal)
  if (posibles.length === 0) return null
  const marcados = valor.filter((id) => posibles.some((l) => l.id === id))
  return (
    <fieldset className="space-y-1">
      <legend className="text-sm font-medium text-tinta">También trabaja en</legend>
      {posibles.map((l) => (
        <label key={l.id} className="flex min-h-11 items-center gap-3 text-sm">
          <input
            type="checkbox"
            className="h-5 w-5"
            checked={marcados.includes(l.id)}
            onChange={(e) => onCambio(e.target.checked ? [...marcados, l.id] : marcados.filter((id) => id !== l.id))}
          />
          {l.nombre}
        </label>
      ))}
      <span className="block text-sm text-gris">
        Al entrar elige en cuál trabaja ese día, y puede cambiarse arriba sin volver a entrar.
      </span>
    </fieldset>
  )
}

export function Usuarios() {
  const { user, config } = useAuth()
  const { data, loading, error, reload } = useFetch<Usuario[]>(() => usuariosApi.listar())
  /** El catálogo de secciones, para decir el perfil de cada uno en vez de "Usuario". */
  const catalogoQ = useFetch(() => modulosOtorgables())
  const catalogo = catalogoQ.data === null ? null : catalogoQ.data.map((m) => m.clave)
  const fiadoQ = useFetch<FiadoPorCostumbre[]>(() => usuariosApi.fiadoPorCostumbre())
  const fiadoPorCostumbre = fiadoQ.data ?? []
  const idsDelAviso = fiadoPorCostumbre.map((p) => p.usuarioId)
  const [avisoLeido, setAvisoLeido] = useState(false)
  const verAvisoDeFiado =
    !avisoLeido && idsDelAviso.length > 0 && !yaLeyoElAvisoDeFiado(almacenLocal(), user?.tenantId ?? '', idsDelAviso)
  const [modal, setModal] = useState(false)
  /** Usuario al que se le están repartiendo módulos. */
  const [permisosDe, setPermisosDe] = useState<Usuario | null>(null)
  /** Usuario al que se le está cambiando la clave. */
  const [claveDe, setClaveDe] = useState<Usuario | null>(null)
  /** La clave propia, con la actual: el reseteo sobre uno mismo cortaría su propia sesión. */
  const [miClave, setMiClave] = useState(false)
  /** Usuario al que se le están corrigiendo los datos. */
  const [editando, setEditando] = useState<Usuario | null>(null)
  /** El recién creado, con su clave, para pasarle los datos. Solo vive mientras se muestra. */
  const [creado, setCreado] = useState<UsuarioCreado | null>(null)
  /** Los locales del negocio: para el selector y para decir dónde trabaja cada uno. */
  const localesQ = useFetch<Sucursal[]>(() => sucursalesApi.listar())
  const locales = localesQ.data ?? []
  const faltaLocal = sinLocalAsignado(locales, data ?? [])

  /**
   * El dominio no deja al tenant sin admins (UltimoAdminException), así que
   * ofrecer estas acciones sobre el último admin activo es ofrecer un error.
   */
  const adminsActivos = (data ?? []).filter((u) => u.esAdmin && u.activo).length

  async function toggleActivo(u: Usuario) {
    try {
      await (u.activo ? usuariosApi.desactivar(u.id) : usuariosApi.activar(u.id))
      toast(u.activo ? 'Usuario desactivado' : 'Usuario reactivado')
      reload()
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo cambiar el estado', 'error')
    }
  }
  const { confirmar, dialogo: dialogoDeConfirmacion } = useConfirmar()
  /**
   * HACER ADMINISTRADOR SE PREGUNTA, Y DICE QUÉ DA. Era un botón más en la fila, al
   * lado de "Permisos", y nada decía que el administrador ve y cambia TODO: la
   * caja, los cierres, los precios y los otros usuarios, incluido sacarte a ti.
   * Quitarlo no se pregunta: es achicar lo que alguien puede hacer.
   */
  async function toggleAdmin(u: Usuario) {
    if (
      !u.esAdmin &&
      !(await confirmar({
        titulo: `Hacer administrador a ${u.nombre || u.username}`,
        texto:
          'Va a poder ver y cambiar todo el negocio: la plata de la caja, los cierres, los precios, la configuración y los usuarios, incluido quitarte a ti.',
        boton: 'Sí, hacerlo administrador',
      }))
    ) {
      return
    }
    try {
      await (u.esAdmin ? usuariosApi.degradar(u.id) : usuariosApi.promover(u.id))
      toast(u.esAdmin ? 'Ya no es administrador' : 'Ahora es administrador')
      reload()
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo cambiar el rol', 'error')
    }
  }

  return (
    <div>
      <PageHeader
        title="Usuarios"
        subtitle="Quién puede operar el sistema."
        action={
          <Button onClick={() => setModal(true)} data-recorrido="usuarios-nuevo" data-ph-capture-attribute-elemento="usuarios-nuevo">
            + Nuevo usuario
          </Button>
        }
      />

      {verAvisoDeFiado && (
        <AvisoDeFiado
          personas={fiadoPorCostumbre}
          onLeido={() => {
            marcarLeidoElAvisoDeFiado(almacenLocal(), user?.tenantId ?? '', idsDelAviso)
            setAvisoLeido(true)
          }}
        />
      )}

      <AvisoDeLocalPorAsignar personas={faltaLocal} casaMatriz={nombreDeLaCasaMatriz(locales)} />

      {loading && <EsqueletoDeTabla />}
      {error && <ErrorBox message={error} />}

      {data && (
        <Card>
          {data.length === 0 ? (
            <EmptyState
              message="Todavía no hay más usuarios."
              hint="Cada persona que atiende entra con su propio usuario, así sabes quién hizo cada venta."
              accion={{ texto: '+ Nuevo usuario', onClick: () => setModal(true) }}
            />
          ) : (
            // UNA FILA POR PERSONA Y NO UNA TABLA. Con cinco botones, la última
            // columna no alcanzaba: en el notebook "Desactivar" quedaba solo en
            // un segundo renglón, y en el celular el nombre se partía en cinco
            // líneas y los botones quedaban fuera de la pantalla.
            <ul data-recorrido="usuarios-lista" data-ph-capture-attribute-elemento="usuarios-lista" className="divide-y divide-linea">
              {data.map((u) => {
                const acciones = accionesDeUsuario(u, adminsActivos, u.id === user?.usuarioId)
                return (
                  <li key={u.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{u.nombre || u.username}</span>
                        {/* EL PERFIL Y NO "Usuario", que no distinguía a nadie:
                            el mismo nombre que se eligió al crearlo. */}
                        {u.esAdmin ? (
                          <Badge tone="green">{u.esDueno ? 'Dueño' : 'Administrador'}</Badge>
                        ) : (
                          perfilDelUsuario(u, catalogo, config?.modulosActivos) !== '' && (
                            <Badge>{perfilDelUsuario(u, catalogo, config?.modulosActivos)}</Badge>
                          )
                        )}
                        {/* "Activo" en todas las filas era ruido: se marca solo el que no lo está. */}
                        {!u.activo && <Badge tone="red">Inactivo</Badge>}
                      </div>
                      <div className="text-xs text-gris">
                        Entra como {u.username}
                        {/* DÓNDE TRABAJA, solo con más de un local: con uno, es el
                            mismo para todos y repetirlo en cada fila es ruido. */}
                        {dondeTrabaja(locales, u) !== '' && (
                          <>
                            {' · '}
                            <span className={faltaLocal.includes(u) ? 'font-medium text-tinta' : ''}>
                              {dondeTrabaja(locales, u)}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {acciones.includes('editar') && (
                        <AccionDeFila tono="acento" onClick={() => setEditando(u)}>
                          Editar
                        </AccionDeFila>
                      )}
                      {acciones.includes('clave') && (
                        // "Cambiarle la clave" y no "Cambiar clave": al lado de
                        // "Cambiar mi clave" en la fila propia, las dos se leían
                        // igual y no se sabía de quién era la clave.
                        <AccionDeFila onClick={() => setClaveDe(u)}>Cambiarle la clave</AccionDeFila>
                      )}
                      {acciones.includes('mi-clave') && (
                        <AccionDeFila onClick={() => setMiClave(true)}>Cambiar mi clave</AccionDeFila>
                      )}
                      {acciones.includes('rol') && (
                        <AccionDeFila onClick={() => toggleAdmin(u)}>
                          {u.esAdmin ? 'Quitar administrador' : 'Hacer administrador'}
                        </AccionDeFila>
                      )}
                      {acciones.includes('permisos') && (
                        <AccionDeFila onClick={() => setPermisosDe(u)}>Permisos</AccionDeFila>
                      )}
                      {acciones.includes('activar') && (
                        <AccionDeFila tono={u.activo ? 'peligro' : 'normal'} onClick={() => toggleActivo(u)}>
                          {u.activo ? 'Desactivar' : 'Reactivar'}
                        </AccionDeFila>
                      )}
                      {!acciones.includes('activar') && (
                        <span className="text-xs text-grisclaro">{porQueNoSeDesactiva(u, u.id === user?.usuarioId)}</span>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </Card>
      )}

      {permisosDe && (
        <PermisosModal
          usuario={permisosDe}
          onClose={() => setPermisosDe(null)}
          onGuardado={() => {
            setPermisosDe(null)
            reload()
            // Si le sacó Fiado a alguien del aviso, el aviso deja de nombrarlo.
            fiadoQ.reload()
          }}
        />
      )}

      {claveDe && (
        <ClaveModal usuario={claveDe} onClose={() => setClaveDe(null)} />
      )}

      {miClave && <MiClaveModal onClose={() => setMiClave(false)} />}

      {editando && (
        <EditarUsuarioModal
          key={editando.id}
          usuario={editando}
          locales={locales}
          esElMismo={editando.id === user?.usuarioId}
          onClose={() => setEditando(null)}
          onChanged={() => {
            setEditando(null)
            reload()
          }}
        />
      )}


      <NuevoUsuarioModal
        open={modal}
        locales={locales}
        onClose={() => setModal(false)}
        onCreated={(datos) => {
          setModal(false)
          setCreado(datos)
          reload()
        }}
      />

      {creado && <UsuarioCreadoModal datos={creado} onClose={() => setCreado(null)} />}
      {dialogoDeConfirmacion}
    </div>
  )
}

interface UsuarioCreado {
  nombre: string
  usuario: string
  clave: string
  /** Qué puede hacer, dicho como se eligió. */
  puede: string
}

/** Por dónde entra: la dirección del negocio, o la de esta misma pestaña si no está en su subdominio. */
function direccionParaEntrar(): string {
  const subdominio = empresaDelSubdominio()
  return subdominio ? `https://${subdominio}.higestio.com` : window.location.origin
}

/**
 * LOS DATOS PARA PASARLE, recién creada la persona.
 *
 * Antes el dueño creaba el usuario y tenía que acordarse de la dirección, del
 * usuario que había escrito y de la clave, y dictárselos. Acá quedan los tres
 * juntos con un botón para copiarlos y mandarlos. La clave se muestra solo esta
 * vez: el servidor no la guarda en claro y no hay cómo volver a verla.
 *
 * Es un diálogo aparte del formulario a propósito: cerrarlo no tiene que
 * preguntar "vas a perder lo que escribiste", porque ya no hay nada que perder.
 */
function UsuarioCreadoModal({ datos, onClose }: { datos: UsuarioCreado; onClose: () => void }) {
  const direccion = direccionParaEntrar()

  async function copiar() {
    try {
      await navigator.clipboard.writeText(
        datosParaPasarle({ nombre: datos.nombre, direccion, usuario: datos.usuario, clave: datos.clave }),
      )
      toast('Copiado. Pégalo en WhatsApp o donde se lo vayas a mandar.')
    } catch {
      toast('No pudimos copiar. Díctale los tres datos: dirección, usuario y clave.', 'error')
    }
  }

  return (
    <Modal open onClose={onClose} title={`Listo, ${datos.nombre || datos.usuario} ya puede entrar`}>
      <div className="space-y-4">
        <p className="text-sm leading-relaxed text-gris">
          Pásale estos datos. La clave se muestra solo esta vez: después se puede cambiar, pero no volver
          a ver.
        </p>
        <dl className="space-y-2.5 rounded-xl border border-acento/30 bg-acento/5 p-4 text-sm">
          <DatoParaPasar etiqueta="Dirección" valor={direccion} />
          <DatoParaPasar etiqueta="Usuario" valor={datos.usuario} />
          <DatoParaPasar etiqueta="Clave" valor={datos.clave} />
          <DatoParaPasar etiqueta="Puede" valor={datos.puede} texto />
        </dl>
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => void copiar()}>
            Copiar los datos
          </Button>
          <Button type="button" onClick={onClose}>
            Listo
          </Button>
        </div>
      </div>
    </Modal>
  )
}

function DatoParaPasar({ etiqueta, valor, texto = false }: { etiqueta: string; valor: string; texto?: boolean }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
      <dt className="text-xs uppercase tracking-wide text-grisclaro">{etiqueta}</dt>
      <dd className={`min-w-0 break-all font-medium ${texto ? '' : 'font-mono text-base'}`}>{valor}</dd>
    </div>
  )
}

/**
 * Corrige los datos de una persona: el nombre con una letra de menos, el
 * usuario de entrada, el correo. Antes no había forma: había que desactivar al
 * usuario y crear otro, y las ventas que ya había hecho quedaban a nombre de
 * alguien marcado como "ya no trabaja acá".
 */
function EditarUsuarioModal({
  usuario,
  locales,
  esElMismo,
  onClose,
  onChanged,
}: {
  usuario: Usuario
  locales: Sucursal[]
  esElMismo: boolean
  onClose: () => void
  onChanged: () => void
}) {
  const [local, setLocal] = useState(localInicial(locales, usuario))
  /** Los otros locales donde también trabaja (24-10-2026). */
  const [otros, setOtros] = useState<string[]>(otrosLocalesIniciales(locales, usuario))
  const [nombre, setNombre] = useState(usuario.nombre ?? '')
  const [username, setUsername] = useState(usuario.username)
  const [email, setEmail] = useState(usuario.email ?? '')
  /** Su comisión sobre lo COBRADO. Vacío = no gana comisión. */
  const [comision, setComision] = useState(
    usuario.comisionPorcentaje === null || usuario.comisionPorcentaje === undefined
      ? ''
      : String(usuario.comisionPorcentaje),
  )
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  /** Al dueño, otro solo le corrige el nombre y la comisión (19-10-2026). */
  const delDueno = usuario.esDueno === true && !esElMismo

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    // Solo lo que cambió: lo que no viaja, el servidor no lo toca.
    const cambios: {
      nombre?: string
      username?: string
      email?: string | null
      comisionPorcentaje?: number | null
      sucursalId?: string | null
      otrosLocales?: string[]
    } = {}
    if (nombre.trim() !== (usuario.nombre ?? '')) cambios.nombre = nombre.trim()
    if (hayQueElegirLocal(locales)) {
      const sucursalId = sucursalParaGuardar(local, usuario.esAdmin)
      if (sucursalId === undefined) {
        setError('Elige el local donde trabaja.')
        return
      }
      if (sucursalId !== (usuario.sucursalId ?? null)) cambios.sucursalId = sucursalId
      const otrosAhora = sucursalId === null ? [] : otros.filter((id) => otrosLocalesPosibles(locales, sucursalId).some((l) => l.id === id))
      const antes = otrosLocalesIniciales(locales, usuario)
      if (otrosAhora.length !== antes.length || otrosAhora.some((id) => !antes.includes(id))) cambios.otrosLocales = otrosAhora
    }
    if (username.trim() !== usuario.username) cambios.username = username.trim()
    if (email.trim() !== (usuario.email ?? '')) cambios.email = email.trim() || null
    // Vacío es "no gana comisión", distinto de "no lo toques".
    const comisionNueva = comision.trim() === '' ? null : Number(comision)
    if (comisionNueva !== (usuario.comisionPorcentaje ?? null) && !Number.isNaN(comisionNueva)) {
      cambios.comisionPorcentaje = comisionNueva
    }
    if (Object.keys(cambios).length === 0) {
      onClose()
      return
    }
    setGuardando(true)
    try {
      await usuariosApi.corregir(usuario.id, cambios, { esElMismo })
      toast(
        cambios.sucursalId !== undefined && !esElMismo
          ? 'Usuario actualizado. La próxima vez que entre queda en su local nuevo.'
          : 'Usuario actualizado',
      )
      // EL ADMIN QUE SE CAMBIA DE LOCAL A SÍ MISMO quedó con una sesión nueva,
      // atada a otro local: se recarga para que cada pantalla traiga lo de ese.
      if (esElMismo && (cambios.sucursalId !== undefined || cambios.otrosLocales !== undefined)) {
        window.location.reload()
        return
      }
      onChanged()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={`Editar a ${nombreDe(usuario)}`}>
      <form onSubmit={submit} className="space-y-3">
        <EntraComo usuario={usuario} />
        <Field label="Nombre">
          <Input autoFocus value={nombre} onChange={(e) => setNombre(e.target.value)} required />
        </Field>
        <Field label="Usuario con el que entra">
          <Input value={username} onChange={(e) => setUsername(e.target.value)} required disabled={delDueno} />
        </Field>
        {/* LA COMISIÓN. Sobre lo COBRADO y no sobre lo vendido: lo que quedó
            fiado todavía no es plata de nadie. */}
        <Field label="Comisión sobre lo que cobra (%)">
          <Input
            type="number"
            min={0}
            max={100}
            step="0.5"
            value={comision}
            onChange={(e) => setComision(e.target.value)}
            placeholder="sin comisión"
          />
        </Field>
        <Field label="Correo">
          <Input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="opcional"
            disabled={delDueno}
          />
        </Field>
        {hayQueElegirLocal(locales) && !delDueno && (
          <SelectorDeLocal locales={locales} esAdmin={usuario.esAdmin} valor={local} onCambio={setLocal} />
        )}
        {hayQueElegirLocal(locales) && !delDueno && (
          <OtrosLocales locales={locales} principal={local} valor={otros} onCambio={setOtros} />
        )}
        {delDueno && (
          <p className="text-sm text-gris">
            Es el dueño del negocio: su usuario, su correo y su local los cambia solo él.
          </p>
        )}
        <p className="text-xs text-gris">
          Cambiar el usuario cambia con qué entra al sistema. Avísale antes.
          {hayQueElegirLocal(locales) &&
            ' Cambiarle el local, o sacarle uno, cierra su sesión: vuelve a entrar y queda en el nuevo. Sumarle un local no la saca: lo ve la próxima vez que entre.'}
        </p>
        {error && <ErrorBox message={error} />}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={guardando}>
            {guardando ? 'Guardando…' : 'Guardar'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/**
 * Cambia la clave de un usuario. El sistema crea el admin de cada empresa con
 * una clave inicial conocida, así que esta pantalla es lo primero que hay que
 * usar al entrar por primera vez.
 */
function ClaveModal({ usuario, onClose }: { usuario: Usuario; onClose: () => void }) {
  const [password, setPassword] = useState('')
  const [repetir, setRepetir] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    // Se compara acá y no en el backend porque es un error de tipeo, no una
    // regla del negocio: el que la escribió mal tiene que verlo al instante.
    if (password !== repetir) {
      setError('Las dos claves no coinciden.')
      return
    }
    setGuardando(true)
    try {
      await usuariosApi.cambiarPassword(usuario.id, password)
      toast(`Clave de ${nombreDe(usuario)} actualizada`)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cambiar la clave')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={`Cambiar la clave de ${nombreDe(usuario)}`}>
      {/* La clave nueva no se graba, ni tapada (ver `lib/analitica`). */}
      <form onSubmit={submit} className="space-y-3" data-analitica-ocultar>
        <EntraComo usuario={usuario} />
        <Field label="Clave nueva">
          <Input
            type="password"
            autoComplete="new-password"
            autoFocus
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={8}
          />
        </Field>
        <Field label="Repítela">
          <Input
            type="password"
            autoComplete="new-password"
            value={repetir}
            onChange={(e) => setRepetir(e.target.value)}
            required
            minLength={8}
          />
        </Field>
        <p className="text-xs text-gris">Mínimo 8 caracteres.</p>
        {error && <ErrorBox message={error} />}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={guardando}>
            {guardando ? 'Guardando…' : 'Cambiarle la clave'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function NuevoUsuarioModal({
  open,
  locales,
  onClose,
  onCreated,
}: {
  open: boolean
  locales: Sucursal[]
  onClose: () => void
  onCreated: (datos: UsuarioCreado) => void
}) {
  /** El local donde va a trabajar. Vacío = todavía no se eligió. */
  const [local, setLocal] = useState('')
  /** Los otros locales donde también va a trabajar (24-10-2026). */
  const [otros, setOtros] = useState<string[]>([])
  const { config } = useAuth()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [nombre, setNombre] = useState('')
  const [email, setEmail] = useState('')
  /**
   * QUÉ PUEDE HACER, elegido al crearlo. Arranca en "Vender y cobrar", que es
   * lo que se crea casi siempre: antes arrancaba sin nada, y así entraba el
   * empleado nuevo, sin acceso a ninguna sección.
   */
  const [perfil, setPerfil] = useState<Perfil>('vender')
  const [elegidos, setElegidos] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  /** Las claves que existen en el servidor: solo esas se pueden mandar. */
  const catalogoQ = useFetch(() => (open ? modulosOtorgables() : Promise.resolve(null)), [open])
  const catalogo = catalogoQ.data
  const secciones = seccionesParaElegir(catalogo ?? [], config?.modulosActivos)
  const alternar = (clave: string) =>
    setElegidos((prev) => (prev.includes(clave) ? prev.filter((m) => m !== clave) : [...prev, clave]))

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (catalogo === null) {
      setError('Todavía no terminamos de cargar las secciones. Espera un momento y vuelve a intentar.')
      return
    }
    const permisos = permisosDelPerfil(
      perfil,
      catalogo.map((m) => m.clave),
      config?.modulosActivos,
      elegidos,
    )
    if (!permisos.esAdmin && permisos.modulos.length === 0) {
      setError('Marca al menos una sección: sin ninguna, entra y no ve nada.')
      return
    }
    // CON MÁS DE UN LOCAL, CADA PERSONA EN EL SUYO. Al administrador sin
    // elegir se lo deja en "Todos los locales"; al resto se le pide.
    const sucursalId = hayQueElegirLocal(locales) ? sucursalParaGuardar(local, permisos.esAdmin) : undefined
    if (hayQueElegirLocal(locales) && sucursalId === undefined) {
      setError('Elige el local donde va a trabajar.')
      return
    }
    setSaving(true)
    try {
      await usuariosApi.crear({
        username: username.trim(),
        password,
        nombre: nombre.trim() || undefined,
        email: email.trim() || undefined,
        esAdmin: permisos.esAdmin,
        ...(permisos.esAdmin ? {} : { modulos: permisos.modulos }),
        ...(sucursalId === undefined ? {} : { sucursalId }),
        ...(sucursalId
          ? (() => {
              const otrosLocales = otros.filter((id) => otrosLocalesPosibles(locales, sucursalId).some((l) => l.id === id))
              return otrosLocales.length > 0 ? { otrosLocales } : {}
            })()
          : {}),
      })
      onCreated({
        nombre: nombre.trim(),
        usuario: username.trim(),
        clave: password,
        puede:
          perfil === 'a_mano'
            ? `${permisos.modulos.length} ${permisos.modulos.length === 1 ? 'sección elegida' : 'secciones elegidas'}`
            : (PERFILES.find((p) => p.id === perfil)?.nombre ?? ''),
      })
      setUsername('')
      setPassword('')
      setNombre('')
      setEmail('')
      setPerfil('vender')
      setElegidos([])
      setLocal('')
      setOtros([])
      setUsuarioTocado(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error')
    } finally {
      setSaving(false)
    }
  }

  /**
   * EL NOMBRE DE USUARIO SE SUGIERE DESDE EL NOMBRE. "María José Soto" →
   * "maria.jose". Antes la persona escribía "María José" en Usuario y se enteraba
   * DESPUÉS de apretar Crear que solo valen minúsculas, dígitos, punto, guion y
   * guion bajo. Se sugiere mientras escribe el nombre (si no tocó el usuario a
   * mano) y la regla se dice antes, en la ayuda del campo.
   */
  const [usuarioTocado, setUsuarioTocado] = useState(false)
  function sugerirUsuario(nombreCompleto: string): string {
    return nombreCompleto
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .join('.')
      .replace(/[^a-z0-9._-]/g, '')
      .slice(0, 30)
  }
  const usuarioValido = username === '' || /^[a-z0-9._-]{3,30}$/.test(username)

  return (
    <Modal open={open} onClose={onClose} title="Nuevo usuario" ancho="lg">
      <form onSubmit={submit} className="space-y-4">
        <Field label="Nombre y apellido">
          <Input
            autoFocus
            value={nombre}
            onChange={(e) => {
              setNombre(e.target.value)
              if (!usuarioTocado) setUsername(sugerirUsuario(e.target.value))
            }}
            placeholder="María José Soto"
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Con qué usuario entra">
            <Input
              value={username}
              onChange={(e) => {
                setUsuarioTocado(true)
                setUsername(e.target.value.toLowerCase())
              }}
              aria-invalid={!usuarioValido}
              className={usuarioValido ? '' : 'border-errorlinea'}
              placeholder="maria.jose"
              required
            />
            <span className={`mt-1 block text-sm ${usuarioValido ? 'text-gris' : 'text-error'}`}>
              {usuarioValido
                ? 'Minúsculas, números, punto o guion. Sin espacios ni tildes.'
                : 'Solo minúsculas, números, punto o guion, de 3 a 30 letras.'}
            </span>
          </Field>
          <Field label="Clave (mín. 8)">
            <Input
              // La clave no se graba, ni tapada (ver `lib/analitica`).
              data-analitica-ocultar
              type="password"
              autoComplete="new-password"
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </Field>
        </div>
        <Field label="Correo">
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="opcional" />
        </Field>
        <fieldset>
          <legend className="mb-1.5 block text-xs font-medium text-gris">Qué puede hacer</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {PERFILES.map((p) => (
              <label
                key={p.id}
                className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 transition-colors ${
                  perfil === p.id ? 'border-acento bg-acento/5' : 'border-linea hover:bg-bgsoft'
                }`}
              >
                <input
                  type="radio"
                  name="perfil"
                  value={p.id}
                  checked={perfil === p.id}
                  onChange={() => setPerfil(p.id)}
                  className="mt-0.5"
                />
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{p.nombre}</span>
                  <span className="block text-xs leading-relaxed text-gris">{p.detalle}</span>
                </span>
              </label>
            ))}
          </div>
          {catalogoQ.error !== null && (
            <div className="mt-2">
              <ErrorBox message={`No pudimos cargar las secciones: ${catalogoQ.error}`} />
            </div>
          )}
          {/* A MANO, las secciones que este negocio usa: las apagadas no se ven
              en ninguna parte y ofrecerlas es ruido. */}
          {perfil === 'a_mano' && catalogo !== null && (
            <div className="mt-2 max-h-64 divide-y divide-linea overflow-y-auto rounded-lg border border-linea">
              {secciones.map((m) => (
                <label key={m.clave} className="flex cursor-pointer items-start gap-3 px-3 py-2.5">
                  <input
                    type="checkbox"
                    checked={elegidos.includes(m.clave)}
                    onChange={() => alternar(m.clave)}
                    className="mt-0.5"
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{nombreDelModulo(m.clave, m.label)}</span>
                    <span className="block text-xs text-grisclaro">{m.ayuda}</span>
                  </span>
                </label>
              ))}
            </div>
          )}
        </fieldset>
        {hayQueElegirLocal(locales) && (
          <SelectorDeLocal
            locales={locales}
            esAdmin={perfil === 'administrador'}
            valor={local}
            onCambio={setLocal}
          />
        )}
        {hayQueElegirLocal(locales) && local !== '' && (
          <OtrosLocales locales={locales} principal={local} valor={otros} onCambio={setOtros} />
        )}
        {error && <ErrorBox message={error} />}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={saving || catalogo === null}>
            {saving ? 'Guardando' : 'Guardar usuario'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/**
 * El admin reparte módulos: no hay más roles que administrador y no
 * administrador, y lo que distingue a un usuario de otro es a qué puede entrar.
 *
 * El backend ya tenía todo esto (catálogo cerrado de módulos, otorgar/revocar,
 * verificar acceso) y el token ya viajaba con los módulos del usuario; lo único
 * que faltaba era esta pantalla y que el menú los mirara.
 */
function PermisosModal({
  usuario,
  onClose,
  onGuardado,
}: {
  usuario: Usuario
  onClose: () => void
  onGuardado: () => void
}) {
  const { config } = useAuth()
  const [marcados, setMarcados] = useState<string[]>(usuario.modulosPermitidos)
  const [guardando, setGuardando] = useState(false)

  // El catálogo lo manda el backend: así un módulo nuevo aparece acá solo. Se
  // ofrece lo que el negocio usa y lo que cambia algo por persona, como al
  // crearlo: eran 35 casillas, con módulos que el negocio no tiene. Lo que no
  // se muestra no se toca al guardar (se manda solo la diferencia).
  const { data: modulosDelCatalogo } = useFetch(() => modulosOtorgables())
  const modulos = seccionesParaElegir(modulosDelCatalogo ?? [], config?.modulosActivos)
  const alternar = (clave: string) =>
    setMarcados((prev) => (prev.includes(clave) ? prev.filter((m) => m !== clave) : [...prev, clave]))
  const visibles = modulos.map((m) => m.clave)
  /**
   * Los puntos de partida. Los perfiles salen de la misma traducción que usa
   * "Nuevo usuario" (`permisosDelPerfil`), así "Vender y cobrar" marca acá lo
   * mismo que al crearlo; Administrador no va, porque no son casillas: es el
   * botón "Hacer administrador" de la lista.
   */
  const catalogoDeClaves = (modulosDelCatalogo ?? []).map((m) => m.clave)
  const delEncargado = permisosDelPerfil('encargado', catalogoDeClaves, config?.modulosActivos).modulos
  const puntosDePartida: Array<{
    nombre: string
    claves: string[]
    tambienLasQueNoSeVen?: boolean
    sacarDeLasQueNoSeVen?: readonly string[]
  }> = [
    {
      nombre: 'Vender y cobrar',
      claves: permisosDelPerfil('vender', catalogoDeClaves, config?.modulosActivos).modulos,
      // Bajar de Encargado saca también lo apagado que le dio (hallazgo I del 30-11).
      sacarDeLasQueNoSeVen: delEncargado,
    },
    {
      nombre: 'Encargado',
      claves: delEncargado,
      // Con lo apagado también: así recibe lo que el negocio encienda después (#155).
      tambienLasQueNoSeVen: true,
    },
    { nombre: 'Marcar todo', claves: visibles },
    { nombre: 'Ninguno', claves: [] as string[], sacarDeLasQueNoSeVen: delEncargado },
  ]

  async function guardar() {
    // Se manda solo el diff, y nunca una lista vacía: el DTO exige
    // `ArrayNotEmpty`, así que llamar con [] devolvería 400.
    const otorgar = marcados.filter((m) => !usuario.modulosPermitidos.includes(m))
    const revocar = usuario.modulosPermitidos.filter((m) => !marcados.includes(m))
    if (otorgar.length === 0 && revocar.length === 0) {
      toast('No hay cambios que guardar')
      return
    }
    setGuardando(true)
    try {
      if (otorgar.length > 0) await usuariosApi.otorgarModulos(usuario.id, otorgar)
      if (revocar.length > 0) await usuariosApi.revocarModulos(usuario.id, revocar)
      toast(`Permisos de ${nombreDe(usuario)} actualizados`)
      onGuardado()
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudieron guardar los permisos', 'error')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={`Permisos de ${nombreDe(usuario)}`}>
      <div className="space-y-4">
        <EntraComo usuario={usuario} />
        <p className="text-sm text-gris">
          Elige a qué puede entrar. Lo que no marques no le aparece en el menú.
        </p>
        {/* PARTIR DE ALGO. Eran solo casillas, una por una: ahora se parte de
            un perfil, de todo o de nada, y se ajusta lo que falte. Son los
            mismos perfiles de "Nuevo usuario", con los mismos nombres. */}
        {modulos.length > 0 && (
          <div>
            <div className="mb-1.5 text-xs font-medium text-gris">Partir de</div>
            <div className="flex flex-wrap gap-2">
              {puntosDePartida.map((p) => {
                const elegido = calzaCon(marcados, visibles, p.claves)
                return (
                  <Button
                    key={p.nombre}
                    type="button"
                    variant="ghost"
                    aria-pressed={elegido}
                    className={elegido ? 'border-acento bg-acento/5' : ''}
                    onClick={() =>
                      setMarcados((prev) =>
                        partirDe(prev, visibles, p.claves, {
                          tambienLasQueNoSeVen: p.tambienLasQueNoSeVen === true,
                          sacarDeLasQueNoSeVen: p.sacarDeLasQueNoSeVen,
                        }),
                      )
                    }
                  >
                    {p.nombre}
                  </Button>
                )
              })}
            </div>
          </div>
        )}
        {/* LA LISTA SCROLLEA SOLA y el botón Guardar queda siempre abajo, a
            la vista: con veinte secciones el botón quedaba debajo del borde
            y había que bajar a buscarlo después de marcar. */}
        <div className="max-h-[min(50vh,24rem)] divide-y divide-linea overflow-y-auto rounded-lg border border-linea">
          {modulos.map((m) => (
            <label key={m.clave} className="flex cursor-pointer items-start gap-3 px-3 py-2.5">
              <input
                type="checkbox"
                checked={marcados.includes(m.clave)}
                onChange={() => alternar(m.clave)}
                className="mt-0.5"
              />
              <span className="min-w-0">
                <span className="block text-sm font-medium">{nombreDelModulo(m.clave, m.label)}</span>
                <span className="block text-xs text-grisclaro">{m.ayuda}</span>
              </span>
            </label>
          ))}
        </div>
        {modulos.length > 0 && !visibles.some((v) => marcados.includes(v)) && (
          <p className="text-xs text-alerta">Sin ninguna marcada, entra y no ve nada.</p>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={guardar} disabled={guardando}>
            {guardando ? 'Guardando…' : 'Guardar permisos'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

/** El usuario con que entra, como dato debajo del título (ver `nombreDe`). */
function EntraComo({ usuario }: { usuario: Pick<Usuario, 'nombre' | 'username'> }) {
  // Sin nombre cargado el título ya dice el usuario: repetirlo no suma.
  if (!usuario.nombre?.trim()) return null
  return (
    <p className="-mt-2 text-sm text-gris">
      Entra como <span className="font-medium text-tinta">{usuario.username}</span>
    </p>
  )
}
