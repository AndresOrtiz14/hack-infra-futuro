/**
 * QUÉ LE DECIMOS AL COMERCIANTE SOBRE SU CERTIFICADO.
 *
 * Vive acá y no dentro del componente porque en este frontend los componentes
 * no se pueden testear (no hay jsdom ni testing-library), y la decisión de qué
 * dice esta tarjeta sí hay que poder fijarla: es la que le avisa a un negocio
 * que en tres semanas deja de poder emitir.
 *
 * Son tres estados y el orden importa. Un certificado sin archivo guardado no
 * sirve para firmar, aunque le queden dos años de vigencia: eso se avisa antes
 * que cualquier fecha, porque es el que deja al negocio parado hoy.
 */

export interface CertificadoGuardado {
  rutContribuyente: string
  serie: string
  notValidAfter: string
  diasParaVencer: number
  tieneFirma: boolean
}

/**
 * Los mismos tres del sistema, no unos propios: `ok` es verde, `alerta` es
 * ámbar y avisa, `error` es rojo y significa que hoy no se puede emitir.
 * Inventar un cuarto tono acá haría que esta tarjeta se viera distinta a
 * cualquier otra pantalla que diga lo mismo.
 */
export type TonoDelCertificado = 'ok' | 'alerta' | 'error'

export interface EstadoDelCertificado {
  tono: TonoDelCertificado
  titulo: string
  detalle: string
}

/**
 * Un mes es el plazo con el que un comerciante alcanza a comprar el
 * certificado nuevo sin apuro. Menos que eso ya es apurarlo.
 */
const DIAS_PARA_EMPEZAR_A_AVISAR = 30

export function estadoDelCertificado(certificado: CertificadoGuardado): EstadoDelCertificado {
  if (!certificado.tieneFirma) {
    return {
      tono: 'error',
      titulo: 'Falta el archivo del certificado',
      detalle:
        'Quedaron guardados sus datos pero no el archivo, así que todavía no se puede firmar. ' +
        'Vuelve a subirlo con su clave.',
    }
  }

  const dias = certificado.diasParaVencer

  if (dias < 0) {
    return {
      tono: 'error',
      titulo: `Venció hace ${enDias(-dias)}`,
      detalle: 'Mientras esté vencido no sale ningún documento al SII. Sube el certificado nuevo.',
    }
  }

  if (dias <= DIAS_PARA_EMPEZAR_A_AVISAR) {
    return {
      tono: 'alerta',
      titulo: dias === 0 ? 'Vence hoy' : `Vence en ${enDias(dias)}`,
      detalle:
        'Cómpralo y súbelo antes de que venza. El día que se venza dejas de poder emitir, sin aviso previo.',
    }
  }

  return {
    tono: 'ok',
    titulo: 'Certificado cargado y vigente',
    detalle: 'Con este se firman los documentos que van al SII.',
  }
}

function enDias(dias: number): string {
  return dias === 1 ? '1 día' : `${dias} días`
}

/** El vencimiento en el formato que se lee en Chile. */
export function fechaDeVencimiento(certificado: CertificadoGuardado): string {
  return new Date(certificado.notValidAfter).toLocaleDateString('es-CL', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })
}

/**
 * EL SERVIDOR NO CAMBIÓ EL CERTIFICADO: ¿hay que preguntar o solo decir?
 *
 * Uno que vence antes que el vigente se puede cambiar igual (cambió el
 * representante legal), así que se pregunta. Uno vencido, una clave mala o
 * cualquier otra cosa no tiene vuelta: se dice y queda escrito.
 */
export function rechazoDelCertificado(
  codigo: string | null,
  mensaje: string,
): { pedirConfirmacion: boolean; mensaje: string } {
  return { pedirConfirmacion: codigo === 'CERTIFICADO_VENCE_ANTES_QUE_EL_VIGENTE', mensaje }
}
