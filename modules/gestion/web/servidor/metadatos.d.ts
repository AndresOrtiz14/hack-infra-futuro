/** Los tipos de `metadatos.js`, para que las páginas lo importen desde TypeScript. */

/** Los grupos de páginas de contenido: su texto vive en `src/lib/vitrina/<grupo>.ts`. */
export type GrupoDeContenido = 'rubros' | 'funciones' | 'guias' | 'herramientas'

export interface CabezaDeLaPagina {
  readonly titulo: string
  readonly ogTitulo: string
  readonly descripcion: string
  /** Solo las páginas de contenido: de qué grupo son. */
  readonly grupo?: GrupoDeContenido
  /** Solo las páginas de contenido: como se llaman en el menú, las migas y los enlaces. */
  readonly nombre?: string
}

export declare const ORIGEN_CANONICO: string
export declare const TITULO_DEL_CASCARON: string
export declare const TITULO_DEL_CASCARON_HTML: string
export declare const IMAGEN_PARA_COMPARTIR: string
export declare const PAGINAS: Readonly<Record<string, CabezaDeLaPagina>>

export declare function rutasDelGrupo(grupo: GrupoDeContenido): string[]

export declare function escaparHtml(texto: string): string
export declare function cabezaHtml(ruta: string): string
export declare function cascaronConCabeza(html: string, ruta: string): string | null

export declare const PAGINAS_PRERENDERIZADAS: Readonly<Record<string, string>>

export interface DatosDeLaPortada {
  planes: ReadonlyArray<{ nombre: string; precio: number; precioAnual?: number }>
  proveedor: { razonSocial: string; rut: string; domicilio: string }
  correo: string
}
export declare function jsonLdDeLaPortada(datos: DatosDeLaPortada): Record<string, unknown>
export declare function scriptJsonLd(datos: unknown): string
