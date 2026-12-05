import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DocumentoTributario } from '../entities/documento-tributario.entity';
import { SobreEnvio } from '../entities/sobre-envio.entity';

/**
 * Puerto de persistencia del sobre de envío (Track G2). El cron de veredictos
 * lee `pendientesDeConsulta` (lectura local, gratis): si no hay sobres cuya
 * próxima consulta ya venció, la corrida no le pega al proveedor.
 */
export abstract class SobreEnvioRepository {
  abstract guardar(sobre: SobreEnvio): Promise<void>;
  abstract buscarPorId(id: UniqueEntityId): Promise<SobreEnvio | null>;

  /**
   * Persiste el sobre recién enviado JUNTO con sus DTEs (que acaban de pasar a
   * 'enviado' con este sobre) en UNA transacción. Sin esta atomicidad, un
   * crash entre "guardar sobre" y "marcar DTEs" dejaría DTEs 'timbrado' que la
   * corrida siguiente metería en un SEGUNDO sobre: mismo folio en dos envíos
   * al SII. Los eventos de dominio pendientes de los DTEs van al outbox en la
   * misma transacción (mismo contrato que `DocumentoTributarioRepository.guardar`).
   */
  abstract guardarConDocumentos(sobre: SobreEnvio, documentos: DocumentoTributario[]): Promise<void>;

  /** Sobres 'enviado' cuya `proximaConsultaEn` ya venció a `ahora` (más viejos primero). */
  abstract pendientesDeConsulta(ahora: Date): Promise<SobreEnvio[]>;

  /**
   * TOMA EL SOBRE PARA CONSULTARLO, o `null` si ya no está para consultar
   * (hallazgo F4.11 del ciclo fiscal del 01-12). En una sola sentencia: si
   * sigue 'enviado' con la consulta vencida a `ahora`, corre su próxima
   * consulta a `hasta` y lo devuelve leído de nuevo. Dos corridas a la vez (el
   * cron y el botón, o dos servidores) leían la misma lista y le preguntaban
   * dos veces al SII por el mismo sobre, con los eventos del veredicto
   * repetidos; ahora la segunda encuentra la consulta corrida y lo salta.
   *
   * `hasta` es el plazo del candado: si el proceso muere a medio consultar,
   * el sobre se vuelve a tomar cuando vence, como cualquier "en proceso".
   */
  abstract reclamarParaConsulta(id: UniqueEntityId, ahora: Date, hasta: Date): Promise<SobreEnvio | null>;

  /**
   * Los sobres 'enviando' cuyo intento empezó en o antes de `limite`: el
   * proceso murió entre subir el archivo y anotar la respuesta, y nadie sabe
   * si el SII lo recibió.
   *
   * Existe porque esa constancia no la leía NADIE: el estado 'enviando' se
   * escribía y ahí quedaba. Los documentos del sobre volvían solos a la cola
   * al vencer el TTL del reclamo y la corrida siguiente los mandaba de nuevo
   * —los mismos folios, en un sobre nuevo, a los cinco minutos y sin que nadie
   * se enterara—, mientras el sobre fantasma quedaba huérfano sin que nadie
   * consultara su veredicto. Mismo patrón que `atascadosEnEnvio` del RCOF.
   */
  abstract atascadosEnEnvio(limite: Date): Promise<SobreEnvio[]>;
}
