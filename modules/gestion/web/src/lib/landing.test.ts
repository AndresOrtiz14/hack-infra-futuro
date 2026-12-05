import { describe, expect, it } from 'vitest'
import { RUBROS, RUBROS_QUE_SE_OFRECEN } from '../api/config'
import { PAGINAS } from '../../servidor/metadatos.js'
import fuenteDeLaPortada from '../pages/Landing.tsx?raw'
// La lista de precios se sacó a su pieza el 24-11-2026, para usarla también en /precios.
import fuenteDeLosPrecios from '../components/ListaDePrecios.tsx?raw'

const fuenteDeLaVitrina = `${fuenteDeLaPortada}\n${fuenteDeLosPrecios}`
import {
  ADICIONALES_DEL_PLAN,
  bloquesDeLaTabla,
  DIAS_DE_PRUEBA,
  EL_PLAN,
  enlaceAlRegistro,
  LA_TABLA_DEL_PLAN,
  MODULOS_DE_LA_VITRINA,
  PLANES_DE_LA_VITRINA,
  precioChileno,
  RUBROS_DE_LA_VITRINA,
  LO_QUE_NO_TE_COBRAMOS,
  LO_NUEVO,
  LO_QUE_TRAE_HIGESTIO,
  EQUIPOS_DE_LA_VITRINA,
  QUIENES_SOMOS,
} from './landing'

/** Lo que hay de verdad en `public/vitrina/`, como lo ve el sitio publicado. */
const ARCHIVOS_DE_LA_VITRINA = Object.keys(
  import.meta.glob('../../public/vitrina/*', { query: '?url', eager: true }),
).map((ruta) => ruta.replace('../../public', ''))

/** Todo lo que la vitrina le dice a una botillería, en una sola tira. */
function loDeLaBotilleria(): string {
  const botilleria = RUBROS_DE_LA_VITRINA.find((r) => r.codigo === 'botilleria')
  expect(botilleria).toBeDefined()
  return [botilleria!.dolor, ...botilleria!.trae].join(' ').toLowerCase()
}

/**
 * QUE LA VITRINA NO PROMETA LO QUE EL SISTEMA NO TIENE.
 *
 * Es el problema clásico de tener una página de venta y un producto: la página
 * se escribe una vez, el producto sigue cambiando, y un día la vitrina ofrece
 * un rubro que ya no existe o un plan con otro nombre. El que se registra lo
 * descubre en el formulario, que es el peor momento posible.
 *
 * Estos tests atan las dos cosas: si mañana se agrega o se saca un rubro, o
 * cambia el código de un plan, la suite lo dice antes de que salga publicado.
 */
describe('La vitrina contra el sistema', () => {
  it('cada rubro que ofrece se puede elegir de verdad en el alta', () => {
    const seOfrecen = RUBROS_QUE_SE_OFRECEN.map((r) => r.codigo)

    for (const rubro of RUBROS_DE_LA_VITRINA) {
      expect(seOfrecen).toContain(rubro.codigo)
    }
  })

  it('el restaurant no está ni en la vitrina, ni en el alta, ni entre los rubros', () => {
    // El restaurant es un producto aparte desde el 19-10-2026 (se vende en
    // /restaurantes) y su código salió de HiGestio. Ofrecerlo es mandar a un
    // restaurant a un sistema que no lo atiende.
    expect(RUBROS_DE_LA_VITRINA.map((r) => r.codigo)).not.toContain('restaurant')
    expect(RUBROS_QUE_SE_OFRECEN.map((r) => r.codigo)).not.toContain('restaurant')
    expect(RUBROS.map((r) => r.codigo)).not.toContain('restaurant')
  })

  it('la vitrina no promete salón, comandas ni propinas', () => {
    const todo = RUBROS_DE_LA_VITRINA.flatMap((r) => [r.nombre, r.dolor, ...r.trae])
      .join(' ')
      .toLowerCase()

    for (const palabra of ['salón', 'comanda', 'mesas', 'propina', 'restaurant', 'café']) {
      expect(todo).not.toContain(palabra)
    }
  })

  it('la vitrina no dice mozo', () => {
    // En Chile es garzón. "Mozo" es de la otra orilla y suena a sistema
    // importado, que es justo lo que no somos.
    const todo = RUBROS_DE_LA_VITRINA.flatMap((r) => [r.nombre, r.dolor, ...r.trae])
      .concat(PLANES_DE_LA_VITRINA.flatMap((p) => p.incluye))
      .join(' ')
      .toLowerCase()

    expect(todo).not.toContain('mozo')
  })

  it('la botillería ya no promete el horario del alcohol: salió del sistema el 24-10-2026', () => {
    expect(loDeLaBotilleria()).not.toContain('alcohol')
  })

  it('la botillería promete los combos, que se arman y se aplican', () => {
    // El combo se arma en Promociones ("Un combo de varios productos") y el
    // mostrador lo rebaja solo cuando el carrito junta todo lo que lleva; el
    // servidor calcula la misma rebaja al emitir. Es el cartel de la vereda de
    // una botillería: seis cervezas y el hielo por un precio.
    const todo = loDeLaBotilleria()

    expect(todo).toContain('combo')
  })

  it('la botillería no promete el carnet, y sí el casco del retornable', () => {
    // El recordatorio de pedir el carnet no existe en ninguna parte, ni acá ni
    // en el servidor. El casco sí: desde el 24-10-2026 el módulo Envases se
    // ofrece, la ficha del producto lo pide y el mostrador lo cobra.
    const todo = loDeLaBotilleria()

    expect(todo).not.toContain('carnet')
    expect(todo).toContain('retornable')
  })

  it('son los cuatro rubros del sistema (24-10-2026)', () => {
    expect(RUBROS_DE_LA_VITRINA.map((r) => r.codigo)).toEqual(['almacen', 'botilleria', 'panaderia', 'distribuidora'])
  })

  it('se ofrece un solo plan, con código inicio y nombre HiGestio (08-11-2026)', () => {
    expect(PLANES_DE_LA_VITRINA.map((p) => [p.codigo, p.nombre])).toEqual([['inicio', 'HiGestio']])
    expect([EL_PLAN.locales, EL_PLAN.usuarios]).toEqual([1, 2])
  })

  it('ningún plan promete lo que solo prometía el Pro', () => {
    // Locales y usuarios sin límite, dominio y marca propios, soporte que
    // contesta primero, cosas a la medida y los reportes a fondo: se fueron
    // con el plan que las cumplía.
    const todo = PLANES_DE_LA_VITRINA.flatMap((p) => [p.nombre, p.limites, ...p.incluye])
      .join(' ')
      .toLowerCase()

    for (const promesa of ['sin límite', 'dominio', 'tu marca', 'contesta primero', 'a la medida', 'a fondo']) {
      expect(todo).not.toContain(promesa)
    }
  })

  it('la vitrina no nombra el plan Pro, ni su precio, ni cuenta los planes', () => {
    expect(fuenteDeLaVitrina).not.toMatch(/(?<!\p{L})Pro(?!\p{L})/u)
    expect(fuenteDeLaVitrina).not.toMatch(/154\.?990/)
    // Contarlos deja una frase mintiendo el día que se suma o se saca uno.
    expect(fuenteDeLaVitrina).not.toMatch(/(dos|tres|cuatro) planes/i)
  })

  it('los precios son los mismos que cobra el sistema: $39.990 al mes', () => {
    // El cobro sale de precios-por-plan.ts del backend, nunca de acá. Si la
    // vitrina promete otro número, el cliente paga uno que no vio. Se cambian
    // los dos el mismo día.
    expect(Object.fromEntries(PLANES_DE_LA_VITRINA.map((p) => [p.codigo, p.precio]))).toEqual({ inicio: 39990 })
  })

  // El pack era de 5 personas; el 25-11-2026 Danilo lo dejó en 3, al mismo
  // precio. La persona suelta y la sucursal con 2 personas no cambiaron. Las
  // personas de cada pack las cuenta el backend (`PERSONAS_POR_PACK`).
  it('los adicionales son los que cobra el sistema, y por mes (PRECIOS_ADICIONALES del backend)', () => {
    expect(ADICIONALES_DEL_PLAN).toEqual([
      { que: 'Sucursal con 2 personas', precio: 19990 },
      { que: 'Persona adicional', precio: 2000 },
      { que: 'Pack de 3 personas', precio: 5000 },
    ])
  })

  it('pagado por año cuesta diez meses, y es lo mismo que cobra el sistema (11-10-2026)', () => {
    // El cobro sale de PRECIOS_ANUALES_POR_PLAN del backend: si cambia, cambian los dos el mismo día.
    expect(Object.fromEntries(PLANES_DE_LA_VITRINA.map((p) => [p.codigo, p.precioAnual]))).toEqual({ inicio: 399900 })
    for (const plan of PLANES_DE_LA_VITRINA) expect(plan.precioAnual).toBe(plan.precio * 10)
  })

  it('ningún rubro se queda sin explicar qué trae', () => {
    for (const rubro of RUBROS_DE_LA_VITRINA) {
      expect(rubro.trae.length).toBeGreaterThanOrEqual(3)
      expect(rubro.dolor.length).toBeGreaterThan(20)
    }
  })

  it('los precios se escriben como en Chile', () => {
    expect(precioChileno(59990)).toBe('$59.990')
    expect(precioChileno(1250000)).toBe('$1.250.000')
    // Sin decimales: el peso no los usa y hacen ver el precio más caro.
    expect(precioChileno(34000)).not.toContain(',')
  })

  it('los días de prueba son los mismos que promete la pantalla de registro', () => {
    expect(DIAS_DE_PRUEBA).toBe(30)
  })
})

/**
 * LO QUE LA VITRINA DECÍA Y AVERGONZABA (PRD del onboarding, O10).
 */
describe('La vitrina habla como en Chile y dice la verdad', () => {
  it('ya no dice que la emisión al SII está en habilitación: el sistema emite', () => {
    expect(fuenteDeLaVitrina).not.toMatch(/habilitaci[oó]n/i)
    expect(fuenteDeLaVitrina).toContain('hacemos contigo')
  })

  it('el enlace al registro lleva el rubro que la persona ya eligió, y el plan ya no', () => {
    expect(enlaceAlRegistro()).toBe('/registro')
    expect(enlaceAlRegistro({ rubro: 'botilleria' })).toBe('/registro?rubro=botilleria')
    // Sin rubro tocado no se manda nada: el registro propone el suyo.
    expect(enlaceAlRegistro({ rubro: null })).toBe('/registro')
  })

  it('el Excel se promete en lo que no se cobra, sin un párrafo aparte', () => {
    expect(LO_QUE_NO_TE_COBRAMOS).toContainEqual({ que: 'Tu lista desde Excel', cuanto: 'la subimos' })
    expect(fuenteDeLaVitrina).not.toContain('Mándanos tu Excel a')
  })

  // UN SOLO PLAN (decisión de Danilo, 08-11-2026; la vitrina SEO se puso al día
  // el 25-11-2026). Antes la portada vendía Inicio y Pyme. Lo que se prohíbe es
  // el PLAN Pyme, no la palabra: "software de gestión para pymes" es la
  // búsqueda que pelea la portada desde el 24-11-2026, y "tu pyme" es el
  // comerciante.
  it('no le queda ninguna mención del plan Pyme ni del plan Inicio', () => {
    expect(fuenteDeLaVitrina).not.toMatch(/plan (pyme|inicio)\b|'pyme'|SoloPyme/i)
    expect(fuenteDeLaVitrina).not.toMatch(/\bPyme\b/)
  })
})

/**
 * LOS MÓDULOS CON SU PANTALLA. Cada uno está prometido en una línea del plan:
 * si alguna vez se despegan, el que contrató por el fiado se entera adentro.
 */
describe('Los módulos de la vitrina', () => {
  it('cada módulo lo promete el plan, con la misma línea', () => {
    for (const modulo of MODULOS_DE_LA_VITRINA) {
      expect(EL_PLAN.incluye, modulo.codigo).toContain(modulo.enElPlan)
    }
  })

  it('van en el orden del día: cada hora después de la anterior', () => {
    const horas = MODULOS_DE_LA_VITRINA.map((m) => m.hora)
    expect(horas.every((h) => /^\d{2}:\d{2}$/.test(h))).toBe(true)
    expect([...horas].sort()).toEqual(horas)
  })

  it('ningún sello imita el timbre del SII ni dice que un documento es válido', () => {
    // Regla de la marca: nunca simular un documento tributario.
    for (const modulo of MODULOS_DE_LA_VITRINA) {
      expect(modulo.sello ?? '', modulo.codigo).not.toMatch(/sii|timbre|emitid|v[aá]lid|folio/i)
    }
  })

  it('cada módulo trae su pantalla, y el archivo existe', () => {
    for (const modulo of MODULOS_DE_LA_VITRINA) {
      expect(ARCHIVOS_DE_LA_VITRINA, modulo.codigo).toContain(modulo.imagen)
      expect(modulo.alt.length, modulo.codigo).toBeGreaterThan(30)
    }
  })

  it('los textos de los módulos son cortos y no usan guiones como pausa', () => {
    for (const modulo of MODULOS_DE_LA_VITRINA) {
      const todo = [modulo.nombre, modulo.titulo, modulo.texto, modulo.sello ?? ''].join(' ')
      expect(todo, modulo.codigo).not.toMatch(/[—–]| - /)
      // Una vitrina se mira, no se lee: una frase por módulo.
      expect(modulo.texto.length, modulo.codigo).toBeLessThan(90)
    }
  })
})

/**
 * EL PLAN ÚNICO Y SU TABLA (el diseño elegido el 09-11-2026).
 */
describe('El plan único', () => {
  it('lo que trae dice lo mismo que el catálogo de módulos del sistema', () => {
    // El catálogo vive en el servidor (`catalogo-modulos.ts`); esta es la
    // lista de lo que trae, dicha como la lee el comerciante.
    const incluye = EL_PLAN.incluye.join(' ').toLowerCase()
    const todo = ['fiado', 'compras', 'gastos', 'merma', 'precios', 'contador', 'notas de crédito y débito', 'guías',
      'reportes', 'tablero', 'promociones', 'encargos', 'recargas', 'envases', 'vencimientos', 'producción', 'recetas', 'reparto', 'bitácora', 'traspasos']
    for (const cosa of todo) expect(incluye, cosa).toContain(cosa)
    // Y nada atado al rubro, ni lo que salió del sistema.
    expect(incluye).not.toMatch(/rubro|alcohol|caja completa|precio del día/i)
  })

  it('las personas y los locales son los de sus límites', () => {
    expect(EL_PLAN.limites).toBe(`${EL_PLAN.locales} local y ${EL_PLAN.usuarios} personas`)
  })

  it('el año cuesta diez meses: dos meses gratis', () => {
    expect(EL_PLAN.precio * 12 - EL_PLAN.precioAnual).toBe(EL_PLAN.precio * 2)
  })

  it('la tabla trae los seis grupos, con las líneas del diseño y sin repetir', () => {
    expect(LA_TABLA_DEL_PLAN.map((g) => g.titulo)).toEqual([
      'Vender y cobrar',
      'Boleta y SII',
      'Stock y compras',
      'Clientes y plata',
      'Producción y reparto',
      'Mirar el negocio',
    ])
    expect(LA_TABLA_DEL_PLAN.map((g) => g.cosas.length)).toEqual([5, 5, 5, 3, 3, 3])
    const todas = LA_TABLA_DEL_PLAN.flatMap((g) => [...g.cosas])
    expect(new Set(todas).size).toBe(todas.length)
    expect(todas).toContain('Vinculación a máquinas POS')
    expect(todas).toContain('Bitácora')
  })

  it('en el computador van 3 columnas en 2 bloques', () => {
    const bloques = bloquesDeLaTabla(3)
    expect(bloques.map((b) => b.titulos)).toEqual([
      ['Vender y cobrar', 'Boleta y SII', 'Stock y compras'],
      ['Clientes y plata', 'Producción y reparto', 'Mirar el negocio'],
    ])
    expect(bloques[0].filas[1]).toEqual(['Vinculación a máquinas POS', 'Notas de crédito', 'Contar inventario'])
    expect(bloques.map((b) => b.filas.length)).toEqual([5, 3])
  })

  it('en el celular van 2 columnas en 3 bloques, y la columna corta se rellena', () => {
    const bloques = bloquesDeLaTabla(2)
    expect(bloques.map((b) => b.titulos)).toEqual([
      ['Vender y cobrar', 'Boleta y SII'],
      ['Stock y compras', 'Clientes y plata'],
      ['Producción y reparto', 'Mirar el negocio'],
    ])
    expect(bloques[1].filas.at(-1)).toEqual(['Traspasos', null])
    for (const bloque of bloques) for (const fila of bloque.filas) expect(fila).toHaveLength(2)
  })

  it('lo que no te cobramos dice los días de prueba de verdad, con sus siete líneas', () => {
    expect(LO_QUE_NO_TE_COBRAMOS).toEqual([
      { que: 'La prueba', cuanto: `${DIAS_DE_PRUEBA} días` },
      { que: 'Primer mes del anual', cuanto: 'la primera vez' },
      { que: 'Tu lista desde Excel', cuanto: 'la subimos' },
      { que: 'Boletas y facturas', cuanto: 'sin límite' },
      { que: 'Instalación', cuanto: 'no hay' },
      { que: 'Permanencia', cuanto: 'ninguna' },
      { que: 'Si se te atrasa el pago', cuanto: '30 días más' },
    ])
  })
})

/**
 * LO QUE TRAE, LO NUEVO Y QUIÉNES SOMOS (la "M5" del lienzo, 03-11-2026).
 */
describe('Todo lo que trae y lo nuevo', () => {
  const todas = LO_QUE_TRAE_HIGESTIO.flatMap((g) => g.cosas)

  it('son los cinco grupos del menú del sistema, en su orden', () => {
    expect(LO_QUE_TRAE_HIGESTIO.map((g) => g.titulo)).toEqual([
      'Vender y cobrar',
      'Boleta y SII',
      'Stock y compras',
      'Clientes y plata',
      'Producción y reparto',
    ])
    for (const g of LO_QUE_TRAE_HIGESTIO) expect(g.cosas.length, g.titulo).toBeGreaterThanOrEqual(3)
  })

  it('ninguna cosa se repite, y cada una dice qué hace', () => {
    expect(new Set(todas.map((c) => c.nombre)).size).toBe(todas.length)
    for (const c of todas) expect(c.que.length, c.nombre).toBeGreaterThan(10)
  })

  it('cada novedad tiene su cosa marcada como nueva, y no hay nuevas sin novedad', () => {
    const nuevas = todas.filter((c) => c.nuevo === true).map((c) => c.nombre)
    expect(LO_NUEVO.map((n) => n.cosa).sort()).toEqual([...nuevas].sort())
  })

  it('ninguna cosa lleva marca de plan: todo viene en el plan único', () => {
    for (const cosa of todas) expect(Object.keys(cosa), cosa.nombre).not.toContain('plan')
    const incluye = EL_PLAN.incluye.join(' ').toLowerCase()
    for (const palabra of ['reportes', 'promociones', 'traspasos entre locales', 'fiado', 'compras', 'gastos', 'notas de crédito', 'guías', 'contador', 'caja']) {
      expect(incluye, palabra).toContain(palabra)
    }
  })

  it('las máquinas de tarjetas son las que el sistema conecta: Mercado Pago Point y TUU', () => {
    const tarjetas = todas.find((c) => c.nombre === 'Máquina de tarjetas')!
    expect(tarjetas.que).toContain('Mercado Pago Point')
    expect(tarjetas.que).toContain('TUU')
  })

  it('lo de la caja para el computador lleva a la página para bajarla, y vender sin internet a la suya (24-11-2026)', () => {
    expect(todas.find((c) => c.nombre === 'Caja para el computador')?.enlace).toBe('/descargar')
    expect(todas.find((c) => c.nombre === 'Vende sin internet')?.enlace).toBe('/punto-de-venta-sin-internet')
  })

  it('cada cosa con página lleva a una página de la tabla de metadatos', () => {
    for (const c of todas.filter((x) => x.enlace !== undefined)) expect(Object.keys(PAGINAS), c.nombre).toContain(c.enlace)
  })

  it('no hay restaurant, ni teléfonos, ni cifras, ni guiones largos', () => {
    const texto = [
      ...todas.flatMap((c) => [c.nombre, c.que]),
      ...LO_NUEVO.flatMap((n) => [n.titulo, n.texto]),
      ...EQUIPOS_DE_LA_VITRINA.flatMap((e) => [e.nombre, e.que]),
      ...QUIENES_SOMOS,
    ].join(' ')
    expect(texto.toLowerCase()).not.toMatch(/restaurant|salón|comanda|propina/)
    expect(texto).not.toMatch(/\+56|tel:|whatsapp/i)
    expect(texto).not.toContain('—')
    expect(texto).not.toMatch(/autorizad|certificad[oa] por el sii/i)
  })

  it('quiénes somos no nombra a los fundadores', () => {
    expect(QUIENES_SOMOS.join(' ')).not.toMatch(/Danilo|Moisés|Sebastián/)
  })
})
