import { describe, expect, it } from 'vitest'
import { CORREO_DE_SOPORTE, enlaceDeSoporte } from './soporte'

/** Lo que el programa de correo va a leer: destinatario, asunto y cuerpo. */
function abrir(enlace: string) {
  const url = new URL(enlace)
  return {
    protocolo: url.protocol,
    para: url.pathname,
    asunto: url.searchParams.get('subject'),
    cuerpo: url.searchParams.get('body'),
  }
}

/**
 * EL CORREO DE AYUDA (PRD del onboarding, O6-RF1).
 *
 * Es el único canal que hay (D3), así que lo que importa es que llegue a
 * nosotros y que traiga lo necesario para ayudar sin tener que preguntar de
 * vuelta de qué negocio nos escriben.
 */
describe('el enlace al correo de ayuda', () => {
  it('le escribe a contacto@higestio.com', () => {
    const correo = abrir(enlaceDeSoporte())

    expect(CORREO_DE_SOPORTE).toBe('contacto@higestio.com')
    expect(correo.protocolo).toBe('mailto:')
    expect(correo.para).toBe('contacto@higestio.com')
  })

  it('sin nada que contar, el asunto es genérico y el cuerpo deja lugar para escribir', () => {
    const correo = abrir(enlaceDeSoporte())

    expect(correo.asunto).toBe('Ayuda con HiGestio')
    expect(correo.cuerpo).toBe('Hola, necesito ayuda con:\n\n\n···')
  })

  it('con el negocio, el asunto dice de quién es y el cuerpo trae lo que sirve para ayudar', () => {
    const correo = abrir(
      enlaceDeSoporte({
        negocio: 'Los Aromos',
        subdominio: 'losaromos',
        usuario: 'rosa@losaromos.cl',
        pantalla: '/configuracion#sii',
      }),
    )

    expect(correo.asunto).toBe('Ayuda · Los Aromos (losaromos)')
    expect(correo.cuerpo?.split('\n')).toEqual([
      'Hola, necesito ayuda con:',
      '',
      '',
      '···',
      'Negocio: Los Aromos',
      'Dirección: losaromos.higestio.com',
      'Usuario: rosa@losaromos.cl',
      'Pantalla: /configuracion#sii',
    ])
  })

  it('lo que no se sabe no aparece como un renglón vacío', () => {
    const correo = abrir(enlaceDeSoporte({ negocio: 'Los Aromos' }))

    expect(correo.cuerpo).toContain('Negocio: Los Aromos')
    expect(correo.cuerpo).not.toContain('Dirección:')
    expect(correo.cuerpo).not.toContain('Usuario:')
    expect(correo.cuerpo).not.toContain('Pantalla:')
  })

  it('un asunto propio manda sobre el armado', () => {
    const correo = abrir(enlaceDeSoporte({ negocio: 'Los Aromos', asunto: 'Quiero subir mi Excel' }))

    expect(correo.asunto).toBe('Quiero subir mi Excel')
  })

  it('los espacios, las tildes y los saltos van codificados, para que ningún programa de correo los rompa', () => {
    const enlace = enlaceDeSoporte({ negocio: 'Almacén Doña Rosa', pantalla: '/ventas?desde=hoy&tipo=boleta' })

    expect(enlace).not.toMatch(/[\s·ñé]/)
    // Un "&" suelto partiría el cuerpo en dos parámetros.
    expect(abrir(enlace).cuerpo).toContain('Pantalla: /ventas?desde=hoy&tipo=boleta')
  })
})

// Auditoría 19-10: un botón de WhatsApp de ayuda que lleve el negocio y la pantalla.
describe('el WhatsApp de ayuda', () => {
  it('lleva el negocio y la pantalla en el mensaje', async () => {
    const { enlaceDeWhatsappDeSoporte } = await import('./soporte')
    const enlace = enlaceDeWhatsappDeSoporte({ negocio: 'Minimarket', subdominio: 'mini', pantalla: '/caja' }, '56911112222')
    const url = new URL(enlace as string)
    expect(url.host).toBe('wa.me')
    expect(url.pathname).toBe('/56911112222')
    expect(url.searchParams.get('text')).toBe(
      'Hola, necesito ayuda con HiGestio:\n\nNegocio: Minimarket\nDirección: mini.higestio.com\nPantalla: /caja',
    )
  })

  it('el número sale solo de la variable; sin ella o con "no", no hay botón', async () => {
    const { whatsappDeSoporte, enlaceDeWhatsappDeSoporte } = await import('./soporte')
    expect(whatsappDeSoporte({ VITE_WHATSAPP_SOPORTE: '+56 9 1111 2222' })).toBe('56911112222')
    // Sin variable no cae a ningún celular personal.
    expect(whatsappDeSoporte({})).toBeNull()
    expect(whatsappDeSoporte({ VITE_WHATSAPP_SOPORTE: '  ' })).toBeNull()
    expect(whatsappDeSoporte({ VITE_WHATSAPP_SOPORTE: 'no' })).toBeNull()
    expect(enlaceDeWhatsappDeSoporte({}, null)).toBeNull()
  })
})
