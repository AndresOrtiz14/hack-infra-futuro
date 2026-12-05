import { BASE_DE_FLOW, CredencialesDeFlow } from '../configuracion/configuracion-de-pasarela';
import { ParametroFlow, firmarParametrosFlow } from './firma-flow';

/** Cuánto se espera a Flow antes de darlo por caído. */
const ESPERA_MAXIMA_MS = 15_000;

/**
 * Flow no contestó lo esperado.
 *
 * `status` es el HTTP de la respuesta, o `null` si ni siquiera hubo respuesta
 * (red, tiempo agotado). El mensaje NUNCA lleva la dirección llamada ni los
 * parámetros: en un GET la firma y la apiKey viajan en la dirección.
 */
export class ErrorDeFlow extends Error {
  constructor(
    readonly servicio: string,
    readonly status: number | null,
    readonly codigoDeFlow: number | null,
    mensaje: string,
  ) {
    super(`Flow ${servicio}: ${status === null ? 'sin respuesta' : `HTTP ${status}`}${codigoDeFlow === null ? '' : ` código ${codigoDeFlow}`}: ${mensaje}`);
    this.name = 'ErrorDeFlow';
  }

  /**
   * Flow contestó y dijo que no. La documentación declara dos: 400 "error del
   * Api" y 401 "error de negocio", los dos con `{ code, message }`.
   */
  get esRechazo(): boolean {
    return this.status === 400 || this.status === 401;
  }
}

/**
 * EL CLIENTE HTTP DE FLOW (https://developers.flow.cl/api).
 *
 * Todo llamado lleva la `apiKey` y la firma `s` de todos los demás parámetros
 * (ver `firma-flow.ts`). Los GET mandan los parámetros en la dirección; los
 * POST, como formulario (`application/x-www-form-urlencoded`), que es lo que
 * declara la especificación de cada servicio.
 *
 * La base sale de `FLOW_AMBIENTE`: sandbox por defecto, producción solo si se
 * pide.
 */
export class ClienteFlow {
  private readonly base: string;

  constructor(private readonly credenciales: CredencialesDeFlow) {
    this.base = BASE_DE_FLOW[credenciales.ambiente];
  }

  /** Contra qué Flow se está hablando. Nunca expone las llaves, solo el ambiente. */
  get ambiente(): CredencialesDeFlow['ambiente'] {
    return this.credenciales.ambiente;
  }

  get(servicio: string, parametros: Record<string, ParametroFlow>): Promise<Record<string, unknown>> {
    const consulta = new URLSearchParams(this.firmados(parametros)).toString();
    return this.llamar(servicio, `${this.base}/${servicio}?${consulta}`, { method: 'GET' });
  }

  post(servicio: string, parametros: Record<string, ParametroFlow>): Promise<Record<string, unknown>> {
    return this.llamar(servicio, `${this.base}/${servicio}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(this.firmados(parametros)).toString(),
    });
  }

  private firmados(parametros: Record<string, ParametroFlow>): Record<string, string> {
    const conApiKey: Record<string, ParametroFlow> = { ...parametros, apiKey: this.credenciales.apiKey };
    const firma = firmarParametrosFlow(conApiKey, this.credenciales.secretKey);
    const salida: Record<string, string> = {};
    for (const [nombre, valor] of Object.entries(conApiKey)) {
      salida[nombre] = String(valor);
    }
    salida.s = firma;
    return salida;
  }

  private async llamar(servicio: string, url: string, init: RequestInit): Promise<Record<string, unknown>> {
    let respuesta: Response;
    try {
      respuesta = await fetch(url, { ...init, signal: AbortSignal.timeout(ESPERA_MAXIMA_MS) });
    } catch (error) {
      throw new ErrorDeFlow(servicio, null, null, error instanceof Error ? error.message : String(error));
    }

    const texto = await respuesta.text();
    const cuerpo = comoObjeto(texto);

    if (!respuesta.ok) {
      const codigo = typeof cuerpo?.code === 'number' ? cuerpo.code : null;
      const mensaje = typeof cuerpo?.message === 'string' ? cuerpo.message : texto.slice(0, 200);
      throw new ErrorDeFlow(servicio, respuesta.status, codigo, mensaje);
    }
    if (cuerpo === null) {
      throw new ErrorDeFlow(servicio, respuesta.status, null, 'la respuesta no es un objeto JSON');
    }
    return cuerpo;
  }
}

function comoObjeto(texto: string): Record<string, unknown> | null {
  try {
    const valor: unknown = JSON.parse(texto);
    return typeof valor === 'object' && valor !== null && !Array.isArray(valor)
      ? (valor as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
