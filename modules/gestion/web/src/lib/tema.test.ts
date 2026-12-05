import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  CLAVE_TEMA,
  CLAVE_TEMA_DE_LA_CAJA,
  empezarSesionEnClaro,
  guardarTema,
  guardarTemaDeLaCaja,
  pintarTema,
  temaDeLaCajaGuardado,
  temaGuardado,
} from './tema'
import { contraste } from './contraste'

/** Un localStorage de mentira, que se puede romper a propósito. */
function conAlmacenamiento(inicial: Record<string, string> = {}, roto = false) {
  const datos = new Map(Object.entries(inicial))
  const tocar = <T,>(hacer: () => T): T => {
    if (roto) throw new Error('SecurityError')
    return hacer()
  }
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => tocar(() => datos.get(k) ?? null),
    setItem: (k: string, v: string) => tocar(() => void datos.set(k, v)),
    removeItem: (k: string) => tocar(() => void datos.delete(k)),
  })
  return datos
}

/** Un <html> de mentira: solo su lista de clases. */
function conPagina(clases: string[] = []) {
  const lista = new Set(clases)
  vi.stubGlobal('document', {
    documentElement: {
      classList: { toggle: (c: string, si: boolean) => (si ? lista.add(c) : lista.delete(c), si) },
    },
  })
  return lista
}

describe('el tema guardado de la sesión', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('arranca claro: nunca se enciende solo', () => {
    conAlmacenamiento()
    expect(temaGuardado()).toBe('claro')
  })

  it('recuerda el oscuro, y cualquier otra cosa guardada es claro', () => {
    conAlmacenamiento({ [CLAVE_TEMA]: 'oscuro' })
    expect(temaGuardado()).toBe('oscuro')
    conAlmacenamiento({ [CLAVE_TEMA]: 'dark' })
    expect(temaGuardado()).toBe('claro')
  })

  it('guarda el oscuro y, al volver a claro, no deja nada', () => {
    const datos = conAlmacenamiento()
    guardarTema('oscuro')
    expect(datos.get(CLAVE_TEMA)).toBe('oscuro')
    guardarTema('claro')
    expect(datos.has(CLAVE_TEMA)).toBe(false)
  })

  it('sin almacenamiento no se cae: es claro y el cambio vale para esta sesión', () => {
    conAlmacenamiento({}, true)
    expect(temaGuardado()).toBe('claro')
    expect(() => guardarTema('oscuro')).not.toThrow()
  })

  it('pintar pone y saca la clase del <html> sin tocar las demás', () => {
    const clases = conPagina(['con-js', 'letra-grande'])
    pintarTema('oscuro')
    expect([...clases]).toEqual(['con-js', 'letra-grande', 'oscuro'])
    pintarTema('claro')
    expect([...clases]).toEqual(['con-js', 'letra-grande'])
  })

  it('una sesión nueva empieza en claro aunque la anterior haya terminado en oscuro', () => {
    const datos = conAlmacenamiento({ [CLAVE_TEMA]: 'oscuro', 'gestio.letra': 'grande' })
    empezarSesionEnClaro()
    expect(temaGuardado()).toBe('claro')
    expect(datos.get('gestio.letra'), 'la letra del equipo no se toca').toBe('grande')
  })

  it('sin almacenamiento, empezar la sesión no se cae', () => {
    conAlmacenamiento({}, true)
    expect(() => empezarSesionEnClaro()).not.toThrow()
  })
})

/**
 * QUIÉN LLAMA A `empezarSesionEnClaro`. Se prueba leyendo `lib/auth` (como
 * abajo se lee App.tsx), porque ahí está la diferencia entre entrar y recargar:
 * entrar pasa por `entrar`, que guarda la sesión nueva; recargar con la sesión
 * abierta solo pide quién eres, y tiene que conservar el oscuro de esta sesión.
 */
const AUTH = import.meta.glob<string>('/src/lib/auth.tsx', { query: '?raw', import: 'default', eager: true })['/src/lib/auth.tsx']

describe('el tema al entrar y al recargar', () => {
  const llamadas = AUTH.split('empezarSesionEnClaro()').length - 1

  it('entrar vuelve a claro, justo después de guardar la sesión nueva', () => {
    expect(AUTH).toMatch(/async function entrar\([\s\S]*?tokens\.set\([^\n]*\n(?:\s*\/\/[^\n]*\n)*\s*empezarSesionEnClaro\(\)/)
  })

  it('se llama una sola vez: recargar la página no pasa por ahí', () => {
    expect(llamadas).toBe(1)
  })
})

/**
 * LA PALETA OSCURA SE LEE. Se prueba leyendo index.css (como
 * `letra-de-la-cuenta.test.ts` lee el código), porque acá no se montan
 * pantallas: no mide el diseño, mide la regla de la casa, 4,5 a 1 para la letra.
 */
const CSS = import.meta.glob<string>('/src/index.css', { query: '?raw', import: 'default', eager: true })['/src/index.css']

function colores(bloque: string): Record<string, string> {
  return Object.fromEntries([...bloque.matchAll(/--color-([a-z]+):\s*(#[0-9a-f]{6})/gi)].map(([, n, v]) => [n, v]))
}

const OSCURO = colores(/html\.oscuro:not\(\.vitrina\) \{([^}]*)\}/.exec(CSS)?.[1] ?? '')
const CLARO = colores(/@theme \{([\s\S]*?)\n\}/.exec(CSS)?.[1] ?? '')

describe('la paleta oscura', () => {
  it('es solo de pantalla: al imprimir, el ticket sale como siempre', () => {
    expect(CSS).toMatch(/@media screen \{\s*html\.oscuro:not\(\.vitrina\) \{/)
  })

  it('cada color del sistema tiene su oscuro; los que no, son de la marca o de la vitrina', () => {
    const PROPIOS_DE_LA_MARCA = ['azul', 'cyan', 'navy', 'azuldd', 'acento', 'sello']
    const DE_LA_VITRINA = ['papel', 'papelhondo', 'tintacalida', 'tintasuave', 'tintaligera', 'lineapapel']
    const sinOscuro = Object.keys(CLARO).filter((c) => !(c in OSCURO))
    expect(sinOscuro.sort()).toEqual([...PROPIOS_DE_LA_MARCA, ...DE_LA_VITRINA].sort())
  })

  const FONDOS = ['white', 'bgsoft', 'okbg', 'alertabg', 'errorbg'] as const
  const LETRAS = ['tinta', 'gris', 'grisclaro'] as const

  it.each(LETRAS.flatMap((l) => FONDOS.map((f) => [l, f] as const)))('%s sobre %s pasa 4,5 a 1', (letra, fondo) => {
    expect(contraste(OSCURO[letra], OSCURO[fondo])).toBeGreaterThanOrEqual(4.5)
  })

  it.each(['ok', 'alerta', 'error'] as const)('el %s se lee sobre la superficie, el fondo y su propio fondo', (estado) => {
    for (const fondo of ['white', 'bgsoft', `${estado}bg`]) {
      expect(contraste(OSCURO[estado], OSCURO[fondo]), fondo).toBeGreaterThanOrEqual(4.5)
    }
  })
})

/**
 * LO QUE NO ES DEL SISTEMA VA CLARO. El script en línea pinta oscuro si hay un
 * token guardado, aunque la sesión ya haya vencido; con la sesión vencida la
 * app manda al ingreso sin pasar por el AppLayout, y el ingreso salía oscuro.
 * Cada pantalla de afuera del sistema tiene que volver a claro al montarse.
 */
const APP = import.meta.glob<string>('/src/App.tsx', { query: '?raw', import: 'default', eager: true })['/src/App.tsx']

describe('las pantallas de afuera del sistema', () => {
  it.each(['/login', '/registro', '/olvide-mi-clave', '/nueva-clave', '/verificar-correo', '/boleta', '/boleta/:id'])(
    '%s va clara aunque haya quedado guardado el modo oscuro',
    (ruta) => {
      const linea = APP.split('\n').find((l) => l.includes(`<Route path="${ruta}"`))
      expect(linea, ruta).toContain('<SiempreClara>')
    },
  )
})

/**
 * EL BOTÓN APAGADO SIGUE APAGADO EN OSCURO. El modo oscuro fija el blanco de
 * `.text-white` y el fondo de `.bg-alerta` con más fuerza que cualquier
 * utilidad de Tailwind, también que el `disabled:` del botón: "Cobrar con
 * boleta $0" salía con letra blanca pura sobre negro, el botón más fuerte de la
 * pantalla, y se apretaba sin que pasara nada. Cada `disabled:` del `Button`
 * tiene que tener su regla en el bloque oscuro, que le gane a la fijada.
 */
const UI = import.meta.glob<string>('/src/components/ui.tsx', { query: '?raw', import: 'default', eager: true })[
  '/src/components/ui.tsx'
]
const BLOQUE_OSCURO = /@media screen \{\s*html\.oscuro:not\(\.vitrina\) \{[\s\S]*?\n\}/.exec(CSS)?.[0] ?? ''

describe('el botón apagado en modo oscuro', () => {
  const apagado = /const apagado =\s*'([^']*)'/.exec(UI)?.[1] ?? ''
  const colores = [...apagado.matchAll(/disabled:(text|bg)-([a-z]+)\b/g)].map(([, cual, color]) => [cual, color] as const)

  it('el botón dice cómo se ve apagado: letra y fondo de la paleta', () => {
    expect(colores).toEqual(
      expect.arrayContaining([
        ['text', 'grisclaro'],
        ['bg', 'bgsoft'],
      ]),
    )
  })

  it.each(colores)('disabled:%s-%s le gana a lo que el oscuro fija', (cual, color) => {
    const propiedad = cual === 'text' ? 'color' : 'background-color'
    const regla = new RegExp(
      `html\\.oscuro:not\\(\\.vitrina\\) \\.disabled\\\\:${cual}-${color}:disabled \\{\\s*${propiedad}: var\\(--color-${color}\\);`,
    )
    expect(BLOQUE_OSCURO).toMatch(regla)
  })

  it('apagado se lee, pero menos que la letra de siempre', () => {
    const apagadoSobreFondo = contraste(OSCURO.grisclaro, OSCURO.bgsoft)
    expect(apagadoSobreFondo).toBeGreaterThanOrEqual(4.5)
    expect(apagadoSobreFondo).toBeLessThan(contraste('#ffffff', OSCURO.bgsoft))
  })
})

/**
 * EL MODO NOCTURNO DE LA CAJA INSTALADA (13-11-2026). Misma paleta, otra
 * memoria: se queda en el computador de la caja aunque entre otra persona, y
 * no se cruza con el del sistema.
 */
const INDEX = import.meta.glob<string>('/index.html', { query: '?raw', import: 'default', eager: true })['/index.html']
const MARCO = import.meta.glob<string>('/src/caja-instalada/components/Marco.tsx', {
  query: '?raw',
  import: 'default',
  eager: true,
})['/src/caja-instalada/components/Marco.tsx']

describe('el modo nocturno de la caja instalada', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('arranca claro y nunca se enciende solo', () => {
    conAlmacenamiento()
    expect(temaDeLaCajaGuardado()).toBe('claro')
  })

  it('se guarda aparte del tema del sistema', () => {
    const datos = conAlmacenamiento()
    guardarTemaDeLaCaja('oscuro')
    expect(datos.get(CLAVE_TEMA_DE_LA_CAJA)).toBe('oscuro')
    expect(temaDeLaCajaGuardado()).toBe('oscuro')
    expect(temaGuardado(), 'el sistema sigue claro').toBe('claro')
    guardarTemaDeLaCaja('claro')
    expect(datos.has(CLAVE_TEMA_DE_LA_CAJA)).toBe(false)
  })

  it('se queda en el computador: entrar de nuevo no lo apaga', () => {
    conAlmacenamiento({ [CLAVE_TEMA]: 'oscuro', [CLAVE_TEMA_DE_LA_CAJA]: 'oscuro' })
    empezarSesionEnClaro()
    expect(temaGuardado()).toBe('claro')
    expect(temaDeLaCajaGuardado()).toBe('oscuro')
  })

  it('sin almacenamiento no se cae', () => {
    conAlmacenamiento({}, true)
    expect(temaDeLaCajaGuardado()).toBe('claro')
    expect(() => guardarTemaDeLaCaja('oscuro')).not.toThrow()
  })

  it('al recargar la caja, la página lee la clave de la caja antes del primer cuadro', () => {
    expect(INDEX).toContain(
      `location.pathname.indexOf('/caja-instalada')===0?localStorage.getItem('${CLAVE_TEMA_DE_LA_CAJA}')==='oscuro':localStorage.getItem('${CLAVE_TEMA}')==='oscuro'`,
    )
  })

  it('el marco de la caja lo pinta, y al salir de la caja vuelve a claro', () => {
    expect(MARCO).toMatch(/guardarTemaDeLaCaja\(tema\)\s*pintarTema\(tema\)\s*return \(\) => pintarTema\('claro'\)/)
  })

  it('lo elegido (fondo de tinta, letra blanca) se lee: en oscuro la letra es la del fondo', () => {
    expect(CSS).toMatch(/html\.oscuro:not\(\.vitrina\) \.bg-tinta\.text-white \{\s*color: var\(--color-bgsoft\);/)
    expect(contraste(OSCURO.bgsoft, OSCURO.tinta)).toBeGreaterThanOrEqual(4.5)
  })
})
