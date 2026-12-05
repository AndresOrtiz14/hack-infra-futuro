import { ModoDePasarela } from './cobro-del-plan.port';

/**
 * Lo que la consola de la plataforma muestra al probar la pasarela. Los nombres
 * son los del módulo del cobro (`DiagnosticoDeLaPasarela`): esto es la copia
 * que tenancy conoce, para no importar suscripciones desde la aplicación.
 */
export interface ComoQuedoLaPasarela {
  pasarela: ModoDePasarela;
  /** `null` cuando no hay llaves que comprobar (apagada o simulada). */
  llavesFirman: boolean | null;
  ambiente: 'sandbox' | 'produccion' | null;
  /** En palabras, qué contestó. NUNCA lleva las llaves ni parte de ellas. */
  detalle: string;
}

/**
 * PROBAR LA PASARELA SIN COBRARLE A NADIE, visto desde la consola (O4).
 *
 * Es de solo lectura: no crea clientes, no crea planes y no cobra. Lo cumple
 * el módulo del cobro con tarjeta, que es el único que sabe hablar con Flow.
 */
export abstract class ComprobacionDeLaPasarelaPort {
  abstract comprobar(): Promise<ComoQuedoLaPasarela>;
}
