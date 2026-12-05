/**
 * LA VERSIÓN DE LOS TÉRMINOS Y DE LA POLÍTICA DE PRIVACIDAD, en un solo lugar.
 *
 * Es la fecha del texto que la persona acepta al crear su negocio, y viaja con
 * el alta (`versionTerminos`): así queda guardado QUÉ texto aceptó cada uno.
 * Cambiar una coma de `textos-legales.ts` es cambiar esta fecha, o el registro
 * diría que alguien aceptó algo que no leyó.
 *
 * Vive aparte de los textos a propósito: el registro no se carga diferido, y si
 * importara la versión desde el archivo de los textos, cada cajero que abre el
 * mostrador bajaría también las dos páginas legales enteras.
 *
 * La del 16-09-2026 es la que decidió Danilo ese día. La del 15 no la aceptó
 * nadie: el registro con la casilla todavía no estaba publicado. La del
 * 19-09-2026 cambia el precio del plan Inicio a $39.990, que los términos
 * nombran en "Los planes y sus precios". La del 04-10-2026 suma a PostHog, que
 * mide el uso, a la lista de con quién se comparten los datos. La del
 * 11-10-2026 suma el pago anual (diez meses por doce) y su mes gratis, y los
 * topes nuevos de Pyme: hasta 4 locales y 7 personas por cada local abierto.
 *
 * La del 24-10-2026 cambia SOLO lo que incluye cada plan en "Los planes y sus
 * precios", que sale de `PLANES_DE_LA_VITRINA`: el catálogo nuevo de módulos
 * baja a Inicio el fiado, las compras, la merma, cambiar precios y los libros
 * para el contador, y Pyme nombra lo que suma (reportes con su tablero,
 * promociones, encargos, recargas, envases, vencimientos, producción, reparto y
 * la bitácora) en vez de "todo lo especial de tu rubro". Ninguna otra coma
 * cambió. PENDIENTE DE QUE LA REVISE EL DUEÑO antes de publicarla.
 *
 * La del 09-11-2026 deja un solo plan (HiGestio, $39.990 al mes o $399.900 al
 * año, con 1 local y 2 personas), suma la sección "Los adicionales" (sucursal
 * con 2 personas, persona y pack de 5, por mes también con plan anual; al sumar
 * a mitad de período se cobra lo proporcional, y al sacarlo no se devuelve y
 * dura hasta el fin de lo pagado), y saca de la prueba el cambio de plan.
 * Danilo la aprobó el 09-11-2026. No llegó a publicarse.
 *
 * La del 25-11-2026 cambia solo el pack de "Los adicionales": de 5 personas a
 * 3, al mismo precio. Lo decidió Danilo el 25-11-2026; la persona suelta y la
 * sucursal con 2 personas quedan igual.
 */
export const TERMINOS_VERSION = '2026-11-25'

const MESES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
]

/**
 * "15 de septiembre de 2026". A mano y no con `toLocaleDateString`: la fecha de
 * un texto legal no puede depender del idioma del navegador ni correrse un día
 * por la zona horaria.
 */
export function fechaDeLaVersion(version: string = TERMINOS_VERSION): string {
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(version)
  if (partes === null) return version
  const mes = MESES[Number(partes[2]) - 1]
  if (mes === undefined) return version
  return `${Number(partes[3])} de ${mes} de ${partes[1]}`
}
