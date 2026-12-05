/**
 * CONFIRMAR ESCRIBIENDO UNA PALABRA (29-11-2026), para lo que un clic de más
 * deja mal por mucho tiempo (ver `useConfirmar`, la opción `escribir`).
 * Lo escrito vale sin importar mayúsculas ni espacios de más.
 */
export function escribioLaPalabra(escrito: string, palabra: string): boolean {
  return escrito.trim().toLocaleUpperCase('es-CL') === palabra.toLocaleUpperCase('es-CL')
}
