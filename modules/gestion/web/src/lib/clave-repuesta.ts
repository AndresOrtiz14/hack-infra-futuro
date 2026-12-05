import { datosParaPasarle } from './perfiles-de-usuario'

/**
 * REPONER LA CLAVE DEL DUEÑO DESDE LA CONSOLA (29-11-2026, #147 de la lista).
 *
 * Sin el correo confirmado, "olvidé mi clave" no le llega a nadie, y el caso
 * se resolvía entrando a la base por SSH. Ahora la consola le pone una clave
 * al azar y la muestra una vez, para pasársela al dueño por un canal seguro.
 *
 * El servidor todavía no obliga a cambiarla al entrar: por eso el texto le
 * pide que la cambie él.
 */
export function textoDeLaClaveRepuesta(datos: {
  nombre: string
  subdominio: string
  usuario: string
  clave: string
}): string {
  return datosParaPasarle({
    nombre: datos.nombre,
    direccion: `${datos.subdominio}.higestio.com`,
    usuario: datos.usuario,
    clave: datos.clave,
  })
}
