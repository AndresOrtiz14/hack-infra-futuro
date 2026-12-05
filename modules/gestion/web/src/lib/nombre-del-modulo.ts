/**
 * EL MÓDULO SE LLAMA IGUAL QUE EN EL MENÚ.
 *
 * Los nombres de los módulos llegan del servidor, y varios no coincidían con lo
 * que dice el menú: la casilla decía "Servicios de terceros" y la pantalla se
 * llamaba "Recargas y cuentas", así que quien buscaba en Configuración lo que veía a la izquierda no
 * lo encontraba. Se traducen acá, por clave y en un solo lugar, para que
 * Configuración, Módulos y los permisos de Usuarios digan la misma palabra.
 *
 * Lo que no está en el mapa se muestra como lo manda el servidor.
 */
const NOMBRE_POR_CLAVE: Readonly<Record<string, string>> = {
  fiscal: 'Boletas y facturas electrónicas',
  encargos: 'Encargos',
  servicios_terceros: 'Recargas y cuentas',
  // La pestaña de Stock se llama "Por vencer" (glosario, regla 13).
  vencimientos: 'Por vencer',
}

/** El nombre que se muestra: el del menú si lo hay, si no el del servidor. */
export function nombreDelModulo(clave: string, delServidor: string): string {
  return NOMBRE_POR_CLAVE[clave] ?? delServidor
}
