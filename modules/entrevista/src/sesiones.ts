// Una sesión = una pyme aclarando sus dudas: los datos juntados, las dudas, el trace y, si la pide, el cobro
// de Payku de la orientación sobre su documentación (la entrevista es gratis).
// En memoria para la hackatón (un solo proceso). En producción: una tabla.
import { randomUUID } from 'node:crypto';
import { conModos, juntarDatos } from '../../senales/src/index.ts';
import type { DatosJuntados, EventoTraza } from '../../senales/src/index.ts';
import { analizar, cerrarEntrevista } from '../../analista/src/index.ts';
import type { CierreEntrevista, ResultadoAnalisis, ResultadoDuda } from '../../analista/src/index.ts';
import { casoActivo } from './caso-privado.ts';
import { demoActiva, modosReales } from './caso-real.ts';
import type { CasoPyme } from './caso-demo.ts';
import { dudasDelGuion, dudasIniciales, ponerTextoDelGuion } from './dudas.ts';
import type { Duda } from './dudas.ts';
import { marcarPendienteDeDuda } from './pendientes.ts';
import type { Pendiente } from './pendientes.ts';

export interface Cobro {
  id: string;
  url: string | null;
  monto: number;
  simulado: boolean;
  estado: string;
}

export interface Sesion {
  id: string;
  creada: string;
  caso: CasoPyme;
  /** El cobro de la orientación pagada (POST /api/sesion/:id/orientacion). La entrevista no se cobra. */
  cobro: Cobro | null;
  pagado: boolean;
  dudas: Duda[];
  /** Lo que hace el agente: cada herramienta y cada API que llamó (shared/CONTRATOS.md). */
  traza: EventoTraza[];
  /** El trace de juntar las fuentes, antes de la conversación. */
  trazaFuentes: EventoTraza[];
  /** Ids de conversación de ElevenLabs que usaron esta sesión. */
  conversaciones: string[];
  /** Lo que le falta subir a la pyme (pendientes.ts). */
  pendientes: Pendiente[];
  /** Los archivos subidos, por id de pendiente. No salen en la vista de la sesión. */
  archivos: Map<string, Buffer>;
  datos: Promise<DatosJuntados> | null;
  /** El analista (modelo de riesgo + lo que hace ruido + guion). null si el caso no lo usa o si falló. */
  analisis: ResultadoAnalisis | null;
  /** La segunda calificación, con cómo quedaron las dudas (cerrarEntrevista). Se recalcula cuando cambian. */
  cierre: CierreEntrevista | null;
  analizando: Promise<ResultadoAnalisis | null> | null;
  /** La nota, sin esperar el texto de Claude (calificacionDe). */
  calificando: Promise<ResultadoAnalisis | null> | null;
  cola: Promise<unknown>;
  firmaCierre: string | null;
}

const sesiones = new Map<string, Sesion>();
export const ID_VALIDO = /^[A-Za-z0-9_-]{1,64}$/;

export function crearSesion(caso: CasoPyme = casoActivo(), id = `s_${randomUUID().slice(0, 8)}`): Sesion {
  const s: Sesion = {
    id, creada: new Date().toISOString(), caso, cobro: null, pagado: false, dudas: [], traza: [], trazaFuentes: [], conversaciones: [], pendientes: [],
    archivos: new Map(), datos: null, analisis: null, cierre: null, analizando: null, calificando: null, cola: Promise.resolve(), firmaCierre: null,
  };
  sesiones.set(id, s);
  return s;
}

/**
 * Busca la sesión. La sesión `demo` (la que usa el botón "Test AI agent" del dashboard) se crea sola, con la
 * panadería: si la demo está apagada (DEMO_PANADERIA=0), no existe.
 */
export function buscarSesion(id: string | undefined | null): Sesion | null {
  const clave = id && ID_VALIDO.test(id) ? id : 'demo';
  return sesiones.get(clave) ?? (clave === 'demo' && demoActiva() ? crearSesion(casoActivo(), 'demo') : null);
}

/**
 * Corre `hacer` con los modos de la sesión. Una empresa real usa solo lo que conectó (Fapro, HiGestio), en real,
 * sin respaldo grabado y sin Claude; la demo y la prueba privada siguen con los modos del entorno.
 */
export function enSesion<T>(s: Sesion, hacer: () => T): T {
  return s.caso.real ? conModos(modosReales(s.caso), hacer) : hacer();
}

/** Después de conectar una fuente: los datos, el análisis y las dudas se vuelven a armar con lo nuevo. */
export function reiniciar(s: Sesion): void {
  s.datos = null;
  s.analisis = null;
  s.analizando = null;
  s.calificando = null;
  s.cierre = null;
  s.firmaCierre = null;
  s.dudas = [];
  s.pendientes = [];
}

/** Junta las fuentes una sola vez por sesión (Fapro real tarda ~20 s: se parte al crear la sesión). */
export function datosDe(s: Sesion): Promise<DatosJuntados> {
  if (!s.datos) {
    const datos = enSesion(s, () => juntarDatos(s.caso.rut, {
      hoy: s.caso.hoy,
      quienEntra: s.caso.quienEntra,
      declaradoMes: s.caso.declaradoMes,
      valorUf: s.caso.valorUf,
      ...(s.caso.subdominioHigestio ? { subdominioHigestio: s.caso.subdominioHigestio } : {}),
    }));
    s.datos = datos.then(async (d) => {
      s.trazaFuentes = d.traza;
      // Con el analista, las dudas son lo que hace ruido en esta pyme (puede no haber ninguna). Si el analista
      // falla, la entrevista sigue con las dudas del cruce. Basta la nota: el texto de Claude llega después y
      // reemplaza el de la plantilla (analisisDe), así la pantalla no lo espera.
      const r = (await calificacionDe(s)) && (s.analisis ?? null);
      if (!s.dudas.length) s.dudas = r ? dudasDelGuion(r.analisis.guion?.dudas ?? [], r.analisis.auditoria) : dudasIniciales(d, s.caso);
      // Cada duda que se cierra con un documento deja su espacio para subirlo desde ya, sin esperar a la entrevista
      // (Danilo, 06-12: quien paga directo no veía dónde subir lo que falta). El agente después solo lo ajusta.
      for (const duda of s.dudas) marcarPendienteDeDuda(s.pendientes, duda, s.caso);
      return d;
    });
    // Si falla, se puede reintentar.
    s.datos.catch(() => {
      s.datos = null;
    });
  }
  return s.datos;
}

export function anotar(s: Sesion, e: Omit<EventoTraza, 't'>): void {
  s.traza.push({ t: new Date().toISOString(), ...e });
}

/**
 * Corre el analista una sola vez por sesión y devuelve el resultado completo, con el guion de Claude. Nunca lanza:
 * si falla, queda en el trace y devuelve null. La nota sale antes, con el texto de la plantilla (calificacionDe).
 */
export function analisisDe(s: Sesion): Promise<ResultadoAnalisis | null> {
  const c = s.caso;
  const an = c.analista;
  if (!an) return Promise.resolve(null);
  if (!s.analizando) {
    let calificada: (r: ResultadoAnalisis | null) => void = () => {};
    s.calificando = new Promise((ok) => {
      calificada = ok;
    });
    // Si la sesión se reinició (se conectó otra fuente), lo que llega de esta vuelta ya no vale.
    const vigente = () => s.analizando === propia;
    const propia: Promise<ResultadoAnalisis | null> = enSesion(s, () => analizar(c.rut, {
      hoy: c.hoy,
      razonSocial: c.empresa,
      slug: an.slug,
      contacto: c.nombre,
      ...(c.subdominioHigestio ? { subdominioHigestio: c.subdominioHigestio } : {}),
      declarado: {
        montoSolicitado: c.pedido.monto,
        plazoMeses: c.pedido.plazoMeses,
        destinoFondos: c.pedido.destino,
        rubro: an.rubro,
        ventasMes: c.declaradoMes,
        cotizacion: c.pedido.cotizacion,
      },
      alCalificar: (provisional) => {
        if (vigente()) s.analisis = provisional;
        calificada(provisional);
      },
    })).then(
      (r) => {
        if (vigente()) {
          s.analisis = r;
          if (r.analisis.guion) ponerTextoDelGuion(s.dudas, r.analisis.guion.dudas);
          const a = r.analisis;
          anotar(s, {
            kind: 'tool_result',
            name: 'analista',
            detail: { calificacion: a.calificacion.global, semaforo: a.calificacion.semaforo, entrevista: a.requiereEntrevista, dudas: (a.guion?.dudas ?? []).map((x) => x.id), guion: a.redaccion?.source ?? null },
          });
        }
        calificada(r);
        return r;
      },
      (e: unknown) => {
        anotar(s, { kind: 'error', name: 'analista', detail: { error: e instanceof Error ? e.message : String(e), respaldo: 'dudas del cruce' } });
        calificada(null);
        return null;
      },
    );
    s.analizando = propia;
  }
  return s.analizando;
}

/**
 * La nota del analista apenas el modelo de riesgo responde, sin esperar el texto de Claude (de 30 s a 2 min). Con
 * dudas, el guion viene de la plantilla hasta que Claude termina; sin dudas, es el resultado completo. Nunca lanza.
 */
export function calificacionDe(s: Sesion): Promise<ResultadoAnalisis | null> {
  const completo = analisisDe(s);
  return s.calificando ?? completo;
}

/** Cómo quedó cada duda, para la segunda calificación. */
export function resultadosDe(s: Sesion): ResultadoDuda[] {
  return s.dudas.map((d) => ({ id: d.id, estado: d.estado, resumen: d.loQueDijo ?? d.conQue ?? 'no se conversó' }));
}

/**
 * La segunda calificación (cerrarEntrevista del analista) con el estado de hoy de cada duda. Las llamadas van en fila
 * y no se repiten si nada cambió. Nunca lanza: si el modelo falla, queda en el trace y se mantiene la anterior.
 */
export function recalcular(s: Sesion): Promise<CierreEntrevista | null> {
  const r = s.analisis;
  if (!r?.analisis.guion) return Promise.resolve(s.cierre);
  const siguiente = s.cola.then(async () => {
    const resultados = resultadosDe(s);
    const firma = JSON.stringify(resultados.map((x) => [x.id, x.estado]));
    if (firma === s.firmaCierre && s.cierre) return s.cierre;
    try {
      s.cierre = await enSesion(s, () => cerrarEntrevista(r, resultados));
      s.firmaCierre = firma;
      anotar(s, { kind: 'tool_result', name: 'segunda_calificacion', detail: { calificacion: s.cierre.calificacion.global, semaforo: s.cierre.calificacion.semaforo, faltaSubir: s.cierre.pendientes.map((p) => p.id) } });
    } catch (e) {
      anotar(s, { kind: 'error', name: 'segunda_calificacion', detail: { error: e instanceof Error ? e.message : String(e) } });
    }
    return s.cierre;
  });
  s.cola = siguiente;
  return siguiente;
}

/** El resumen del analista. Si el modelo no dio calificación (por ejemplo, una persona natural sin representante
 *  legal en el SII), no se dice "- de 100": se dice que todavía no hay calificación. */
export function resumenDe(s: Sesion): string | null {
  const a = s.analisis?.analisis;
  if (!a) return null;
  if (a.calificacion.global != null) return a.resumen;
  return a.resumen.replace(/[^.]*calificaci[oó]n[^.]*?-\s*de 100[^.]*\.\s*/i, 'Todavía no tienes una calificación del modelo de riesgo. ');
}

/** Lo que ve la pantalla. Sin RUT de personas. */
export function vistaSesion(s: Sesion) {
  return {
    id: s.id,
    empresa: s.caso.empresa,
    nombre: s.caso.nombre,
    pedido: s.caso.pedido,
    // Una empresa real: qué conectó (sin RUT ni datos). null en la demo y en la prueba privada.
    conexiones: s.caso.real ? { fapro: s.caso.real.fapro, faproSincronizando: s.caso.real.faproVinculando !== null, higestio: s.caso.real.higestio ? { subdominio: s.caso.real.higestio.subdominio, negocio: s.caso.real.higestio.negocio } : null } : null,
    pagado: s.pagado,
    cobro: s.cobro ? { id: s.cobro.id, url: s.cobro.url, monto: s.cobro.monto, simulado: s.cobro.simulado, estado: s.cobro.estado } : null,
    dudas: s.dudas,
    pendientes: s.pendientes,
    // Del analista (null si el caso no lo usa): la primera calificación y la de después de la entrevista.
    requiereEntrevista: s.analisis ? s.analisis.analisis.requiereEntrevista : null,
    resumen: resumenDe(s),
    apertura: s.analisis?.analisis.guion?.apertura ?? null,
    calificacion: s.analisis ? { inicial: s.analisis.analisis.calificacion, final: s.cierre?.calificacion ?? null } : null,
    // La auditoría del analista: si el informe ya se puede compartir y, si no, por qué.
    informe: s.analisis
      ? s.cierre
        ? { listo: s.cierre.auditoria.listo, motivos: s.cierre.auditoria.motivos }
        : { listo: s.analisis.analisis.auditoria.cuadra && !s.analisis.analisis.requiereEntrevista, motivos: [] }
      : null,
    traza: s.traza,
    trazaFuentes: s.trazaFuentes,
    conversaciones: s.conversaciones,
  };
}

/** Todas las sesiones vivas (el lado del banco busca entre las que comparten). */
export const todasLasSesiones = (): Sesion[] => [...sesiones.values()];

/** Solo para las pruebas. */
export function olvidarSesiones(): void {
  sesiones.clear();
}
