/**
 * LO QUE FIRMÓ EL SII EN UN ARCHIVO DE FOLIOS (01-12-2026).
 *
 * Un archivo de folios (CAF) trae la autorización (`<DA>`) y la firma del SII
 * sobre ella (`<FRMA>`). La firma cubre SOLO el `<DA>`: lo que esté afuera lo
 * pudo escribir cualquiera. Antes el rango, el RUT, la fecha, el tipo y la
 * llave del SII (`<IDK>`) se leían de la primera etiqueta que apareciera en el
 * archivo, así que a un archivo real de 20 folios se le agregaban etiquetas
 * falsas adelante y la firma seguía validando (miraba el `<DA>`) mientras el
 * sistema cargaba 500.000 folios.
 *
 * Por eso todos los datos del archivo se leen de acá, del mismo `<DA>` que se
 * revisa. Un archivo con más de un `<DA>` no se lee: el del SII trae uno.
 */
export function autorizacionDelCaf(xml: string): string | null {
  if ((xml.match(/<DA\b/g) ?? []).length !== 1) return null;
  return /<DA>[\s\S]*?<\/DA>/.exec(xml)?.[0] ?? null;
}

/** El texto de una etiqueta de la autorización (`RE`, `TD`, `D`, `H`, `FA`, `IDK`...), sin espacios alrededor. */
export function datoDeLaAutorizacion(autorizacion: string, etiqueta: string): string | undefined {
  return new RegExp(`<${etiqueta}>([^<]*)</${etiqueta}>`).exec(autorizacion)?.[1]?.trim();
}
