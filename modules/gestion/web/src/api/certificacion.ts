import { http } from './client'

/**
 * LA CERTIFICACIÓN DE BOLETA ANTE EL SII (PRD de la certificación guiada).
 *
 * Contrato con el backend (`fiscal/certificacion` para el dueño y
 * `plataforma/certificaciones` para la consola). Si el backend cambia un
 * nombre, se cambia acá y en ningún otro lado.
 */

/** Los pasos, en el orden en que se hacen. */
export type PasoDeCertificacion =
  | 'postulado'
  | 'set_pedido'
  | 'folios_de_prueba'
  | 'set_emitido'
  | 'revision_pedida'
  | 'set_aprobado'
  | 'declaracion'
  | 'desafiliado'

/** Los que se marcan a mano: los hace el dueño en el sitio del SII, o llegan por correo. */
export type PasoMarcable = Exclude<PasoDeCertificacion, 'folios_de_prueba' | 'set_emitido'>

export interface EnvioDelSet {
  trackId: string
  desde: number
  hasta: number
  enviadoEl: string
  /** `EPR` es el único final bueno. `null` antes de preguntarle al SII. */
  estado: string | null
  glosa: string | null
  aceptados: number | null
  rechazados: number | null
  reparos: number | null
  consultadoEl: string | null
}

export interface Certificacion {
  /** Ya emite boletas de verdad: el SII ya lo autorizó y no necesita nada de esto. */
  yaAutorizado: boolean
  empezada: boolean
  pasoActual: PasoDeCertificacion | 'completa'
  /** El día en que entró al ambiente de pruebas, `AAAA-MM-DD`. */
  postuladoEl: string | null
  setPedidoEl: string | null
  usaSistemaGratuito: boolean | null
  foliosDePrueba: { desde: number; hasta: number; cargadosEl: string; libres: number } | null
  envios: EnvioDelSet[]
  /** El envío que se informa al SII, si el último salió bueno. */
  envioAceptado: EnvioDelSet | null
  reporte: { trackId: string; dia: string; secuencia: number; enviadoEl: string } | null
  revisionPedidaEl: string | null
  aprobadoEl: string | null
  declaracionEl: string | null
  desafiliadoEl: string | null
  /** Lo que falta en el negocio para armar el set, en palabras. */
  faltaParaElSet: string[]
}

export interface CertificacionesDeLaPlataforma {
  /** Los negocios que ya emiten boletas por HiGestio, rumbo a los diez del SII. */
  negociosQueEmitenBoletas: number
  certificaciones: Array<{ negocioId: string } & Certificacion>
}

const RUTA = '/fiscal/certificacion'
const RUTA_PLATAFORMA = '/plataforma/certificaciones'

export const certificacionApi = {
  consultar: () => http.get<Certificacion>(RUTA),
  marcar: (paso: PasoMarcable, dia?: string) =>
    http.post<Certificacion>(`${RUTA}/pasos/${paso}`, dia ? { dia } : {}),
  desmarcar: (paso: PasoMarcable) => http.del<Certificacion>(`${RUTA}/pasos/${paso}`),
  sistemaGratuito: (usa: boolean) => http.put<Certificacion>(`${RUTA}/sistema-gratuito`, { usa }),
  subirFolios: (cafXml: string) => http.post<Certificacion>(`${RUTA}/folios-de-prueba`, { cafXml }),
}

export const certificacionesPlataformaApi = {
  listar: () => http.get<CertificacionesDeLaPlataforma>(RUTA_PLATAFORMA),
  ver: (negocioId: string) => http.get<Certificacion>(`${RUTA_PLATAFORMA}/${negocioId}`),
  subirFolios: (negocioId: string, cafXml: string) =>
    http.post<Certificacion>(`${RUTA_PLATAFORMA}/${negocioId}/folios-de-prueba`, { cafXml }),
  emitirSet: (negocioId: string) => http.post<Certificacion>(`${RUTA_PLATAFORMA}/${negocioId}/set`),
  consultarSet: (negocioId: string) => http.post<Certificacion>(`${RUTA_PLATAFORMA}/${negocioId}/set/estado`),
  enviarReporte: (negocioId: string) => http.post<Certificacion>(`${RUTA_PLATAFORMA}/${negocioId}/reporte`),
  marcar: (negocioId: string, paso: PasoMarcable) =>
    http.post<Certificacion>(`${RUTA_PLATAFORMA}/${negocioId}/pasos/${paso}`, {}),
  desmarcar: (negocioId: string, paso: PasoMarcable) =>
    http.del<Certificacion>(`${RUTA_PLATAFORMA}/${negocioId}/pasos/${paso}`),
}
