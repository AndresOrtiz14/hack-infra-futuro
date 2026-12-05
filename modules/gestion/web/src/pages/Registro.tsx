import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  disponibilidadSubdominio,
  preguntasDelAlta,
  registrarNegocio,
  SinConexionError,
  type DisponibilidadSubdominio,
  type PreguntasDelAlta,
} from '../api/config'
import { useAuth } from '../lib/auth'
import { DIAS_DE_PRUEBA } from '../lib/landing'
import {
  correoConFormaRara,
  crearYEntrar,
  cuerpoDelAlta,
  direccionDelNegocio,
  LARGO_MINIMO_DE_CLAVE,
  loQueFaltaParaCrear,
  PAUSA_ANTES_DE_COMPROBAR_MS,
  PLAN_DEL_ALTA,
  siNoSePudoComprobar,
  USUARIO_DEL_DUENO,
  type FormularioDeAlta,
} from '../lib/registro'
import { Icono } from '../components/Icono'
import { BotonDeGoogle, correoDelTokenDeGoogle } from '../components/BotonDeGoogle'
import { capturar, detalleDelFallo, useErrorMostrado, useEventoAlAbrir } from '../lib/analitica'
import {
  destinoAlEntrar,
  numeroDePregunta,
  pasoAnterior,
  pasosDelAlta,
  pasoSiguiente,
  respuestasMarcadas,
  respuestasParaMandar,
  tipoPedido,
  tiposDelAlta,
  type CargaDeProductos,
  type PasoDelAlta,
  type Respuestas,
} from '../lib/preguntas-del-alta'
import {
  PantallaDePregunta,
  PantallaDeProductos,
  PantallaDeResumen,
  PantallaDeTipo,
} from '../components/PreguntasDelAlta'
import { VerificacionHumana } from '../components/VerificacionHumana'
import { claveDelSitio, faltaLaVerificacion } from '../lib/verificacion-humana'

/** La clave del captcha (#141), o `null` si esta instalación no lo pide. */
const CLAVE_DEL_CAPTCHA = claveDelSitio()

/**
 * DAR DE ALTA UN NEGOCIO.
 *
 * Hasta ahora esto se hacía por API, o sea a mano. El comerciante nuevo no
 * tenía forma de entrar solo.
 *
 * Tres decisiones que vienen de errores concretos:
 *
 * 1. LA CLAVE LA ELIGE ÉL. Antes el primer usuario nacía con una clave
 *    fija del servidor. Eso obliga a que todos los negocios compartan la misma,
 *    o a que alguien se la dicte a cada cliente. Y el día que esa variable se
 *    cambió sin anotarla, los negocios nuevos quedaron encerrados afuera.
 * 2. LA DIRECCIÓN SE MUESTRA MIENTRAS SE ESCRIBE, y se avisa si ya está tomada.
 *    Es lo que va a tipear todos los días para entrar: descubrir recién al
 *    guardar que estaba ocupada es hacerle repensar el nombre al final.
 * 3. EL RUBRO NO ES DECORACIÓN: decide con qué módulos nace el negocio. Por eso
 *    se explica qué hace, en vez de ser una lista suelta.
 * 4. EL CORREO SE PIDE ACÁ Y NO DESPUÉS. Es lo único con lo que se puede
 *    identificar a alguien que perdió su clave, y lo único por lo que se
 *    le puede avisar que se le termina la prueba. Pedirlo más adelante
 *    significa no tenerlo justo el día que hace falta.
 *
 * 5. EL RUBRO VIENE DE LA VITRINA. El que apretó "Probar" después de mirar
 *    "Botillería" ya eligió, y volvérselo a preguntar acá es hacerle repetir
 *    una decisión que ya tomó. El plan no se pregunta: hay uno solo desde el
 *    08-11-2026, y un enlace viejo con `?plan=` abre esta pantalla igual.
 *
 * 6. LOS TÉRMINOS SE ACEPTAN CON UNA CASILLA, ARRIBA DE TODO (PRD del
 *    onboarding, O9). Arriba y no al pie porque tiene que ir antes del botón de
 *    Google: ese botón toma la cuenta de la persona, y eso no se hace antes de
 *    que haya aceptado la política de privacidad.
 *
 * 7. DESPUÉS DE LOS DATOS, LAS PREGUNTAS (24-10-2026, decisión del dueño). El
 *    rubro ya no enciende una lista fija: se elige el tipo de negocio y se
 *    contestan preguntas de Sí o No, una por pantalla, con lo más común ya
 *    marcado. Al final se ve lo que quedó encendido, y recién ahí se crea el
 *    negocio. Las preguntas las manda el servidor; si no contesta, se elige el
 *    tipo y se crea como antes.
 *
 * El RUT NO se pide acá a propósito: se puede vender sin él desde el primer
 * minuto, y se pide en Configuración cuando se prepara la emisión al SII, que
 * es donde además se confirma contra el padrón.
 */
export function Registro() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const [parametros] = useSearchParams()
  const [nombre, setNombre] = useState('')
  const [subdominio, setSubdominio] = useState('')
  /** En qué pantalla va: los datos de la cuenta, o una de las preguntas. */
  const [paso, setPaso] = useState<'datos' | PasoDelAlta>('datos')
  /** Lo que mandó el servidor para preguntar; `null` mientras no llega, o si no llega. */
  const [preguntas, setPreguntas] = useState<PreguntasDelAlta | null>(null)
  // Lo que viene por la dirección se acepta solo si existe de verdad: el
  // parámetro lo escribe cualquiera.
  const [tipoElegido, setTipoElegido] = useState<string | null>(() =>
    tipoPedido(parametros.get('rubro'), tiposDelAlta(null)),
  )
  /**
   * Lo que contestó él, encima de lo que deja marcado el tipo. Se guarda aparte
   * para que, si las preguntas llegan después de elegir el tipo, lo marcado
   * aparezca igual; y cambiar de tipo vuelve a lo que marca el nuevo.
   */
  const [contestadas, setContestadas] = useState<Respuestas>({})
  const [productos, setProductos] = useState<CargaDeProductos>('yo')
  const [email, setEmail] = useState('')
  /**
   * La credencial de Google, si se registró con su cuenta. Cuando está, el
   * correo lo manda Google y el campo se bloquea: dejar editable un dato que
   * viene probado solo sirve para romperlo.
   */
  const [tokenDeGoogle, setTokenDeGoogle] = useState<string | null>(null)
  const [password, setPassword] = useState('')
  const [password2, setPassword2] = useState('')
  const [verClave, setVerClave] = useState(false)
  const [aceptaTerminos, setAceptaTerminos] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [creando, setCreando] = useState(false)
  /** Qué pasa con la dirección escrita: libre, tomada, reservada o mal escrita. */
  const [estadoDireccion, setEstadoDireccion] = useState<DisponibilidadSubdominio | null>(null)
  /** Por qué todavía no se sabe si la dirección está libre, cuando no se pudo comprobar. */
  const [avisoDireccion, setAvisoDireccion] = useState<string | null>(null)
  /** Sube para volver a comprobar la misma dirección después de un fallo. */
  const [intentoDireccion, setIntentoDireccion] = useState(0)
  /**
   * EL NEGOCIO QUEDÓ CREADO PERO NO SE PUDO ENTRAR SOLO. Es un estado propio y
   * no un error: el negocio existe, y lo que hay que decirle a la persona es
   * con qué datos entra, no que algo salió mal.
   */
  const [creadoSinEntrar, setCreadoSinEntrar] = useState(false)
  /**
   * La respuesta de la casilla de Cloudflare, si hay captcha (#141). Sirve una
   * sola vez: si el alta falla, `intentoCaptcha` sube y la casilla se dibuja
   * de nuevo.
   */
  const [captcha, setCaptcha] = useState<string | null>(null)
  const [intentoCaptcha, setIntentoCaptcha] = useState(0)
  const [entrando, setEntrando] = useState(false)
  const [errorAlEntrar, setErrorAlEntrar] = useState<string | null>(null)
  const tipos = tiposDelAlta(preguntas)
  const tipo = tipos.find((t) => t.codigo === tipoElegido)
  const rubro = tipo?.rubro ?? 'almacen'
  const respuestas: Respuestas = { ...respuestasMarcadas(tipo), ...contestadas }
  const pasos = pasosDelAlta(preguntas, tipo, respuestas)

  // Las preguntas se piden al abrir: llegan mientras llena sus datos.
  useEffect(() => {
    let vigente = true
    void preguntasDelAlta().then((datos) => {
      if (vigente) setPreguntas(datos)
    })
    return () => {
      vigente = false
    }
  }, [])

  // El embudo del alta para la medición de uso: el plan y el rubro elegidos,
  // nunca el nombre, la dirección ni el correo (ver `lib/analitica`).
  useEventoAlAbrir('registro_abierto', { plan: PLAN_DEL_ALTA, rubro: tipoElegido ?? 'ninguno' })
  useErrorMostrado(error)
  useErrorMostrado(errorAlEntrar)

  /**
   * La dirección se arma sola desde el nombre, pero se puede corregir. Nadie
   * quiere pensar un subdominio: quiere poner el nombre de su negocio.
   */
  function escribirNombre(valor: string) {
    const limpio = limpiarSubdominio(valor)
    // Solo mientras el comerciante no lo haya tocado a mano.
    if (subdominio === limpiarSubdominio(nombre)) setSubdominio(limpio)
    setNombre(valor)
  }

  // Se pregunta cuando termina de escribir, para no consultar en cada pausa.
  useEffect(() => {
    setEstadoDireccion(null)
    if (subdominio.length < 3) {
      setAvisoDireccion(null)
      return
    }
    let vigente = true
    let reintento: ReturnType<typeof setTimeout> | undefined
    const t = setTimeout(() => {
      disponibilidadSubdominio(subdominio)
        .then((estado) => {
          if (!vigente) return
          setEstadoDireccion(estado)
          setAvisoDireccion(null)
        })
        // Si no se pudo preguntar, se dice y se vuelve a probar solo: callado,
        // el botón quedaba gris para siempre sin que nadie supiera por qué.
        .catch((err: unknown) => {
          if (!vigente) return
          const fallo = siNoSePudoComprobar(err)
          setAvisoDireccion(fallo.mensaje)
          reintento = setTimeout(() => setIntentoDireccion((n) => n + 1), fallo.reintentarEnMs)
        })
    }, PAUSA_ANTES_DE_COMPROBAR_MS)
    return () => {
      vigente = false
      clearTimeout(t)
      clearTimeout(reintento)
    }
  }, [subdominio, intentoDireccion])

  /**
   * TOMA LA CUENTA DE GOOGLE PARA EL CORREO.
   *
   * El correo se lee del token solo PARA MOSTRARLO. Quien manda es el servidor:
   * él verifica la firma contra Google y usa el correo que salga de ahí, así
   * que retocar esto en el navegador no cambia con qué correo nace el negocio.
   */
  function tomarCuentaDeGoogle(idToken: string) {
    setTokenDeGoogle(idToken)
    setError(null)
    const correo = correoDelTokenDeGoogle(idToken)
    if (correo !== null) setEmail(correo)
  }

  /** Vuelve al correo tipeado, por si eligió la cuenta equivocada. */
  function soltarLaCuentaDeGoogle() {
    setTokenDeGoogle(null)
    setEmail('')
  }

  const formulario: FormularioDeAlta = {
    nombre,
    subdominio,
    estadoDireccion,
    rubro,
    email,
    tokenDeGoogle,
    password,
    password2,
    verClave,
    aceptaTerminos,
  }
  const falta = loQueFaltaParaCrear(formulario)
  const listo = falta === null

  const claveCorta = password !== '' && password.length < LARGO_MINIMO_DE_CLAVE
  // Escribirla dos veces (o verla) evita quedarse afuera mañana por una letra
  // que se fue distinta hoy. Si la está viendo, con una vez alcanza.
  const claveNoCoincide = !verClave && password2 !== '' && password2 !== password
  // Un correo mal escrito se avisa acá y no después de crear el negocio.
  const correoRaro = correoConFormaRara(email)

  /** Los datos de la cuenta están: siguen las preguntas, empezando por el tipo de negocio. */
  function onSubmit(e: FormEvent) {
    e.preventDefault()
    // Enter en un campo manda el formulario aunque el botón esté apagado.
    if (!listo) return
    setPaso('tipo')
  }

  function irA(destino: PasoDelAlta | 'datos') {
    setPaso(destino)
    window.scrollTo?.(0, 0)
  }

  function volver() {
    if (paso === 'datos') return
    irA(pasoAnterior(pasos, paso) ?? 'datos')
  }

  function elegirTipo(codigo: string) {
    // Otro tipo, otras respuestas marcadas: lo contestado era para el anterior.
    if (codigo !== tipoElegido) setContestadas({})
    setTipoElegido(codigo)
    const nuevo = tipos.find((t) => t.codigo === codigo)
    irA(pasoSiguiente(pasosDelAlta(preguntas, nuevo, respuestasMarcadas(nuevo)), 'tipo'))
  }

  function contestar(clave: string, valor: boolean) {
    const nuevas = { ...contestadas, [clave]: valor }
    setContestadas(nuevas)
    capturar('registro_pregunta', { pregunta: clave, respuesta: valor ? 'si' : 'no' })
    if (paso !== 'datos') {
      irA(pasoSiguiente(pasosDelAlta(preguntas, tipo, { ...respuestasMarcadas(tipo), ...nuevas }), paso))
    }
  }

  async function crear() {
    if (!listo) {
      irA('datos')
      return
    }
    setError(null)
    setCreando(true)
    capturar('registro_enviado', { con_google: tokenDeGoogle !== null, plan: PLAN_DEL_ALTA, rubro })
    const correo = email.trim()
    const mandadas = preguntas === null ? null : respuestasParaMandar(preguntas, tipo, respuestas)
    try {
      const resultado = await crearYEntrar({
        crear: async () => {
          await registrarNegocio(cuerpoDelAlta(formulario, mandadas ?? undefined, captcha))
          // Apenas existe el negocio, y no después de entrar: si el ingreso
          // automático falla, la pantalla de entrar igual tiene que traer la
          // empresa puesta, y el Resumen los datos para anotar.
          recordarLoQueNecesitaParaEntrar(subdominio, correo)
        },
        // Se entra solo: pedirle que escriba de nuevo lo que acaba de elegir
        // sería hacerle repetir el trabajo.
        entrar: () => login(subdominio, USUARIO_DEL_DUENO, password),
      })
      capturar('registro_cuenta_creada', { entro_solo: resultado === 'adentro' })
      if (resultado === 'adentro') {
        // El que dijo que emite pasa directo a cargar su certificado y sus
        // folios; el que tiene un Excel, a subirlo.
        navigate(destinoAlEntrar(mandadas?.emite === true, productos))
      } else setCreadoSinEntrar(true)
    } catch (err) {
      capturar('registro_fallido', detalleDelFallo(err))
      // La respuesta del captcha ya se gastó: para intentar de nuevo hay que marcarla otra vez.
      if (CLAVE_DEL_CAPTCHA !== null) setIntentoCaptcha((n) => n + 1)
      setError(
        err instanceof SinConexionError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'No pudimos crear el negocio',
      )
    } finally {
      setCreando(false)
    }
  }

  /** El botón de la pantalla "Tu negocio quedó creado": vuelve a intentar entrar. */
  async function entrarAhora() {
    setErrorAlEntrar(null)
    setEntrando(true)
    try {
      await login(subdominio, USUARIO_DEL_DUENO, password)
      navigate('/')
    } catch (err) {
      setErrorAlEntrar(err instanceof Error ? err.message : 'No pudimos entrar')
    } finally {
      setEntrando(false)
    }
  }

  const campo =
    'min-h-11 w-full rounded-lg border border-linea px-3 py-2.5 text-[15px] transition-colors placeholder:text-grisclaro hover:border-grisclaro focus:border-acento'
  const boton =
    'min-h-11 w-full rounded-lg bg-acento py-2.5 text-[15px] font-semibold text-white shadow-sm transition-colors hover:brightness-110 active:brightness-95 disabled:cursor-not-allowed disabled:bg-bgsoft disabled:text-grisclaro disabled:shadow-none'

  if (creadoSinEntrar) {
    return (
      <div className="grid min-h-full place-items-center bg-bgsoft p-6">
        <div className="w-full max-w-md rounded-2xl border border-linea bg-white p-8 shadow-[0_12px_40px_rgba(26,34,49,.08)]">
          <div className="mb-6 text-2xl font-semibold tracking-[-0.02em]">
            hi<span className="text-acento">gestio</span>
          </div>
          <h1 className="text-lg font-semibold">Tu negocio quedó creado</h1>
          <p className="mb-5 mt-1 text-sm leading-relaxed text-gris">
            No pudimos hacerte entrar de forma automática, pero tu negocio ya existe. Entra con
            estos datos:
          </p>
          <dl className="mb-6 grid gap-3 rounded-xl border border-linea bg-bgsoft p-4 text-sm">
            <div>
              <dt className="text-xs text-grisclaro">Dirección</dt>
              <dd className="mt-0.5 break-all text-base font-medium">{direccionDelNegocio(subdominio)}</dd>
            </div>
            <div>
              <dt className="text-xs text-grisclaro">Usuario</dt>
              <dd className="mt-0.5 break-all text-base font-medium">
                {USUARIO_DEL_DUENO}
                {email.trim() !== '' && (
                  <span className="font-normal text-gris"> o {email.trim()}</span>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-grisclaro">Clave</dt>
              <dd className="mt-0.5 text-gris">La que acabas de elegir</dd>
            </div>
          </dl>
          {errorAlEntrar !== null && (
            <div
              role="alert"
              className="mb-4 rounded-lg border border-errorlinea bg-errorbg px-3 py-2 text-sm text-error"
            >
              {errorAlEntrar}
            </div>
          )}
          <button type="button" onClick={() => void entrarAhora()} disabled={entrando} className={boton}>
            {entrando ? 'Entrando' : 'Entrar'}
          </button>
          {/* Si tampoco entra así, la pantalla de siempre ya trae la empresa
              puesta: solo falta escribir la clave. */}
          <p className="mt-4 text-center text-xs text-grisclaro">
            ¿No te deja?{' '}
            <Link to="/login" className="inline-block py-3 font-medium text-acento">
              Entra desde la pantalla de entrar
            </Link>
          </p>
        </div>
      </div>
    )
  }

  if (paso === 'tipo') {
    return <PantallaDeTipo tipos={tipos} elegido={tipoElegido} alElegir={elegirTipo} alVolver={volver} />
  }
  if (paso.startsWith('p:')) {
    const pregunta = preguntas?.preguntas.find((p) => `p:${p.clave}` === paso)
    if (pregunta !== undefined) {
      const { numero, de } = numeroDePregunta(pasos, paso as PasoDelAlta)
      return (
        <PantallaDePregunta
          key={pregunta.clave}
          pregunta={pregunta}
          numero={numero}
          de={de}
          respuesta={respuestas[pregunta.clave] === true}
          alContestar={(valor) => contestar(pregunta.clave, valor)}
          alVolver={volver}
        />
      )
    }
  }
  if (paso === 'productos') {
    return (
      <PantallaDeProductos
        eleccion={productos}
        alElegir={(eleccion) => {
          setProductos(eleccion)
          irA('resumen')
        }}
        alVolver={volver}
      />
    )
  }
  if (paso === 'resumen' || paso.startsWith('p:')) {
    return (
      <PantallaDeResumen
        datos={preguntas}
        tipo={tipo}
        respuestas={respuestas}
        creando={creando}
        error={error}
        alCambiar={(clave, valor) => setContestadas({ ...contestadas, [clave]: valor })}
        alCrear={() => void crear()}
        alCorregirDatos={() => irA('datos')}
        alVolver={volver}
        verificacion={
          CLAVE_DEL_CAPTCHA !== null ? (
            <VerificacionHumana clave={CLAVE_DEL_CAPTCHA} intento={intentoCaptcha} alResponder={setCaptcha} />
          ) : undefined
        }
        faltaVerificar={faltaLaVerificacion(CLAVE_DEL_CAPTCHA, captcha)}
      />
    )
  }

  return (
    <div className="grid min-h-full place-items-center bg-bgsoft p-6">
      <form
        onSubmit={onSubmit}
        className="w-full max-w-md rounded-2xl border border-linea bg-white p-8 shadow-[0_12px_40px_rgba(26,34,49,.08)]"
      >
        <div className="mb-6 text-2xl font-semibold tracking-[-0.02em]">
          hi<span className="text-acento">gestio</span>
        </div>
        <h1 className="text-lg font-semibold">Crea tu negocio</h1>
        <p className="mb-5 text-sm text-gris">Toma un minuto y puedes empezar a vender hoy.</p>

        {/* LA CASILLA, ANTES QUE TODO. Los enlaces abren en otra pestaña para
            no perder lo que ya se escribió. Tocar un enlace adentro de la
            etiqueta no marca la casilla: eso lo resuelve el navegador. */}
        <label
          htmlFor="terminos"
          className={`mb-5 flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-3 text-sm leading-snug text-tinta transition-colors ${
            aceptaTerminos ? 'border-linea bg-white' : 'border-linea bg-bgsoft'
          }`}
        >
          <input
            id="terminos"
            type="checkbox"
            checked={aceptaTerminos}
            onChange={(e) => setAceptaTerminos(e.target.checked)}
            className="mt-0.5 size-5 shrink-0 accent-acento"
          />
          <span>
            Acepto los{' '}
            <a
              href="/terminos"
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-acento underline underline-offset-2"
            >
              Términos y condiciones
            </a>{' '}
            y la{' '}
            <a
              href="/privacidad"
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-acento underline underline-offset-2"
            >
              Política de privacidad
            </a>
          </span>
        </label>

        {/* ARRIBA DE TODO, PORQUE AHORRA TRABAJO SI SE USA. Trae el correo ya
            confirmado por Google, que es el dato con el que se recupera la
            cuenta y el que después deja entrar con Google sin escribir la
            empresa. Si no está configurado, no aparece y no se nota. */}
        {tokenDeGoogle === null && (
          <div className="mb-6">
            {/* LA ETIQUETA ES NUESTRA PORQUE EL BOTÓN NO. Lo que dice adentro lo
                decide Google (pedimos "registrarse" y escribe "acceder"), y
                cambiárselo está prohibido por sus términos. Así que el qué hace
                acá se explica al lado, que además es más claro que cualquier
                palabra suelta: lo que se lleva es el correo. */}
            <p className="mb-2 text-xs text-grisclaro">
              {aceptaTerminos
                ? 'Toma tu correo de Google, ya confirmado, y te ahorra un paso.'
                : 'Para usar tu cuenta de Google, primero marca la casilla de arriba.'}
            </p>
            <BotonDeGoogle
              onCredencial={tomarCuentaDeGoogle}
              deshabilitado={creando || !aceptaTerminos}
              proposito="registrarse"
            />
          </div>
        )}

        <label htmlFor="nombre" className="mb-1.5 block text-sm font-medium text-gris">
          Nombre del negocio
        </label>
        <input
          id="nombre"
          value={nombre}
          onChange={(e) => escribirNombre(e.target.value)}
          className={`${campo} mb-4`}
          placeholder="Minimarket Los Aromos"
          autoComplete="organization"
        />

        <label htmlFor="subdominio" className="mb-1.5 block text-sm font-medium text-gris">
          Tu dirección en internet
        </label>
        <p className="mb-1.5 text-xs text-grisclaro">
          Es por donde vas a entrar al sistema todos los días. Corta y fácil de acordarse, en
          minúsculas y sin espacios.
        </p>
        <div className="flex items-center gap-1 rounded-lg border border-linea pr-3 transition-colors focus-within:border-acento">
          <input
            id="subdominio"
            value={subdominio}
            onChange={(e) => setSubdominio(limpiarSubdominio(e.target.value))}
            className="w-full rounded-lg px-3 py-2.5 text-sm placeholder:text-grisclaro"
            placeholder="losaromos"
            aria-invalid={estadoDireccion !== null && estadoDireccion !== 'libre'}
          />
          <span className="shrink-0 text-sm text-grisclaro">.higestio.com</span>
        </div>
        {/* Es lo que va a escribir todos los días para entrar: si está tomada,
            conviene que lo sepa ahora y no al apretar el botón. */}
        <p className="mb-4 mt-1.5 min-h-[18px] text-xs">
          {estadoDireccion === 'tomado' && (
            <span className="text-error">Esa dirección ya está en uso. Elige otra.</span>
          )}
          {/* No se arregla probando de nuevo: la ocupa la plataforma. */}
          {estadoDireccion === 'reservado' && (
            <span className="text-error">Esa dirección está reservada. Elige otra.</span>
          )}
          {estadoDireccion === 'invalido' && (
            <span className="text-error">Solo letras, números y guiones, y al menos 3 letras.</span>
          )}
          {estadoDireccion === null && avisoDireccion !== null && (
            <span className="text-gris">{avisoDireccion}</span>
          )}
          {estadoDireccion === 'libre' && (
            <span className="text-ok">
              Está libre. Vas a entrar por {subdominio}.higestio.com, o con tu correo.
            </span>
          )}
        </p>

        <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-gris">
          Tu correo
        </label>
        <input
          id="email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={campo}
          placeholder="rosa@losaromos.cl"
          autoComplete="email"
          aria-invalid={correoRaro}
          // Con Google el correo ya viene probado: dejarlo editable solo sirve
          // para romperlo, y el servidor lo ignoraría igual.
          readOnly={tokenDeGoogle !== null}
        />
        {/* Se dice para qué sirve: es lo que hace la diferencia entre darlo de
            verdad y poner cualquier cosa para pasar de pantalla. */}
        <p className="mb-4 mt-1.5 min-h-[18px] text-xs">
          {tokenDeGoogle !== null ? (
            <span className="text-grisclaro">
              Confirmado por Google.{' '}
              <button
                type="button"
                onClick={soltarLaCuentaDeGoogle}
                className="font-medium text-acento underline"
              >
                Usar otro correo
              </button>
            </span>
          ) : correoRaro ? (
            <span className="text-error">Revisa el correo, parece que le falta algo.</span>
          ) : (
            <span className="text-grisclaro">Por acá te ayudamos si pierdes el acceso.</span>
          )}
        </p>

        <label htmlFor="clave" className="mb-1.5 block text-sm font-medium text-gris">
          Tu clave
        </label>
        {/* La clave no se graba, ni tapada (ver `lib/analitica`). */}
        <div className="relative" data-analitica-ocultar>
          <input
            id="clave"
            type={verClave ? 'text' : 'password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={`${campo} pr-11`}
            placeholder="••••••••"
            autoComplete="new-password"
            aria-invalid={claveCorta}
          />
          <button
            type="button"
            onClick={() => setVerClave((v) => !v)}
            aria-label={verClave ? 'Ocultar la clave' : 'Ver la clave'}
            className="absolute inset-y-0 right-0 grid w-11 place-items-center text-grisclaro transition-colors hover:text-tinta"
          >
            <Icono nombre={verClave ? 'ojoTachado' : 'ojo'} />
          </button>
        </div>
        <p className="mb-4 mt-1.5 min-h-[18px] text-xs">
          {claveCorta ? (
            <span className="text-error">Necesita al menos {LARGO_MINIMO_DE_CLAVE} letras o números.</span>
          ) : (
            <span className="text-grisclaro">
              Entras con el usuario <span className="font-medium">{USUARIO_DEL_DUENO}</span> (o con tu
              correo) y esta clave.
            </span>
          )}
        </p>

        {/* La segunda vez solo si no la está viendo: mirándola no hace falta. */}
        {!verClave && (
          <>
            <label htmlFor="clave2" className="mb-1.5 block text-sm font-medium text-gris">
              Repite la clave
            </label>
            <input
              id="clave2"
              data-analitica-ocultar
              type="password"
              value={password2}
              onChange={(e) => setPassword2(e.target.value)}
              className={campo}
              placeholder="••••••••"
              autoComplete="new-password"
              aria-invalid={claveNoCoincide}
            />
            <p className="mb-4 mt-1.5 min-h-[18px] text-xs">
              {claveNoCoincide ? (
                <span className="text-error">No coincide con la de arriba. Revísala, o tócale el ojo para verla.</span>
              ) : (
                <span className="text-grisclaro">Para asegurarnos de que quedó como querías.</span>
              )}
            </p>
          </>
        )}

        {error && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-errorlinea bg-errorbg px-3 py-2 text-sm text-error"
          >
            {error}
          </div>
        )}

        {/* Cuando lo único que falta es la casilla, se dice: está arriba, fuera
            de la vista de quien llegó hasta acá llenando campos. */}
        {falta === 'terminos' && (
          <p className="mb-3 text-center text-xs text-alerta">
            Para crear tu negocio, marca arriba que aceptas los términos y la privacidad.
          </p>
        )}

        <button disabled={creando || !listo} className={boton}>
          Seguir
        </button>
        {/* Lo que pasa después de apretar, dicho antes de apretar. */}
        <p className="mt-3 text-center text-xs text-grisclaro">
          Después te hacemos unas preguntas cortas sobre tu negocio, para dejarlo listo. Tienes{' '}
          {DIAS_DE_PRUEBA} días de prueba y no te pedimos tarjeta.
        </p>

        <p className="mt-4 text-center text-xs text-grisclaro">
          ¿Ya tienes cuenta?{' '}
          <Link to="/login" className="inline-block py-3 font-medium text-acento">
            Entra por acá
          </Link>
        </p>
        <p className="text-center text-xs text-grisclaro">
          <a href="/terminos" target="_blank" rel="noopener noreferrer" className="inline-block py-2 hover:text-tinta">
            Términos y condiciones
          </a>
          <span aria-hidden> · </span>
          <a href="/privacidad" target="_blank" rel="noopener noreferrer" className="inline-block py-2 hover:text-tinta">
            Política de privacidad
          </a>
        </p>
      </form>
    </div>
  )
}

/**
 * Lo que la persona va a necesitar para entrar, guardado apenas existe el
 * negocio: la pantalla de entrar trae la empresa puesta y el Resumen le pide
 * anotar los datos mientras todavía los tiene frescos.
 */
function recordarLoQueNecesitaParaEntrar(subdominio: string, correo: string) {
  try {
    localStorage.setItem('gestio.ultima.empresa', subdominio)
    localStorage.setItem(
      'gestio.datos.para.entrar',
      JSON.stringify({ empresa: subdominio, correo, usuario: USUARIO_DEL_DUENO }),
    )
  } catch {
    /* sin almacenamiento, entra igual: solo no se le recuerdan los datos */
  }
}

/** Lo que el backend acepta como subdominio: minúsculas, números y guiones. */
function limpiarSubdominio(valor: string): string {
  return valor
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/^-+/, '')
    .slice(0, 40)
}
