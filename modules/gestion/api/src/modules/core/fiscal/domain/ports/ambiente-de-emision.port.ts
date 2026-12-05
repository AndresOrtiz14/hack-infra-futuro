import { AmbienteSii } from '../value-objects/ambiente-sii.vo';

/**
 * EN QUÉ SII ESTÁ PARADA LA PLATAFORMA AHORA MISMO.
 *
 * Hace falta en dos momentos y por el mismo motivo:
 *
 * 1. Al guardar un CAF que llega por archivo. El XML del SII no dice de qué
 *    ambiente viene, así que el único dato honesto es dónde estábamos parados
 *    cuando se subió.
 * 2. Al buscar folios para emitir. Un CAF de certificación no puede aparecer
 *    cuando se está emitiendo de verdad, ni al revés.
 *
 * Es un puerto y no una lectura directa de la variable de entorno porque el
 * dominio no tiene por qué saber que existe SimpleAPI ni cómo se llama su
 * configuración. Lo único que necesita saber es si esto es de verdad o no.
 */
export abstract class AmbienteDeEmisionPort {
  abstract actual(): AmbienteSii;
}
