import { tokens } from '../api/client'

/**
 * SI EN ESTE EQUIPO HAY UNA SESIÓN GUARDADA, sin preguntarle nada al servidor.
 *
 * Es lo único que se puede saber antes del primer dibujo, y alcanza para dos
 * cosas: no mostrarle la vitrina un instante al que ya compró, y no dejarle en
 * la pestaña el título de venta que el servidor pone en la portada.
 *
 * Si el navegador no deja leer el almacenamiento (modo privado estricto, sitio
 * bloqueado), es como no tener sesión: la misma respuesta que daría el login.
 */
export function haySesionGuardada(): boolean {
  try {
    return Boolean(tokens.access)
  } catch {
    return false
  }
}
