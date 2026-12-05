/**
 * EL MODO OSCURO, elegido por la persona y guardado mientras dura su sesión.
 *
 * Apagado por defecto y nunca se enciende solo, ni siquiera con el sistema
 * operativo en oscuro: el que abre el mostrador a las ocho de la mañana tiene
 * que encontrar la pantalla de siempre.
 *
 * CADA SESIÓN NUEVA EMPIEZA EN CLARO (03-11-2026). Al entrar, aunque la sesión
 * anterior haya terminado en oscuro, vuelve a claro (ver `empezarSesionEnClaro`,
 * que llama `entrar` en `lib/auth`). Recargar la página con la sesión abierta
 * no es entrar: el oscuro elegido en esta sesión se queda.
 *
 * ES DEL SISTEMA, NO DE LAS PÁGINAS PÚBLICAS. La clase `oscuro` la pone el
 * AppLayout al montarse y la saca al irse, así que el ingreso, la vitrina y la
 * boleta del comprador quedan claros. El script en línea de index.html la pone
 * antes del primer cuadro cuando hay sesión, para que al recargar no haya un
 * fogonazo blanco. La paleta oscura vive en index.css.
 */
export type Tema = 'claro' | 'oscuro'

/** La misma clave que lee el script en línea de index.html: si cambia, cambia en los dos. */
export const CLAVE_TEMA = 'gestio.tema'

export function temaGuardado(): Tema {
  try {
    return localStorage.getItem(CLAVE_TEMA) === 'oscuro' ? 'oscuro' : 'claro'
  } catch {
    return 'claro'
  }
}

export function guardarTema(t: Tema): void {
  try {
    if (t === 'oscuro') localStorage.setItem(CLAVE_TEMA, 'oscuro')
    else localStorage.removeItem(CLAVE_TEMA)
  } catch {
    /* sin almacenamiento, vale para esta sesión */
  }
}

/** Al iniciar una sesión nueva: olvida el oscuro que haya quedado de la anterior. */
export function empezarSesionEnClaro(): void {
  guardarTema('claro')
}

/** Pinta la pantalla con un tema sin guardarlo: lo que hace el AppLayout al irse. */
export function pintarTema(t: Tema): void {
  document.documentElement.classList.toggle('oscuro', t === 'oscuro')
}

/**
 * EL MODO NOCTURNO DE LA CAJA INSTALADA (13-11-2026). Usa la misma paleta
 * oscura, pero se guarda aparte y SE QUEDA en ese computador: la caja de una
 * botillería que atiende de noche no tiene que apagar la luz de la pantalla
 * cada vez que alguien entra. Por eso `empezarSesionEnClaro` no la toca.
 *
 * Tampoco se enciende sola con el sistema operativo en oscuro, igual que el
 * resto: la pone y la saca quien atiende, con el botón de arriba.
 */
export const CLAVE_TEMA_DE_LA_CAJA = 'gestio.caja.tema'

export function temaDeLaCajaGuardado(): Tema {
  try {
    return localStorage.getItem(CLAVE_TEMA_DE_LA_CAJA) === 'oscuro' ? 'oscuro' : 'claro'
  } catch {
    return 'claro'
  }
}

export function guardarTemaDeLaCaja(t: Tema): void {
  try {
    if (t === 'oscuro') localStorage.setItem(CLAVE_TEMA_DE_LA_CAJA, 'oscuro')
    else localStorage.removeItem(CLAVE_TEMA_DE_LA_CAJA)
  } catch {
    /* sin almacenamiento, vale mientras la caja esté abierta */
  }
}
