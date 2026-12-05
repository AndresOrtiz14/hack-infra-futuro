import { ComprobacionDeLaPasarela, NombreDePasarela, PasarelaDeCobroPort } from './ports/pasarela-de-cobro.port';

/** Lo que la consola de la plataforma muestra al apretar "Probar la pasarela". */
export interface DiagnosticoDeLaPasarela extends ComprobacionDeLaPasarela {
  /** Con qué se está cobrando hoy: `flow`, `simulada` o `apagada`. */
  pasarela: NombreDePasarela;
}

/**
 * SI LA PASARELA QUEDÓ BIEN CONFIGURADA, SIN COBRARLE A NADIE (O3).
 *
 * El día que se pongan las llaves de Flow en producción, la única manera de
 * saber si quedaron bien era que un cliente intentara pagar: con la firma mal,
 * el primero se encontraba con un error. Esto pregunta lo mismo antes, de solo
 * lectura: no crea clientes, no crea planes y no cobra.
 *
 * NUNCA DEVUELVE LAS LLAVES NI PARTE DE ELLAS, y tampoco las escribe en el log:
 * lo que sale es el modo, el ambiente y si la firma fue aceptada.
 */
export class ComprobarLaPasarelaUseCase {
  constructor(private readonly pasarela: PasarelaDeCobroPort) {}

  async execute(): Promise<DiagnosticoDeLaPasarela> {
    const comprobacion = await this.pasarela.comprobarLlaves();
    return { pasarela: this.pasarela.nombre, ...comprobacion };
  }
}
