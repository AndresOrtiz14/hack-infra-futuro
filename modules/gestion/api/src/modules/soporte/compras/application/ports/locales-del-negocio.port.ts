/** Los locales del negocio, visto desde compras: para validar el que se elige desde "Todos los locales". */
export abstract class LocalesDelNegocioPort {
  /** `true` si el local es del negocio y está abierto. */
  abstract estaAbierto(sucursalId: string): Promise<boolean>;
}
