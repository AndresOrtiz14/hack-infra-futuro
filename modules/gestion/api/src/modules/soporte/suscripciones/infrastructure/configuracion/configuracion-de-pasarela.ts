import { NombreDePasarela } from '../../application/ports/pasarela-de-cobro.port';

/** Los tres modos que el sistema sabe cablear (O3-RF1). */
export const MODOS_DE_PASARELA: readonly NombreDePasarela[] = ['flow', 'simulada', 'apagada'];

export type AmbienteFlow = 'sandbox' | 'produccion';

/** Las dos direcciones de la API de Flow (https://developers.flow.cl/api, "Acceso al API"). */
export const BASE_DE_FLOW: Readonly<Record<AmbienteFlow, string>> = {
  sandbox: 'https://sandbox.flow.cl/api',
  produccion: 'https://www.flow.cl/api',
};

/** Dónde vive la API cuando nadie dijo otra cosa: la de desarrollo, con su prefijo. */
const API_URL_PUBLICA_POR_DEFECTO = 'http://localhost:3220/api';

/** El dominio de los negocios: cada uno entra por `su-subdominio.higestio.com`. */
const DOMINIO_DE_LOS_NEGOCIOS = 'higestio.com';

/**
 * CON QUÉ PASARELA SE COBRA, O NO SE ARRANCA.
 *
 * Mismo criterio que `FISCAL_MODO` (`main-config.ts`): un valor que no esté en
 * la lista no arranca, en ningún entorno, porque un typo tiene que verse al
 * desplegar y no el día del primer cobro.
 *
 * Sin variable: `apagada` en producción (no hay cuenta en Flow todavía, D2) y
 * `simulada` fuera de ella, que es lo que hace andar el desarrollo y las
 * pruebas sin configurar nada.
 */
export function modoDePasarela(entorno: NodeJS.ProcessEnv = process.env): NombreDePasarela {
  const configurado = (entorno.PASARELA_MODO ?? '').trim();
  if (configurado === '') {
    return entorno.NODE_ENV === 'production' ? 'apagada' : 'simulada';
  }
  if (!(MODOS_DE_PASARELA as readonly string[]).includes(configurado)) {
    throw new Error(
      `PASARELA_MODO="${configurado}" no es un modo válido. Los modos son: ${MODOS_DE_PASARELA.join(', ')}.`,
    );
  }
  return configurado as NombreDePasarela;
}

/**
 * Si existen los endpoints de la pasarela simulada (aprobar y rechazar).
 *
 * No lanza: se lee al armar el módulo, antes de que el arranque valide la
 * configuración, y un valor inválido ya lo va a reportar `exigirConfiguracionDePasarela`.
 */
export function pasarelaSimuladaHabilitada(entorno: NodeJS.ProcessEnv = process.env): boolean {
  try {
    return modoDePasarela(entorno) === 'simulada';
  } catch {
    return false;
  }
}

export function ambienteDeFlow(entorno: NodeJS.ProcessEnv = process.env): AmbienteFlow {
  const configurado = (entorno.FLOW_AMBIENTE ?? '').trim();
  if (configurado === '') {
    return 'sandbox';
  }
  if (configurado !== 'sandbox' && configurado !== 'produccion') {
    throw new Error(`FLOW_AMBIENTE="${configurado}" no es válido. Los ambientes son: sandbox, produccion.`);
  }
  return configurado;
}

/**
 * LO QUE LA PASARELA NECESITA PARA ARRANCAR. Se llama desde `main.ts`, antes
 * de levantar Nest, y lista todo lo que falta de una vez.
 *
 * - Con `flow`, sin las dos llaves no se puede firmar ni un llamado: no arranca
 *   en ningún entorno. En producción además hace falta `API_URL_PUBLICA`, que
 *   es a donde Flow devuelve al navegador y avisa los pagos: sin ella avisaría
 *   a `localhost`.
 * - Con `apagada` no se exige nada: es justamente el modo de no tener cuenta.
 * - `simulada` NO arranca en producción. Sus endpoints de aprobar son públicos
 *   y activan un plan sin cobrar: en producción serían planes gratis para el
 *   que los encuentre.
 */
export function exigirConfiguracionDePasarela(entorno: NodeJS.ProcessEnv = process.env): void {
  const modo = modoDePasarela(entorno);
  const enProduccion = entorno.NODE_ENV === 'production';

  if (modo === 'simulada' && enProduccion) {
    throw new Error(
      'PASARELA_MODO=simulada no se permite en producción: aprobar un pago simulado activa un plan sin cobrar. ' +
        'Usa apagada (sin cuenta en Flow) o flow.',
    );
  }
  if (modo !== 'flow') {
    return;
  }

  ambienteDeFlow(entorno);
  const exigidas = ['FLOW_API_KEY', 'FLOW_SECRET_KEY', ...(enProduccion ? ['API_URL_PUBLICA'] : [])];
  const faltan = exigidas.filter((nombre) => (entorno[nombre] ?? '').trim() === '');
  if (faltan.length > 0) {
    throw new Error(`PASARELA_MODO=flow necesita ${faltan.join(', ')}. Están declaradas en src/variables-de-entorno.ts.`);
  }
}

/** Las credenciales de Flow. Viven solo en variables de entorno (O3-RN2). */
export interface CredencialesDeFlow {
  apiKey: string;
  secretKey: string;
  ambiente: AmbienteFlow;
}

export function credencialesDeFlow(entorno: NodeJS.ProcessEnv = process.env): CredencialesDeFlow {
  return {
    apiKey: (entorno.FLOW_API_KEY ?? '').trim(),
    secretKey: (entorno.FLOW_SECRET_KEY ?? '').trim(),
    ambiente: ambienteDeFlow(entorno),
  };
}

/**
 * Los orígenes del front a los que se puede devolver al navegador, siempre:
 * la landing y el subdominio de cada negocio. Se suman los de `CORS_ORIGINS`
 * (que en desarrollo trae `localhost`) y `FRONT_URL_BASE`.
 */
const ORIGENES_DEL_FRONT = [`https://${DOMINIO_DE_LOS_NEGOCIOS}`, `https://*.${DOMINIO_DE_LOS_NEGOCIOS}`];

/**
 * LAS DIRECCIONES DEL COBRO: a dónde vuelve la pasarela y a dónde se devuelve
 * al comerciante.
 *
 * `API_URL_PUBLICA` va CON el prefijo `/api` (como `GESTIO_API` en los
 * scripts): en producción es `https://api.higestio.com/api`. Las rutas de
 * Nest cuelgan de ese prefijo, y Flow tiene que llamar a la dirección completa.
 *
 * AL COMERCIANTE SE LO DEVUELVE AL ORIGEN DESDE DONDE PIDIÓ PAGAR. La sesión
 * vive en el almacenamiento del navegador de ESE origen: el dueño que entró por
 * `higestio.com` con su correo, o por `localhost:5174` en desarrollo, y vuelve a
 * `su-negocio.higestio.com`, llega sin sesión y no ve cómo quedó su pago.
 *
 * Pero el origen lo manda el navegador, y devolver a cualquiera sería una
 * redirección abierta: un enlace armado por otro terminaría mandando al
 * comerciante a una página que se hace pasar por la nuestra. Por eso solo vale
 * un origen de la lista (ver `ORIGENES_DEL_FRONT`), y se revisa dos veces: al
 * guardarlo y al usarlo. Si no está, se vuelve como antes: a `FRONT_URL_BASE`
 * si existe (desarrollo) y si no a `https://{subdominio}.higestio.com`.
 */
export class EnlacesDeCobro {
  private readonly api: string;
  private readonly frontFijo: string | null;
  private readonly exactos = new Set<string>();
  private readonly patrones: RegExp[] = [];

  constructor(entorno: NodeJS.ProcessEnv = process.env) {
    this.api = sinBarraFinal((entorno.API_URL_PUBLICA ?? '').trim() || API_URL_PUBLICA_POR_DEFECTO);
    const front = (entorno.FRONT_URL_BASE ?? '').trim();
    this.frontFijo = front === '' ? null : sinBarraFinal(front);

    const configurados = (entorno.CORS_ORIGINS ?? '').split(',');
    for (const permitido of [...ORIGENES_DEL_FRONT, ...configurados, front]) {
      this.permitir(permitido.trim());
    }
  }

  retornoDeLaInscripcion(suscripcionId: string): string {
    return `${this.api}/suscripcion/pasarela/retorno/${encodeURIComponent(suscripcionId)}`;
  }

  confirmacionDePago(): string {
    return `${this.api}/suscripcion/pasarela/confirmacion`;
  }

  /**
   * El origen al que se devuelve al comerciante, sacado de la petición: el
   * header `Origin`, y si falta, el origen del `Referer`. `null` si no viene o no
   * está en la lista.
   */
  origenDeVuelta(origin: string | undefined, referer: string | undefined): string | null {
    const candidato = origenDe(origin) ?? origenDe(referer);
    return candidato !== null && this.estaPermitido(candidato) ? candidato : null;
  }

  pestanaPlan(subdominio: string, resultado: 'ok' | 'error', origen: string | null = null): string {
    return `${this.front(subdominio, origen)}/configuracion?pestana=plan&suscripcion=${resultado}`;
  }

  pagoSimulado(subdominio: string, token: string, origen: string | null = null): string {
    return `${this.front(subdominio, origen)}/pago-simulado?token=${encodeURIComponent(token)}`;
  }

  /** El origen guardado se vuelve a revisar al usarlo: la lista pudo cambiar desde que se guardó. */
  private front(subdominio: string, origen: string | null): string {
    const vuelta = origen === null ? null : origenDe(origen);
    if (vuelta !== null && this.estaPermitido(vuelta)) {
      return vuelta;
    }
    return this.frontFijo ?? `https://${subdominio}.${DOMINIO_DE_LOS_NEGOCIOS}`;
  }

  private estaPermitido(origen: string): boolean {
    return this.exactos.has(origen) || this.patrones.some((patron) => patron.test(origen));
  }

  /**
   * Un comodín cubre UN solo nivel de subdominio, como en `CORS_ORIGINS`:
   * `https://*.higestio.com` acepta `https://elsol.higestio.com` y no
   * `https://elsol.higestio.com.otro.cl` ni `https://a.b.higestio.com`.
   */
  private permitir(permitido: string): void {
    if (permitido === '') {
      return;
    }
    if (permitido.includes('*')) {
      const escapado = sinBarraFinal(permitido).toLowerCase().replace(/[.+?^${}()|[\]\\]/g, '\\$&');
      this.patrones.push(new RegExp(`^${escapado.replace(/\*/g, '[a-z0-9-]+')}$`));
      return;
    }
    const origen = origenDe(permitido);
    if (origen !== null) {
      this.exactos.add(origen);
    }
  }
}

/** El origen (`esquema://host[:puerto]`) de una dirección http o https, o `null`. */
function origenDe(valor: string | undefined): string | null {
  if (valor === undefined || valor.trim() === '') {
    return null;
  }
  try {
    const url = new URL(valor.trim());
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : null;
  } catch {
    return null;
  }
}

function sinBarraFinal(url: string): string {
  return url.replace(/\/+$/, '');
}
