import { useEffect, useRef, useState } from 'react'
import { maquinasApi, type ConexionDeMaquinas, type Maquina, type ProveedorParaConectar } from '../api/maquinas'
import { sucursalesApi, type Sucursal } from '../api/sucursales'
import {
  busquedaSinLaVuelta,
  cambiosDeLaMaquina,
  detalleDeLaConexion,
  estadoDeLaConexion,
  estadoDeLaMaquina,
  maquinaDeEsteEquipo,
  mensajeDelError,
  nombreDeLaMarca,
  nombreDelProveedor,
  olvidarEnEsteEquipo,
  ordenarMaquinas,
  pasoAlVolverAConectar,
  pasoAlVolverDeMercadoPago,
  seEstaHabilitando,
  textoAlDesconectar,
  textoDeLaDireccion,
  textoDeVolverAConectar,
  usarEnEsteEquipo,
  vueltaDeMercadoPago,
  type EstadoParaMostrar,
  type PasoDelAsistente,
} from '../lib/conectar-maquina'
import { useSucursal } from '../lib/sucursal'
import { useFetch } from '../lib/useFetch'
import { toast } from '../lib/toast'
import { serieLegible } from '../lib/serie-legible'
import { esMarcaPorElAgente } from '../lib/agente-local'
import { CambiarClaveDeTuu, CampoLocal, CampoNombre, ConectarMaquina } from './ConectarMaquina'
import { AccionDeFila, Badge, Button, Card, EmptyState, ErrorBox, Loading, Modal } from './ui'

/**
 * LA PESTAÑA "MÁQUINAS" DE CONFIGURACIÓN (PRD del cobro integrado, M2 y §13.6).
 *
 * Las máquinas de tarjetas del negocio con su nombre, local y estado; las
 * cuentas conectadas (Mercado Pago, TUU), diciendo si quedaron por el botón o
 * pegando la credencial; y el asistente para conectar una nueva. Solo la ve un
 * administrador: la pantalla lo esconde y el backend lo hace valer.
 *
 * MIENTRAS EL BACKEND NO EXISTA, la pestaña no se rompe: si la ruta no está,
 * dice que la función se está habilitando, y el resto de Configuración sigue
 * igual.
 */
export function MaquinasPestana() {
  const conexionesQ = useFetch<ConexionDeMaquinas[]>(() => maquinasApi.conexiones())
  /**
   * DE QUÉ FORMAS SE PUEDE CONECTAR CADA MARCA. Si esta lectura falla no se
   * muestra nada roto: el asistente ofrece las puertas de siempre.
   */
  const proveedoresQ = useFetch<ProveedorParaConectar[]>(() => maquinasApi.proveedores())
  const maquinasQ = useFetch<Maquina[]>(() => maquinasApi.listar())
  const localesQ = useFetch<Sucursal[]>(() => sucursalesApi.listar())
  const { local } = useSucursal()
  const localDeLaSesion = local?.alcance === 'una' ? local.sucursalId : null

  const [asistente, setAsistente] = useState<PasoDelAsistente | null>(null)
  /** Cada apertura arma el asistente de cero, aunque se abra en el mismo paso. */
  const [apertura, setApertura] = useState(0)
  const [editando, setEditando] = useState<Maquina | null>(null)
  const [desconectando, setDesconectando] = useState<ConexionDeMaquinas | null>(null)
  const [cambiandoClave, setCambiandoClave] = useState(false)
  const [cambiandoEncendido, setCambiandoEncendido] = useState<string | null>(null)
  /** Para volver a leer "este equipo" después de elegirlo. */
  const [, setEleccionDelEquipo] = useState(0)

  /*
    LA VUELTA DE MERCADO PAGO. El backend redirige a
    `?pestana=maquinas&conexion=ok|error`: se lee una sola vez, se limpia de la
    dirección al tiro (recargar no tiene que repetirla) y, apenas están las
    cuentas, el asistente sigue donde el dueño lo dejó.
  */
  const vuelta = useRef(vueltaDeMercadoPago(window.location.search))
  useEffect(() => {
    if (vuelta.current === null) return
    const { pathname, search, hash } = window.location
    window.history.replaceState(window.history.state, '', `${pathname}${busquedaSinLaVuelta(search)}${hash}`)
  }, [])
  useEffect(() => {
    if (vuelta.current === null || conexionesQ.data === null) return
    const comoVolvio = vuelta.current
    vuelta.current = null
    abrir(pasoAlVolverDeMercadoPago(comoVolvio, conexionesQ.data))
  }, [conexionesQ.data])

  function abrir(paso: PasoDelAsistente) {
    setAsistente(paso)
    setApertura((n) => n + 1)
  }

  function recargar() {
    conexionesQ.reload()
    maquinasQ.reload()
  }

  // Solo se decide con la primera carga: una recarga que falla a mitad del
  // asistente no puede tirar abajo lo que el dueño viene haciendo.
  const sinHabilitar =
    (conexionesQ.data === null && seEstaHabilitando(conexionesQ.error)) ||
    (maquinasQ.data === null && seEstaHabilitando(maquinasQ.error))
  if (sinHabilitar) return <SeEstaHabilitando />

  if (conexionesQ.loading || proveedoresQ.loading || maquinasQ.loading || localesQ.loading) return <Loading />

  if (conexionesQ.data === null || maquinasQ.data === null) {
    return (
      <div className="max-w-xl space-y-3">
        <ErrorBox message={conexionesQ.error ?? maquinasQ.error ?? 'No pudimos traer tus máquinas.'} />
        <Button variant="ghost" onClick={recargar}>
          Intentar de nuevo
        </Button>
      </div>
    )
  }

  const conexiones = conexionesQ.data
  const maquinas = ordenarMaquinas(maquinasQ.data)
  const locales = localesQ.data ?? []

  if (asistente !== null) {
    return (
      <ConectarMaquina
        key={apertura}
        inicial={asistente}
        conexiones={conexiones}
        proveedores={proveedoresQ.data}
        maquinas={maquinas}
        locales={locales}
        localDeLaSesion={localDeLaSesion}
        alCambiar={recargar}
        alCerrar={() => {
          setAsistente(null)
          recargar()
        }}
      />
    )
  }

  async function cambiarEncendido(maquina: Maquina) {
    if (cambiandoEncendido !== null) return
    setCambiandoEncendido(maquina.id)
    try {
      await maquinasApi.cambiar(maquina.id, { activa: !maquina.activa })
      toast(maquina.activa ? `${maquina.nombre} quedó apagada` : `${maquina.nombre} quedó encendida`)
      maquinasQ.reload()
    } catch (e) {
      toast(mensajeDelError(e, 'No se pudo cambiar la máquina'), 'error')
    } finally {
      setCambiandoEncendido(null)
    }
  }

  function usarAca(maquina: Maquina) {
    if (maquina.sucursalId === null) return
    if (usarEnEsteEquipo(maquina.sucursalId, maquina.id)) {
      toast(`Este equipo cobra con ${maquina.nombre}`)
      setEleccionDelEquipo((n) => n + 1)
    } else {
      toast('Este navegador no deja guardar la elección. Prueba sin ventana privada.', 'error')
    }
  }

  if (maquinas.length === 0 && conexiones.length === 0) {
    return (
      <EmptyState
        message="Conecta tu máquina de tarjetas"
        hint="El cajero aprieta Tarjeta y el monto llega solo a la máquina, sin digitarlo dos veces. Se hace una vez, en tres pasos, y termina con una prueba."
        accion={{ texto: 'Conectar una máquina', onClick: () => abrir({ paso: 'elegir' }) }}
      />
    )
  }

  const nombreDelLocal = (sucursalId: string | null) =>
    sucursalId === null ? null : (locales.find((l) => l.id === sucursalId)?.nombre ?? null)

  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <Card className="p-5">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">Cobro con la máquina</h2>
          <Button onClick={() => abrir({ paso: 'elegir' })}>Conectar una máquina</Button>
        </div>
        <p className="mb-2 text-xs text-gris">
          El cajero aprieta Tarjeta y el monto llega solo a la máquina: no se digita dos veces.
        </p>

        {maquinas.length === 0 ? (
          <p className="py-6 text-sm text-gris">
            Tu cuenta ya está conectada, pero todavía no eliges ninguna máquina. Aprieta Conectar una máquina.
          </p>
        ) : (
          <ul className="divide-y divide-linea">
            {maquinas.map((maquina) => {
              const estado = estadoDeLaMaquina(maquina, conexiones)
              const deEsteEquipo =
                maquina.sucursalId !== null && maquinaDeEsteEquipo(maquina.sucursalId) === maquina.id
              // "Mercado Pago Point N950 · terminada en 2342" y no la serie cruda
              // de treinta letras (ver `lib/serie-legible`); la cruda va en el title.
              // Getnet y Transbank no tienen serie acá sino su IP o su puerto, entero.
              const serie = serieLegible(maquina.serial)
              const marca = nombreDeLaMarca(maquina.proveedor)
              const direccion = textoDeLaDireccion(maquina.proveedor, maquina.serial)
              const detalle = [
                direccion !== null ? marca : serie.modelo ? `${marca} ${serie.modelo}` : marca,
                direccion ?? serie.serie,
                nombreDelLocal(maquina.sucursalId),
              ]
                .filter((parte): parte is string => parte !== null)
                .join(' · ')
              return (
                <li key={maquina.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 py-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium">{maquina.nombre}</span>
                      <Badge tone={estado.tono}>{estado.texto}</Badge>
                    </div>
                    <div className="mt-0.5 break-words text-xs text-gris" title={`Serie completa: ${maquina.serial}`}>
                      {detalle}
                    </div>
                    {estado.ayuda !== null && <Ayuda estado={estado} />}
                    {deEsteEquipo && maquina.activa && (
                      <div className="mt-0.5 text-xs font-medium text-ok">Este equipo cobra con esta máquina</div>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {maquina.activa && (
                      <AccionDeFila
                        onClick={() =>
                          abrir({
                            paso: 'probar',
                            maquina: {
                              id: maquina.id,
                              nombre: maquina.nombre,
                              proveedor: maquina.proveedor,
                              sucursalId: maquina.sucursalId,
                              // Getnet y Transbank se prueban por el agente, que necesita su IP o su puerto.
                              serial: maquina.serial,
                            },
                            desdeLaLista: true,
                          })
                        }
                      >
                        Probar
                      </AccionDeFila>
                    )}
                    <AccionDeFila onClick={() => setEditando(maquina)}>Editar</AccionDeFila>
                    {maquina.activa && maquina.sucursalId !== null && !deEsteEquipo && (
                      <AccionDeFila tono="acento" onClick={() => usarAca(maquina)}>
                        Usar en este equipo
                      </AccionDeFila>
                    )}
                    <AccionDeFila
                      onClick={() => void cambiarEncendido(maquina)}
                      disabled={cambiandoEncendido === maquina.id}
                    >
                      {maquina.activa ? 'Apagar' : 'Encender'}
                    </AccionDeFila>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </Card>

      {conexiones.length > 0 && (
        <Card className="p-5">
          <h2 className="mb-1 font-semibold">Cuentas conectadas</h2>
          <p className="mb-2 text-xs text-gris">
            La cuenta de cada marca se conecta una vez y sirve para todas sus máquinas.
          </p>
          <ul className="divide-y divide-linea">
            {conexiones.map((conexion) => {
              const estado = estadoDeLaConexion(conexion)
              const porElAgente = esMarcaPorElAgente(conexion.proveedor) ? conexion.proveedor : null
              const cuantas = maquinas.filter((m) => m.conexionId === conexion.id).length
              return (
                <li key={conexion.id} className="py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-medium">{nombreDelProveedor(conexion.proveedor)}</div>
                      <div className="break-words text-xs text-gris">{detalleDeLaConexion(conexion, cuantas)}</div>
                    </div>
                    <Badge tone={estado.tono}>{estado.texto}</Badge>
                  </div>
                  {estado.ayuda !== null && <Ayuda estado={estado} />}
                  <div className="mt-2 flex flex-wrap gap-2">
                    {conexion.proveedor === 'mercadopago' && conexion.estado !== 'conectada' && (
                      <AccionDeFila tono="acento" onClick={() => abrir(pasoAlVolverAConectar(conexion))}>
                        {textoDeVolverAConectar(conexion)}
                      </AccionDeFila>
                    )}
                    {conexion.proveedor === 'mercadopago' && conexion.estado === 'conectada' && (
                      <AccionDeFila onClick={() => abrir({ paso: 'mp-maquina', conexionId: conexion.id })}>
                        Agregar una máquina
                      </AccionDeFila>
                    )}
                    {conexion.proveedor === 'mercadopago' &&
                      conexion.estado === 'conectada' &&
                      conexion.conectadaPor === 'credencial' && (
                        <AccionDeFila onClick={() => abrir({ paso: 'mp-credencial', motivo: 'cambiar' })}>
                          Cambiar la llave de la máquina
                        </AccionDeFila>
                      )}
                    {porElAgente !== null && conexion.estado === 'conectada' && (
                      <AccionDeFila onClick={() => abrir({ paso: 'agente', marca: porElAgente, conexionId: conexion.id })}>
                        Agregar una máquina
                      </AccionDeFila>
                    )}
                    {conexion.proveedor === 'tuu' && (
                      <AccionDeFila
                        tono={conexion.estado === 'conectada' ? 'normal' : 'acento'}
                        onClick={() => setCambiandoClave(true)}
                      >
                        Cambiar la llave de la máquina
                      </AccionDeFila>
                    )}
                    <AccionDeFila tono="peligro" onClick={() => setDesconectando(conexion)}>
                      Desconectar
                    </AccionDeFila>
                  </div>
                </li>
              )
            })}
          </ul>
        </Card>
      )}

      {editando !== null && (
        <EditarMaquina
          maquina={editando}
          locales={locales}
          alCerrar={() => setEditando(null)}
          alGuardar={() => {
            setEditando(null)
            maquinasQ.reload()
          }}
        />
      )}

      {desconectando !== null && (
        <DesconectarCuenta
          conexion={desconectando}
          cuantas={maquinas.filter((m) => m.conexionId === desconectando.id && m.activa).length}
          alCerrar={() => setDesconectando(null)}
          alDesconectar={() => {
            setDesconectando(null)
            recargar()
          }}
        />
      )}

      {cambiandoClave && (
        <CambiarClaveDeTuu
          alCerrar={() => setCambiandoClave(false)}
          alGuardar={() => {
            setCambiandoClave(false)
            recargar()
          }}
        />
      )}
    </div>
  )
}

function Ayuda({ estado }: { estado: EstadoParaMostrar }) {
  const color = estado.tono === 'red' ? 'text-error' : estado.tono === 'amber' ? 'text-alerta' : 'text-gris'
  return <div className={`mt-0.5 text-xs ${color}`}>{estado.ayuda}</div>
}

function SeEstaHabilitando() {
  return (
    <Card className="max-w-2xl p-5">
      <h2 className="font-semibold">Esta función se está habilitando</h2>
      <p className="mt-1 text-sm leading-relaxed text-gris">
        Pronto vas a poder conectar tu máquina de tarjetas desde acá, para que el cajero cobre con un toque y sin digitar
        el monto dos veces.
      </p>
    </Card>
  )
}

function EditarMaquina({
  maquina,
  locales,
  alCerrar,
  alGuardar,
}: {
  maquina: Maquina
  locales: Sucursal[]
  alCerrar: () => void
  alGuardar: () => void
}) {
  const [nombre, setNombre] = useState(maquina.nombre)
  const [sucursalId, setSucursalId] = useState(maquina.sucursalId ?? '')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function guardar() {
    const cambios = cambiosDeLaMaquina(maquina, { nombre, sucursalId })
    if (cambios === null) {
      alCerrar()
      return
    }
    setGuardando(true)
    setError(null)
    try {
      await maquinasApi.cambiar(maquina.id, cambios)
      // Cambió de local: en este equipo deja de ser la máquina del local de antes.
      if (cambios.sucursalId !== undefined && maquina.sucursalId !== null) {
        olvidarEnEsteEquipo(maquina.sucursalId, maquina.id)
      }
      toast('Máquina actualizada')
      alGuardar()
    } catch (e) {
      setError(mensajeDelError(e, 'No se pudo guardar la máquina'))
      setGuardando(false)
    }
  }

  return (
    <Modal open onClose={alCerrar} title={`Editar ${maquina.nombre}`}>
      <div className="space-y-3">
        <CampoNombre valor={nombre} alCambiar={setNombre} />
        <CampoLocal locales={locales} valor={sucursalId} alCambiar={setSucursalId} />
        {error !== null && <ErrorBox message={error} />}
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={alCerrar}>
            Cancelar
          </Button>
          <Button onClick={() => void guardar()} disabled={guardando || nombre.trim() === ''}>
            {guardando ? 'Guardando' : 'Guardar'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

function DesconectarCuenta({
  conexion,
  cuantas,
  alCerrar,
  alDesconectar,
}: {
  conexion: ConexionDeMaquinas
  cuantas: number
  alCerrar: () => void
  alDesconectar: () => void
}) {
  const [desconectando, setDesconectando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const nombre = nombreDelProveedor(conexion.proveedor)

  async function desconectar() {
    if (desconectando) return
    setDesconectando(true)
    setError(null)
    try {
      await maquinasApi.desconectar(conexion.id)
      toast(`${nombre} quedó desconectada`)
      alDesconectar()
    } catch (e) {
      setError(mensajeDelError(e, 'No se pudo desconectar'))
      setDesconectando(false)
    }
  }

  return (
    <Modal open onClose={alCerrar} title={`Desconectar ${nombre}`}>
      <div className="space-y-3">
        <p className="text-sm leading-relaxed text-gris">{textoAlDesconectar(cuantas)}</p>
        <p className="text-sm leading-relaxed text-gris">Para volver a usarla, la conectas de nuevo desde acá.</p>
        {error !== null && <ErrorBox message={error} />}
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={alCerrar}>
            Cancelar
          </Button>
          <Button variant="danger" onClick={() => void desconectar()} disabled={desconectando}>
            {desconectando ? 'Desconectando' : 'Desconectar'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
