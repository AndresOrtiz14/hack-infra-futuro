import { useEffect, useRef, useState } from 'react'

/**
 * EL BOTÓN DE "ENTRAR CON GOOGLE".
 *
 * Lo dibuja Google, no nosotros: su script exige su propio botón para que la
 * persona reconozca de quién es la ventana que se le abre a pedir permiso.
 * Falsificarlo con un botón propio, además de estar prohibido por sus términos,
 * es exactamente lo que haría alguien que quiere robar una cuenta.
 *
 * SI NO SE PUEDE, NO SE MUESTRA. Sin `VITE_GOOGLE_CLIENT_ID`, si el script no
 * carga (bloqueado por una extensión, sin internet), o si estamos en una
 * dirección que Google no tiene autorizada, el botón simplemente no aparece y
 * queda el login de siempre. Un botón que no funciona en la pantalla de entrada
 * es peor que no tenerlo: la persona lo aprieta, no pasa nada, y concluye que el
 * sistema está caído.
 *
 * LO DE LA DIRECCIÓN NO ES UN CAPRICHO NUESTRO, ES DE GOOGLE. Google exige
 * declarar una por una las direcciones desde donde acepta entrar, y NO admite
 * comodines: `*.higestio.com` no existe para él. Como cada negocio entra por su
 * propio subdominio (`elsol.higestio.com`) y aparecen nuevos cada vez que se da
 * de alta un cliente, es imposible tenerlos todos declarados. Entonces el botón
 * vive donde Google sí nos autoriza, que es el dominio principal, y en el
 * subdominio de un negocio no se muestra: ahí se entra con usuario y clave.
 *
 * `VITE_GOOGLE_ORIGENES` es esa lista, separada por comas, y tiene que decir lo
 * mismo que los "orígenes autorizados de JavaScript" de la consola de Google. Si
 * queda vacía el botón aparece en cualquier parte, que es lo cómodo en local
 * (donde `localhost` sí está autorizado) y lo correcto en una instalación de un
 * solo dominio.
 */

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID ?? ''
const ORIGENES = (import.meta.env.VITE_GOOGLE_ORIGENES ?? '')
  .split(',')
  .map((o: string) => o.trim())
  .filter((o: string) => o !== '')
const SCRIPT = 'https://accounts.google.com/gsi/client'

/** Si Google aceptaría un token pedido desde acá. Lista vacía = no restringimos. */
function estamosEnUnOrigenAutorizado(): boolean {
  return ORIGENES.length === 0 || ORIGENES.includes(window.location.origin)
}

/**
 * EL CORREO QUE DICE EL TOKEN, SOLO PARA MOSTRARLO EN PANTALLA.
 *
 * Acá no se verifica nada, y no hace falta: quien decide es el servidor, que
 * comprueba la firma contra Google y usa el correo que salga de ahí. Esto es
 * para que la persona vea con qué cuenta va a quedar antes de apretar, en vez
 * de descubrirlo después.
 *
 * Devuelve `null` ante cualquier cosa rara en vez de reventar: es un dato
 * decorativo y no vale tumbar una pantalla por él.
 */
export function correoDelTokenDeGoogle(idToken: string): string | null {
  try {
    const carga = idToken.split('.')[1]
    if (carga === undefined) return null
    const json = atob(carga.replace(/-/g, '+').replace(/_/g, '/'))
    const datos = JSON.parse(json) as { email?: unknown }
    return typeof datos.email === 'string' ? datos.email : null
  } catch {
    return null
  }
}

interface GoogleGlobal {
  accounts: {
    id: {
      initialize: (config: { client_id: string; callback: (r: { credential: string }) => void }) => void
      renderButton: (el: HTMLElement, opciones: Record<string, unknown>) => void
    }
  }
}

/** Carga el script una sola vez, aunque el componente se monte de nuevo. */
let cargando: Promise<GoogleGlobal | null> | null = null
function cargarGoogle(): Promise<GoogleGlobal | null> {
  if (cargando !== null) return cargando
  cargando = new Promise((resolver) => {
    const existente = (window as unknown as { google?: GoogleGlobal }).google
    if (existente?.accounts?.id) return resolver(existente)
    const etiqueta = document.createElement('script')
    etiqueta.src = SCRIPT
    etiqueta.async = true
    etiqueta.onload = () => resolver((window as unknown as { google?: GoogleGlobal }).google ?? null)
    // Sin internet o con el script bloqueado: se resuelve en null y el botón
    // no se dibuja. No se reintenta: quien está sin conexión tampoco va a poder
    // entrar con Google.
    etiqueta.onerror = () => resolver(null)
    document.head.appendChild(etiqueta)
  })
  return cargando
}

export function BotonDeGoogle({
  onCredencial,
  deshabilitado = false,
  proposito = 'entrar',
}: {
  /** Llega el token de Google; el que llama lo cambia por una sesión nuestra. */
  onCredencial: (idToken: string) => void
  /** Mientras hay una entrada en curso, para que no se apriete dos veces. */
  deshabilitado?: boolean
  /**
   * A qué vino. Cambia lo que dice el botón ("Acceder" o "Registrarse") y si
   * lleva la línea del "o": esa línea separa DOS caminos, así que solo tiene
   * sentido cuando el botón va abajo de otra forma de entrar. Arriba de todo,
   * como en el registro, sobra y confunde.
   */
  proposito?: 'entrar' | 'registrarse'
}) {
  const contenedor = useRef<HTMLDivElement>(null)
  const [listo, setListo] = useState(false)
  // En un ref para que el callback que Google guarda al inicializar siempre
  // llame a la función de AHORA, y no a la del primer render.
  const alRecibir = useRef(onCredencial)
  alRecibir.current = onCredencial

  useEffect(() => {
    if (CLIENT_ID === '' || !estamosEnUnOrigenAutorizado()) return
    let vivo = true
    cargarGoogle().then((google) => {
      if (!vivo || google === null || contenedor.current === null) return
      google.accounts.id.initialize({
        client_id: CLIENT_ID,
        callback: (r) => alRecibir.current(r.credential),
      })
      google.accounts.id.renderButton(contenedor.current, {
        theme: 'outline',
        size: 'large',
        width: 320,
        text: proposito === 'registrarse' ? 'signup_with' : 'signin_with',
        locale: 'es',
      })
      setListo(true)
    })
    return () => {
      vivo = false
    }
    // Solo al montar: el propósito no cambia en vida de la pantalla.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (CLIENT_ID === '' || !estamosEnUnOrigenAutorizado()) return null

  return (
    <div className={listo && proposito === 'entrar' ? 'mt-4' : ''}>
      {listo && proposito === 'entrar' && (
        <div className="mb-3 flex items-center gap-3 text-xs text-grisclaro">
          <span className="h-px flex-1 bg-linea" />o<span className="h-px flex-1 bg-linea" />
        </div>
      )}
      {/* Con la empresa vacía el token no serviría: Google dice quién eres,
          pero no en qué negocio entras. Se atenúa y se bloquea el clic. */}
      <div
        ref={contenedor}
        className={`flex justify-center ${deshabilitado ? 'pointer-events-none opacity-50' : ''}`}
      />
    </div>
  )
}
