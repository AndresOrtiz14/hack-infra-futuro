import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth, type NegocioParaElegir } from '../lib/auth'
import { avisoAlEntrar, tomarAvisoDeSesionCerrada } from '../lib/aviso-al-entrar'
import { empresaDelSubdominio, resolverEmpresa, SinConexionError } from '../api/config'
import { DemasiadosIntentosError } from '../api/errores'
import { Icono } from '../components/Icono'
import { BotonDeGoogle } from '../components/BotonDeGoogle'
import { TextoConCorreo } from '../components/TextoConCorreo'
import { ayudaDeClaveOlvidada, QUE_HACER_SIN_CORREO, useSiHayCorreo } from '../lib/hay-correo'
import { useErrorMostrado } from '../lib/analitica'
import { PortadaDeEntrar } from '../components/entrar/PortadaDeEntrar'

/** La última empresa con la que se entró en este equipo. */
const LLAVE_EMPRESA = 'gestio.ultima.empresa'

/**
 * LA PUERTA DE ENTRADA.
 *
 * Es la única pantalla que ve alguien que todavía no es cliente nuestro, y la
 * que un cajero abre cada mañana con el local por abrir. Las decisiones de acá
 * salen todas de eso:
 *
 * - La empresa SE RECUERDA. En un local, el equipo es siempre el mismo y la
 *   empresa también: pedirla cada mañana es pedir un dato que ya sabemos.
 * - Y se CONFIRMA con el nombre real del negocio antes de escribir la clave.
 *   Un error de tipeo en el subdominio, sin esto, se descubre recién después de
 *   haber escrito la clave y devuelve un error que parece de credenciales.
 * - Se puede ver lo que se escribe. En una tablet, escribir a ciegas una clave
 *   de doce caracteres es la mitad de los "no me deja entrar".
 * - Y avisa si está el bloqueo de mayúsculas, que es la otra mitad.
 */
export function Login() {
  const { login, loginPorCorreo, loginConGoogle } = useAuth()
  const navigate = useNavigate()
  /** Lo que dice al llegar desde otra pantalla, como "Listo, entra con tu clave nueva". */
  const aviso = avisoAlEntrar(useLocation().state)
  /** Si llegó acá porque la sesión se cerró sola: se lee una vez, al abrir. */
  const [sesionCerrada] = useState(() => tomarAvisoDeSesionCerrada())
  /**
   * LA EMPRESA YA LA SABEMOS SI ENTRÓ POR SU DIRECCIÓN.
   *
   * Cada negocio tiene la suya (`minimarket.higestio.com`), así que pedírsela
   * ahí es pedir un dato que está en la barra del navegador. En el dominio
   * pelado o en local no hay subdominio y se cae en lo recordado.
   */
  const delSubdominio = empresaDelSubdominio()
  const [empresa, setEmpresa] = useState(
    () => delSubdominio ?? localStorage.getItem(LLAVE_EMPRESA) ?? '',
  )
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [verClave, setVerClave] = useState(false)
  const [mayusculas, setMayusculas] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // "No me deja entrar" es de lo que más se mide: el código, nunca el texto.
  useErrorMostrado(error)
  const [loading, setLoading] = useState(false)
  /** El negocio que hay detrás del subdominio escrito, para confirmarlo. */
  const [negocio, setNegocio] = useState<string | null>(null)
  /**
   * Qué pasó al buscar la empresa. Son TRES cosas distintas y se dicen
   * distinto: todavía no sabemos, no existe, o no pudimos ni preguntar. Con un
   * solo booleano, el sistema caído se veía igual que un nombre mal escrito y
   * mandaba a la persona a buscar el error donde no estaba.
   */
  const [problema, setProblema] = useState<'ninguno' | 'no-existe' | 'sin-conexion' | 'espera'>('ninguno')
  /** Lo que dijo el servidor cuando pidió esperar antes de seguir consultando. */
  const [espera, setEspera] = useState('')
  /**
   * Los negocios donde trabaja la cuenta de Google que entró, cuando es más de
   * uno, y el token para volver a intentar con el que elija. Se guardan juntos
   * porque sin el token la lista no sirve de nada.
   */
  const [negocios, setNegocios] = useState<NegocioParaElegir[]>([])
  const [tokenDeGoogle, setTokenDeGoogle] = useState<string | null>(null)
  const usuarioRef = useRef<HTMLInputElement>(null)
  /** Qué ofrecerle a quien olvidó la clave, según si hay correo de verdad. */
  const ayuda = ayudaDeClaveOlvidada(useSiHayCorreo())

  // Con la empresa ya recordada, el foco va donde de verdad hay que escribir.
  useEffect(() => {
    if (empresa !== '') usuarioRef.current?.focus()
    // Solo al montar: después el foco lo maneja quien escribe.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /**
   * Confirma la empresa mientras se escribe, con una pausa para no consultar en
   * cada tecla. Es una consulta pública (el subdominio no es secreto) y no
   * revela nada: dice si el negocio existe, que es justamente lo que hace falta
   * saber antes de escribir una clave.
   */
  useEffect(() => {
    const escrito = empresa.trim()
    setNegocio(null)
    setProblema('ninguno')
    if (escrito.length < 3) return
    let vigente = true
    const t = setTimeout(() => {
      resolverEmpresa(escrito)
        .then((t) => vigente && setNegocio(t.nombre))
        .catch((e) => {
          if (!vigente) return
          if (e instanceof DemasiadosIntentosError) {
            setEspera(e.message)
            setProblema('espera')
            return
          }
          setProblema(e instanceof SinConexionError ? 'sin-conexion' : 'no-existe')
        })
    }, 500)
    return () => {
      vigente = false
      clearTimeout(t)
    }
  }, [empresa])

  /** Con un "@" en Usuario, se entra por el correo y la empresa sobra. */
  const conCorreo = username.includes('@')

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setLoading(true)
    try {
      if (conCorreo) {
        // ENTRAR CON EL CORREO: el servidor averigua el negocio (y solo lo revela
        // si la clave calza). Con la misma clave en dos negocios, se elige.
        const paraElegir = await loginPorCorreo(username, password)
        if (paraElegir.length > 0) {
          setNegocios(paraElegir)
          return
        }
        navigate('/')
        return
      }
      await login(empresa.trim(), username.trim(), password)
      // Recién acá: si entró, la empresa es la correcta y vale recordarla.
      localStorage.setItem(LLAVE_EMPRESA, empresa.trim())
      navigate('/')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No pudimos entrar')
    } finally {
      setLoading(false)
    }
  }

  /** Eligió uno de sus negocios tras entrar con el correo. */
  async function entrarPorCorreoEn(subdominio: string) {
    setError(null)
    setLoading(true)
    try {
      await loginPorCorreo(username, password, subdominio)
      localStorage.setItem(LLAVE_EMPRESA, subdominio)
      navigate('/')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No pudimos entrar')
    } finally {
      setLoading(false)
    }
  }

  /**
   * ENTRAR CON LA CUENTA DE GOOGLE, SIN TENER QUE ESCRIBIR LA EMPRESA.
   *
   * Si Google ya dijo quién es, pedirle además el nombre de su empresa es
   * pedirle un dato que el sistema puede averiguar. Con la empresa escrita se
   * respeta lo que puso; vacía, el servidor busca ese correo entre todos los
   * negocios.
   *
   * Cuando trabaja en más de uno no entra a ninguno: se guarda el token de
   * Google y se muestran los negocios para que elija. El token sigue sirviendo
   * unos minutos, que es de sobra para apretar una vez más.
   */
  async function entrarConGoogle(idToken: string, empresaElegida?: string) {
    const cual = (empresaElegida ?? empresa).trim()
    setError(null)
    setLoading(true)
    try {
      const paraElegir = await loginConGoogle(cual, idToken)
      if (paraElegir.length > 0) {
        setTokenDeGoogle(idToken)
        setNegocios(paraElegir)
        return
      }
      if (cual !== '') localStorage.setItem(LLAVE_EMPRESA, cual)
      navigate('/')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No pudimos entrar')
    } finally {
      setLoading(false)
    }
  }

  const campo =
    'min-h-11 w-full rounded-lg border border-linea px-3 py-2.5 text-[15px] transition-colors placeholder:text-grisclaro hover:border-grisclaro focus:border-acento'

  return (
    // EL ALMACÉN DETRÁS (24-11-2026, como el entrar del restaurant): la tarjeta va encima del dibujo, y en el celular
    // sube desde abajo (`PortadaDeEntrar`). Lo que pide y cómo funciona no cambia.
    <PortadaDeEntrar>
      <form onSubmit={onSubmit} className="fe-hoja w-full max-w-sm rounded-2xl border border-linea bg-white p-8">
        <div className="mb-6 text-2xl font-semibold tracking-[-0.02em]">
          hi<span className="text-acento">gestio</span>
        </div>
        <h1 className="text-lg font-semibold">Hola de nuevo</h1>
        <p className="mb-6 text-sm text-gris">Entra con los datos de tu negocio.</p>

        {aviso !== null && (
          <div
            role="status"
            className="mb-5 rounded-lg border border-oklinea bg-okbg px-3 py-2 text-sm font-medium text-ok"
          >
            {aviso}
          </div>
        )}
        {aviso === null && sesionCerrada !== null && (
          <div role="status" className="mb-5 rounded-lg border border-linea bg-bgsoft px-3 py-2 text-sm text-tinta">
            {sesionCerrada}
          </div>
        )}

        <label htmlFor="empresa" className="mb-1.5 block text-sm font-medium text-gris">
          Negocio{' '}
          <span className="font-normal text-grisclaro">{conCorreo ? '(no hace falta: entras con tu correo)' : '(o escribe tu correo abajo)'}</span>
        </label>
        <input
          id="empresa"
          value={empresa}
          onChange={(e) => setEmpresa(e.target.value)}
          className={campo}
          placeholder="mi-negocio"
          autoComplete="organization"
          aria-invalid={problema === 'no-existe'}
          aria-describedby="empresa-estado"
          // Si entró por la dirección de su negocio, el dato ya está bien y
          // cambiarlo acá solo puede empeorarlo.
          readOnly={delSubdominio !== null}
        />
        {/* LA CONFIRMACIÓN, en el mismo lugar donde después va el error: el
            espacio ya está tomado, así que el formulario no salta al aparecer. */}
        <p id="empresa-estado" className="mb-4 mt-1.5 min-h-[18px] text-xs">
          {problema === 'no-existe' && (
            <span className="text-error">No encontramos ese negocio.</span>
          )}
          {/* SISTEMA CAÍDO, no nombre equivocado. Decirlo distinto es lo que
              evita que la persona borre y reescriba un nombre que estaba bien. */}
          {problema === 'sin-conexion' && (
            <span className="text-alerta">
              No pudimos conectarnos para confirmarlo. Puedes intentar entrar igual.
            </span>
          )}
          {/* El servidor pidió esperar: tampoco es un nombre equivocado. */}
          {problema === 'espera' && <span className="text-alerta">{espera}</span>}
          {negocio !== null && <span className="text-ok">Entrando a {negocio}</span>}
        </p>

        <label htmlFor="usuario" className="mb-1.5 block text-sm font-medium text-gris">
          Usuario o correo
        </label>
        <input
          id="usuario"
          ref={usuarioRef}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          className={`${campo} mb-4`}
          placeholder="admin o rosa@micorreo.cl"
          autoComplete="username"
        />

        <label htmlFor="clave" className="mb-1.5 block text-sm font-medium text-gris">
          Clave
        </label>
        {/* La clave no se graba, ni tapada (ver `lib/analitica`). */}
        <div className="relative" data-analitica-ocultar>
          <input
            id="clave"
            type={verClave ? 'text' : 'password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onKeyUp={(e) => setMayusculas(e.getModifierState?.('CapsLock') ?? false)}
            className={`${campo} pr-11`}
            placeholder="••••••"
            autoComplete="current-password"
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
        {/* El bloqueo de mayúsculas: la mitad de los "no me deja entrar". */}
        <p className="mb-4 mt-1.5 min-h-[18px] text-xs">
          {mayusculas && (
            <span className="text-alerta">Tienes el bloqueo de mayúsculas encendido.</span>
          )}
        </p>

        {error && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-errorlinea bg-errorbg px-3 py-2 text-sm text-error"
          >
            {error}
          </div>
        )}

        <button
          disabled={loading}
          className="min-h-11 w-full rounded-lg bg-acento py-2.5 text-[15px] font-semibold text-white shadow-sm transition-colors hover:brightness-110 active:brightness-95 disabled:cursor-not-allowed disabled:bg-bgsoft disabled:text-grisclaro disabled:shadow-none"
        >
          {loading ? 'Entrando' : 'Entrar'}
        </button>

        {/* Ya no exige la empresa escrita: si Google dice quién es, el servidor
            averigua dónde trabaja. */}
        <BotonDeGoogle onCredencial={entrarConGoogle} deshabilitado={loading} />

        {negocios.length > 0 && (
          <div className="mt-4 rounded-lg border border-linea bg-bgsoft p-3">
            <p className="mb-2 text-xs text-gris">
              Tu cuenta trabaja en más de un negocio. ¿A cuál quieres entrar?
            </p>
            <div className="flex flex-col gap-1.5">
              {negocios.map((n) => (
                <button
                  key={n.subdominio}
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    if (tokenDeGoogle !== null) entrarConGoogle(tokenDeGoogle, n.subdominio)
                    else void entrarPorCorreoEn(n.subdominio)
                  }}
                  className="rounded-lg border border-linea bg-white px-3 py-2 text-left text-sm transition-colors hover:border-acento disabled:cursor-not-allowed disabled:text-grisclaro"
                >
                  <span className="block font-medium">{n.nombre}</span>
                  <span className="block text-xs text-grisclaro">{n.subdominio}.higestio.com</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* NO SE OFRECE UN CORREO QUE NO SALE. Si esta instalación no manda
            correos, el enlace de recuperar no aparece y en su lugar va la
            salida que sí existe. Ver `lib/hay-correo`. */}
        {ayuda === 'el-enlace-por-correo' && (
          <p className="mt-4 text-center text-sm leading-relaxed text-grisclaro">
            ¿Olvidaste tu clave?{' '}
            <Link to="/olvide-mi-clave" className="inline-block py-3 font-medium text-acento">
              Recupérala por correo
            </Link>
          </p>
        )}
        {ayuda === 'pedirsela-al-administrador' && (
          <p className="mt-4 text-center text-sm leading-relaxed text-grisclaro">
            ¿Olvidaste tu clave?{' '}
            <TextoConCorreo
              texto={QUE_HACER_SIN_CORREO}
              contexto={{ asunto: 'No puedo entrar a HiGestio', subdominio: empresa.trim() || undefined }}
            />
          </p>
        )}
        {/* Solo en el dominio pelado: quien entra por la dirección de su
            negocio ya tiene cuenta, y ofrecerle crear otra confunde. */}
        {delSubdominio === null && (
          <p className="mt-2 text-center text-sm text-grisclaro">
            ¿Todavía no tienes cuenta?{' '}
            <Link to="/registro" className="inline-block py-3 font-medium text-acento">
              Crea tu negocio
            </Link>
          </p>
        )}
      </form>
    </PortadaDeEntrar>
  )
}
