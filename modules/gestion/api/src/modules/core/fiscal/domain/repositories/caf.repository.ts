import { Caf } from '../entities/caf.entity';
import { Folio } from '../value-objects/folio.vo';
import { TipoDte } from '../value-objects/tipo-dte.vo';

/**
 * Puerto de persistencia del CAF. `cafVigentePara` es el insumo del timbrado:
 * la implementación devuelve un CAF del tipo pedido que a `hoy` no esté vencido
 * ni agotado (o null si no hay: hay que solicitar un CAF nuevo al SII).
 */
export abstract class CafRepository {
  abstract guardar(caf: Caf): Promise<void>;

  /**
   * Guarda un CAF RECIÉN CARGADO, una sola vez (P5): si ese mismo lote —mismo
   * tipo, mismo ambiente, mismo rango— ya estaba cargado, devuelve el que ya
   * estaba (con su contador de folios como esté) en vez de crear otro con el
   * contador en cero.
   *
   * Existe porque un CAF es un documento del SII con identidad propia, y el
   * doble clic en "Subir" (la respuesta tarda, el comerciante vuelve a
   * apretar) creaba dos lotes idénticos con saldo completo: el segundo volvía
   * a entregar los folios del primero desde el folio 1 — cada folio del rango
   * en DOS documentos distintos ante el SII. El adapter real se apoya en el
   * índice único de `cafs` (migración 1785426000000) con INSERT .. ON CONFLICT
   * DO NOTHING + relectura, no en preguntar-y-después-escribir.
   */
  abstract guardarNuevo(caf: Caf): Promise<{ caf: Caf; yaEstaba: boolean }>;

  /**
   * Persiste SOLO el peldaño de alerta de vencimiento (RN-11), nada más (P2).
   *
   * Existe porque el proceso de vencimientos trabaja sobre una FOTO del CAF
   * (`listar()` sin lock) mientras el mostrador sigue vendiendo. Guardar el
   * agregado entero desde esa foto escribía también `ultimo_folio_asignado`
   * con el valor viejo: el contador retrocedía tantos folios como boletas se
   * hubieran hecho en el medio, y las siguientes salían con folios YA usados,
   * ya timbrados y ya entregados — dos boletas con el mismo folio ante el SII.
   * El disparador realista es el botón de administración (POST
   * /fiscal/procesos/evaluar-vencimientos), que se aprieta en horario de
   * venta; el cron corre a medianoche.
   *
   * El contador tiene un solo camino de escritura: la asignación bajo lock
   * (`asignarFolioAtomico`). La alerta tiene el suyo: este.
   */
  abstract guardarAlertaVencimiento(caf: Caf): Promise<void>;
  /** Retorna todos los CAFs almacenados (para revisión de vencimientos y folios disponibles) */
  abstract listar(): Promise<Caf[]>;
  /** CAF utilizable (no vencido a `hoy`, con folios) para el tipo de DTE, o null. */
  abstract cafVigentePara(tipoDte: TipoDte, hoy: Date): Promise<Caf | null>;
  /** El CAF del ambiente actual cuyo rango incluye al folio dado para este tipo de DTE, o null si no hay. */
  abstract cafParaFolio(tipoDte: TipoDte, folio: Folio): Promise<Caf | null>;

  /**
   * Track F5: lee-el-CAF-vigente + asigna el siguiente folio + guarda, TODO
   * dentro de UNA transacción con lock de fila (`SELECT ... FOR UPDATE` en el
   * adapter TypeORM), para que dos emisiones concurrentes del mismo tipo de
   * DTE nunca reciban el mismo folio. `cafVigentePara` + `asignarSiguienteFolio`
   * + `guardar` por separado (como hace `EmitirDteParaVentaUseCase` fuera de
   * este método) NO es atómico: dos llamadas concurrentes pueden leer el mismo
   * `ultimoFolioAsignado` antes de que ninguna de las dos escriba. Lanza
   * `SinCafVigenteException`-equivalente devolviendo `null` si no hay CAF
   * vigente (el caller decide la excepción, igual que con `cafVigentePara`).
   */
  abstract asignarFolioAtomico(tipoDte: TipoDte, hoy: Date): Promise<{ caf: Caf; folio: Folio } | null>;

  /**
   * ¿OTRO NEGOCIO YA TIENE ESTOS FOLIOS? (01-12-2026, hallazgo F1.2). Un lote
   * de OTRO negocio del mismo RUT del archivo, tipo y ambiente, con un rango
   * que se cruza con el de `caf`; devuelve su rango o null. Es la única
   * consulta que mira fuera del negocio activo, y no devuelve nada de quién es.
   */
  abstract loteDeOtroNegocio(caf: Caf, rutEmisor: string): Promise<{ desde: number; hasta: number } | null>;
}

/** Token para el futuro DI de Nest. */

