import { describe, expect, it } from 'vitest'
import { estadoDelCertificado, fechaDeVencimiento, rechazoDelCertificado, type CertificadoGuardado } from './certificado'

/**
 * ESTA TARJETA ES LA QUE AVISA QUE EL NEGOCIO VA A DEJAR DE PODER EMITIR.
 *
 * Hasta agosto de 2026 no avisaba nada, porque nunca preguntaba por el
 * certificado guardado: arrancaba vacía aunque el negocio lo tuviera cargado y
 * andando. Pasó con un cliente real.
 */
describe('Lo que dice la tarjeta del certificado', () => {
  const BASE: CertificadoGuardado = {
    rutContribuyente: '10932507-4',
    serie: '4B1EB1AD',
    notValidAfter: '2027-10-25T22:06:49.000Z',
    diasParaVencer: 440,
    tieneFirma: true,
  }

  it('con el certificado al día, no alarma', () => {
    const estado = estadoDelCertificado(BASE)

    expect(estado.tono).toBe('ok')
    expect(estado.titulo).toContain('vigente')
  })

  /**
   * Es el estado más caro de todos y el más difícil de sospechar: el negocio ve
   * su certificado "cargado", con RUT y fecha, y no puede emitir. Pasa cuando la
   * subida se cortó a la mitad o cuando se registró antes de que existiera la
   * bóveda.
   */
  it('SIN EL ARCHIVO AVISA PRIMERO, aunque le queden años de vigencia', () => {
    const estado = estadoDelCertificado({ ...BASE, tieneFirma: false, diasParaVencer: 900 })

    expect(estado.tono).toBe('error')
    expect(estado.titulo).toContain('Falta el archivo')
    expect(estado.detalle).toContain('Vuelve a subirlo')
  })

  it('vencido lo dice sin rodeos, con cuánto hace', () => {
    const estado = estadoDelCertificado({ ...BASE, diasParaVencer: -12 })

    expect(estado.tono).toBe('error')
    expect(estado.titulo).toBe('Venció hace 12 días')
    expect(estado.detalle).toContain('no sale ningún documento')
  })

  /**
   * La diferencia entre ámbar y rojo no es de estilo: ámbar es "esto se te
   * viene encima" y rojo es "hoy no puedes emitir". Confundirlas hace que el
   * comerciante aprenda a ignorar el rojo.
   */
  it('avisa con un mes de anticipación, que es lo que alcanza para comprarlo', () => {
    expect(estadoDelCertificado({ ...BASE, diasParaVencer: 31 }).tono).toBe('ok')
    expect(estadoDelCertificado({ ...BASE, diasParaVencer: 30 }).tono).toBe('alerta')
    expect(estadoDelCertificado({ ...BASE, diasParaVencer: 5 }).titulo).toBe('Vence en 5 días')
  })

  it('el último día lo dice como último día, no como "en 0 días"', () => {
    expect(estadoDelCertificado({ ...BASE, diasParaVencer: 0 }).titulo).toBe('Vence hoy')
  })

  it('un día es un día, no 1 días', () => {
    expect(estadoDelCertificado({ ...BASE, diasParaVencer: 1 }).titulo).toBe('Vence en 1 día')
    expect(estadoDelCertificado({ ...BASE, diasParaVencer: -1 }).titulo).toBe('Venció hace 1 día')
  })

  it('la fecha se lee como se lee en Chile', () => {
    expect(fechaDeVencimiento(BASE)).toBe('25-10-2027')
  })
})

describe('cuando el servidor no cambia el certificado', () => {
  it('el que vence antes que el vigente se pregunta: se puede cambiar igual', () => {
    expect(rechazoDelCertificado('CERTIFICADO_VENCE_ANTES_QUE_EL_VIGENTE', 'vence antes')).toEqual({
      pedirConfirmacion: true,
      mensaje: 'vence antes',
    })
  })

  it('el vencido y la clave mala solo se dicen: no tienen vuelta', () => {
    expect(rechazoDelCertificado('CERTIFICADO_SUBIDO_VENCIDO', 'venció').pedirConfirmacion).toBe(false)
    expect(rechazoDelCertificado('CERTIFICADO_NO_LEGIBLE', 'clave').pedirConfirmacion).toBe(false)
    expect(rechazoDelCertificado(null, 'sin conexión').pedirConfirmacion).toBe(false)
  })
})
