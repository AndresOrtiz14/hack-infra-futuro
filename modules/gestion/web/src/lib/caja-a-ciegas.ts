import { clp } from './format'

/**
 * EL CAJERO CUENTA A CIEGAS.
 *
 * Si el que cierra ve antes cuánto debería haber en el cajón, cuenta hacia esa
 * cifra en vez de contar la plata, y el cierre deja de ser un control: un
 * faltante se tapa escribiendo el número que la pantalla ya dijo. Danilo lo
 * decidió el 18-10-2026: lo que debería haber, las ventas en efectivo y si
 * faltó o sobró los ve solo un administrador. El cajero cuenta, cierra, y el
 * resultado le llega recién después de cerrar.
 *
 * Es solo lo que se muestra: el servidor calcula y graba igual el descuadre, y
 * el administrador lo ve en el cierre.
 */
export function veLoQueDeberiaHaber(user: { esAdmin?: boolean } | null | undefined): boolean {
  return !!user?.esAdmin
}

/**
 * La pregunta antes de cerrar a ciegas. No puede decir si cuadra (eso sería
 * soplar la cifra), pero sí repetir lo que se escribió: un cero de más
 * ($1.200.000 por $120.000) se ve al leerlo y ya no se deshace sin la clave
 * de administrador.
 */
export function preguntaAntesDeCerrarACiegas(contado: number, maquina: number | null): string {
  const tarjeta = maquina !== null && maquina > 0 ? ` y ${clp(maquina)} del cierre de la máquina de tarjetas` : ''
  return `Vas a cerrar con ${clp(contado)} contados en el cajón${tarjeta}. ¿Está bien contado?`
}

/**
 * ¿SE MUESTRA EL SALDO DE ESTA CUENTA? El de una caja es lo que debería haber
 * en el cajón, y el cajero que cuenta a ciegas no lo ve: ni en la tarjeta de
 * la cuenta, ni en el total, ni en el "hay en el cajón" de sacar plata. Tampoco
 * se le apaga el botón al pasarse (con eso se adivinaba probando montos): el
 * servidor rechaza sin decir cuánto queda. El banco no es un cajón que se
 * cuente, y se sigue viendo.
 */
export function saldoALaVista(cuenta: { tipo: string }, aCiegas: boolean): boolean {
  return !(aCiegas && cuenta.tipo === 'caja')
}

/**
 * ¿LA CUENTA ESTÁ EN $0? Eliminarla lo exige. Con el saldo a la vista se mira
 * el saldo; con el de una caja escondido, lo que dice el servidor (`enCero`),
 * que no cuenta cuánto hay. `null` = no se sabe (un servidor anterior): se
 * deja intentar y el servidor rechaza si todavía tiene plata. Antes, con el
 * saldo escondido, el botón de eliminar quedaba apagado para siempre.
 */
export function cuentaEnCero(cuenta: { saldo: number | null; enCero?: boolean }): boolean | null {
  if (cuenta.saldo !== null) return cuenta.saldo === 0
  return cuenta.enCero ?? null
}

/** Lo que dice la ventana de eliminar una cuenta, sin decir cuánto hay en un cajón a ciegas. */
export function avisoAlEliminar(cuenta: { tipo: string; saldo: number | null; enCero?: boolean }, aCiegas: boolean): string {
  const enCero = cuentaEnCero(cuenta)
  if (enCero === true) return 'La cuenta desaparece de la operación diaria. Sus movimientos e historial se conservan.'
  if (enCero === null) {
    return 'La cuenta desaparece de la operación diaria. Si todavía tiene plata no se va a poder: sácala o transfiérela antes.'
  }
  return saldoALaVista(cuenta, aCiegas) && cuenta.saldo !== null
    ? `Esta cuenta todavía tiene ${clp(cuenta.saldo)}: saca o transfiere la plata antes de eliminarla.`
    : 'Esta cuenta todavía tiene plata: saca o transfiere la plata antes de eliminarla.'
}

/**
 * CON QUÉ VIENE ESCRITO EL CAMPO AL ABRIR (revisión del 28-11).
 *
 * Venía con lo que se contó al cerrar, y la cajera apretaba "Abrir" sin contar:
 * un faltante de la noche se le cargaba al que cerró. A quien cuenta a ciegas
 * el campo le llega vacío: tiene que escribir lo que contó. El administrador lo
 * sigue viendo escrito, para abrir rápido.
 */
export function montoEscritoAlAbrir(sugerido: number | null, aCiegas: boolean): string {
  if (aCiegas || sugerido === null) return ''
  return String(sugerido)
}

/**
 * ¿CONFIGURA LAS CUENTAS? Solo el administrador (auditoría del 12-11).
 *
 * A qué cuenta entra cada medio, crear una cuenta, reactivarla y los topes del
 * cajón deciden adónde va el dinero. El servidor ya no se lo deja hacer a quien
 * solo tiene Caja: la pantalla no le ofrece botones que le van a contestar que
 * no.
 */
export function configuraLasCuentas(user: { esAdmin?: boolean } | null | undefined): boolean {
  return !!user?.esAdmin
}

