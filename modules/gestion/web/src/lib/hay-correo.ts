import { useEffect, useState } from 'react'
import { CORREO_DE_SOPORTE } from './soporte'

const BASE = import.meta.env.VITE_API_URL ?? '/api'

/**
 * ¿ESTA INSTALACIÓN MANDA CORREOS DE VERDAD?
 *
 * Las pantallas de antes de entrar prometen correos: "Recupérala por correo",
 * "te llega un enlace en unos minutos", "pídele a tu administrador que te lo
 * mande de nuevo". Cuando el servidor no tiene configurado el servicio de
 * correo, ese mensaje no sale a ninguna parte y queda escrito en un log que la
 * persona que está esperando no puede leer. Termina reintentando, revisando la
 * carpeta de correo no deseado y llamando por teléfono, por culpa nuestra.
 *
 * Así que se pregunta antes de prometer. `GET /auth/metodos` es público (lo
 * consulta justamente quien no puede entrar) y contesta dos sí o no de la
 * instalación: si se puede entrar con Google y si hay correo andando. No dice
 * nada de ningún negocio ni de ninguna persona.
 *
 * LA REGLA: solo un `correo: false` explícito esconde las promesas. Un servidor
 * viejo que todavía no manda el campo, una respuesta rara o un servidor que no
 * contesta se comportan como hasta hoy y siguen ofreciendo el correo. Es la
 * decisión prudente: esconder de más deja sin salida a quien sí tiene correo
 * andando, y eso es peor que mostrar de más.
 */

/** Lo que contesta `GET /auth/metodos`. Ninguno de los dos viene garantizado. */
export interface MetodosDeEntrada {
  google?: boolean
  correo?: boolean
}

/** La respuesta, una vez que se sabe. */
export type HayCorreo = 'si' | 'no'

/**
 * Qué sabemos del correo en este momento.
 *
 * `preguntando` no es un detalle técnico: mientras no sabemos, las pantallas no
 * prometen nada. Mostrar el enlace y sacarlo medio segundo después le deja a la
 * persona la sensación de que el sistema le quitó algo.
 */
export type EstadoDelCorreo = 'preguntando' | HayCorreo

/**
 * Lee la respuesta de `GET /auth/metodos` y dice si hay correo.
 *
 * Aguanta cualquier cosa a propósito: `null`, un texto, un objeto sin el campo.
 * Todo lo que no sea un `false` explícito se contesta `si`, que es como se
 * comportaba el sistema antes de que este campo existiera.
 */
export function leerSiHayCorreo(respuesta: unknown): HayCorreo {
  if (typeof respuesta !== 'object' || respuesta === null) return 'si'
  const correo = (respuesta as MetodosDeEntrada).correo
  return correo === false ? 'no' : 'si'
}

/** Qué se le ofrece, en la pantalla de entrar, a quien olvidó su contraseña. */
export type AyudaDeClave = 'nada-todavia' | 'el-enlace-por-correo' | 'pedirsela-al-administrador'

export function ayudaDeClaveOlvidada(estado: EstadoDelCorreo): AyudaDeClave {
  if (estado === 'preguntando') return 'nada-todavia'
  return estado === 'si' ? 'el-enlace-por-correo' : 'pedirsela-al-administrador'
}

/**
 * QUÉ HACER CUANDO NO HAY CORREO.
 *
 * Esconder el enlace y no poner nada en su lugar deja a la persona mirando una
 * pantalla que no le responde. La salida existe y es la de siempre en un local:
 * el administrador le pone una clave nueva desde Usuarios, que es una pantalla
 * que ya está y que hace exactamente eso.
 */
export const PEDIRSELA_AL_ADMINISTRADOR =
  'Pídele a un administrador de tu negocio que te ponga una clave nueva desde Usuarios.'

/**
 * ...Y SI EL ADMINISTRADOR ERES TÚ, O ERES EL DUEÑO.
 *
 * Re-auditoría del 19-10: la clave del dueño solo la cambia el dueño (ni otro
 * administrador puede, `SOLO_EL_DUENO_PUEDE` en el servidor). Decirle "pídele a
 * un administrador" lo dejaba en círculo: el administrador lo intentaba y el
 * sistema le contestaba que se lo pidiera al dueño. El camino real del dueño es
 * su correo (el enlace de recuperar) o nosotros.
 *
 * En un local chico el dueño ES el administrador, y muchas veces el único: el
 * negocio de don Claudio tiene dos usuarios. Mandarlo a pedirle la clave a un
 * administrador es mandarlo a hablar solo, y es justo el caso que esta pantalla
 * venía a resolver. Así que la salida de último recurso se dice en voz alta:
 * nosotros se la cambiamos.
 *
 * Y se dice DÓNDE: el canal de ayuda es el correo de `lib/soporte` (PRD del
 * onboarding, D3). Va escrito en el texto porque esto es un texto plano; la
 * pantalla lo dibuja con `TextoConCorreo`, que convierte la dirección en enlace.
 */
export const SI_ERES_TU_EL_ADMINISTRADOR = `Si eres el dueño del negocio o el único administrador, nadie de tu negocio puede cambiarte la clave: escríbenos a ${CORREO_DE_SOPORTE} y te la cambiamos nosotros.`

/** Las dos salidas juntas, que es como se muestran: primero la normal, después la del dueño. */
export const QUE_HACER_SIN_CORREO = `${PEDIRSELA_AL_ADMINISTRADOR} ${SI_ERES_TU_EL_ADMINISTRADOR}`

/**
 * SI EL ENLACE DE RECUPERAR NO LLEGA, AUNQUE EL SISTEMA SÍ MANDE CORREOS.
 *
 * Pasa más de lo que parece: el enlace solo sale a un correo confirmado, y la
 * pantalla no puede decir si lo está (diría quién es cliente). La salida es la
 * misma que cuando no hay correo, y con las mismas palabras, para que las dos
 * tarjetas no se contradigan: el administrador, y si el administrador eres tú,
 * nosotros.
 *
 * Sin correo no se agrega nada: ahí esa salida ya es la tarjeta entera, y
 * repetirla abajo sería decir dos veces lo mismo.
 */
export function ayudaSiElEnlaceNoLlega(estado: EstadoDelCorreo): string | null {
  return estado === 'si' ? `¿Sigue sin llegar? ${POR_QUE_PUEDE_NO_LLEGAR} ${QUE_HACER_SIN_CORREO}` : null
}

/**
 * POR QUÉ EL ENLACE PUEDE NO LLEGAR, sin decir si el correo existe (19-10-2026).
 *
 * Se pensó mandarle el enlace al dueño aunque no haya confirmado su correo, y
 * se descartó: un correo sin confirmar es justo el que pudo quedar mal escrito
 * en el alta (gmial.com, un número cambiado), y el enlace abre el negocio
 * entero a quien reciba ese correo. Lo seguro es decir la regla, que vale
 * para todos y no revela nada, y la salida: el administrador o nosotros.
 */
export const POR_QUE_PUEDE_NO_LLEGAR =
  'El enlace solo sale a un correo que ya confirmaste; si nunca lo confirmaste, no va a llegar.'

/**
 * Lo que se le dice a quien no pudo confirmar su correo.
 *
 * La primera frase vale siempre: confirmar el correo no habilita nada del
 * sistema. La segunda cambia, porque mandar de nuevo un correo que no se manda
 * es prometer dos veces lo mismo que no va a pasar.
 *
 * Con correo, el enlace nuevo lo pide la propia persona, desde el aviso de
 * arriba del Resumen (PRD del onboarding, O1-RF6). Antes se la mandaba a
 * pedírselo al administrador, y el que más llega acá es el dueño, que ES el
 * administrador y no tiene a quién pedirle.
 *
 * Sin correo NO se le manda a pedir una clave nueva: esta persona no estaba
 * cambiando su contraseña, venía de confirmar su dirección. Se le cierra la
 * idea donde corresponde, que es diciéndole que no hay nada que esperar.
 */
export function textoDeCorreoNoConfirmado(estado: EstadoDelCorreo): string {
  const siempre =
    'Puedes seguir usando el sistema igual: confirmar el correo solo sirve para poder recuperar tu clave sin pedírselo a nadie.'
  if (estado === 'no')
    return `${siempre} Por ahora este sistema no manda correos, así que no tiene sentido esperar otro enlace.`
  if (estado === 'si')
    return `${siempre} Para que te llegue un enlace nuevo, entra y toca “Mandar de nuevo” en el aviso de arriba del Resumen.`
  return siempre
}

/**
 * CUÁNTO SE ESPERA ANTES DE SEGUIR SIN SABER.
 *
 * Un servidor caído se nota al toque, porque el `fetch` falla. El caso malo es
 * el otro: el servidor acepta la conexión y no contesta nunca. Ahí el navegador
 * aguanta minutos, y sin este tope la pantalla de recuperar la clave se queda
 * en "Un segundo." todo ese rato, justo a quien no puede entrar a su sistema.
 * Pasados estos segundos se sigue como se seguía antes de que este campo
 * existiera: ofreciendo el correo.
 */
export const ESPERA_MAXIMA_MS = 3000

/**
 * SE PREGUNTA UNA SOLA VEZ POR VISITA.
 *
 * El login pregunta, y si de ahí se toca "Recupérala por correo" la pantalla
 * siguiente preguntaba de nuevo y se comía otra vez la espera, con el dato ya
 * sabido hacía dos segundos. Se guarda la promesa a nivel de módulo (el mismo
 * patrón que `cargarGoogle` en `BotonDeGoogle`) y además la respuesta ya
 * resuelta, para que la segunda pantalla no muestre ni un parpadeo.
 */
let sabido: HayCorreo | null = null
let preguntado: Promise<HayCorreo> | null = null

/** Lo que ya se sabe, sin esperar nada. `null` mientras no se haya preguntado. */
export function siHayCorreoYaSabido(): HayCorreo | null {
  return sabido
}

/**
 * EL SERVIDOR DIJO QUE NO HAY CORREO AL INTENTAR MANDAR UNO.
 *
 * Pasa cuando pedir de nuevo la confirmación responde `CORREO_NO_CONFIGURADO`.
 * Se anota para el resto de la visita: las pantallas que pregunten después ya
 * saben, y ninguna vuelve a ofrecer un correo que no sale.
 */
export function anotarQueNoHayCorreo(): void {
  sabido = 'no'
  preguntado = Promise.resolve('no')
}

/** Le pregunta al servidor, con tope de espera, y guarda la respuesta. */
export function preguntarSiHayCorreo(): Promise<HayCorreo> {
  preguntado ??= preguntarleAlServidor()
  return preguntado
}

function preguntarleAlServidor(): Promise<HayCorreo> {
  let reloj: ReturnType<typeof setTimeout> | undefined
  // Sin respuesta, el sistema se comporta como siempre: `si`. Tanto si el
  // servidor contestó cualquier cosa, como si no llegó a contestar, como si se
  // demoró más de la cuenta.
  const rendirse = new Promise<HayCorreo>((listo) => {
    reloj = setTimeout(() => listo('si'), ESPERA_MAXIMA_MS)
  })
  const respuesta = fetch(`${BASE}/auth/metodos`)
    .then((res) => (res.ok ? res.json() : null))
    .then((datos) => leerSiHayCorreo(datos))
    .catch((): HayCorreo => 'si')
  return Promise.race([respuesta, rendirse]).then((r) => {
    clearTimeout(reloj)
    sabido = r
    return r
  })
}

/**
 * Le pregunta al servidor y va contestando: primero `preguntando`, después lo
 * que se sepa. Si ya se preguntó en esta visita, arranca sabiendo y la pantalla
 * no espera nada.
 */
export function useSiHayCorreo(): EstadoDelCorreo {
  const [estado, setEstado] = useState<EstadoDelCorreo>(() => siHayCorreoYaSabido() ?? 'preguntando')

  useEffect(() => {
    let vivo = true
    void preguntarSiHayCorreo().then((r) => {
      if (vivo) setEstado(r)
    })
    return () => {
      vivo = false
    }
  }, [])

  return estado
}
