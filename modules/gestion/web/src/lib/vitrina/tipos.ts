/**
 * EL MOLDE DE LAS PÁGINAS DE CONTENIDO de la vitrina (24-11-2026): los rubros,
 * las funciones, las guías del SII y las planillas gratis de /herramientas.
 *
 * HiGestio se presenta como un software de gestión integral para pymes. La
 * portada lleva esa búsqueda, y cada rubro, cada función y cada duda del SII
 * tiene su propia página, porque una página solo gana UNA búsqueda. Todas se
 * dibujan con la misma pieza (`components/PaginaDeContenido.tsx`) y solo
 * cambia el texto, que vive en `rubros.ts`, `funciones.ts` y `guias.ts`.
 *
 * El título y la descripción para Google NO van acá: van en
 * `servidor/metadatos.js`, que lee también el servidor antes de que corra
 * nada. Lo que va acá es lo que se lee en la página.
 *
 * LAS REGLAS DEL TEXTO las vigila `contenido.test.ts`: tuteo chileno, sin
 * guiones largos ni emojis, sin teléfonos, y sin prometer nada que el sistema
 * no haga. Cada promesa tiene que poder mostrarse en el sistema hoy.
 */

import type { CodigoDePlanilla } from './planillas'
import type { CodigoDeVideo } from './videos'

/** Las pantallas del sistema que ya están fotografiadas en `public/vitrina`. */
export type CodigoDePantalla =
  | 'mostrador'
  | 'mostrador-cuenta'
  | 'ventas'
  | 'stock'
  | 'caja'
  | 'fiado'
  | 'compras'
  | 'reportes'
  | 'caja-instalada'
  | 'restaurant-salon'
  | 'restaurant-pedido'
  | 'restaurant-caja'
  | 'restaurant-cierre'
  | 'restaurant-cobro-celular'

/**
 * Lo que acompaña un bloque de texto: una pantalla del sistema, un video corto
 * del sistema andando (sin sonido, en bucle) o la boleta impresa.
 */
export type Visual = { tipo: 'pantalla'; codigo: CodigoDePantalla } | { tipo: 'video'; codigo: CodigoDeVideo } | { tipo: 'boleta' }

/** Una tabla chica: las filas tienen tantas celdas como encabezados. */
export interface Tabla {
  encabezados: string[]
  filas: string[][]
}

/** Una sección de la página: un título (h2) y lo que dice. */
export interface Seccion {
  /** El h2. Corto, con punto final como en la portada ("Cobras y la boleta sale al SII."). */
  titulo: string
  /** Párrafos cortos, de dos a cuatro oraciones. */
  parrafos: string[]
  /** Renglones sueltos, sin tildes ni viñetas de adorno. */
  lista?: string[]
  /** Pasos en orden (se numeran). Para las guías. */
  pasos?: string[]
  tabla?: Tabla
  /** Solo en rubros y funciones: va al lado del texto, alternando lados. */
  visual?: Visual
}

export interface Pregunta {
  pregunta: string
  respuesta: string
}

/** Una fuente de una guía: la norma o la página oficial, con su dirección. */
export interface Fuente {
  texto: string
  url: string
}

/**
 * LA PLANILLA DE UNA HERRAMIENTA: cuál se baja y cómo se ve llena, para
 * dibujarla al lado del titular. La vista es de mentira (datos de ejemplo),
 * pero sus títulos tienen que estar en la planilla: lo revisa
 * `contenido.test.ts`.
 */
export interface PlanillaDeLaPagina {
  codigo: CodigoDePlanilla
  vista: {
    /** La hoja que se muestra, una de las de la planilla. */
    hoja: string
    /** Vacío si la hoja no lleva encabezados (el cuadre del día: cada renglón dice qué es). */
    encabezados: string[]
    filas: string[][]
    /** Las columnas (desde 0) que se calculan solas: van sin el amarillo de lo que se escribe. */
    columnasCalculadas?: number[]
    /** Las filas (desde 0) que se calculan solas. */
    filasCalculadas?: number[]
  }
}

export interface PaginaDeContenido {
  /** La misma ruta que en `servidor/metadatos.js`. */
  ruta: string
  /** El titular de la página (h1). */
  h1: string
  /** La frase bajo el titular. */
  bajada: string
  /**
   * La acción principal. En HiGestio, la prueba (`enlaceAlRegistro`, con el
   * rubro cuando corresponde). En las de restaurant y cafetería,
   * crear el restaurant (`ENLACE_DEL_RESTAURANT`). En las herramientas lo
   * principal es bajar la planilla, y la prueba va al final.
   */
  accion: { texto: string; a: string }
  /** Lo que se ve al lado del titular. Las guías no llevan. */
  visual?: Visual
  secciones: Seccion[]
  /** Se ven todas abiertas: ninguna respuesta escondida. */
  preguntas: Pregunta[]
  /** Rutas de otras páginas de la tabla, que se enlazan al final con su nombre. */
  relacionadas: string[]
  /**
   * El precio que se muestra: el plan único de HiGestio, con sus adicionales,
   * o el del restaurant. Sin esto, la página no muestra precio. Hasta el
   * 25-11-2026 se elegía entre Inicio y Pyme; desde que hay un solo plan, toda
   * página de HiGestio muestra el mismo.
   */
  plan?: 'higestio' | 'restaurant'
  /** Solo guías: la fecha en que se revisó contra la norma, 'dd-mm-aaaa'. */
  revisada?: string
  /** Solo guías: de dónde sale lo que dice. */
  fuentes?: Fuente[]
  /**
   * Guías y herramientas: el recuadro que cuenta cómo lo resuelve HiGestio,
   * con la prueba (`accion`). En las herramientas lleva además lo que cambia
   * (`lista`) y la página de la función que hace lo mismo (`pagina`).
   */
  conHigestio?: { titulo: string; texto: string; lista?: string[]; pagina?: string }
  /** Solo herramientas: la planilla que se baja. */
  planilla?: PlanillaDeLaPagina
}
