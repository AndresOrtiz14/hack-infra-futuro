/** Los locales del negocio, para no colgar una máquina de uno que no existe. */
export abstract class LocalesDelNegocioPort {
  /** ¿Es un local abierto de este negocio? */
  abstract existeAbierto(sucursalId: string): Promise<boolean>;
}
