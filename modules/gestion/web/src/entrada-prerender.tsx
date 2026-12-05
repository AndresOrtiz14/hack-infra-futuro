// Corre en Node en el build, nunca en el navegador: la recarga en caliente no la toca.
/* eslint-disable react-refresh/only-export-components */
import { StrictMode, type ComponentType } from 'react'
import { renderToString } from 'react-dom/server'
import { StaticRouter } from 'react-router-dom'
import { Landing } from './pages/Landing'
import { Terminos } from './pages/Terminos'
import { Privacidad } from './pages/Privacidad'
import { Empresas } from './pages/Empresas'
import { Restaurantes } from './pages/Restaurantes'
import { Descargar } from './pages/Descargar'
import { PaginaDeRubro } from './pages/PaginasDeRubro'
import { PaginaDeFuncion } from './pages/PaginasDeFuncion'
import { PaginaDeGuia } from './pages/PaginasDeGuia'
import { PaginaDeHerramienta } from './pages/PaginasDeHerramienta'
import { Convenios, IndiceDeGuias, IndiceDeHerramientas, IndiceDeRubros, IndiceDelProducto, Precios, QuienesSomos } from './pages/PaginasDeLaVitrina'
import { PAGINAS, PAGINAS_PRERENDERIZADAS as ARCHIVOS_PRERENDERIZADOS } from '../servidor/metadatos.js'
import { PaginaPublica } from './paginas-publicas'

/**
 * LA ENTRADA DEL PRERENDERIZADO: dibuja en el build, con Node, las páginas que
 * Google, WhatsApp y los buscadores de IA tienen que poder leer sin ejecutar
 * JavaScript. La usa `scripts/prerender.mjs` (después de
 * `vite build --ssr src/entrada-prerender.tsx --outDir dist-ssr`).
 *
 * Las páginas se importan directo y no con `lazy`: acá no hay nada que
 * esperar. Van dentro de la MISMA envoltura que les pone `App.tsx`, para que
 * el navegador hidrate este HTML en vez de tirarlo y volver a dibujarlo.
 *
 * Ninguna usa la sesión: son las mismas para todos los que no
 * han entrado. El que ya entró no hidrata esto (ver `main.tsx`).
 */
/** Una página de contenido, con su ruta ya puesta. */
const conRuta = (Pagina: ComponentType<{ ruta: string }>, ruta: string): ComponentType => {
  const ConRuta = () => <Pagina ruta={ruta} />
  return ConRuta
}

/** Las páginas con pieza propia. */
const FIJAS: Record<string, ComponentType> = {
  '/': Landing,
  '/terminos': Terminos,
  '/privacidad': Privacidad,
  '/empresas': Empresas,
  '/descargar': Descargar,
  '/rubros': IndiceDeRubros,
  '/producto': IndiceDelProducto,
  '/precios': Precios,
  '/guias': IndiceDeGuias,
  '/herramientas': IndiceDeHerramientas,
  '/convenios': Convenios,
  '/quienes-somos': QuienesSomos,
  '/sistema-para-restaurantes': Restaurantes,
}

/** Las de contenido: una pieza por grupo, y la ruta dice qué texto lleva. */
const DEL_GRUPO = { rubros: PaginaDeRubro, funciones: PaginaDeFuncion, guias: PaginaDeGuia, herramientas: PaginaDeHerramienta } as const

function componenteDe(ruta: string): ComponentType {
  if (Object.hasOwn(FIJAS, ruta)) return FIJAS[ruta]
  const grupo = PAGINAS[ruta]?.grupo
  if (grupo === undefined) throw new Error(`entrada-prerender: ${ruta} se prerenderiza y no tiene pieza`)
  return conRuta(DEL_GRUPO[grupo], ruta)
}

// Las mismas, en el mismo orden, que `PAGINAS_PRERENDERIZADAS` de
// `servidor/metadatos.js`: una página nueva se agrega allá y acá sale sola.
const PAGINAS_PRERENDERIZADAS: Record<string, ComponentType> = Object.fromEntries(
  Object.keys(ARCHIVOS_PRERENDERIZADOS).map((ruta) => [ruta, componenteDe(ruta)]),
)

export const RUTAS_PRERENDERIZADAS = Object.keys(PAGINAS_PRERENDERIZADAS)

/** El HTML de una página, para meterlo dentro de `<div id="root">`. */
export function render(ruta: string): string {
  const Pagina = Object.hasOwn(PAGINAS_PRERENDERIZADAS, ruta) ? PAGINAS_PRERENDERIZADAS[ruta] : undefined
  if (Pagina === undefined) throw new Error(`No se prerenderiza ${ruta}`)
  return renderToString(
    <StrictMode>
      <StaticRouter location={ruta}>
        <PaginaPublica>
          <Pagina />
        </PaginaPublica>
      </StaticRouter>
    </StrictMode>,
  )
}

// Los datos de los datos estructurados de la portada salen de las mismas
// constantes que dibujan la vitrina y los términos: si cambia un precio, cambia
// en los dos lados.
export { PLANES_DE_LA_VITRINA } from './lib/landing'
export { PROVEEDOR } from './lib/textos-legales'
export { CORREO_DE_SOPORTE } from './lib/soporte'
