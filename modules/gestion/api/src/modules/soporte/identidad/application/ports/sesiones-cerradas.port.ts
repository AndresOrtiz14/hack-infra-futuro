/**
 * LAS SESIONES QUE SE CERRARON CON "SALIR" (19-10-2026).
 *
 * La renovación es un token firmado que dura días: apretar "Salir" solo lo
 * borraba del navegador, y quien lo hubiera copiado (el computador del local,
 * una extensión) podía seguir renovando la sesión. Ahora "Salir" anota la
 * sesión como cerrada y la renovación la rechaza.
 *
 * Una sesión es la persona más el momento en que entró con su clave (`inicio`,
 * que se arrastra de renovación en renovación): cerrarla corta ESA sesión, y
 * las de otros equipos de la misma persona siguen andando.
 */
export abstract class SesionesCerradasPort {
  abstract cerrar(usuarioId: string, inicio: number): Promise<void>;
  abstract estaCerrada(usuarioId: string, inicio: number): Promise<boolean>;
}
