import { useEffect, useRef, useState, type ReactNode } from 'react'
import { serieLegible } from '../lib/serie-legible'
import {
  agenteLocal,
  AgenteNoContesta,
  comandoDeInstalacion,
  esMarcaPorElAgente,
  limpiarCodigo,
  type IdentidadDelAgente,
  type MarcaPorElAgente,
} from '../lib/agente-local'
import {
  maquinasApi,
  type ConexionDeMaquinas,
  type FormaDeConectar,
  type Maquina,
  type MaquinaDisponible,
  type ProveedorParaConectar,
} from '../api/maquinas'
import type { Sucursal } from '../api/sucursales'
import {
  avisoTributario,
  DECLARAR_EN_EL_SII,
  direccionDeMercadoPago,
  DONDE_SACAR_LA_CREDENCIAL,
  esLaDireccionInvalida,
  ESPACIO_DE_TRABAJO_TUU,
  formasDeConectar,
  LA_CREDENCIAL_NO_SE_RENUEVA,
  lecturaDeLaPrueba,
  lecturaDelCobroDePrueba,
  lecturaDelErrorDeLaCredencial,
  lecturaDelErrorDeMercadoPago,
  limpiarApiKey,
  limpiarCredencial,
  limpiarDireccion,
  limpiarSerie,
  llegoALaMaquina,
  localPorDefecto,
  loQueFaltaParaGuardar,
  loQueFaltaParaLaCredencial,
  maquinaDeEsteEquipo,
  mensajeDelError,
  NOMBRE_DE_LA_FORMA,
  NOMBRES_DE_LOS_PASOS,
  nombreDelModelo,
  nombreDelProveedor,
  nombreSugerido,
  numeroDelPaso,
  opcionesQueSeOfrecen,
  pasoAlElegir,
  pasoAlVolverAConectar,
  pasoAnterior,
  PREGUNTAR_CADA_MS,
  problemaDeLaCredencial,
  problemaDeLaDireccion,
  problemaDeLaSerie,
  puertoPorDefecto,
  queHacerConElAgente,
  SI_NO_APARECE_EN_LA_MAQUINA,
  seEstaHabilitando,
  TEXTO_SE_ESTA_HABILITANDO,
  textoDeVolverAConectar,
  usarEnEsteEquipo,
  type LecturaDeLaPrueba,
  type MarcaConectable,
  type MaquinaEnPrueba,
  type OpcionDeMaquina,
  type PasoDelAsistente,
} from '../lib/conectar-maquina'
import { useFetch } from '../lib/useFetch'
import { toast } from '../lib/toast'
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, Modal, Select } from './ui'

/**
 * EL ASISTENTE PARA CONECTAR LA MÁQUINA DE TARJETAS (PRD del cobro integrado, M2).
 *
 * Tres pasos a la vista (Tu máquina, Conectarla, Probarla) y una sola cosa por
 * pantalla. Lo hace el dueño una vez, con la máquina al lado: por eso los
 * botones son grandes, los textos cortos, y cada paso dice dónde tiene que
 * estar mirando (la página de TUU, la máquina, Mercado Pago).
 *
 * Qué paso viene después de cuál, y qué se le dice con cada respuesta del
 * servidor, vive en `lib/conectar-maquina.ts` con sus pruebas. Acá solo se
 * dibuja.
 *
 * MERCADO PAGO TIENE DOS PUERTAS y el servidor dice cuáles ofrece: el botón que
 * lleva a su página, y pegar la credencial de la cuenta. La segunda es la que
 * sirve mientras la aplicación de HiGestio no esté habilitada allá. Las dos
 * terminan en el mismo paso 2 (elegir la máquina) y el mismo paso 3 (probarla).
 *
 * GETNET Y TRANSBANK SE HABLAN POR EL AGENTE, el programa chico del computador
 * de la caja (ver `lib/agente-local`). Su paso 2 es emparejar este computador
 * con el agente (instalarlo si falta) y después decir dónde está la máquina: la
 * IP en el wifi del local para Getnet, el puerto del cable para Transbank. La
 * prueba también la hace el agente: el servidor no llega a esas máquinas.
 */
export function ConectarMaquina({
  inicial,
  conexiones,
  proveedores,
  maquinas,
  locales,
  localDeLaSesion,
  alCambiar,
  alCerrar,
}: {
  inicial: PasoDelAsistente
  conexiones: ConexionDeMaquinas[]
  /** Qué se puede conectar y de qué formas. `null` si el servidor no lo dijo. */
  proveedores: ProveedorParaConectar[] | null
  maquinas: Maquina[]
  locales: Sucursal[]
  localDeLaSesion: string | null
  /** Algo cambió en el servidor: la pestaña vuelve a leer cuentas y máquinas. */
  alCambiar: () => void
  alCerrar: () => void
}) {
  const [paso, setPaso] = useState<PasoDelAsistente>(inicial)
  const contenido = useRef<HTMLDivElement>(null)
  const primeraVez = useRef(true)

  /*
    AL CAMBIAR DE PASO, EL FOCO VA AL TÍTULO DEL PASO NUEVO. El botón que se
    apretó ya no existe, y sin esto el foco se perdía y la pantalla quedaba
    scrolleada abajo, en el final del paso anterior.
  */
  useEffect(() => {
    if (primeraVez.current) {
      primeraVez.current = false
      return
    }
    contenido.current?.querySelector<HTMLElement>('h3')?.focus()
  }, [paso])

  const anterior = pasoAnterior(paso)
  const desdeLaLista = paso.paso === 'probar' && paso.desdeLaLista
  const aProbar = (maquina: MaquinaEnPrueba) => {
    alCambiar()
    setPaso({ paso: 'probar', maquina, desdeLaLista: false })
  }

  return (
    <Card className="mx-auto max-w-2xl p-5 sm:p-6">
      <div className="mb-5 flex items-center justify-between gap-3">
        <h2 className="font-semibold">
          {paso.paso === 'probar' && paso.desdeLaLista ? `Probar ${paso.maquina.nombre}` : 'Conectar una máquina'}
        </h2>
        <Button variant="ghost" onClick={alCerrar}>
          Cerrar
        </Button>
      </div>

      {!desdeLaLista && <Pasos actual={numeroDelPaso(paso)} />}

      <div ref={contenido}>
        {paso.paso === 'elegir' && (
          <ElegirMaquina
            proveedores={proveedores}
            alElegir={(marca, forma) => setPaso(pasoAlElegir(marca, conexiones, forma))}
          />
        )}

        {paso.paso === 'mp-cuenta' && <CuentaDeMercadoPago motivo={paso.motivo} />}

        {paso.paso === 'mp-credencial' && (
          <CredencialDeMercadoPago
            motivo={paso.motivo}
            alSeguir={(conexionId) => {
              alCambiar()
              setPaso({ paso: 'mp-maquina', conexionId })
            }}
          />
        )}

        {paso.paso === 'mp-maquina' && (
          <MaquinaDeMercadoPago
            conexionId={paso.conexionId}
            maquinas={maquinas}
            locales={locales}
            localDeLaSesion={localDeLaSesion}
            alGuardar={aProbar}
            alReconectar={() => setPaso(pasoAlVolverAConectar(conexionDeMercadoPago(conexiones, paso.conexionId)))}
            textoDeReconectar={textoDeVolverAConectar(conexionDeMercadoPago(conexiones, paso.conexionId), true)}
          />
        )}

        {paso.paso === 'tuu-espacio' && (
          <EspacioDeTuu
            conexionId={paso.conexionId}
            claveMala={paso.claveMala}
            alSeguir={(conexionId) => {
              alCambiar()
              setPaso({ paso: 'tuu-maquina', conexionId })
            }}
          />
        )}

        {paso.paso === 'tuu-maquina' && (
          <MaquinaDeTuu
            conexionId={paso.conexionId}
            maquinas={maquinas}
            locales={locales}
            localDeLaSesion={localDeLaSesion}
            alGuardar={aProbar}
          />
        )}

        {paso.paso === 'agente' && (
          <AgenteDeLaCaja
            marca={paso.marca}
            conexionId={paso.conexionId}
            alSeguir={(conexionId) => {
              alCambiar()
              setPaso({ paso: 'agente-maquina', marca: paso.marca, conexionId })
            }}
          />
        )}

        {paso.paso === 'agente-maquina' && (
          <MaquinaPorElAgente
            marca={paso.marca}
            conexionId={paso.conexionId}
            maquinas={maquinas}
            locales={locales}
            localDeLaSesion={localDeLaSesion}
            alGuardar={aProbar}
          />
        )}

        {paso.paso === 'probar' && (
          <ProbarMaquina
            maquina={paso.maquina}
            desdeLaLista={paso.desdeLaLista}
            alSeguir={() => setPaso({ paso: 'lista', maquina: paso.maquina })}
            alCerrar={alCerrar}
            alCambiar={alCambiar}
          />
        )}

        {paso.paso === 'lista' && <MaquinaLista maquina={paso.maquina} alListo={alCerrar} />}
      </div>

      {anterior !== null && (
        <div className="mt-6 border-t border-linea pt-4">
          <Button variant="ghost" onClick={() => setPaso(anterior)}>
            Volver
          </Button>
        </div>
      )}
    </Card>
  )
}

/**
 * La conexión con la que se está trabajando, para saber por dónde se conectó. Si
 * no está en la lista (recién creada y la lista todavía no se releyó), no se
 * inventa nada: se trata como la de siempre.
 */
function conexionDeMercadoPago(
  conexiones: readonly ConexionDeMaquinas[],
  conexionId: string,
): Pick<ConexionDeMaquinas, 'conectadaPor'> {
  return conexiones.find((c) => c.id === conexionId) ?? {}
}

/** Los tres pasos arriba: dónde está y cuánto falta. */
function Pasos({ actual }: { actual: 1 | 2 | 3 }) {
  return (
    <ol aria-label="Pasos para conectar la máquina" className="mb-6 flex items-center gap-2 text-xs">
      {NOMBRES_DE_LOS_PASOS.map((nombre, i) => {
        const numero = i + 1
        const estado = numero < actual ? 'hecho' : numero === actual ? 'actual' : 'falta'
        return (
          <li
            key={nombre}
            aria-current={estado === 'actual' ? 'step' : undefined}
            className="flex min-w-0 flex-1 items-center gap-2"
          >
            <span
              className={`grid size-6 shrink-0 place-items-center rounded-full font-mono font-semibold ${
                estado === 'actual'
                  ? 'bg-acento text-white'
                  : estado === 'hecho'
                    ? 'bg-acento/15 text-acento'
                    : 'bg-bgsoft text-grisclaro'
              }`}
            >
              {numero}
            </span>
            <span className={`truncate ${estado === 'actual' ? 'font-medium text-tinta' : 'text-gris'}`}>{nombre}</span>
            {numero < NOMBRES_DE_LOS_PASOS.length && <span aria-hidden className="h-px min-w-3 flex-1 bg-linea" />}
          </li>
        )
      })}
    </ol>
  )
}

/** El título de cada paso. Recibe el foco al llegar, así se lee primero. */
function TituloDelPaso({ children, bajada }: { children: ReactNode; bajada?: ReactNode }) {
  return (
    <div className="mb-4">
      <h3 tabIndex={-1} className="text-lg font-semibold tracking-[-0.01em] outline-none">
        {children}
      </h3>
      {bajada && <p className="mt-1 text-sm leading-relaxed text-gris">{bajada}</p>}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Paso 1
// ---------------------------------------------------------------------------

function ElegirMaquina({
  proveedores,
  alElegir,
}: {
  proveedores: ProveedorParaConectar[] | null
  alElegir: (marca: MarcaConectable, forma: FormaDeConectar) => void
}) {
  return (
    <div>
      <TituloDelPaso bajada="Elige la marca de tu máquina de tarjetas.">¿Qué máquina tienes?</TituloDelPaso>
      <div className="grid gap-3 sm:grid-cols-2">
        {opcionesQueSeOfrecen().map((opcion) => {
          const marca = opcion.marca
          if (opcion.conectable) {
            return (
              <TarjetaDeLaMarca
                key={marca}
                opcion={opcion}
                formas={formasDeConectar(marca, proveedores)}
                alElegir={(forma) => alElegir(marca, forma)}
              />
            )
          }
          return (
            <div key={marca} aria-disabled="true" className="min-h-28 rounded-xl border border-dashed border-linea bg-bgsoft p-4">
              <span className="flex items-center justify-between gap-2">
                <span className="text-base font-semibold text-gris">{opcion.nombre}</span>
                <Badge>Pronto</Badge>
              </span>
              <span className="mt-1 block text-sm leading-relaxed text-gris">{opcion.descripcion}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/**
 * LA TARJETA DE UNA MARCA QUE SE PUEDE CONECTAR.
 *
 * Con una sola forma la tarjeta entera es el botón, como fue siempre: es un solo
 * toque y no hay nada que elegir. Con dos, la tarjeta deja de ser el botón y
 * ofrece las dos puertas con su nombre, porque no son lo mismo y el dueño tiene
 * que poder saber en cuál está entrando.
 */
function TarjetaDeLaMarca({
  opcion,
  formas,
  alElegir,
}: {
  opcion: OpcionDeMaquina
  formas: readonly FormaDeConectar[]
  alElegir: (forma: FormaDeConectar) => void
}) {
  if (formas.length < 2) {
    const forma = formas[0] ?? 'boton'
    return (
      <button
        type="button"
        onClick={() => alElegir(forma)}
        className="min-h-28 rounded-xl border border-linea bg-white p-4 text-left transition-colors hover:border-acento focus-visible:border-acento"
      >
        <span className="block text-base font-semibold">{opcion.nombre}</span>
        <span className="mt-1 block text-sm leading-relaxed text-gris">{opcion.descripcion}</span>
      </button>
    )
  }
  return (
    <div className="min-h-28 rounded-xl border border-linea bg-white p-4">
      <span className="block text-base font-semibold">{opcion.nombre}</span>
      <span className="mt-1 block text-sm leading-relaxed text-gris">{opcion.descripcion}</span>
      <div className="mt-3 flex flex-col gap-2">
        {formas.map((forma) => (
          <Button
            key={forma}
            variant={forma === 'boton' ? 'primary' : 'ghost'}
            className="min-h-11 w-full"
            onClick={() => alElegir(forma)}
          >
            {NOMBRE_DE_LA_FORMA[forma]}
          </Button>
        ))}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Paso 2 · Mercado Pago
// ---------------------------------------------------------------------------

const TEXTOS_DE_LA_CUENTA = {
  nueva: {
    titulo: 'Conecta tu cuenta de Mercado Pago',
    bajada: 'Te llevamos a Mercado Pago. Entra con la cuenta de tu máquina y acepta: después vuelves solo a esta pantalla.',
  },
  vencida: {
    titulo: 'Vuelve a conectar Mercado Pago',
    bajada: 'La conexión con tu cuenta venció. Conéctala de nuevo: es el mismo botón y toma un minuto.',
  },
  'volvio-con-error': {
    titulo: 'No se completó la conexión',
    bajada: 'Mercado Pago no confirmó la conexión. Puede que hayas cancelado o que haya tardado. Prueba de nuevo.',
  },
} as const

function CuentaDeMercadoPago({ motivo }: { motivo: keyof typeof TEXTOS_DE_LA_CUENTA }) {
  const [abriendo, setAbriendo] = useState(false)
  const [problema, setProblema] = useState<{ titulo: string; detalle: string } | null>(null)
  const textos = TEXTOS_DE_LA_CUENTA[motivo]

  // Si vuelve con el botón Atrás del navegador, la página sale de la memoria tal
  // como quedó: con el botón en "Abriendo" y apagado para siempre.
  useEffect(() => {
    const alMostrar = (e: PageTransitionEvent) => {
      if (e.persisted) setAbriendo(false)
    }
    window.addEventListener('pageshow', alMostrar)
    return () => window.removeEventListener('pageshow', alMostrar)
  }, [])

  async function conectar() {
    if (abriendo) return
    setAbriendo(true)
    setProblema(null)
    try {
      const url = direccionDeMercadoPago(await maquinasApi.autorizarMercadoPago(window.location.origin))
      if (url === null) {
        setProblema({ titulo: 'No pudimos abrir Mercado Pago', detalle: 'Prueba de nuevo en un rato.' })
        setAbriendo(false)
        return
      }
      // El botón sigue en "Abriendo" mientras el navegador se va.
      window.location.assign(url)
    } catch (e) {
      setProblema(lecturaDelErrorDeMercadoPago(e))
      setAbriendo(false)
    }
  }

  return (
    <div>
      <TituloDelPaso bajada={textos.bajada}>{textos.titulo}</TituloDelPaso>
      <Button className="min-h-12 w-full text-base sm:w-auto sm:px-6" onClick={() => void conectar()} disabled={abriendo}>
        {abriendo ? 'Abriendo Mercado Pago' : 'Conectar con Mercado Pago'}
      </Button>
      <p className="mt-3 text-xs text-gris">Tu clave de Mercado Pago la escribes allá, nunca acá.</p>
      {problema !== null && (
        <Aviso tono="error" titulo={problema.titulo}>
          {problema.detalle}
        </Aviso>
      )}
    </div>
  )
}

const TEXTOS_DE_LA_CREDENCIAL = {
  nueva: {
    titulo: 'Pega la llave de la máquina',
    bajada: 'Es la de la cuenta de tu máquina. La guardamos cifrada y no vuelve a salir por pantalla.',
  },
  cambiar: {
    titulo: 'Pega una llave nueva de la máquina',
    bajada: 'Reemplaza a la que tenías guardada. La guardamos cifrada y no vuelve a salir por pantalla.',
  },
} as const

/**
 * CONECTAR MERCADO PAGO PEGANDO LA CREDENCIAL DE LA CUENTA.
 *
 * La otra puerta, para cuando el botón no está disponible. El dueño va a un
 * panel que no conoce, así que las dos líneas de dónde sacarla van numeradas y
 * en el orden en que se hace. Y se le dice antes lo que después duele: esta
 * credencial no se renueva sola.
 *
 * Si el proveedor la rechaza, el campo se queda con lo pegado y marcado: casi
 * siempre es una letra o la credencial de prueba, y borrarlo obligaría a ir a
 * buscarla de nuevo.
 */
function CredencialDeMercadoPago({
  motivo,
  alSeguir,
}: {
  motivo: keyof typeof TEXTOS_DE_LA_CREDENCIAL
  alSeguir: (conexionId: string) => void
}) {
  const [credencial, setCredencial] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [problema, setProblema] = useState<{ titulo: string; detalle: string; rechazada: boolean } | null>(null)
  const textos = TEXTOS_DE_LA_CREDENCIAL[motivo]
  const malEscrita = problemaDeLaCredencial(credencial)
  const falta = loQueFaltaParaLaCredencial(credencial)
  const marcada = malEscrita !== null || problema?.rechazada === true

  async function guardar() {
    if (falta !== null || guardando) return
    setGuardando(true)
    setProblema(null)
    try {
      const { id } = await maquinasApi.conectarConCredencial('mercadopago', limpiarCredencial(credencial))
      alSeguir(id)
    } catch (e) {
      setProblema(lecturaDelErrorDeLaCredencial(e))
      setGuardando(false)
    }
  }

  return (
    // La credencial de Mercado Pago no se graba, ni tapada (ver `lib/analitica`).
    <div data-analitica-ocultar>
      <TituloDelPaso bajada={textos.bajada}>{textos.titulo}</TituloDelPaso>

      <ol className="space-y-4">
        {DONDE_SACAR_LA_CREDENCIAL.map((linea, i) => (
          <PasoDeLaGuia key={linea} numero={i + 1} titulo={i === 0 ? 'Entra a tu aplicación' : 'Copia la llave (el Access Token)'}>
            {linea}
          </PasoDeLaGuia>
        ))}
      </ol>

      <div className="mt-5">
        <Field label="Pega acá la llave de la máquina">
          <Input
            value={credencial}
            onChange={(e) => {
              setCredencial(e.target.value)
              // Lo que se pegó antes ya no es lo que dice el aviso.
              if (problema !== null) setProblema(null)
            }}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            aria-invalid={marcada}
            className={`font-mono ${marcada ? 'border-errorlinea' : ''}`}
          />
        </Field>
        {malEscrita !== null && <p className="mt-1 text-xs text-error">{malEscrita}</p>}
        <p className="mt-1 text-xs text-gris">Es una sola para todo tu negocio: la pegas una vez y la guardamos cifrada.</p>
      </div>

      <Aviso tono="alerta" titulo="Esta llave no se renueva sola">
        {LA_CREDENCIAL_NO_SE_RENUEVA}
      </Aviso>

      {problema !== null && (
        <Aviso tono="error" titulo={problema.titulo}>
          {problema.detalle}
        </Aviso>
      )}

      <PieDelPaso falta={falta}>
        <Button className="min-h-12 px-6" onClick={() => void guardar()} disabled={falta !== null || guardando}>
          {guardando ? 'Guardando' : 'Guardar y seguir'}
        </Button>
      </PieDelPaso>
    </div>
  )
}

function MaquinaDeMercadoPago({
  conexionId,
  maquinas,
  locales,
  localDeLaSesion,
  alGuardar,
  alReconectar,
  textoDeReconectar,
}: {
  conexionId: string
  maquinas: Maquina[]
  locales: Sucursal[]
  localDeLaSesion: string | null
  alGuardar: (maquina: MaquinaEnPrueba) => void
  alReconectar: () => void
  textoDeReconectar: string
}) {
  const disponiblesQ = useFetch<MaquinaDisponible[]>(() => maquinasApi.disponibles(conexionId), [conexionId])
  const [serialElegido, setSerialElegido] = useState<string | null>(null)
  /** Las que se pasaron a integrado acá: la lista de Mercado Pago puede tardar en decirlo. */
  const [pasadas, setPasadas] = useState<ReadonlySet<string>>(new Set())
  const [pasando, setPasando] = useState(false)
  const [reiniciar, setReiniciar] = useState<string | null>(null)
  const [errorAlPasar, setErrorAlPasar] = useState<string | null>(null)
  const [nombre, setNombre] = useState(() => nombreSugerido(maquinas))
  const [sucursalId, setSucursalId] = useState(() => localPorDefecto(locales, localDeLaSesion))
  const [guardando, setGuardando] = useState(false)
  const [errorAlGuardar, setErrorAlGuardar] = useState<string | null>(null)

  const disponibles = disponiblesQ.data ?? []
  const elegida = disponibles.find((d) => d.serial === serialElegido) ?? null
  const yaPasada = elegida !== null && pasadas.has(elegida.serial)
  const lista = elegida !== null && (elegida.modo === 'integrado' || yaPasada)
  const falta = loQueFaltaParaGuardar({
    proveedor: 'mercadopago',
    elegida,
    yaPasadaAIntegrado: yaPasada,
    nombre,
    sucursalId,
  })

  async function pasarAIntegrado(serial: string) {
    if (pasando) return
    setPasando(true)
    setErrorAlPasar(null)
    try {
      const respuesta = await maquinasApi.pasarAModoIntegrado(conexionId, serial)
      setPasadas((antes) => new Set(antes).add(serial))
      setReiniciar(respuesta?.reiniciar === false ? null : serial)
      disponiblesQ.reload()
    } catch (e) {
      setErrorAlPasar(mensajeDelError(e, 'No se pudo pasar a modo integrado'))
    } finally {
      setPasando(false)
    }
  }

  async function guardar() {
    if (falta !== null || guardando || elegida === null) return
    setGuardando(true)
    setErrorAlGuardar(null)
    try {
      const { id } = await maquinasApi.crear({ conexionId, serial: elegida.serial, nombre: nombre.trim(), sucursalId })
      alGuardar({ id, nombre: nombre.trim(), proveedor: 'mercadopago', sucursalId })
    } catch (e) {
      setErrorAlGuardar(mensajeDelError(e, 'No se pudo guardar la máquina'))
      setGuardando(false)
    }
  }

  return (
    <div>
      <TituloDelPaso bajada="Estas son las máquinas de tu cuenta de Mercado Pago.">Elige tu máquina</TituloDelPaso>

      {disponiblesQ.loading && <Loading label="Buscando tus máquinas en Mercado Pago" />}

      {disponiblesQ.error !== null && disponiblesQ.data === null && (
        <Aviso tono="error" titulo="No pudimos traer tus máquinas">
          <p>{seEstaHabilitando(disponiblesQ.error) ? TEXTO_SE_ESTA_HABILITANDO : disponiblesQ.error}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="ghost" onClick={disponiblesQ.reload}>
              Buscar de nuevo
            </Button>
            <Button variant="ghost" onClick={alReconectar}>
              {textoDeReconectar}
            </Button>
          </div>
        </Aviso>
      )}

      {disponiblesQ.data !== null && disponibles.length === 0 && (
        <Aviso tono="neutro" titulo="No encontramos máquinas en tu cuenta">
          <p>Revisa que la máquina esté activada con la misma cuenta de Mercado Pago que conectaste.</p>
          <Button variant="ghost" className="mt-3" onClick={disponiblesQ.reload}>
            Buscar de nuevo
          </Button>
        </Aviso>
      )}

      {disponibles.length > 0 && (
        <>
          <div role="radiogroup" aria-label="Tus máquinas de Mercado Pago" className="space-y-2">
            {disponibles.map((d) => {
              const marcada = d.serial === serialElegido
              const integrada = d.modo === 'integrado' || pasadas.has(d.serial)
              return (
                <button
                  key={d.serial}
                  type="button"
                  role="radio"
                  aria-checked={marcada}
                  disabled={d.yaConectada}
                  onClick={() => setSerialElegido(d.serial)}
                  className={`flex min-h-14 w-full items-center justify-between gap-3 rounded-xl border bg-white px-4 py-3 text-left transition-colors disabled:cursor-not-allowed disabled:bg-bgsoft ${
                    marcada ? 'border-acento ring-1 ring-acento' : 'border-linea hover:border-grisclaro'
                  }`}
                >
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{nombreDelModelo(d.modelo)}</span>
                    {/* Solo el final de la serie, que es lo que se busca en la etiqueta
                        de atrás; la entera queda en el title. */}
                    <span className="block truncate text-xs text-gris" title={`Serie completa: ${d.serial}`}>
                      {mayuscula(serieLegible(d.serial).serie)}
                    </span>
                  </span>
                  {d.yaConectada ? (
                    <Badge>Ya conectada</Badge>
                  ) : integrada ? (
                    <Badge tone="green">Modo integrado</Badge>
                  ) : (
                    <Badge tone="amber">Modo normal</Badge>
                  )}
                </button>
              )
            })}
          </div>
          <p className="mt-2 text-xs text-gris">Si tienes más de una, la serie está en la etiqueta de atrás de cada máquina.</p>
        </>
      )}

      {elegida !== null && elegida.modo === 'normal' && !yaPasada && (
        <Aviso tono="alerta" titulo="Esta máquina está en modo normal">
          <p>Para recibir los cobros de HiGestio tiene que pasar a modo integrado.</p>
          <Button className="mt-3" onClick={() => void pasarAIntegrado(elegida.serial)} disabled={pasando}>
            {pasando ? 'Pasando a modo integrado' : 'Pasar a modo integrado'}
          </Button>
          {errorAlPasar !== null && <p className="mt-2 text-error">{errorAlPasar}</p>}
        </Aviso>
      )}

      {elegida !== null && reiniciar === elegida.serial && (
        <Aviso tono="ok" titulo="Listo. Ahora reinicia la máquina">
          Apágala y vuelve a prenderla. Mientras se reinicia puedes seguir acá.
        </Aviso>
      )}

      {lista && (
        <div className="mt-5 space-y-3">
          <CampoNombre valor={nombre} alCambiar={setNombre} />
          <CampoLocal locales={locales} valor={sucursalId} alCambiar={setSucursalId} />
        </div>
      )}

      {errorAlGuardar !== null && (
        <div className="mt-4">
          <ErrorBox message={errorAlGuardar} />
        </div>
      )}

      {disponibles.length > 0 && (
        <PieDelPaso falta={falta}>
          <Button className="min-h-12 px-6" onClick={() => void guardar()} disabled={falta !== null || guardando}>
            {guardando ? 'Guardando' : 'Guardar y seguir'}
          </Button>
        </PieDelPaso>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Paso 2 · TUU
// ---------------------------------------------------------------------------

function EspacioDeTuu({
  conexionId,
  claveMala,
  alSeguir,
}: {
  conexionId: string | null
  claveMala: boolean
  alSeguir: (conexionId: string) => void
}) {
  const [clave, setClave] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const limpia = limpiarApiKey(clave)

  async function seguir() {
    if (conexionId !== null) {
      alSeguir(conexionId)
      return
    }
    if (limpia === '' || guardando) return
    setGuardando(true)
    setError(null)
    try {
      const { id } = await maquinasApi.conectarTuu(limpia)
      alSeguir(id)
    } catch (e) {
      setError(mensajeDelError(e, 'No se pudo guardar la llave de la máquina'))
      setGuardando(false)
    }
  }

  return (
    // La API key de TUU no se graba, ni tapada (ver `lib/analitica`).
    <div data-analitica-ocultar>
      <TituloDelPaso bajada="Entra con la cuenta del titular de TUU. Mejor en el computador, con la máquina al lado.">
        En espacio.haulmer.com
      </TituloDelPaso>
      <EnlaceAfuera href={ESPACIO_DE_TRABAJO_TUU}>Abrir espacio.haulmer.com</EnlaceAfuera>

      {claveMala && (
        <Aviso tono="alerta" titulo="La llave de la máquina que guardaste no está funcionando">
          Copia la de ahora y pégala de nuevo.
        </Aviso>
      )}

      <ol className="mt-4 space-y-4">
        <PasoDeLaGuia numero={1} titulo="Activa el Modo Integración">
          Entra a Pagos y luego a Pagos Haulmer. Elige tu máquina, activa Modo Integración y aprieta Guardar.
        </PasoDeLaGuia>
        {conexionId === null && (
          <PasoDeLaGuia numero={2} titulo="Copia la llave de la máquina">
            Entra a Pagos, Configuración, API. TUU la llama API key: es la llave que conecta tu cuenta.
          </PasoDeLaGuia>
        )}
      </ol>

      {conexionId === null && (
        <div className="mt-5">
          <Field label="Pega acá la llave de la máquina">
            <Input
              value={clave}
              onChange={(e) => setClave(e.target.value)}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              className="font-mono"
            />
          </Field>
          <p className="mt-1 text-xs text-gris">Es una sola para todo tu negocio: la pegas una vez y la guardamos cifrada.</p>
        </div>
      )}

      {error !== null && (
        <div className="mt-4">
          <ErrorBox message={error} />
        </div>
      )}

      <PieDelPaso falta={conexionId === null && limpia === '' ? 'Pega la llave de la máquina para seguir.' : null}>
        <Button
          className="min-h-12 px-6"
          onClick={() => void seguir()}
          disabled={guardando || (conexionId === null && limpia === '')}
        >
          {conexionId !== null ? 'Ya lo activé, seguir' : guardando ? 'Guardando' : 'Guardar y seguir'}
        </Button>
      </PieDelPaso>
    </div>
  )
}

function MaquinaDeTuu({
  conexionId,
  maquinas,
  locales,
  localDeLaSesion,
  alGuardar,
}: {
  conexionId: string
  maquinas: Maquina[]
  locales: Sucursal[]
  localDeLaSesion: string | null
  alGuardar: (maquina: MaquinaEnPrueba) => void
}) {
  const [serie, setSerie] = useState('')
  const [nombre, setNombre] = useState(() => nombreSugerido(maquinas))
  const [sucursalId, setSucursalId] = useState(() => localPorDefecto(locales, localDeLaSesion))
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const problema = problemaDeLaSerie(serie)
  const falta = loQueFaltaParaGuardar({ proveedor: 'tuu', serieEscrita: serie, nombre, sucursalId })

  async function guardar() {
    if (falta !== null || guardando) return
    setGuardando(true)
    setError(null)
    try {
      const { id } = await maquinasApi.crear({ conexionId, serial: limpiarSerie(serie), nombre: nombre.trim(), sucursalId })
      alGuardar({ id, nombre: nombre.trim(), proveedor: 'tuu', sucursalId })
    } catch (e) {
      setError(mensajeDelError(e, 'No se pudo guardar la máquina'))
      setGuardando(false)
    }
  }

  return (
    <div>
      <TituloDelPaso bajada="Ten la máquina en la mano: son dos cosas y se hacen ahí mismo.">En la máquina</TituloDelPaso>

      <ol className="space-y-4">
        <PasoDeLaGuia numero={1} titulo="Activa el Modo Integración">
          Abre la app Pago, toca el menú y elige Modo Integración.
        </PasoDeLaGuia>
        <PasoDeLaGuia numero={2} titulo="Busca la serie">
          En Ajustes, entra a Acerca del dispositivo: aparece como Número de serie. También suele estar en la etiqueta
          de atrás.
        </PasoDeLaGuia>
      </ol>

      <div className="mt-5 space-y-3">
        <Field label="Serie de la máquina">
          <Input
            value={serie}
            onChange={(e) => setSerie(e.target.value)}
            placeholder="TJ44245N20440"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            aria-invalid={problema !== null}
            className={`font-mono uppercase ${problema !== null ? 'border-errorlinea' : ''}`}
          />
        </Field>
        {problema !== null && <p className="-mt-2 text-xs text-error">{problema}</p>}
        <CampoNombre valor={nombre} alCambiar={setNombre} />
        <CampoLocal locales={locales} valor={sucursalId} alCambiar={setSucursalId} />
      </div>

      {error !== null && (
        <div className="mt-4">
          <ErrorBox message={error} />
        </div>
      )}

      <PieDelPaso falta={problema === null ? falta : null}>
        <Button className="min-h-12 px-6" onClick={() => void guardar()} disabled={falta !== null || guardando}>
          {guardando ? 'Guardando' : 'Guardar y seguir'}
        </Button>
      </PieDelPaso>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Paso 2 · Getnet y Transbank, por el agente
// ---------------------------------------------------------------------------

/**
 * EMPAREJAR ESTE COMPUTADOR CON EL AGENTE, instalándolo si falta.
 *
 * Al llegar se revisa solo: si la conexión de la marca no existe se hace de un
 * toque (no hay credencial), y si este computador ya está emparejado con un
 * agente que contesta y el servidor ya tiene su llave, el paso se salta. Si el
 * servidor no tiene esa llave, se registra sin preguntar nada.
 *
 * Si falta algo, se muestra la línea para instalarlo (PowerShell como
 * administrador, en el computador de la caja) y el campo del código de seis
 * números que el agente muestra al terminar.
 */
function AgenteDeLaCaja({
  marca,
  conexionId,
  alSeguir,
}: {
  marca: MarcaPorElAgente
  conexionId: string | null
  alSeguir: (conexionId: string) => void
}) {
  const [conexion, setConexion] = useState(conexionId)
  const [estado, setEstado] = useState<'revisando' | 'sin-conexion' | 'emparejar' | 'reinstalar'>('revisando')
  const [error, setError] = useState<string | null>(null)
  /** El agente emparejado de antes no contestó: se dice, además de ofrecer instalarlo. */
  const [noContesta, setNoContesta] = useState<string | null>(null)
  const [revisarDeNuevo, setRevisarDeNuevo] = useState(0)
  const [codigo, setCodigo] = useState('')
  const [errorDelCodigo, setErrorDelCodigo] = useState<string | null>(null)
  const [emparejando, setEmparejando] = useState(false)
  const alSeguirRef = useRef(alSeguir)
  alSeguirRef.current = alSeguir
  const linea = comandoDeInstalacion(window.location.origin)
  const nombre = nombreDelProveedor(marca)
  const codigoLimpio = limpiarCodigo(codigo)

  useEffect(() => {
    let vivo = true
    async function revisar() {
      setEstado('revisando')
      setError(null)
      setNoContesta(null)
      // La conexión de la marca, de un toque. Repetirla devuelve la misma.
      let id = conexion
      if (id === null) {
        try {
          id = (await maquinasApi.conectarPorElAgente(marca)).id
          if (!vivo) return
          setConexion(id)
        } catch (e) {
          if (!vivo) return
          setError(mensajeDelError(e, `No se pudo conectar ${nombre}`))
          setEstado('sin-conexion')
          return
        }
      }
      let identidad: IdentidadDelAgente | null = null
      if (agenteLocal.emparejado) {
        try {
          identidad = await agenteLocal.identidad()
        } catch (e) {
          if (!vivo) return
          if (e instanceof AgenteNoContesta && e.sinRespuesta) setNoContesta(e.message)
        }
      }
      const registrado =
        identidad === null ? null : await maquinasApi.agente().then((r) => r.agente, () => null)
      if (!vivo) return
      const queHacer = queHacerConElAgente(identidad, registrado)
      if (queHacer === 'emparejar' || queHacer === 'reinstalar') {
        setEstado(queHacer)
        return
      }
      if (queHacer === 'registrar' && identidad?.llaveCobros) {
        try {
          await maquinasApi.registrarAgente({ llaveCobros: identidad.llaveCobros, agenteId: identidad.id })
        } catch (e) {
          if (!vivo) return
          setError(mensajeDelError(e, 'No se pudo guardar el agente de este computador'))
          setEstado('emparejar')
          return
        }
        if (!vivo) return
      }
      alSeguirRef.current(id)
    }
    void revisar()
    return () => {
      vivo = false
    }
    // `conexion` se lee al revisar, no la dispara: crearla no tiene que revisar de nuevo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marca, revisarDeNuevo])

  async function copiar() {
    try {
      await navigator.clipboard.writeText(linea)
      toast('Copiada. Pégala en PowerShell, en el computador de la caja.')
    } catch {
      toast('No pudimos copiarla. Selecciónala y cópiala a mano.', 'error')
    }
  }

  async function emparejar() {
    if (codigoLimpio === null || emparejando || conexion === null) return
    setEmparejando(true)
    setErrorDelCodigo(null)
    setError(null)
    try {
      const identidad = await agenteLocal.emparejar(codigoLimpio)
      if (!identidad.llaveCobros) {
        setEstado('reinstalar')
        setEmparejando(false)
        return
      }
      await maquinasApi.registrarAgente({ llaveCobros: identidad.llaveCobros, agenteId: identidad.id })
      alSeguir(conexion)
    } catch (e) {
      setErrorDelCodigo(e instanceof AgenteNoContesta ? e.message : mensajeDelError(e, 'No se pudo emparejar'))
      setEmparejando(false)
    }
  }

  if (estado === 'revisando') return <Loading label="Buscando el agente de este computador" />

  if (estado === 'sin-conexion') {
    return (
      <div>
        <TituloDelPaso>Conectar {nombre}</TituloDelPaso>
        {error !== null && <ErrorBox message={error} />}
        <Button className="mt-4 min-h-12 px-6" onClick={() => setRevisarDeNuevo((n) => n + 1)}>
          Probar de nuevo
        </Button>
      </div>
    )
  }

  return (
    <div>
      <TituloDelPaso
        bajada={`${nombre} se cobra desde el computador de la caja, con un programa chico que se instala una vez: el agente. Haz esto en ese computador.`}
      >
        Instala el agente en el computador de la caja
      </TituloDelPaso>

      {estado === 'reinstalar' && (
        <Aviso tono="alerta" titulo="El agente de este computador es antiguo">
          No sabe firmar los cobros de la máquina. Vuelve a instalarlo con la misma línea: se actualiza solo y muestra un
          código nuevo.
        </Aviso>
      )}

      {noContesta !== null && estado === 'emparejar' && (
        <Aviso tono="neutro" titulo="El agente no contesta">
          <p>{noContesta}</p>
          <Button variant="ghost" className="mt-3" onClick={() => setRevisarDeNuevo((n) => n + 1)}>
            Buscar de nuevo
          </Button>
        </Aviso>
      )}

      <ol className="mt-4 space-y-4">
        <PasoDeLaGuia numero={1} titulo="Abre PowerShell como administrador">
          Es en Windows: busca PowerShell en el menú Inicio, haz clic derecho y elige Ejecutar como administrador.
        </PasoDeLaGuia>
        <PasoDeLaGuia numero={2} titulo="Pega esta línea y aprieta Enter">
          Instala el agente y lo deja andando cada vez que se prende el computador.
        </PasoDeLaGuia>
      </ol>
      <div className="mt-2 flex items-start gap-2 rounded-xl border border-linea bg-bgsoft p-3 sm:ml-9">
        <code className="min-w-0 flex-1 select-all break-all font-mono text-xs leading-relaxed text-tinta">{linea}</code>
        <Button variant="ghost" className="shrink-0" onClick={() => void copiar()}>
          Copiar
        </Button>
      </div>
      <ol className="mt-4 space-y-4">
        <PasoDeLaGuia numero={3} titulo="Escribe el código">
          Al terminar, PowerShell muestra un código de seis números. Escríbelo acá.
        </PasoDeLaGuia>
      </ol>

      {/* El código empareja este aparato con el agente: no se graba, ni tapado. */}
      <div className="mt-4" data-analitica-ocultar>
        <Field label="Código del agente">
          <Input
            value={codigo}
            onChange={(e) => {
              setCodigo(e.target.value)
              if (errorDelCodigo !== null) setErrorDelCodigo(null)
            }}
            placeholder="123456"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={9}
            aria-invalid={errorDelCodigo !== null}
            className={`font-mono tracking-widest sm:max-w-48 ${errorDelCodigo !== null ? 'border-errorlinea' : ''}`}
          />
        </Field>
        {errorDelCodigo !== null && <p className="mt-1 text-xs text-error">{errorDelCodigo}</p>}
      </div>

      {error !== null && (
        <div className="mt-4">
          <ErrorBox message={error} />
        </div>
      )}

      <PieDelPaso falta={codigoLimpio === null ? 'Escribe los seis números del código.' : null}>
        <Button
          className="min-h-12 px-6"
          onClick={() => void emparejar()}
          disabled={codigoLimpio === null || emparejando}
        >
          {emparejando ? 'Emparejando' : 'Emparejar'}
        </Button>
      </PieDelPaso>
    </div>
  )
}

/**
 * DÓNDE ESTÁ LA MÁQUINA, para que el agente le hable: Getnet por su IP en el
 * wifi del local, Transbank por el puerto del cable en este computador. Los
 * puertos los lista el agente; con uno solo queda elegido.
 */
function MaquinaPorElAgente({
  marca,
  conexionId,
  maquinas,
  locales,
  localDeLaSesion,
  alGuardar,
}: {
  marca: MarcaPorElAgente
  conexionId: string
  maquinas: Maquina[]
  locales: Sucursal[]
  localDeLaSesion: string | null
  alGuardar: (maquina: MaquinaEnPrueba) => void
}) {
  const porCable = marca === 'transbank'
  const [direccion, setDireccion] = useState('')
  const [nombre, setNombre] = useState(() => nombreSugerido(maquinas))
  const [sucursalId, setSucursalId] = useState(() => localPorDefecto(locales, localDeLaSesion))
  const [puertos, setPuertos] = useState<string[] | null>(null)
  const [buscandoPuertos, setBuscandoPuertos] = useState(porCable)
  const [buscarDeNuevo, setBuscarDeNuevo] = useState(0)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** El servidor no aceptó la IP o el puerto: se dice al lado del campo. */
  const [errorDeLaDireccion, setErrorDeLaDireccion] = useState<string | null>(null)
  const problema = problemaDeLaDireccion(marca, direccion)
  const falta = loQueFaltaParaGuardar({ proveedor: marca, direccionEscrita: direccion, nombre, sucursalId })
  const limpia = limpiarDireccion(marca, direccion)

  useEffect(() => {
    if (!porCable) return
    let vivo = true
    setBuscandoPuertos(true)
    void agenteLocal.puertos().then((encontrados) => {
      if (!vivo) return
      setPuertos(encontrados)
      setBuscandoPuertos(false)
      const unico = puertoPorDefecto(encontrados)
      if (unico !== '') setDireccion((antes) => (antes === '' ? unico : antes))
    })
    return () => {
      vivo = false
    }
  }, [porCable, buscarDeNuevo])

  function cambiarDireccion(valor: string) {
    setDireccion(valor)
    if (errorDeLaDireccion !== null) setErrorDeLaDireccion(null)
  }

  async function guardar() {
    if (falta !== null || guardando) return
    setGuardando(true)
    setError(null)
    setErrorDeLaDireccion(null)
    try {
      const { id } = await maquinasApi.crear({ conexionId, serial: limpia, nombre: nombre.trim(), sucursalId })
      alGuardar({ id, nombre: nombre.trim(), proveedor: marca, sucursalId, serial: limpia })
    } catch (e) {
      const mensaje = mensajeDelError(e, 'No se pudo guardar la máquina')
      if (esLaDireccionInvalida(e)) setErrorDeLaDireccion(mensaje)
      else setError(mensaje)
      setGuardando(false)
    }
  }

  const marcada = problema !== null || errorDeLaDireccion !== null

  return (
    <div>
      <TituloDelPaso
        bajada={
          porCable
            ? 'Ten la máquina al lado de este computador: se conecta con su cable.'
            : 'Ten la máquina en la mano: la IP se busca en ella.'
        }
      >
        {porCable ? 'Enchufa la máquina' : 'Busca la máquina en el wifi'}
      </TituloDelPaso>

      <ol className="space-y-4">
        {porCable ? (
          <>
            <PasoDeLaGuia numero={1} titulo="Enchufa el cable">
              Conecta el cable de la máquina a este computador. Al enchufarlo aparece su puerto en la lista de abajo.
            </PasoDeLaGuia>
            <PasoDeLaGuia numero={2} titulo="Que esté en modo POS Integrado">
              Se contrata con Transbank: pídeles que dejen tu máquina en modo POS Integrado. Sin eso no recibe los cobros.
            </PasoDeLaGuia>
          </>
        ) : (
          <>
            <PasoDeLaGuia numero={1} titulo="Busca la IP de la máquina">
              Está en la configuración de red de la máquina y se ve como 192.168.1.50. Tiene que estar en el mismo wifi
              que este computador.
            </PasoDeLaGuia>
            <PasoDeLaGuia numero={2} titulo="Que esté en modo integrado">
              Pídele a tu ejecutivo de Getnet que la deje en modo integrado. Sin eso no recibe los cobros.
            </PasoDeLaGuia>
          </>
        )}
      </ol>

      <div className="mt-5 space-y-3">
        {porCable && (
          <div>
            <p className="mb-1.5 text-sm font-medium">Puertos de este computador</p>
            {buscandoPuertos ? (
              <Loading label="Buscando los puertos" />
            ) : puertos === null ? (
              <p className="text-sm text-gris">No pudimos leer los puertos: el agente no contesta. Escríbelo a mano.</p>
            ) : puertos.length === 0 ? (
              <p className="text-sm text-gris">No vemos ningún puerto. Enchufa el cable de la máquina y busca de nuevo.</p>
            ) : (
              <div role="radiogroup" aria-label="Puertos de este computador" className="flex flex-wrap gap-2">
                {puertos.map((puerto) => {
                  const elegido = puerto === limpia
                  return (
                    <button
                      key={puerto}
                      type="button"
                      role="radio"
                      aria-checked={elegido}
                      onClick={() => cambiarDireccion(puerto)}
                      className={`min-h-11 rounded-xl border bg-white px-4 font-mono text-sm transition-colors ${
                        elegido ? 'border-acento ring-1 ring-acento' : 'border-linea hover:border-grisclaro'
                      }`}
                    >
                      {puerto}
                    </button>
                  )
                })}
              </div>
            )}
            {!buscandoPuertos && (
              <Button variant="ghost" className="mt-2" onClick={() => setBuscarDeNuevo((n) => n + 1)}>
                Buscar de nuevo
              </Button>
            )}
          </div>
        )}

        <Field label={porCable ? 'Puerto de la máquina' : 'IP de la máquina'}>
          <Input
            value={direccion}
            onChange={(e) => cambiarDireccion(e.target.value)}
            placeholder={porCable ? 'COM3' : '192.168.1.50'}
            inputMode={porCable ? 'text' : 'decimal'}
            autoComplete="off"
            autoCapitalize={porCable ? 'characters' : 'off'}
            spellCheck={false}
            aria-invalid={marcada}
            className={`font-mono ${marcada ? 'border-errorlinea' : ''}`}
          />
        </Field>
        {(errorDeLaDireccion ?? problema) !== null && (
          <p className="-mt-2 text-xs text-error">{errorDeLaDireccion ?? problema}</p>
        )}
        <CampoNombre valor={nombre} alCambiar={setNombre} />
        <CampoLocal locales={locales} valor={sucursalId} alCambiar={setSucursalId} />
      </div>

      {error !== null && (
        <div className="mt-4">
          <ErrorBox message={error} />
        </div>
      )}

      <PieDelPaso falta={problema === null ? falta : null}>
        <Button className="min-h-12 px-6" onClick={() => void guardar()} disabled={falta !== null || guardando}>
          {guardando ? 'Guardando' : 'Guardar y seguir'}
        </Button>
      </PieDelPaso>
    </div>
  )
}

/**
 * La prueba de Getnet y Transbank la hace el agente desde este computador: el
 * servidor no llega a esas máquinas. No cobra nada. Sin la IP o el puerto no
 * hay a dónde preguntarle.
 */
function probarPorElAgente(marca: MarcaPorElAgente, serial: string | undefined): Promise<{ ok: boolean; detalle: string }> {
  if (serial === undefined || serial.trim() === '') {
    return Promise.resolve({ ok: false, detalle: 'No sabemos dónde está conectada esta máquina. Agrégala de nuevo.' })
  }
  return agenteLocal.probar(marca, serial)
}

// ---------------------------------------------------------------------------
// Paso 3 · Probar
// ---------------------------------------------------------------------------

type ResultadoFinal = Extract<LecturaDeLaPrueba, { tipo: 'paso' | 'se-cobro' | 'no-paso' }>

function ProbarMaquina({
  maquina,
  desdeLaLista,
  alSeguir,
  alCerrar,
  alCambiar,
}: {
  maquina: MaquinaEnPrueba
  desdeLaLista: boolean
  alSeguir: () => void
  alCerrar: () => void
  alCambiar: () => void
}) {
  const [probando, setProbando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [siguiendo, setSiguiendo] = useState<string | null>(null)
  const [resultado, setResultado] = useState<ResultadoFinal | null>(null)
  const [dejoDeEsperar, setDejoDeEsperar] = useState(false)
  const [cambiandoClave, setCambiandoClave] = useState(false)
  const esTuu = maquina.proveedor === 'tuu'
  const porElAgente = esMarcaPorElAgente(maquina.proveedor)

  async function probar() {
    if (probando) return
    setProbando(true)
    setError(null)
    setResultado(null)
    setDejoDeEsperar(false)
    try {
      const proveedor = maquina.proveedor
      const respuesta = esMarcaPorElAgente(proveedor)
        ? await probarPorElAgente(proveedor, maquina.serial)
        : await maquinasApi.probar(maquina.id)
      const lectura = lecturaDeLaPrueba(respuesta, maquina)
      if (lectura.tipo === 'siguiendo') setSiguiendo(lectura.intentoId)
      else if (lectura.tipo !== 'esperando') setResultado(lectura)
    } catch (e) {
      setError(mensajeDelError(e, 'No se pudo hacer la prueba'))
    } finally {
      setProbando(false)
    }
  }

  if (siguiendo !== null) {
    return (
      <EsperandoLaMaquina
        intentoId={siguiendo}
        nombre={maquina.nombre}
        alTerminar={(lectura) => {
          setSiguiendo(null)
          setResultado(lectura)
        }}
        alDejarDeEsperar={() => {
          setSiguiendo(null)
          setDejoDeEsperar(true)
        }}
      />
    )
  }

  const botonDeSalida = desdeLaLista ? (
    <Button className="min-h-12 px-6" onClick={alCerrar}>
      Volver a mis máquinas
    </Button>
  ) : (
    <Button className="min-h-12 px-6" onClick={alSeguir}>
      Seguir
    </Button>
  )

  if (resultado !== null) {
    return (
      <div aria-live="polite">
        <TituloDelPaso>Resultado de la prueba</TituloDelPaso>
        {resultado.tipo === 'paso' && (
          <>
            <Aviso tono="ok" titulo={resultado.titulo}>
              {resultado.detalle}
            </Aviso>
            <div className="mt-5">{botonDeSalida}</div>
          </>
        )}
        {resultado.tipo === 'se-cobro' && (
          <>
            <Aviso tono="alerta" titulo={resultado.titulo}>
              {resultado.detalle}
            </Aviso>
            <div className="mt-5">{botonDeSalida}</div>
          </>
        )}
        {resultado.tipo === 'no-paso' && (
          <>
            <Aviso tono="error" titulo={resultado.titulo}>
              <p>{resultado.detalle}</p>
              {resultado.revisar.length > 0 && <ListaParaRevisar items={resultado.revisar} />}
            </Aviso>
            <div className="mt-5 flex flex-wrap gap-2">
              <Button className="min-h-12 px-6" onClick={() => void probar()} disabled={probando}>
                {probando ? 'Probando' : 'Probar de nuevo'}
              </Button>
              {esTuu && (
                <Button variant="ghost" className="min-h-12" onClick={() => setCambiandoClave(true)}>
                  Cambiar la llave de la máquina
                </Button>
              )}
              <Button variant="ghost" className="min-h-12" onClick={alCerrar}>
                Probar después
              </Button>
            </div>
          </>
        )}
        {cambiandoClave && (
          <CambiarClaveDeTuu
            alCerrar={() => setCambiandoClave(false)}
            alGuardar={() => {
              setCambiandoClave(false)
              setResultado(null)
              alCambiar()
            }}
          />
        )}
      </div>
    )
  }

  return (
    <div>
      <TituloDelPaso
        bajada={
          esTuu
            ? `Vamos a mandar un cobro de prueba a ${maquina.nombre}. Cuando aparezca en la máquina, recházalo: así no se cobra nada.`
            : porElAgente
              ? `Le preguntamos a ${maquina.nombre}, desde este computador, si contesta y está en modo integrado. No se cobra nada. Hazlo en el computador de la caja.`
              : `Le preguntamos a ${nombreDeLaCuenta(maquina.proveedor)} si ${maquina.nombre} está en tu cuenta y lista para recibir cobros. No se cobra nada.`
        }
      >
        Prueba que funcione
      </TituloDelPaso>

      {dejoDeEsperar && (
        <Aviso tono="neutro" titulo="Dejaste de esperar">
          Si el cobro de prueba aparece en la máquina, recházalo.
        </Aviso>
      )}

      {error !== null && (
        <div className="mt-4">
          <ErrorBox message={error} />
        </div>
      )}

      <div className="mt-5 flex flex-wrap gap-2">
        <Button className="min-h-12 px-6" onClick={() => void probar()} disabled={probando}>
          {probando ? 'Probando' : esTuu ? 'Mandar el cobro de prueba' : 'Probar'}
        </Button>
        <Button variant="ghost" className="min-h-12" onClick={alCerrar}>
          Probar después
        </Button>
      </div>
    </div>
  )
}

function nombreDeLaCuenta(proveedor: string): string {
  return proveedor === 'mercadopago' ? 'Mercado Pago' : 'la cuenta'
}

/**
 * EL COBRO DE PRUEBA DE TUU, mientras el dueño lo rechaza en la máquina.
 *
 * Se pregunta cada pocos segundos: es una lectura, repetirla no cobra nada. Si
 * una consulta falla por la red no se corta la prueba, porque el cobro sigue en
 * la máquina; se sigue preguntando hasta el tope de espera.
 */
function EsperandoLaMaquina({
  intentoId,
  nombre,
  alTerminar,
  alDejarDeEsperar,
}: {
  intentoId: string
  nombre: string
  alTerminar: (lectura: ResultadoFinal) => void
  alDejarDeEsperar: () => void
}) {
  const [mostrarAyuda, setMostrarAyuda] = useState(false)
  const [sinConexion, setSinConexion] = useState(false)
  const alTerminarRef = useRef(alTerminar)
  alTerminarRef.current = alTerminar

  useEffect(() => {
    let vivo = true
    let llego = false
    let reloj: ReturnType<typeof setTimeout> | undefined
    const inicio = Date.now()

    function aplicar(lectura: LecturaDeLaPrueba) {
      if (lectura.tipo === 'esperando') {
        setMostrarAyuda(lectura.mostrarAyuda)
        reloj = setTimeout(() => void preguntar(), PREGUNTAR_CADA_MS)
      } else if (lectura.tipo !== 'siguiendo') {
        alTerminarRef.current(lectura)
      }
    }

    async function preguntar() {
      try {
        const cobro = await maquinasApi.seguirCobro(intentoId)
        if (!vivo) return
        setSinConexion(false)
        llego = llegoALaMaquina(llego, cobro)
        aplicar(
          lecturaDelCobroDePrueba(
            { estado: cobro.estado, llegoALaMaquina: llego, segundos: (Date.now() - inicio) / 1000, motivo: cobro.motivo },
            { nombre },
          ),
        )
      } catch (e) {
        if (!vivo) return
        if (e instanceof Error && seEstaHabilitando(e.message)) {
          alTerminarRef.current({
            tipo: 'no-paso',
            titulo: 'No pudimos seguir la prueba',
            detalle: TEXTO_SE_ESTA_HABILITANDO,
            revisar: [],
          })
          return
        }
        setSinConexion(true)
        // Sin respuesta se sigue esperando como si estuviera pendiente, hasta el tope.
        aplicar(
          lecturaDelCobroDePrueba(
            { estado: 'pendiente', llegoALaMaquina: llego, segundos: (Date.now() - inicio) / 1000 },
            { nombre },
          ),
        )
      }
    }

    void preguntar()
    return () => {
      vivo = false
      if (reloj !== undefined) clearTimeout(reloj)
    }
  }, [intentoId, nombre])

  return (
    <div className="py-2 text-center" aria-live="polite">
      <h3 tabIndex={-1} className="text-xl font-semibold tracking-[-0.01em] outline-none">
        Rechaza el cobro de prueba en la máquina
      </h3>
      <p className="mt-2 text-sm text-gris">Tiene que aparecer en {nombre} en unos segundos.</p>
      <div className="mt-6 flex justify-center gap-1.5" aria-hidden>
        <span className="h-2 w-2 rounded-full bg-acento motion-safe:animate-pulse" />
        <span className="h-2 w-2 rounded-full bg-acento motion-safe:animate-pulse [animation-delay:150ms]" />
        <span className="h-2 w-2 rounded-full bg-acento motion-safe:animate-pulse [animation-delay:300ms]" />
      </div>
      <p className="mt-3 text-sm text-gris">
        {sinConexion ? 'Se cortó la conexión. Seguimos preguntando.' : 'Esperando la respuesta de la máquina'}
      </p>
      {mostrarAyuda && (
        <div className="text-left">
          <Aviso tono="neutro" titulo="¿No aparece nada en la máquina?">
            <ListaParaRevisar items={SI_NO_APARECE_EN_LA_MAQUINA} />
          </Aviso>
        </div>
      )}
      <Button variant="ghost" className="mt-6 min-h-12" onClick={alDejarDeEsperar}>
        Dejar de esperar
      </Button>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Terminado
// ---------------------------------------------------------------------------

function MaquinaLista({ maquina, alListo }: { maquina: MaquinaEnPrueba; alListo: () => void }) {
  const aviso = avisoTributario(maquina.proveedor)
  const [enEsteEquipo, setEnEsteEquipo] = useState(
    () => maquina.sucursalId !== null && maquinaDeEsteEquipo(maquina.sucursalId) === maquina.id,
  )

  function usarAca() {
    if (maquina.sucursalId === null) return
    if (usarEnEsteEquipo(maquina.sucursalId, maquina.id)) setEnEsteEquipo(true)
    else toast('Este navegador no deja guardar la elección. Prueba sin ventana privada.', 'error')
  }

  return (
    <div>
      <TituloDelPaso bajada="Cuando se cobre con tarjeta en esta caja, el monto llega solo a la máquina.">
        {maquina.nombre} quedó conectada
      </TituloDelPaso>

      {maquina.sucursalId !== null && (
        <div className="rounded-xl border border-linea p-4 text-sm">
          <p className="font-medium">¿Este computador es el de la caja?</p>
          <p className="mt-1 leading-relaxed text-gris">
            Si desde acá se cobra con {maquina.nombre}, déjala elegida en este equipo. En otro computador se elige una vez.
          </p>
          {enEsteEquipo ? (
            <p className="mt-3 font-medium text-ok">Este equipo cobra con {maquina.nombre}.</p>
          ) : (
            <Button variant="ghost" className="mt-3" onClick={usarAca}>
              Usar en este equipo
            </Button>
          )}
        </div>
      )}

      <div className="mt-4 rounded-xl border border-alertalinea bg-alertabg p-4 text-sm leading-relaxed">
        <p className="font-semibold text-alerta">{aviso.titulo}</p>
        <p className="mt-1 text-tinta">{aviso.texto}</p>
        <p className="mt-2 text-gris">{aviso.comoDeclarar}</p>
        <EnlaceAfuera href={DECLARAR_EN_EL_SII}>Declararlo en el SII</EnlaceAfuera>
        {aviso.avisarleAHaulmer !== null && <p className="mt-2 text-gris">{aviso.avisarleAHaulmer}</p>}
      </div>

      <Button className="mt-5 min-h-12 px-6" onClick={alListo}>
        Listo
      </Button>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Piezas compartidas con la lista de máquinas
// ---------------------------------------------------------------------------

export function CampoNombre({ valor, alCambiar }: { valor: string; alCambiar: (nombre: string) => void }) {
  return (
    <div>
      <Field label="Nombre">
        <Input value={valor} onChange={(e) => alCambiar(e.target.value)} placeholder="Caja 1" maxLength={120} />
      </Field>
      <p className="mt-1 text-xs text-gris">Con este nombre la ve el cajero.</p>
    </div>
  )
}

/**
 * EN QUÉ LOCAL ESTÁ LA MÁQUINA. Con un solo local no se pregunta: se muestra.
 * Un local cerrado no se ofrece, salvo que sea el que la máquina ya tiene.
 */
export function CampoLocal({
  locales,
  valor,
  alCambiar,
}: {
  locales: Sucursal[]
  valor: string
  alCambiar: (sucursalId: string) => void
}) {
  const opciones = locales.filter((l) => l.activa || l.id === valor)
  if (opciones.length === 1 && opciones[0].id === valor) {
    return (
      <p className="text-sm text-gris">
        Local: <span className="font-medium text-tinta">{opciones[0].nombre}</span>
      </p>
    )
  }
  return (
    <div>
      <Field label="Local">
        <Select value={valor} onChange={(e) => alCambiar(e.target.value)}>
          <option value="" disabled>
            Elige el local
          </option>
          {opciones.map((l) => (
            <option key={l.id} value={l.id}>
              {l.nombre}
            </option>
          ))}
        </Select>
      </Field>
      <p className="mt-1 text-xs text-gris">
        {opciones.length === 0
          ? 'No pudimos traer tus locales. Recarga la página y prueba de nuevo.'
          : 'Lo que cobre entra a la caja de ese local.'}
      </p>
    </div>
  )
}

/** Cambiar la llave de la máquina de TUU (su "API key"): es una por negocio, y pegarla de nuevo reemplaza a la guardada. */
export function CambiarClaveDeTuu({ alCerrar, alGuardar }: { alCerrar: () => void; alGuardar: () => void }) {
  const [clave, setClave] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const limpia = limpiarApiKey(clave)

  async function guardar() {
    if (limpia === '' || guardando) return
    setGuardando(true)
    setError(null)
    try {
      await maquinasApi.conectarTuu(limpia)
      toast('Llave de la máquina guardada')
      alGuardar()
    } catch (e) {
      setError(mensajeDelError(e, 'No se pudo guardar la llave de la máquina'))
      setGuardando(false)
    }
  }

  return (
    <Modal open onClose={alCerrar} title="Cambiar la llave de la máquina">
      {/* La API key no se graba, ni tapada (ver `lib/analitica`). */}
      <div className="space-y-3" data-analitica-ocultar>
        <p className="text-sm leading-relaxed text-gris">
          Cópiala en espacio.haulmer.com, en Pagos, Configuración, API (allá se llama API key). Reemplaza a la
          que tenías guardada.
        </p>
        <Field label="Llave de la máquina">
          <Input
            value={clave}
            onChange={(e) => setClave(e.target.value)}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            className="font-mono"
          />
        </Field>
        {error !== null && <ErrorBox message={error} />}
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={alCerrar}>
            Cancelar
          </Button>
          <Button onClick={() => void guardar()} disabled={guardando || limpia === ''}>
            {guardando ? 'Guardando' : 'Guardar'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

function Aviso({
  tono,
  titulo,
  children,
}: {
  tono: 'ok' | 'alerta' | 'error' | 'neutro'
  titulo: string
  children?: ReactNode
}) {
  const caja = {
    ok: 'border-oklinea bg-okbg',
    alerta: 'border-alertalinea bg-alertabg',
    error: 'border-errorlinea bg-errorbg',
    neutro: 'border-linea bg-bgsoft',
  }[tono]
  const colorDelTitulo = { ok: 'text-ok', alerta: 'text-alerta', error: 'text-error', neutro: 'text-tinta' }[tono]
  return (
    <div role={tono === 'error' ? 'alert' : 'status'} className={`mt-4 rounded-xl border p-4 text-sm leading-relaxed ${caja}`}>
      <p className={`font-semibold ${colorDelTitulo}`}>{titulo}</p>
      {children !== undefined && <div className="mt-1 text-tinta">{children}</div>}
    </div>
  )
}

function ListaParaRevisar({ items }: { items: readonly string[] }) {
  return (
    <div className="mt-2">
      <p className="font-medium">Revisa:</p>
      <ul className="mt-1 space-y-1">
        {items.map((item) => (
          <li key={item} className="flex gap-2">
            <span aria-hidden className="text-grisclaro">·</span>
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function PasoDeLaGuia({ numero, titulo, children }: { numero: number; titulo: string; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-bgsoft font-mono text-xs font-semibold text-gris">
        {numero}
      </span>
      <div className="text-sm leading-relaxed">
        <p className="font-medium text-tinta">{titulo}</p>
        <p className="text-gris">{children}</p>
      </div>
    </li>
  )
}

/** La acción del paso abajo, y si está apagada, por qué. */
function PieDelPaso({ falta, children }: { falta: string | null; children: ReactNode }) {
  return (
    <div className="mt-6 flex flex-wrap items-center gap-3">
      {children}
      {falta !== null && <span className="text-sm text-gris">{falta}</span>}
    </div>
  )
}

/** Los enlaces a otras páginas abren aparte: nadie quiere perder el paso en el que va. */
function EnlaceAfuera({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="mt-1 inline-flex min-h-11 items-center gap-1 text-sm font-medium text-acento hover:underline"
    >
      {children}
      <span aria-hidden>↗</span>
    </a>
  )
}

/** "Terminada en 2342": la serie legible empieza en minúscula para ir en medio de una frase. */
function mayuscula(texto: string): string {
  return texto.charAt(0).toUpperCase() + texto.slice(1)
}
