/** El agente de un local, como lo conoce el servidor: solo su llave pública de cobros. */
export interface AgenteDelLocal {
  sucursalId: string;
  /** El id que el agente se inventa la primera vez (`/identidad`), para saber si es el mismo. */
  agenteId: string | null;
  /** La llave pública Ed25519 con que se revisan sus constancias, 32 bytes en base64. */
  llaveCobros: string;
  guardadoEn: Date;
}

/** Uno por local: guardar pisa el que había, porque el último emparejado es el que firma hoy. */
export abstract class AgentesDelLocalRepository {
  abstract delLocal(sucursalId: string): Promise<AgenteDelLocal | null>;
  abstract guardar(agente: AgenteDelLocal & { guardadoPor: string | null }): Promise<void>;
}
