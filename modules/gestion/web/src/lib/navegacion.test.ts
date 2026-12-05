import { PAGINAS } from '../../servidor/metadatos.js'
import { describe, expect, it } from 'vitest'
import { RUTAS } from '../App'
import { secciones } from './menu'
import { MODULO_POR_RUTA } from './permisos'
import { vistaDesdeParametro } from './stock-vistas'
import { TERMINOS_POR_DEFECTO } from './terminologia'
/**
 * LAS CLAVES DE MÓDULO QUE EXISTEN, copiadas del catálogo del backend.
 *
 * Van escritas acá y no importadas: este repositorio es solo las pantallas, y
 * el catálogo vive en el del servidor. Lo que este test cuida es que ningún
 * ítem del menú quede colgado de una clave que no existe (que es lo que pasaba
 * con Fiado, colgado de 'tesoreria' en vez de su propio 'cuenta_corriente').
 * Si el backend agrega un módulo, esta lista se queda corta y no pasa nada: el
 * test solo se queja de lo que el menú nombra y el catálogo no tiene.
 */
// El catálogo del 24-10-2026: los siete grupos del día.
const CLAVES_DEL_CATALOGO = new Set([
  'ventas', 'promociones', 'encargos', 'servicios_terceros', 'envases_retornables',
  'tesoreria', 'clientes', 'cuenta_corriente',
  'fiscal', 'notas_credito', 'remitos', 'libro_iva',
  'gastos',
  'inventario', 'vencimientos', 'traspasos', 'produccion', 'recetas',
  'pedidos',
  'dashboard', 'reportes', 'auditoria', 'config',
])

/**
 * QUE EL MENÚ, EL ROUTER Y LOS PERMISOS DIGAN LO MISMO.
 *
 * Son tres listas escritas a mano en tres archivos distintos, y cada pantalla
 * nueva hay que agregarla en las tres. Olvidarse de una no rompe nada al
 * compilar: simplemente queda un ítem de menú que lleva a la pantalla de "no
 * existe", o una pantalla a la que solo se llega escribiendo la URL, o una que
 * ve gente que no debería.
 *
 * Estos tres tests son baratos y atrapan exactamente eso.
 */
const itemsDelMenu = secciones(TERMINOS_POR_DEFECTO).flatMap((s) => s.items)
const rutas = new Set(RUTAS.map((r) => r.path))

/** La pantalla a la que lleva un ítem, sin la parte de después del `?`. */
const pantallaDe = (to: string) => to.split('?')[0]
/** Los ítems que llevan a una PESTAÑA de otra pantalla, no a una pantalla. */
const itemsDeSeccion = itemsDelMenu.filter((i) => i.to.includes('?'))

describe('el menú y el router', () => {
  it('todo lo que el menú ofrece existe como pantalla', () => {
    const rotos = itemsDelMenu
      .filter((i) => !rutas.has(pantallaDe(i.to)))
      .map((i) => `${i.label} (${i.to})`)
    expect(rotos).toEqual([])
  })

  it('toda pantalla con módulo está declarada en los permisos', () => {
    // El inicio es la excepción: lo ve cualquiera con sesión.
    const sinModulo = RUTAS.filter((r) => r.path !== '/' && !MODULO_POR_RUTA[r.path]).map(
      (r) => r.path,
    )
    expect(sinModulo).toEqual([])
  })

  it('el módulo del menú y el del router coinciden en cada pantalla', () => {
    // Si no coinciden, el menú esconde una pantalla que la URL deja entrar, o
    // al revés: se ve el ítem y al tocarlo rebota.
    //
    // Un ítem que llevara a una PESTAÑA quedaría afuera de la comparación: el
    // ítem se enciende con su módulo y la pantalla se entra con el suyo, que
    // no tienen por qué ser el mismo. Hoy no hay ninguno, y el filtro queda de
    // guardia por si mañana vuelve a aparecer.
    const desalineados = itemsDelMenu
      .filter((i) => !i.to.includes('?'))
      .filter((i) => MODULO_POR_RUTA[i.to] !== undefined && MODULO_POR_RUTA[i.to] !== i.modulo)
      .map((i) => `${i.to}: menú dice ${i.modulo}, router dice ${MODULO_POR_RUTA[i.to]}`)
    expect(desalineados).toEqual([])
  })
})

/**
 * UN CAMINO SOLO A CADA PANTALLA.
 *
 * La regla que pidió el dueño: si algo ya vive adentro de una pantalla, no se
 * le hace un ítem aparte. El menú tenía "Vencimientos" y "Mermas" apuntando a
 * `/inventario`, que es la misma pantalla de Stock y que ya muestra esas dos
 * pestañas apenas entras: eran dos líneas más para llegar a donde ya se
 * llegaba. Y "Gastos", "Compras" y "Proveedores", que son UN módulo del
 * catálogo ('gastos'), estaban repartidos entre "Dinero" y "Papeles".
 *
 * Los tests de acá abajo son los que fallan si alguien vuelve a abrir una
 * segunda puerta a la misma pantalla, o vuelve a partir un módulo en dos
 * grupos.
 */
describe('un camino solo a cada pantalla', () => {
  it('no hay dos ítems del menú que abran la misma pantalla', () => {
    const porPantalla = new Map<string, string[]>()
    for (const item of itemsDelMenu) {
      const pantalla = pantallaDe(item.to)
      porPantalla.set(pantalla, [...(porPantalla.get(pantalla) ?? []), item.label])
    }
    const repetidas = [...porPantalla.entries()]
      .filter(([, labels]) => labels.length > 1)
      .map(([pantalla, labels]) => `${pantalla}: ${labels.join(' y ')}`)
    expect(repetidas).toEqual([])
  })

  it('ningún módulo queda repartido en dos grupos', () => {
    // El bloque de todos los días queda afuera a propósito: ahí "Vender" es la
    // acción del turno y "Mis ventas" la lista de después, y las dos son del
    // módulo 'ventas'. Lo que no puede pasar es que un mismo módulo aparezca
    // en dos grupos CON TÍTULO, porque ahí el que busca tiene que abrir los dos.
    const gruposPorModulo = new Map<string, Set<string>>()
    for (const seccion of secciones(TERMINOS_POR_DEFECTO)) {
      if (seccion.titulo === undefined) continue
      for (const item of seccion.items) {
        const titulos = gruposPorModulo.get(item.modulo) ?? new Set<string>()
        titulos.add(seccion.titulo)
        gruposPorModulo.set(item.modulo, titulos)
      }
    }
    const repartidos = [...gruposPorModulo.entries()]
      .filter(([, titulos]) => titulos.size > 1)
      .map(([modulo, titulos]) => `${modulo}: ${[...titulos].join(' y ')}`)
    expect(repartidos).toEqual([])
  })

  it('ningún ítem lleva a una pestaña de otra pantalla', () => {
    // Una pestaña se ve al entrar a la pantalla; el ítem que la repite en el
    // menú solo agrega una línea que leer.
    //
    // Con esto en verde, la maquinaria de `partes` de `lib/menu` queda sin
    // trabajo. Es a propósito y está anotado dónde se limpia, en el comentario
    // de `partesConItemPropio`: se borra con el PR #43, que es el que mueve
    // `AppLayout.tsx`. Si mañana hace falta un ítem así, se afloja este test y
    // la maquinaria ya está.
    expect(itemsDeSeccion.map((i) => `${i.label} (${i.to})`)).toEqual([])
  })

  it('los vencimientos y las mermas siguen sin pantalla propia', () => {
    // Siguen siendo dos pestañas de Stock: si un día alguien les arma una
    // pantalla aparte, este test se lo dice antes de que salga a producción.
    expect(rutas.has('/vencimientos')).toBe(false)
    expect(rutas.has('/mermas')).toBe(false)
    expect(rutas.has('/merma')).toBe(false)
    expect(rutas.has('/inventario')).toBe(true)
  })
})

/**
 * LAS RECETAS: pantalla propia, colgada de su propio módulo.
 *
 * Son de la panadería (el insumo baja al producir), así que apagar o sacar
 * cualquier otra cosa no tiene por qué llevárselas.
 */
describe('las recetas en el menú', () => {
  it('tienen ruta propia y cuelgan de su propio módulo', () => {
    const recetas = itemsDelMenu.find((i) => i.to === '/recetas')
    expect(recetas?.modulo).toBe('recetas')
    expect(recetas?.label).toBe('Recetas')
    expect(MODULO_POR_RUTA['/recetas']).toBe('recetas')
    expect(rutas.has('/recetas')).toBe(true)
  })
})

/**
 * EL RESTAURANT SALIÓ DE HIGESTIO (19-10-2026): es un producto aparte. Ni el
 * menú, ni el router, ni los permisos pueden seguir nombrando sus pantallas,
 * que llevarían a una pantalla que ya no existe.
 */
describe('el restaurant ya no está', () => {
  it.each(['/salon', '/carta', '/cocina'])('%s no es una pantalla ni un ítem', (ruta) => {
    expect(rutas.has(ruta)).toBe(false)
    expect(MODULO_POR_RUTA[ruta]).toBeUndefined()
    expect(itemsDelMenu.map((i) => i.to)).not.toContain(ruta)
  })

  it('ningún ítem cuelga de un módulo del restaurant', () => {
    const modulos = itemsDelMenu.map((i) => i.modulo)
    for (const clave of ['salon', 'carta', 'cocina', 'propina']) {
      expect(modulos).not.toContain(clave)
    }
  })
})

/**
 * QUE EL MENÚ SE ENCIENDA CON EL MÓDULO QUE DICE EL CATÁLOGO.
 *
 * Cada ítem del menú se muestra o se esconde según un módulo, y ese módulo es
 * el que el comerciante prende y apaga en Configuración. Si el ítem cuelga de
 * otro módulo, la pantalla de Configuración miente en las dos direcciones:
 * apagar el módulo propio no apaga nada, y apagar el ajeno se lleva puesto un
 * ítem que nadie pidió apagar. Fue exactamente lo que pasó con Fiado, colgado
 * de 'tesoreria' (que en el catálogo es "Caja") teniendo el suyo:
 * 'cuenta_corriente', que en el catálogo se llama "Fiado".
 */
describe('el menú y el catálogo de módulos', () => {
  it('todo ítem del menú se enciende con un módulo que existe en el catálogo', () => {
    const inventados = itemsDelMenu
      .filter((i) => !CLAVES_DEL_CATALOGO.has(i.modulo))
      .map((i) => `${i.label} (${i.to}): ${i.modulo}`)
    expect(inventados).toEqual([])
  })

  it('el ítem que se llama igual que un módulo se enciende con ESE módulo', () => {
    // El nombre es el contrato con la persona: si el menú dice "Fiado" y el
    // catálogo tiene un módulo llamado "Fiado", apagar ese módulo tiene que
    // apagar ese ítem. Es exactamente lo que no pasaba: el ítem colgaba de
    // 'tesoreria', que en el catálogo se llama "Caja".
    const NOMBRE_EN_EL_CATALOGO: Record<string, string> = {
      Fiado: 'cuenta_corriente',
      Caja: 'tesoreria',
      Stock: 'inventario',
      Reportes: 'reportes',
      Clientes: 'clientes',
      Promociones: 'promociones',
      Pedidos: 'pedidos',
      Producción: 'produccion',
    }
    const equivocados = itemsDelMenu
      .filter((i) => NOMBRE_EN_EL_CATALOGO[i.label] !== undefined)
      .filter((i) => NOMBRE_EN_EL_CATALOGO[i.label] !== i.modulo)
      .map((i) => `${i.label}: el menú lo cuelga de '${i.modulo}'`)
    expect(equivocados).toEqual([])
  })
})

/**
 * QUE NINGÚN BOTÓN LLEVE A LA PANTALLA DE "NO ENCONTRADA".
 *
 * El menú ya está cuidado más arriba, pero los atajos que las pantallas ponen
 * adentro no los miraba nadie, y ahí había uno roto: el "Ver todo" de la
 * tarjeta "Se está por vencer" del Resumen apuntaba a `/stock`, que nunca
 * existió como ruta, así que caía en el catch-all de `App.tsx`. Se sostenía
 * porque el menú tenía un ítem "Vencimientos" de repuesto; sacado ese ítem,
 * el atajo roto era el único camino y dejaba a la persona en "no encontrada".
 *
 * Se lee el código fuente y no se monta React a propósito: este repositorio no
 * tiene con qué renderizar (no hay testing-library), y lo que hay que cuidar es
 * el texto de la dirección, que es justo lo que se lee acá.
 */
/** El código de todas las pantallas, tal cual está escrito. */
const CODIGO_DE_LAS_PANTALLAS: Record<string, string> = import.meta.glob('../**/*.tsx', {
  query: '?raw',
  import: 'default',
  eager: true,
})

/** Cada `to="/algo"` escrito a mano, con el archivo donde está. */
const ENLACES_FIJOS = Object.entries(CODIGO_DE_LAS_PANTALLAS).flatMap(([archivo, codigo]) =>
  [...codigo.matchAll(/to="(\/[^"]*)"/g)].map((m) => ({
    archivo: archivo.replace('../', ''),
    destino: m[1],
  })),
)

/**
 * Las pantallas de quien todavía no entró. Van escritas a mano en el JSX de
 * `App.tsx` y no en `RUTAS`, que es solo lo de adentro de la sesión.
 */
const RUTAS_PUBLICAS = [
  '/login',
  '/registro',
  '/olvide-mi-clave',
  '/nueva-clave',
  '/verificar-correo',
  '/boleta',
  // Lo que se acepta al registrarse: el registro y la vitrina las enlazan.
  '/terminos',
  '/privacidad',
  // TODAS LAS DE LA VITRINA (24-11-2026): la tabla de `servidor/metadatos.js`
  // (empresas, descargar la caja, los índices, los rubros, las funciones, las
  // guías...) y la dirección vieja del restaurant, que redirige.
  ...Object.keys(PAGINAS),
  '/restaurantes',
]

/**
 * Las que tampoco van en `RUTAS` porque no son de ningún módulo del negocio:
 * la consola de la plataforma (adentro de la sesión, la decide el backend) y
 * la pasarela simulada del pago con tarjeta (pública, como la de verdad).
 */
const RUTAS_SIN_MODULO = ['/plataforma', '/pago-simulado']

/**
 * La caja instalada: va fuera de `RUTAS` y del menú, con su propio marco, y
 * sus pantallas se declaran adentro de `caja-instalada/CajaInstalada.tsx`.
 */
const RUTAS_DE_LA_CAJA_INSTALADA = ['/caja-instalada', '/caja-instalada/historial', '/caja-instalada/caja', '/caja-instalada/cerrar']

describe('los atajos que las pantallas ofrecen', () => {
  it('ninguno lleva a una dirección que no existe', () => {
    const existen = new Set([...RUTAS.map((r) => r.path), ...RUTAS_PUBLICAS, ...RUTAS_SIN_MODULO, ...RUTAS_DE_LA_CAJA_INSTALADA])
    const rotos = ENLACES_FIJOS
      // La pantalla es lo de antes del `?` y del `#`: `/registro?rubro=botilleria` es
      // la misma pantalla de registro.
      .filter(({ destino }) => !existen.has(destino.split(/[?#]/)[0]))
      .map(({ archivo, destino }) => `${archivo}: ${destino}`)
    expect(rotos).toEqual([])
  })

  it('las rutas sin módulo de la lista existen de verdad en App.tsx', () => {
    // La lista de arriba es a mano: sin esto, podría seguir nombrando una ruta
    // que ya se sacó y el atajo roto pasaría igual.
    const app = CODIGO_DE_LAS_PANTALLAS['../App.tsx'] ?? ''
    for (const ruta of RUTAS_SIN_MODULO) expect(app).toContain(`path="${ruta}"`)
  })

  it('las pantallas de la caja instalada existen de verdad en su router', () => {
    expect(CODIGO_DE_LAS_PANTALLAS['../App.tsx'] ?? '').toContain('path="/caja-instalada/*"')
    const caja = CODIGO_DE_LAS_PANTALLAS['../caja-instalada/CajaInstalada.tsx'] ?? ''
    for (const ruta of RUTAS_DE_LA_CAJA_INSTALADA.slice(1)) {
      expect(caja).toContain(`path="${ruta.replace('/caja-instalada/', '')}"`)
    }
  })

  it('el "Ver todo" del Resumen abre la pestaña de vencimientos de Stock', () => {
    // Es el único camino a los vencimientos que le queda a la persona: en el
    // menú no hay ítem, porque son una pestaña de Stock. Si alguien le cambia
    // el nombre al parámetro, esto se cae antes de que se caiga don Claudio.
    const delResumen = ENLACES_FIJOS.filter((e) => e.archivo.endsWith('Dashboard.tsx')).map(
      (e) => e.destino,
    )
    expect(delResumen).toContain('/inventario?ver=vencimientos')
    expect(vistaDesdeParametro('vencimientos')).toBe('vencer')
  })
})
