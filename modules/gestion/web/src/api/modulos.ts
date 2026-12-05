import { http } from './client'

export interface ModuloDelNegocio {
  clave: string
  nombre: string
  descripcion: string
  activo: boolean
  /** `false` cuando el plan contratado no lo incluye: se ve, pero no se enciende. */
  disponible: boolean
  planQueLoTrae: string | null
  /** `false` para los que el sistema no puede funcionar sin ellos. */
  apagable: boolean
  requiere: string[]
  /**
   * Dónde se usa el módulo, en las palabras del comerciante.
   *
   * De 34 módulos, 15 no encienden ningún ítem del menú: viven adentro de otra
   * pantalla (la merma está en Stock y en Reportes, los packs en Vender). Sin
   * esta línea, la persona enciende Mermas, mira el menú, no ve nada nuevo y cree que el sistema no le hizo caso.
   *
   * OPCIONAL a propósito: los módulos que SÍ son una pantalla del menú no la
   * necesitan, y un backend que todavía no la manda deja la tarjeta como estaba.
   */
  /** `null` en los módulos que son una pantalla del menú. */
  dondeSeVe?: string | null
}

export interface CategoriaConModulos {
  categoria: string
  nombre: string
  modulos: ModuloDelNegocio[]
}

export const modulosApi = {
  listar: () => http.get<CategoriaConModulos[]>('/configuracion/modulos'),
  /** Manda el estado FINAL de todos los toggles, no un parcial. */
  definir: (claves: string[]) => http.put<void>('/configuracion/modulos', { claves }),
}
