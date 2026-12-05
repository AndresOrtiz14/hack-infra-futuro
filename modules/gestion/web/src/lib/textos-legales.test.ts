import { describe, expect, it } from 'vitest'
import { ADICIONALES_DEL_PLAN, DIAS_DE_PRUEBA, PLANES_DE_LA_VITRINA, precioChileno } from './landing'
import { CORREO_DE_SOPORTE } from './soporte'
import {
  DIAS_DE_GRACIA,
  POLITICA_DE_PRIVACIDAD,
  TERMINOS_Y_CONDICIONES,
  type TextoLegal,
} from './textos-legales'
import { fechaDeLaVersion, TERMINOS_VERSION } from './version-de-los-terminos'

/** Todo lo que se lee de una página legal, en una lista de textos. */
function todoElTexto(texto: TextoLegal): string[] {
  return [
    texto.titulo,
    texto.bajada,
    ...texto.secciones.flatMap((s) => [s.titulo, ...s.bloques.flatMap((b) => (typeof b === 'string' ? [b] : b))]),
  ]
}

const TERMINOS = todoElTexto(TERMINOS_Y_CONDICIONES).join('\n')
const PRIVACIDAD = todoElTexto(POLITICA_DE_PRIVACIDAD).join('\n')

/**
 * LOS TÉRMINOS Y LA PRIVACIDAD (PRD del onboarding, O9-RF4).
 *
 * Lo que estos tests cuidan no es lo legal: es que el texto no se desentienda
 * del sistema (un precio que no es, unos días de prueba que cambiaron), que
 * diga lo que Danilo decidió el 16-09-2026, y que respete cómo le hablamos al
 * comerciante.
 */

/** Los bloques de una sección, buscada por su título. */
function seccion(texto: TextoLegal, titulo: string) {
  const encontrada = texto.secciones.find((s) => s.titulo === titulo)
  expect(encontrada, `la sección "${titulo}"`).toBeDefined()
  return encontrada!.bloques
}
describe('la versión que se acepta', () => {
  it('es una fecha, y arriba de la página se lee en palabras', () => {
    expect(TERMINOS_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(fechaDeLaVersion('2026-09-15')).toBe('15 de septiembre de 2026')
    expect(fechaDeLaVersion('2027-01-02')).toBe('2 de enero de 2027')
  })

  it('es la del 25 de noviembre de 2026: el plan único, con el pack de 3 personas', () => {
    // Cambiar una coma de los textos es publicar una versión nueva. La del
    // 09-11-2026 decía "Pack de 5 personas" y no llegó a publicarse.
    expect(TERMINOS_VERSION).toBe('2026-11-25')
    expect(fechaDeLaVersion()).toBe('25 de noviembre de 2026')
  })

  it('lo que incluye el plan dice lo del catálogo: todas las funciones', () => {
    const planes = seccion(TERMINOS_Y_CONDICIONES, 'El plan y sus precios')
    const lista = planes.find((b) => typeof b !== 'string') as string[]
    expect(lista).toHaveLength(1)
    expect(lista[0]).toContain('fiado')
    expect(lista[0]).toContain('los libros para el contador')
    expect(lista[0]).toContain('la bitácora')
    expect(lista[0]).not.toMatch(/rubro/)
  })

  it('los adicionales: sus precios, por mes también con plan anual, lo proporcional y sin devolución', () => {
    const bloques = seccion(TERMINOS_Y_CONDICIONES, 'Los adicionales')
    const lista = bloques.find((b) => typeof b !== 'string') as string[]
    expect(lista).toEqual([
      'Sucursal con 2 personas: $19.990 al mes, con IVA incluido.',
      'Persona adicional: $2.000 al mes, con IVA incluido.',
      'Pack de 3 personas: $5.000 al mes, con IVA incluido.',
    ])
    expect(lista).toHaveLength(ADICIONALES_DEL_PLAN.length)
    const texto = bloques.filter((b) => typeof b === 'string').join(' ')
    expect(texto).toContain('también si tu plan se paga por año')
    expect(texto).toContain('se cobra lo proporcional')
    expect(texto).toContain('lo pagado no se devuelve')
    expect(texto).toContain('hasta el fin de lo que ya pagaste')
  })

  it('los términos dicen el precio anual del plan, lo que trae, el mes gratis y que se da una sola vez', () => {
    const planes = seccion(TERMINOS_Y_CONDICIONES, 'El plan y sus precios')
    const lista = planes.find((b) => typeof b !== 'string') as string[]
    expect(lista[0]).toContain('$39.990 al mes o $399.900 al año')
    expect(lista[0]).toContain('1 local y 2 personas')
    expect(TERMINOS).not.toMatch(/pyme/i)
    expect(TERMINOS).not.toContain('59.990')

    const comoSePaga = (seccion(TERMINOS_Y_CONDICIONES, 'Cómo se paga')[0] as string[]).join(' ')
    expect(comoSePaga).toContain('pagas diez meses por los doce')
    expect(comoSePaga).toContain('el primer mes es gratis')
    expect(comoSePaga).toContain('una sola vez por negocio')
  })

  it('la privacidad dice que el uso se mide con PostHog, en Estados Unidos, con el texto oculto', () => {
    const proveedores = seccion(POLITICA_DE_PRIVACIDAD, 'Con quién los compartimos')
    const lista = proveedores.find((b) => typeof b !== 'string') as string[]
    const posthog = lista.find((p) => p.startsWith('PostHog'))
    expect(posthog).toContain('en Estados Unidos')
    expect(posthog).toContain('texto de las pantallas oculto')
  })

  it('una versión que no es fecha se muestra tal cual, en vez de inventar un día', () => {
    expect(fechaDeLaVersion('sin fecha')).toBe('sin fecha')
    expect(fechaDeLaVersion('2026-13-01')).toBe('2026-13-01')
  })
})

describe('los términos dicen lo mismo que el sistema', () => {
  it('cada plan, con el precio que muestra la vitrina', () => {
    for (const plan of PLANES_DE_LA_VITRINA) {
      expect(TERMINOS).toContain(`${plan.nombre}: ${precioChileno(plan.precio)} al mes`)
    }
    expect(TERMINOS).toContain('IVA incluido')
  })

  it('no nombran el plan Pro ni cuentan los planes', () => {
    // El Pro se eliminó el 16-09-2026. Y contar los planes deja una frase
    // mintiendo el día que se suma o se saca uno.
    expect(TERMINOS).toContain('HiGestio tiene un solo plan')
    expect(TERMINOS).not.toMatch(/(?<!\p{L})Pro(?!\p{L})/u)
    expect(TERMINOS).not.toContain('154.990')
    expect(TERMINOS).not.toMatch(/(dos|tres|cuatro) planes/i)
  })

  it('los días de prueba, sin tarjeta', () => {
    expect(TERMINOS).toContain(`${DIAS_DE_PRUEBA} días para probar`)
    expect(TERMINOS).toContain('sin dar una tarjeta')
  })

  it('lo que pasa al vencer: se deja de vender, pero se mira y se baja todo (D1)', () => {
    expect(TERMINOS).toContain(`${DIAS_DE_GRACIA} días de gracia`)
    expect(TERMINOS).toContain('modo consulta')
    expect(TERMINOS).toContain('bajas todos tus datos')
  })

  it('que las obligaciones tributarias y lo emitido son del comerciante', () => {
    expect(TERMINOS).toContain('Tú eres el contribuyente')
  })

  it('cómo se cuida el certificado digital y cómo se cancela', () => {
    expect(TERMINOS).toContain('Lo guardamos cifrado')
    expect(TERMINOS).toContain('Puedes cancelar cuando quieras')
  })

  it('la ley aplicable', () => {
    expect(TERMINOS).toContain('se rigen por las leyes de Chile')
  })
})

/**
 * LO QUE SE PROMETE AL IRSE Y CUÁNTO SE GUARDA (decidido el 16-09-2026).
 *
 * Van escritos enteros a propósito: son las frases que Danilo aprobó, y un
 * cambio acá tiene que ser una decisión, no un retoque de paso.
 */
describe('al irse, y cuánto se guarda', () => {
  it('los términos dicen al irse exactamente lo decidido', () => {
    expect(seccion(TERMINOS_Y_CONDICIONES, 'Cuando decides irte')).toEqual([
      'Puedes dejar HiGestio cuando quieras. Antes de irte, o mientras tu negocio está en modo consulta, puedes bajar tus datos desde cada pantalla.',
      'Tus documentos tributarios electrónicos los guardamos los seis años que exige el SII, o te los entregamos completos si nos los pides al irte.',
      'El resto de la información de tu negocio la guardamos 40 días después de terminar, por si vuelves. Pasado ese plazo la borramos, salvo lo que una ley nos obligue a conservar.',
    ])
  })

  it('la privacidad dice cuánto se guarda exactamente lo decidido', () => {
    expect(seccion(POLITICA_DE_PRIVACIDAD, 'Cuánto tiempo los guardamos')).toEqual([
      [
        'Mientras tu negocio tenga cuenta en HiGestio.',
        'Si terminas, 40 días más, por si vuelves. Después los borramos.',
        'Tus documentos tributarios electrónicos, los seis años que exige el SII, salvo que te los entreguemos completos al irte.',
        'Lo que una ley nos obligue a guardar por más tiempo, como el registro de los pagos que nos haces, lo guardamos por el plazo que esa ley fija.',
      ],
    ])
  })

  it('ya no se promete mandar una copia completa de la información del negocio', () => {
    expect(TERMINOS).not.toContain('copia completa')
    expect(PRIVACIDAD).not.toContain('copia completa')
    expect(`${TERMINOS}\n${PRIVACIDAD}`).not.toMatch(/nos pides (una|la) copia/)
  })

  it('bajar los datos se queda, y también el derecho a llevárselos a otro servicio', () => {
    expect(TERMINOS).toContain('puedes bajar tus datos desde cada pantalla')
    expect(TERMINOS).toContain('entras, miras y bajas todos tus datos')
    expect(PRIVACIDAD).toContain('Recibir una copia en un formato que puedas llevar a otro servicio.')
    expect(`${TERMINOS}\n${PRIVACIDAD}`).not.toMatch(/no (puedes|se puede|se pueden) (bajar|descargar)/i)
  })
})

describe('quién presta el servicio y a dónde se escribe', () => {
  it.each([
    ['los términos', TERMINOS],
    ['la privacidad', PRIVACIDAD],
  ])('%s identifican a GESTIO SpA con su RUT, su comuna y el correo', (_, texto) => {
    expect(texto).toContain('GESTIO SpA')
    expect(texto).toContain('78.467.868-7')
    expect(texto).toContain('Tomé, Región del Biobío')
    expect(texto).toContain(CORREO_DE_SOPORTE)
  })
})

describe('la política de privacidad', () => {
  it('se apoya en las dos leyes chilenas de datos personales', () => {
    expect(PRIVACIDAD).toContain('Ley 19.628')
    expect(PRIVACIDAD).toContain('Ley 21.719')
  })

  it('dice que los datos de los clientes del comerciante se tratan por encargo suyo', () => {
    expect(PRIVACIDAD).toContain('por encargo tuyo')
  })

  it('dice dónde se guardan, cuánto tiempo y cómo pedir que se borren', () => {
    expect(PRIVACIDAD).toContain('Dónde se guardan')
    expect(PRIVACIDAD).toContain('Cuánto tiempo los guardamos')
    expect(PRIVACIDAD).toContain('Borrarlos')
  })
})

describe('cómo están escritos', () => {
  const TODO = [...todoElTexto(TERMINOS_Y_CONDICIONES), ...todoElTexto(POLITICA_DE_PRIVACIDAD)]

  it('sin guiones ni rayas: se usa el punto medio, los dos puntos o nada', () => {
    const conGuion = TODO.filter((t) => /[—–]|\s-\s|^-/.test(t))

    expect(conGuion).toEqual([])
  })

  it('en tuteo chileno, sin voseo', () => {
    // Los bordes van por letra y no con `\b`: `\b` no reconoce la tilde como
    // letra, y "mirá" al final de una palabra se le escaparía.
    const VOSEO =
      /(?<!\p{L})(tenés|podés|querés|sabés|hacés|decís|vendés|pagás|cancelás|necesitás|escribí|mirá|entrá|fijate|avisá|contá|pedí|elegí|usá|cargá|revisá|guardá|bajá|marcá|tocá|probá|sos|vos)(?!\p{L})/iu
    const conVoseo = TODO.filter((t) => VOSEO.test(t))

    expect(conVoseo).toEqual([])
  })

  it('sin emojis', () => {
    expect(TODO.filter((t) => /\p{Extended_Pictographic}/u.test(t))).toEqual([])
  })

  it('no promete certificaciones ni seguros que no tenemos', () => {
    const promesas = TODO.filter((t) => /(?<!\p{L})(ISO|SOC ?2|PCI|pólizas?|seguros?)(?!\p{L})/iu.test(t))

    expect(promesas).toEqual([])
  })
})
