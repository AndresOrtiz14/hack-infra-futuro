// Simulación de carga de datos: muchas pymes conectando su HiGestio y su SII al mismo tiempo, como el día que Apta
// salga a la calle. Todo ficticio y sin red: corre el servidor de Apta en este proceso, con el Fapro simulado
// (senales/src/fapro-simulado.ts) y empresas inventadas copiadas de los negocios de prueba con otro RUT.
//
// Por cada pyme hace lo mismo que la pantalla:
//   crear la sesión → conectar HiGestio → aceptar términos y dar la Clave SII → esperar a que Fapro sincronice →
//   pedir el informe (la nota) → pagar la orientación → leerla → descargar la carpeta para el banco.
//
// Mide cuánto tarda cada paso (mediana, p95 y máximo), los errores, cuántas veces se le pide cada cosa a Fapro por
// pyme y la memoria del servidor. Fapro y Claude responden con demora, para que se parezca a la realidad.
//
// Correr (desde modules/entrevista):
//   node --experimental-strip-types --no-warnings scripts/simular-carga.ts
//   node --experimental-strip-types --no-warnings scripts/simular-carga.ts --pymes 1,10,50 --escala 1 --sincroniza 3000 --claude 20000
//     --pymes       cuántas a la vez, en tandas separadas (por defecto 1,10,50)
//     --escala      multiplica la demora de Fapro (1 = la tabla DEMORA_FAPRO; 0 = sin demora)
//     --sincroniza  ms que Fapro dice "sincronizando" después de vincular (por defecto 3000)
//     --claude      ms que Claude se demora en escribir el guion (por defecto 20000); la nota no debería esperarlo
//     --poll        cada cuántos ms pregunta la pantalla cómo va el SII (por defecto 5000, como PymeConectar.tsx)
//     --fallas      parte de los pedidos de datos a Fapro que responden 500 (por defecto 0; 0.1 = uno de cada diez)
//     --json        además, deja el resultado en ese archivo
import type { AddressInfo } from 'node:net';
import { writeFileSync } from 'node:fs';

// ---------- parámetros ----------
const arg = (nombre: string, porDefecto: string) => {
  const i = process.argv.indexOf(`--${nombre}`);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : porDefecto;
};
const TANDAS = arg('pymes', '1,10,50').split(',').map(Number).filter((n) => n > 0);
const ESCALA = Number(arg('escala', '1'));
const SINCRONIZA_MS = Number(arg('sincroniza', '3000'));
const CLAUDE_MS = Number(arg('claude', '20000'));
const SALIDA_JSON = arg('json', '');
const FALLAS = Number(arg('fallas', '0'));
/** Cada cuánto pregunta la pantalla cómo va el SII (PymeConectar.tsx: 5 s). */
const POLL_MS = Number(arg('poll', '5000'));
/** Lo que se puede caer sin que la pyme tenga que volver a conectar: los datos, no el login ni la vinculación. */
const PUEDE_FALLAR = /socios|representante|carpeta-tributaria|consolidated_summaries|boletas_venta|debt_certificate|categoria/;

/** Demora de Fapro por ruta, en ms (a escala 1). La carpeta tributaria es la más lenta: en la vida real, hasta 60 s. */
const DEMORA_FAPRO: [RegExp, number][] = [
  [/\/login$/, 300],
  [/create_from_password$/, 2_500],
  [/\/estado$/, 250],
  [/\/companies$/, 500],
  [/\/socios$/, 900],
  [/\/representante$/, 900],
  [/carpeta-tributaria$/, 6_000],
  [/consolidated_summaries_month_closed$/, 1_800],
  [/boletas_venta$/, 1_200],
  [/debt_certificate$/, 1_000],
  [/categoria\/sii$/, 600],
];

// ---------- entorno: todo ficticio ----------
const CODIGO = 'APTA-SIMU-LADO';
const LLAVE = 'llave-de-simulacion';
for (const v of ['ANTHROPIC_AUTH_TOKEN', 'ELEVENLABS_API_KEY', 'RESEND_API_KEY', 'PAYKU_TOKEN_PUBLICO', 'CROMA_API_KEY', 'GRABAR', 'CASO']) delete process.env[v];
Object.assign(process.env, {
  USE_MOCKS: '1',
  MODO_CLAUDE: 'real',
  ANTHROPIC_API_KEY: 'sk-ant-de-simulacion',
  FAPRO_SIMULADO: '1',
  FAPRO_SIMULADO_DEMORA_MS: String(SINCRONIZA_MS),
  FAPRO_EMAIL: 'simulacion@example.com',
  FAPRO_PASSWORD: 'clave-de-simulacion',
  HIGESTIO_FINANCIAMIENTO_LLAVE: LLAVE,
  DEMO_PANADERIA: '0',
});

// ---------- empresas inventadas: copias de los negocios de prueba con otro RUT ----------
// Hay que agregarlas antes de cargar el servidor: el Fapro simulado arma sus ids al cargar.
const { NEGOCIOS_DE_PRUEBA, dv } = await import('../../senales/src/negocios-de-prueba.ts');
const TOTAL = TANDAS.reduce((a, b) => a + b, 0);
const MODELOS = NEGOCIOS_DE_PRUEBA.slice();
const inventadas = Array.from({ length: TOTAL }, (_, i) => {
  const m = MODELOS[i % MODELOS.length];
  const cuerpo = 78_100_000 + i * 37;
  const rut = `${cuerpo}-${dv(cuerpo)}`;
  const n = { ...m, rut, subdominio: `${m.subdominio}-sim${i}`, nombre: `${m.nombre} ${i}`, razonSocial: `${m.razonSocial} SIM ${i}` };
  NEGOCIOS_DE_PRUEBA.push(n);
  return n;
});
process.env.HIGESTIO_CODIGOS = inventadas.map((n) => `${n.subdominio}:${CODIGO}`).join(',');

const { crearServidor } = await import('../src/servidor.ts');
const servidor = crearServidor();
await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok));
const BASE = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
process.env.FAPRO_BASE_URL = `${BASE}/fapro-simulado`;

// ---------- la red: Fapro con demora, HiGestio y Claude simulados, el resto bloqueado ----------
const dormir = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const respuesta = (status: number, cuerpo: unknown) => new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } });
const llamadasFapro = new Map<string, number>();
const afuera = new Map<string, number>();
let enVueloFapro = 0;
let picoFapro = 0;
let fallasDadas = 0;

function ventasHiGestio(sub: string) {
  const n = inventadas.find((x) => x.subdominio === sub);
  if (!n) return null;
  const meses = n.meses.filter((m) => m.enHiGestio).slice(-12);
  const fila = (m: (typeof meses)[number]) => ({
    mes: m.mes,
    ventas: m.boleta.ventas + m.factura.ventas,
    total: m.boleta.total + m.factura.total,
    neto: Math.round((m.boleta.total + m.factura.total) / 1.19),
    devuelto: m.devuelto.total,
    // Como la ruta de HiGestio: el total por tipo de documento y por medio de pago (con IVA).
    porDocumento: { boleta: { ventas: m.boleta.ventas, total: m.boleta.total }, factura: { ventas: m.factura.ventas, total: m.factura.total } },
    porMedio: Object.fromEntries(Object.entries(n.medios).map(([medio, parte]) => [medio, Math.round((m.boleta.total + m.factura.total) * parte)])),
    aCredito: 0,
    anuladas: m.anuladas,
  });
  const filas = meses.map(fila);
  const prom = (k: 'ventas' | 'total' | 'neto' | 'devuelto') => Math.round(filas.reduce((s, f) => s + f[k], 0) / Math.max(1, filas.length));
  return {
    negocio: { nombre: n.nombre, rubro: n.rubro, rut: n.rut },
    desde: filas[0]?.mes,
    hasta: filas.at(-1)?.mes,
    meses: filas,
    promedio: { ventas: prom('ventas'), total: prom('total'), neto: prom('neto'), devuelto: prom('devuelto'), aCredito: 0, porMedio: {} },
    concentracionTop1: null,
    generadoEl: new Date().toISOString(),
  };
}

const fetchOriginal = globalThis.fetch;
globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
  const u = new URL(String(url instanceof Request ? url.url : url));
  if (u.hostname === '127.0.0.1') {
    if (u.pathname.startsWith('/fapro-simulado/')) {
      const ruta = u.pathname.replace('/fapro-simulado', '');
      const clave = ruta.replace(/\/empresas\/[^/]+\//, '/empresas/:rut/');
      llamadasFapro.set(clave, (llamadasFapro.get(clave) ?? 0) + 1);
      const ms = (DEMORA_FAPRO.find(([re]) => re.test(ruta))?.[1] ?? 300) * ESCALA;
      enVueloFapro++;
      picoFapro = Math.max(picoFapro, enVueloFapro);
      try {
        await dormir(ms * (0.8 + Math.random() * 0.4));
        if (FALLAS > 0 && PUEDE_FALLAR.test(ruta) && Math.random() < FALLAS) {
          fallasDadas++;
          return respuesta(500, { status: 'error', message: 'Server Error (simulado)' });
        }
        return await fetchOriginal(url, init);
      } finally {
        enVueloFapro--;
      }
    }
    return fetchOriginal(url, init);
  }
  afuera.set(u.hostname, (afuera.get(u.hostname) ?? 0) + 1);
  if (u.hostname === 'api.higestio.com') {
    const m = /\/financiamiento\/negocios\/([^/]+)\/ventas$/.exec(u.pathname);
    const v = m ? ventasHiGestio(decodeURIComponent(m[1])) : null;
    await dormir(400 * ESCALA);
    return v ? respuesta(200, v) : respuesta(404, { error: 'no existe' });
  }
  if (u.hostname === 'api.anthropic.com') {
    // Claude se demora y al final contesta un error: el guion queda con la plantilla, como cuando falla de verdad.
    await dormir(CLAUDE_MS);
    return respuesta(529, { type: 'error', error: { type: 'overloaded_error', message: 'simulado' } });
  }
  throw new Error(`red bloqueada en la simulación: ${u.origin}`);
}) as typeof fetch;

// ---------- una pyme ----------
interface Medicion {
  pyme: number;
  pasos: Record<string, number>;
  error?: { paso: string; status: number; texto: string };
  esperasSincronizando: number;
  /** Veces que la pantalla recibió un error mientras esperaba y volvió a preguntar. */
  reintentos: number;
  nota?: number | null;
  guion?: string;
  bytesCarpeta?: number;
  sinNota?: { frase: string; fuentes: unknown; alRecargar?: number | null };
  detalle?: unknown;
  pendientes?: string[];
}

async function pedir(ruta: string, cuerpo?: unknown) {
  const r = await fetchOriginal(`${BASE}${ruta}`, cuerpo === undefined ? undefined : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) });
  const tipo = r.headers.get('content-type') ?? '';
  if (tipo.includes('json')) return { status: r.status, body: await r.json(), bytes: 0, crudo: undefined };
  const b = new Uint8Array(await r.arrayBuffer());
  return { status: r.status, body: null as any, bytes: b.length, crudo: b };
}

let versionTerminos = '';
const FINANCISTA = 'bancoestado-pequeno-empresario';

async function unaPyme(i: number): Promise<Medicion> {
  const n = inventadas[i];
  const med: Medicion = { pyme: i, pasos: {}, esperasSincronizando: 0, reintentos: 0 };
  const paso = async <T extends { status: number; body: any }>(nombre: string, hacer: () => Promise<T>, ok = (r: T) => r.status < 300) => {
    const t0 = performance.now();
    const r = await hacer();
    med.pasos[nombre] = (med.pasos[nombre] ?? 0) + (performance.now() - t0);
    if (!ok(r)) throw Object.assign(new Error('paso'), { paso: nombre, status: r.status, texto: JSON.stringify(r.body ?? '').slice(0, 200) });
    return r;
  };
  const t0 = performance.now();
  try {
    const s = await paso('crear sesión', () =>
      pedir('/api/sesion', {
        monto: 8_000_000,
        plazoMeses: 24,
        declarado: {
          nombre: 'Persona Inventada', empresaRut: n.rut, empresaNombre: n.razonSocial, correo: `pyme${i}@example.com`, rubro: n.rubro,
          // Declara lo que vende de verdad (el promedio de sus últimos 12 meses), como haría una pyme ordenada.
          ventasMes: Math.round(n.meses.slice(-12).reduce((a, m) => a + m.boleta.total + m.factura.total - m.devuelto.total, 0) / 12),
          ...(process.env.PARA_QUE ? { paraQue: process.env.PARA_QUE } : {}),
        },
      }),
    );
    const id = s.body.id ?? s.body.sesion?.id;
    await paso('conectar HiGestio', () => pedir(`/api/sesion/${id}/conexion/higestio`, { subdominio: n.subdominio, codigo: CODIGO }));
    let f = await paso('dar la Clave SII', () => pedir(`/api/sesion/${id}/conexion/fapro`, { clave: 'clave-sii-inventada', acepta: true, versionTerminos }));
    const tSinc = performance.now();
    while (!f.body?.conectada) {
      if (performance.now() - tSinc > 180_000) throw Object.assign(new Error('paso'), { paso: 'esperar sincronización', status: f.status, texto: `más de 3 min sin conectar: ${JSON.stringify(f.body).slice(0, 160)}` });
      // Como PymeConectar.tsx: pregunta cada 5 s y, si el servidor responde con error, vuelve a preguntar.
      await dormir(POLL_MS);
      med.esperasSincronizando++;
      f = await pedir(`/api/sesion/${id}/conexion/fapro`);
      if (f.status >= 400) med.reintentos++;
    }
    med.pasos['esperar sincronización'] = performance.now() - tSinc;
    const inf = await paso('informe (la nota)', () => pedir(`/api/sesion/${id}/informe`));
    med.nota = inf.body?.calificacion?.inicial?.global ?? null;
    med.guion = inf.body?.calificacion?.guion;
    med.detalle = { filtro: inf.body?.calificacion?.filtro, areas: inf.body?.calificacion?.areas, semaforo: inf.body?.calificacion?.inicial?.semaforo };
    if (typeof med.nota !== 'number') {
      // Sin nota: ¿por qué?, y ¿vuelve a salir si la pyme recarga cuando Fapro ya se recuperó?
      med.sinNota = { frase: JSON.stringify({ cal: inf.body?.calificacion, frase: inf.body?.frase }).slice(0, 700), fuentes: inf.body?.fuentes ?? inf.body?.auditoria?.fuentes ?? null };
      await dormir(2_000);
      const otra = await pedir(`/api/sesion/${id}/informe`);
      med.sinNota.alRecargar = otra.body?.calificacion?.inicial?.global ?? null;
    }
    const vista = (await pedir(`/api/sesion/${id}`)).body;
    med.pendientes = (vista?.pendientes ?? []).map((p: { titulo: string }) => p.titulo);
    if (process.env.VER_DUDAS) for (const d of vista?.dudas ?? []) console.log(`    [${n.subdominio}] ${d.id}: ${d.titulo} | ${String(d.queNoCalza ?? '').slice(0, 220)}`);
    await paso('crear el cobro', () => pedir(`/api/sesion/${id}/orientacion`, {}));
    const o = await paso('leer la orientación', () => pedir(`/api/sesion/${id}/orientacion`), (r) => r.status === 200 && r.body?.pagado === true && Boolean(r.body?.contenido));
    void o;
    const c = await paso('descargar la carpeta', () => pedir(`/api/sesion/${id}/carpeta?financista=${FINANCISTA}&descargar=1`), (r) => r.status === 200 && r.bytes > 1_000);
    med.bytesCarpeta = c.bytes;
    // GUARDAR_CARPETA=carpeta/: deja el zip de cada pyme ahí, para revisarlo.
    if (process.env.GUARDAR_CARPETA && (c as { crudo?: Uint8Array }).crudo) writeFileSync(`${process.env.GUARDAR_CARPETA}/${n.subdominio}.zip`, (c as { crudo?: Uint8Array }).crudo!);
  } catch (e) {
    const x = e as { paso?: string; status?: number; texto?: string; message?: string };
    med.error = { paso: x.paso ?? '?', status: x.status ?? 0, texto: x.texto ?? String(x.message ?? e) };
  }
  med.pasos['total'] = performance.now() - t0;
  return med;
}

// ---------- estadística ----------
const pct = (xs: number[], p: number) => {
  if (!xs.length) return NaN;
  const o = [...xs].sort((a, b) => a - b);
  return o[Math.min(o.length - 1, Math.ceil((p / 100) * o.length) - 1)];
};
const seg = (ms: number) => (Number.isFinite(ms) ? `${(ms / 1000).toFixed(1)} s` : '-');
const mb = (b: number) => `${Math.round(b / 1024 / 1024)} MB`;

async function tanda(cuantas: number, desde: number) {
  llamadasFapro.clear();
  picoFapro = 0;
  fallasDadas = 0;
  const memAntes = process.memoryUsage().rss;
  let memPico = memAntes;
  const muestreo = setInterval(() => {
    memPico = Math.max(memPico, process.memoryUsage().rss);
  }, 200);
  // Event loop: cuánto se atrasa un timer de 50 ms mientras corre la tanda (si el servidor se traba, sube).
  let atrasoMax = 0;
  let esperado = performance.now() + 50;
  const reloj = setInterval(() => {
    const ahora = performance.now();
    atrasoMax = Math.max(atrasoMax, ahora - esperado);
    esperado = ahora + 50;
  }, 50);
  const t0 = performance.now();
  const r = await Promise.all(Array.from({ length: cuantas }, (_, k) => unaPyme(desde + k)));
  const pared = performance.now() - t0;
  clearInterval(muestreo);
  clearInterval(reloj);
  const memDespues = process.memoryUsage().rss;
  // Con --expose-gc: lo que queda en memoria de verdad (sesiones guardadas), sin la basura por recoger.
  const gc = (globalThis as { gc?: () => void }).gc;
  gc?.();
  const heapRetenido = process.memoryUsage().heapUsed;
  const ok = r.filter((m) => !m.error);
  const pasos = [...new Set(r.flatMap((m) => Object.keys(m.pasos)))];
  const filas = pasos.map((p) => {
    const xs = ok.map((m) => m.pasos[p]).filter((x) => x !== undefined);
    return { paso: p, mediana: pct(xs, 50), p95: pct(xs, 95), max: Math.max(...xs) };
  });
  const porPyme = Object.fromEntries([...llamadasFapro].map(([k, v]) => [k, +(v / cuantas).toFixed(2)]));
  return {
    pymes: cuantas,
    ok: ok.length,
    errores: r.filter((m) => m.error).map((m) => ({ pyme: m.pyme, ...m.error! })),
    paredMs: Math.round(pared),
    pasos: filas.map((f) => ({ ...f, mediana: Math.round(f.mediana), p95: Math.round(f.p95), max: Math.round(f.max) })),
    faproPorPyme: porPyme,
    faproLlamadasTotal: [...llamadasFapro.values()].reduce((a, b) => a + b, 0),
    faproEnVueloPico: picoFapro,
    faproFallasDadas: fallasDadas,
    sinNota: ok.filter((m) => typeof m.nota !== 'number').length,
    reintentos: r.reduce((a, m) => a + m.reintentos, 0),
    sinNotaRecupera: ok.filter((m) => typeof m.sinNota?.alRecargar === 'number').length,
    detalles: ok.map((m) => ({ pyme: inventadas[m.pyme].subdominio, nota: m.nota, ...(m.detalle as object), pendientes: m.pendientes })),
    ejemplosSinNota: ok.filter((m) => m.sinNota).slice(0, 3).map((m) => m.sinNota!.frase),
    guiones: Object.fromEntries([...new Set(ok.map((m) => m.guion ?? '?'))].map((g) => [g, ok.filter((m) => m.guion === g).length])),
    notas: ok.map((m) => m.nota).filter((x): x is number => typeof x === 'number'),
    carpetaBytesMediana: Math.round(pct(ok.map((m) => m.bytesCarpeta ?? 0), 50)),
    memoria: { antes: memAntes, pico: memPico, despues: memDespues, heapRetenido: gc ? heapRetenido : null },
    atrasoEventLoopMaxMs: Math.round(atrasoMax),
  };
}

// ---------- correr ----------
versionTerminos = (await pedir('/api/terminos/sii')).body.version;
console.log(`Simulación de carga de Apta: tandas de ${TANDAS.join(', ')} pymes a la vez. Fapro a escala ${ESCALA}, sincroniza en ${seg(SINCRONIZA_MS)}, Claude tarda ${seg(CLAUDE_MS)}${FALLAS ? `, ${Math.round(FALLAS * 100)} % de los datos de Fapro fallan` : ''}.`);
console.log('Todo ficticio: Fapro simulado, empresas inventadas, sin red.\n');
const resultados = [];
let desde = 0;
for (const n of TANDAS) {
  const r = await tanda(n, desde);
  desde += n;
  resultados.push(r);
  console.log(`== ${n} pyme${n === 1 ? '' : 's'} a la vez: ${r.ok}/${n} terminaron bien en ${seg(r.paredMs)} ==`);
  for (const p of r.pasos) console.log(`  ${p.paso.padEnd(24)} mediana ${seg(p.mediana).padStart(7)}   p95 ${seg(p.p95).padStart(7)}   máx ${seg(p.max).padStart(7)}`);
  console.log(`  Fapro: ${r.faproLlamadasTotal} llamadas (${(r.faproLlamadasTotal / n).toFixed(1)} por pyme), hasta ${r.faproEnVueloPico} a la vez${r.faproFallasDadas ? `; ${r.faproFallasDadas} respondieron 500 a propósito` : ''}`);
  if (r.sinNota) console.log(`  ${r.sinNota} pymes terminaron sin nota; al recargar la pantalla, ${r.sinNotaRecupera} la recuperaron`);
  for (const x of r.ejemplosSinNota) console.log(`    sin nota: ${x}`);
  if (r.reintentos) console.log(`  la pantalla recibió ${r.reintentos} errores mientras esperaba al SII y volvió a preguntar`);
  console.log(`  por pyme: ${Object.entries(r.faproPorPyme).map(([k, v]) => `${k.split('/').at(-1)} ${v}`).join(', ')}`);
  console.log(`  guion: ${JSON.stringify(r.guiones)}; notas ${r.notas.length ? `${Math.min(...r.notas)} a ${Math.max(...r.notas)}` : '-'}; carpeta ${Math.round(r.carpetaBytesMediana / 1024)} KB`);
  console.log(`  memoria: ${mb(r.memoria.antes)} → pico ${mb(r.memoria.pico)} → ${mb(r.memoria.despues)}${r.memoria.heapRetenido ? `; retenido tras limpiar ${mb(r.memoria.heapRetenido)}` : ''}; atraso máx. del servidor ${r.atrasoEventLoopMaxMs} ms`);
  for (const e of r.errores.slice(0, 5)) console.log(`  ERROR pyme ${e.pyme} en "${e.paso}" (${e.status}): ${e.texto}`);
  if (r.errores.length > 5) console.log(`  … y ${r.errores.length - 5} errores más`);
  console.log('');
}
if (SALIDA_JSON) writeFileSync(SALIDA_JSON, JSON.stringify({ parametros: { TANDAS, ESCALA, SINCRONIZA_MS, CLAUDE_MS }, resultados }, null, 2));
servidor.close();
globalThis.fetch = fetchOriginal;
// Los guiones de Claude que siguen esperando no importan: la simulación terminó.
process.exit(resultados.every((r) => r.ok === r.pymes) ? 0 : 1);
