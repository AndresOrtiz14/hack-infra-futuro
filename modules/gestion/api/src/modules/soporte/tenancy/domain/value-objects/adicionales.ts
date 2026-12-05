/**
 * LO QUE EL NEGOCIO SUMA AL PLAN (08-11-2026): sucursales, personas sueltas y
 * packs de 3 personas. Son cantidades, no montos: lo que cuestan y lo que dan
 * es política comercial y vive en application.
 */
export interface Adicionales {
  sucursales: number;
  usuarios: number;
  packs: number;
}

export const SIN_ADICIONALES: Adicionales = Object.freeze({ sucursales: 0, usuarios: 0, packs: 0 });

/** Flow no acepta más de 999 de un ítem en una suscripción. */
export const MAXIMO_DE_UN_ADICIONAL = 999;

export function adicionalesValidos(a: Adicionales): boolean {
  return [a.sucursales, a.usuarios, a.packs].every(
    (n) => Number.isInteger(n) && n >= 0 && n <= MAXIMO_DE_UN_ADICIONAL,
  );
}
