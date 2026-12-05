import { createRoutesFromElements, matchRoutes } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { PAGINAS } from '../servidor/metadatos.js'
import { RUTAS, rutasDelSitio } from './App'
import { secciones } from './lib/menu'
import { TERMINOS_POR_DEFECTO } from './lib/terminologia'

/**
 * QUIÉN ATIENDE CADA DIRECCIÓN: el sistema o la vitrina.
 *
 * Se le pregunta al mismo router de `App.tsx` (`matchRoutes` es lo que usa
 * `<Routes>` por dentro), con las mismas rutas que arma para cada persona. El
 * sistema se reconoce por el `id` de su marco, el que pide sesión y pone el
 * menú.
 *
 * El 26-11-2026 Danilo tocó Fiado en el menú y le salió la página de la
 * vitrina que vende el fiado: las dos viven en `/fiado`, y con dos rutas
 * iguales el router se queda con la primera.
 */
function quienAtiende(ruta: string, { enLaVitrina }: { enLaVitrina: boolean }) {
  const encontradas = matchRoutes(createRoutesFromElements(rutasDelSitio(enLaVitrina)), ruta)
  if (!encontradas) return 'nadie'
  return encontradas[0].route.id === 'sistema' ? 'sistema' : 'vitrina'
}

/** El que ya entró, o el que está en el subdominio de su negocio. */
const conSesion = { enLaVitrina: false }
/** El que llega a higestio.com sin sesión. */
const sinSesion = { enLaVitrina: true }

const itemsDelMenu = secciones(TERMINOS_POR_DEFECTO).flatMap((s) => s.items)

describe('con sesión, el sistema', () => {
  it('Fiado, en el menú, abre la pantalla del fiado y no la vitrina', () => {
    const fiado = itemsDelMenu.find((i) => i.label === 'Fiado')
    expect(fiado?.to).toBe('/fiado')
    expect(quienAtiende('/fiado', conSesion)).toBe('sistema')
  })

  it('todo ítem del menú abre su pantalla del sistema', () => {
    const aLaVitrina = itemsDelMenu
      .filter((i) => quienAtiende(i.to.split('?')[0], conSesion) !== 'sistema')
      .map((i) => `${i.label} (${i.to})`)
    expect(aLaVitrina).toEqual([])
  })

  it('ninguna pantalla del sistema queda tapada por una página pública', () => {
    // La guardia para la próxima: una página nueva de la vitrina (o una
    // pública cualquiera) con la dirección de una pantalla se cae acá.
    const tapadas = RUTAS.map((r) => r.path).filter((ruta) => quienAtiende(ruta, conSesion) !== 'sistema')
    expect(tapadas).toEqual([])
  })
})

describe('sin sesión, en higestio.com, la vitrina', () => {
  it('/fiado sigue siendo la página que vende el fiado', () => {
    expect(quienAtiende('/fiado', sinSesion)).toBe('vitrina')
  })

  it('la raíz es la portada', () => {
    expect(quienAtiende('/', sinSesion)).toBe('vitrina')
  })

  it('toda página de la vitrina la atiende la vitrina', () => {
    // Las del sitemap: si una cayera en el sistema, Google recibiría la
    // pantalla de iniciar sesión en vez de la página.
    const alSistema = Object.keys(PAGINAS).filter((ruta) => quienAtiende(ruta, sinSesion) !== 'vitrina')
    expect(alSistema).toEqual([])
  })
})
