/**
 * El Consumidor Final del negocio: el cliente de la boleta de mostrador, que
 * se siembra al crear la empresa. Vive en clientes, así que se pide por puerto.
 */
export abstract class ConsumidorFinalPort {
  /** `null` si el negocio todavía no lo tiene. */
  abstract idDelNegocio(): Promise<string | null>;
}
