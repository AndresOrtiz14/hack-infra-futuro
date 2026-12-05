/** Deja el teléfono chileno como +56912345678, o null si no lo es. */
export function normalizarTelefono(entrada: string): string | null {
  const digitos = entrada.replace(/\D/g, '');
  const nacional = digitos.startsWith('56') ? digitos.slice(2) : digitos;
  return /^9\d{8}$/.test(nacional) ? `+56${nacional}` : null;
}
