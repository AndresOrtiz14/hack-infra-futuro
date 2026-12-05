/**
 * EL SALUDO DEL RESUMEN: "Buenas noches, Carolina".
 *
 * Con el primer nombre, que es como se saluda a alguien en Chile; el apellido
 * sobra. Sin nombre cargado queda el saludo solo, como antes del 04-11-2026.
 */
export function saludoDelResumen(hora: number, nombre?: string | null): string {
  const saludo = hora < 12 ? 'Buenos días' : hora < 20 ? 'Buenas tardes' : 'Buenas noches'
  const [primero] = (nombre ?? '').trim().split(/\s+/)
  return primero ? `${saludo}, ${primero}` : saludo
}
