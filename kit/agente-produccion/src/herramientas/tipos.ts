// Contrato de una herramienta. Toda herramienta del agente se define UNA vez con este tipo
// y se expone por tres superficies (agente propio, MCP, webhook) pasando siempre por politicas.ejecutar().
// Resultado y Evento siguen shared/CONTRATOS.md del repo (formato común de herramientas y trace).
import * as z from 'zod';

/**
 * lectura      consulta sin efectos (libre)
 * escritura    cambia algo, reversible o acotado (límites en código; sobre el límite pide aprobación)
 * irreversible plata que sale, anulaciones, envíos masivos, borrar (SIEMPRE aprobación humana)
 */
export type Riesgo = 'lectura' | 'escritura' | 'irreversible';

export type Contexto = {
  sessionId: string;                  // junta todo lo de una conversación (trace y auditoría)
  origen: 'agente' | 'mcp' | 'webhook' | 'humano' | 'eval';
  aprobadoPor?: string;               // lo llena politicas.resolver(); nunca el modelo
  mock: boolean;                      // USE_MOCKS=1: respuestas grabadas, ningún sistema externo (D-004)
};

/** Resultado de una herramienta o integración (shared/CONTRATOS.md) + `texto`, que es lo que lee el modelo. */
export type Resultado = {
  ok: boolean;
  data?: Record<string, unknown>;
  error?: string;                     // mensaje legible, si no ok
  source: string;                     // de dónde vino: payku, mindicador, mock, politicas…
  ms: number;
  texto: string;
};

/** Lo que devuelve run(): politicas.ejecutar() completa source y ms. */
export type Salida = { texto: string; data?: Record<string, unknown>; error?: string; source?: string };

/** Evento de trace (shared/CONTRATOS.md): lo que la interfaz muestra del agente trabajando. */
export type Evento = { t: string; kind: 'tool_call' | 'tool_result' | 'llm' | 'error'; name: string; detail: Record<string, unknown> };

export type Herramienta<S extends z.ZodObject = z.ZodObject> = {
  nombre: string;                     // snake_case, verbo + objeto: crear_link_de_pago
  descripcion: string;                // qué hace y CUÁNDO usarla (el gate exige 40+ caracteres)
  riesgo: Riesgo;
  source: string;                     // sistema real que toca: payku, mindicador, croma…
  inputSchema: S;                     // cada parámetro con .describe() (el gate lo revisa)
  timeoutMs?: number;                 // por defecto 15 s
  /** Devuelve un motivo si estos argumentos superan un límite y requieren aprobación humana. */
  sobreLimite?: (args: z.infer<S>) => string | null;
  /** Llave de idempotencia: la misma intención no se ejecuta dos veces. */
  idempotencia?: (args: z.infer<S>, ctx: Contexto) => string;
  run: (args: z.infer<S>, ctx: Contexto & { signal: AbortSignal }) => Promise<Salida>;
};

export const definir = <S extends z.ZodObject>(h: Herramienta<S>): Herramienta => h as unknown as Herramienta;
