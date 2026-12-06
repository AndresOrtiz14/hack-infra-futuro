// Pruebas sin red del asistente financiero: herramientas, reglas de las dudas, servidor, pago, token,
// configuración de ElevenLabs y una simulación de la entrevista contra el servidor andando.
// Correr: npm run probar
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { crearServidor } from '../src/servidor.ts';
import { HERRAMIENTAS, ejecutar } from '../src/herramientas.ts';
import type { Respuesta } from '../src/herramientas.ts';
import { analisisDe, crearSesion, datosDe, olvidarSesiones, vistaSesion } from '../src/sesiones.ts';
import { armarInformeCon } from '../src/informe.ts';
import { casoDemo } from '../src/caso-demo.ts';
import { dudasDelGuion, dudasIniciales, revisarSocio, revisarTesoreria, revisarVentas } from '../src/dudas.ts';
import { casoActivo } from '../src/caso-privado.ts';
import { correrGuion } from '../src/guion.ts';
import { aperturaGenerica, configAgente, configHerramientas, configTests, leerPrompt } from '../src/config-elevenlabs.ts';
import { cargarFinancistas, cargarGuiaDocumentos, guiaDe, ordenarFinancistas, segmentoDe } from '../src/financistas.ts';
import { juntarDatos } from '../../senales/src/index.ts';
import { revisarDocumento, aNombreDeLaEmpresa } from '../src/documentos.ts';
import { analizarDocumento } from '../src/analisis.ts';
import type { Analisis } from '../src/analisis.ts';
import { documentoParaDuda } from '../src/pendientes.ts';
import type { Pendiente, TipoDocumento } from '../src/pendientes.ts';

const VARIABLES = ['USE_MOCKS', 'MODO_FAPRO', 'MODO_PAYKU', 'MODO_FINTOC', 'MODO_CROMA', 'MODO_ELEVENLABS', 'MODO_HIGESTIO', 'FAPRO_EMAIL', 'FAPRO_PASSWORD',
  'PAYKU_TOKEN_PUBLICO', 'FINTOC_SECRET_KEY', 'FINTOC_PUBLIC_KEY', 'CROMA_API_KEY', 'ELEVENLABS_API_KEY', 'ELEVENLABS_AGENT_ID', 'GRABAR', 'TOOL_SECRET',
  'HIGESTIO_API_URL', 'HIGESTIO_FINANCIAMIENTO_LLAVE', 'PRECIO_DUDAS_CLP', 'PRECIO_ORIENTACION_CLP', 'FINANCISTAS_JSON', 'FUENTES_DOCUMENTOS_JSON', 'CASO', 'MODO_CLAUDE', 'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANALISIS_MODELO'];
const aqui = (r: string) => fileURLToPath(new URL(r, import.meta.url));

function entorno(vars: Record<string, string> = {}) {
  for (const v of VARIABLES) delete process.env[v];
  Object.assign(process.env, { USE_MOCKS: '1', ...vars });
}

// La red queda bloqueada: solo localhost (el servidor de la prueba) y lo que una prueba simule a propósito.
const fetchOriginal = globalThis.fetch;
let simulado: ((url: string, init?: RequestInit) => Response | null) | null = null;
const llamadasAfuera: string[] = [];
globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
  const u = new URL(String(url instanceof Request ? url.url : url));
  if (u.hostname === '127.0.0.1' || u.hostname === 'localhost') return fetchOriginal(url, init);
  llamadasAfuera.push(u.origin + u.pathname);
  const r = simulado?.(String(u), init);
  if (r) return r;
  throw new Error(`red bloqueada en las pruebas: ${u.origin}`);
}) as typeof fetch;

let servidor: Server;
let base = '';
before(async () => {
  servidor = crearServidor();
  await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
});
after(() => {
  servidor.close();
  globalThis.fetch = fetchOriginal;
});
beforeEach(() => {
  entorno();
  olvidarSesiones();
  simulado = null;
  llamadasAfuera.length = 0;
});
afterEach(() => entorno());

const tool = async (nombre: string, cuerpo: Record<string, unknown> = {}, headers: Record<string, string> = {}): Promise<Respuesta & { status: number }> => {
  const r = await fetch(`${base}/tools/${nombre}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(cuerpo) });
  return { status: r.status, ...(await r.json()) };
};
const getJson = async (ruta: string, init?: RequestInit) => {
  const r = await fetch(`${base}${ruta}`, init);
  return { status: r.status, body: (await r.json()) as any };
};

// El id de la duda de la sesión demo que revisa ese tema (las dudas salen del analista: T10, R-COTIZACION…).
const idDe = async (tema: string, sesion = 'demo') => {
  const v = await getJson(`/api/sesion/${sesion}`);
  const d = v.body.dudas.find((x: any) => x.tema === tema);
  assert.ok(d, `no hay duda de ${tema}: ${v.body.dudas.map((x: any) => x.id).join(', ')}`);
  return d.id as string;
};

describe('herramientas en modo grabado', () => {
  test('cruzar_fuentes trae el análisis: la calificación, las cifras y el guion de cada duda, sin tocar la red', async () => {
    const r = await tool('cruzar_fuentes', { sesion_id: 'demo' });
    assert.equal(r.status, 200);
    assert.equal(r.ok, true);
    assert.equal(r.source, 'mock');
    assert.equal(typeof r.ms, 'number');
    assert.match(r.texto, /declaró 8 millones/);
    assert.match(r.texto, /SII vía Fapro 7,9 millones/);
    assert.match(r.texto, /Payku 5,5 millones/);
    assert.match(r.texto, /primera calificación es \d+(,\d)? de 100/);
    assert.match(r.texto, /Pregunta: .+\?/);
    assert.match(r.texto, /Si no responde claro: /);
    assert.match(r.texto, /Cierre: /);
    const data = r.data as any;
    assert.equal(data.requiereEntrevista, true);
    const ids = data.dudas.map((d: any) => d.id) as string[];
    assert.ok(ids.includes('R-COTIZACION'), ids.join(', '));
    assert.ok(ids.some((id) => id.startsWith('R-SANCION-')), 'la sanción de Inversiones Del Sur');
    assert.ok(data.dudas.some((d: any) => d.tema === 'modelo'), 'al menos una duda del modelo de riesgo');
    assert.ok(!ids.includes('R-VENTAS-DECLARADAS'), 'las ventas ya no hacen ruido: el SII, el ERP y el banco las explican');
    assert.ok(data.dudas.every((d: any) => d.estado === 'abierta' && d.pregunta));
    assert.ok(!/\$/.test(r.texto), 'sin signo $: la voz lo puede leer como dólares');
    assert.ok(!/11\.?111\.?111|22\.?222\.?222|77\.?777\.?777/.test(JSON.stringify(r)), 'sin RUT de personas');
    assert.equal(llamadasAfuera.length, 0);
  });

  test('fapro_ventas_y_boletas separa boletas y facturas del SII y lo que no pasa por Payku', async () => {
    const r = await tool('fapro_ventas_y_boletas', { sesion_id: 'demo', meses: 12 });
    assert.equal(r.ok, true);
    assert.match(r.texto, /ventas por 7,9 millones de pesos al mes/);
    assert.match(r.texto, /4,4 millones son boletas/);
    assert.match(r.texto, /3,5 millones facturas/);
    assert.match(r.texto, /2,4 millones de pesos al mes se venden sin pasar por Payku/);
  });

  test('ventas: lo declarado se valida con el SII, con el banco y el ERP como testigos', async () => {
    const caso = casoDemo();
    const d = await juntarDatos(caso.rut, { hoy: caso.hoy, declaradoMes: caso.declaradoMes, valorUf: caso.valorUf });
    const r = revisarVentas(d);
    assert.equal(r.estado, 'validada');
    assert.match(r.texto, /^Validada con documento\. En el SII/);
    assert.match(r.texto, /parejo cada mes/);
    assert.match(r.conQue, /^SII vía Fapro/);
  });

  test('socio con sanción: queda validado si el SII no lo muestra como representante (decisión de Danilo)', async () => {
    const id = await idDe('socio_con_sancion');
    const r = await tool('validar_dato', { sesion_id: 'demo', duda: id, lo_que_dice_la_pyme: 'solo puso capital' });
    assert.equal((r.data as any).estado, 'validada');
    assert.match(r.texto, /no figura como representante/);
  });

  test('socio con sanción: si sí es representante, no calza y queda abierta', async () => {
    const caso = casoDemo();
    const d = await juntarDatos(caso.rut, { hoy: caso.hoy, declaradoMes: caso.declaradoMes, valorUf: caso.valorUf });
    const r = revisarSocio(d, [{ rut_representante: '77777777', dv_representante: '7', razon_social: 'INVERSIONES DEL SUR LTDA.', nombres_representante: null,
      apellido_paterno_representante: null, apellido_materno_representante: null, fecha_incorporacion_representante: '2021-01-01', fecha_termino_representante: null, vigente: '1' }]);
    assert.equal(r.estado, 'abierta');
    assert.match(r.texto, /figura como representante/);
  });

  test('cotización: sin ella no hay con qué validar: queda abierta y marcada para subir', async () => {
    const r = await tool('validar_dato', { sesion_id: 'demo', duda: 'r-cotizacion', lo_que_dice_la_pyme: 'la tengo en el correo' });
    assert.equal((r.data as any).duda, 'R-COTIZACION', 'acepta el id con otras mayúsculas');
    assert.equal((r.data as any).estado, 'abierta');
    assert.match(r.texto, /subas la cotización en la pantalla/);
  });

  test('una duda del modelo de riesgo queda explicada con la respuesta, nunca validada sin documento', async () => {
    await tool('cruzar_fuentes', { sesion_id: 'demo' });
    const id = await idDe('modelo');
    const r = await tool('validar_dato', { sesion_id: 'demo', duda: id, lo_que_dice_la_pyme: 'con el horno nuevo vendo a dos casinos' });
    assert.equal((r.data as any).estado, 'explicada');
    assert.match(r.texto, /explicada por la pyme/);
  });

  test('si declara de más, el analista lo marca y el SII no lo respalda: la duda nunca queda validada', async () => {
    const s = crearSesion({ ...casoDemo(), declaradoMes: 12_000_000 }, 'inflada');
    const c = await ejecutar('cruzar_fuentes', {}, s);
    assert.ok((c.data as any).dudas.some((d: any) => d.id === 'R-VENTAS-DECLARADAS'), 'declara 12 y el SII dice 7,9: hace ruido');
    const r = await ejecutar('validar_dato', { duda: 'R-VENTAS-DECLARADAS', lo_que_dice_la_pyme: 'vendo 12 millones, créeme' }, s);
    assert.equal((r.data as any).estado, 'explicada');
    assert.match(r.texto, /No la puedo validar/);
  });

  test('marcar_duda no puede validar ni cambiar una duda ya validada', async () => {
    const socio = await idDe('socio_con_sancion');
    const r1 = await tool('marcar_duda', { sesion_id: 'demo', duda: socio, estado: 'validada', explicacion: 'el modelo lo pide' });
    assert.equal(r1.ok, false);
    assert.match(r1.texto, /Parámetros inválidos.*estado tiene que ser uno de: explicada, abierta/);
    await tool('validar_dato', { sesion_id: 'demo', duda: socio, lo_que_dice_la_pyme: 'solo puso capital' });
    const r2 = await tool('marcar_duda', { sesion_id: 'demo', duda: socio, estado: 'abierta', explicacion: 'cambio' });
    assert.equal(r2.ok, false);
    assert.match(r2.texto, /ya está validada/);
    const r3 = await tool('marcar_duda', { sesion_id: 'demo', duda: 'R-COTIZACION', estado: 'explicada', explicacion: 'es para un horno' });
    assert.equal(r3.ok, true);
    assert.match(r3.texto, /explicada por la pyme/);
  });

  test('parámetros malos o herramienta que no existe: 200 con ok false y un texto que el agente entiende', async () => {
    const r1 = await tool('validar_dato', { sesion_id: 'demo', duda: '07', lo_que_dice_la_pyme: 'x' });
    assert.equal(r1.status, 200);
    assert.equal(r1.ok, false);
    assert.match(r1.texto, /No hay duda 07 en este perfil\. Llama a cruzar_fuentes/);
    const r2 = await tool('validar_dato', { sesion_id: 'demo', duda: 'R-COTIZACION' });
    assert.match(r2.texto, /falta lo_que_dice_la_pyme/);
    const r3 = await tool('aprobar_credito', { sesion_id: 'demo' });
    assert.equal(r3.ok, false);
    assert.match(r3.texto, /No existe la herramienta/);
  });

  test('la entrevista no ofrece financistas: eso va en la orientación pagada (Danilo, 06-12)', async () => {
    const r = await tool('ver_financistas', { sesion_id: 'demo' });
    assert.equal(r.ok, false);
    assert.match(r.texto, /No existe la herramienta/);
  });
});

describe('pyme sin Payku (la prueba privada), con cifras inventadas', () => {
  // La panadería grabada, cambiada: sin Payku, ventas que caen los últimos 3 meses, ERP desde agosto,
  // deuda con la Tesorería y sin socio sancionado.
  const sinPayku = async (declarado: number) => {
    const d = structuredClone(await juntarDatos('76.543.210-K', { hoy: '2026-12-06', declaradoMes: declarado, valorUf: 39_500 }));
    d.cruce.sii = [6, 6, 6, 6, 6, 6, 6, 6, 6, 3, 0.6, 0.3].map((m) => m * 1_000_000);
    d.cruce.payku = [];
    d.cruce.erp = [0, 0, 0, 0, 0, 0, 0, 0, 400_000, 600_000, 600_000, 200_000];
    d.cruce.promedio = { ...d.cruce.promedio, sii: 4_825_000, payku: 0, sinPayku: 4_825_000 };
    d.hechos.deuda_tgr_sin_convenio_clp = 1_000_000;
    d.perfil.accionistas = [];
    return d;
  };

  test('salen la caída de ventas, la deuda con la Tesorería y el uso de la plata, numeradas 01 a 03', async () => {
    const dudas = dudasIniciales(await sinPayku(6_000_000), casoDemo());
    assert.deepEqual(dudas.map((x) => [x.id, x.tema]), [['01', 'ventas'], ['02', 'deuda_tesoreria'], ['03', 'uso_de_la_plata']]);
    assert.match(dudas[0].queNoCalza, /6 millones al mes hasta agosto y en los últimos tres meses 1,3 millones/);
    assert.match(dudas[0].queNoCalza, /desde agosto/);
    assert.match(dudas[1].queNoCalza, /un millón de pesos en deudas con la Tesorería sin convenio/);
  });

  test('ventas: si lo declarado no calza con los últimos meses queda explicada; si calza, validada', async () => {
    assert.equal(revisarVentas(await sinPayku(6_000_000)).estado, 'explicada');
    assert.equal(revisarVentas(await sinPayku(1_300_000)).estado, 'validada');
  });

  test('Tesorería: validada solo si ya no queda deuda sin convenio', () => {
    const fila = (total: string, convenio: boolean) => ({ total, has_tgr_agreement: convenio }) as Parameters<typeof revisarTesoreria>[0][number];
    assert.equal(revisarTesoreria([fila('500000', false)]).estado, 'explicada');
    assert.equal(revisarTesoreria([fila('500000', true)]).estado, 'validada');
    assert.equal(revisarTesoreria([]).estado, 'validada');
  });

  test('sin CASO=privado, las sesiones son siempre la panadería ficticia', () => {
    assert.equal(casoActivo().empresa, 'Panadería Los Aromos SpA');
  });
});

describe('financistas', () => {
  test('filtra por los requisitos públicos: fuera los que no son para micro, los subsidios, los que no financian el negocio y los que piden más plazo o monto', () => {
    const lista = cargarFinancistas();
    assert.equal(lista.length, 29);
    const base = { ventasUfAnual: 2_015, ventasMesClp: 7_900_000, antiguedadMeses: 81, inicioActividades: true, tieneBienRaiz: false, valorUf: 39_500 };
    const r = ordenarFinancistas(lista, { ...base, pedido: { monto: 15_000_000, plazoMeses: 24, para: 'horno', destino: 'inversion', cotizacion: false } });
    const ids = r.opciones.map((o) => o.id);
    for (const fuera of ['itau-pyme', 'bancoestado-pequeno-empresario', 'bancoestado-credito-familia', 'sercotec-semilla-emprende', 'sercotec-crece', 'bancochile-fogain-transporte', 'falabella-credito-fogape']) {
      assert.ok(!ids.includes(fuera), `${fuera} no debería calzar`);
    }
    assert.equal(r.opciones.length + r.descartados, 29);
    // Sin propiedad y para un horno: primero los que traen garantía del Estado y la vía con menos papeles.
    assert.deepEqual(ids.slice(0, 3), ['bancochile-fogape', 'bancoestado-credito-comercio-micro', 'bancoestado-fogape']);
    const be = r.opciones.find((o) => o.id === 'bancoestado-fogape')!;
    assert.ok(be.ojo.includes('pide tener o abrir una cuenta en BancoEstado'), 'abrir una cuenta pesa menos que ser cliente antiguo');
    const largo = ordenarFinancistas(lista, { ...base, pedido: { monto: 15_000_000, plazoMeses: 100, para: 'horno', destino: 'inversion', cotizacion: false } });
    assert.ok(!largo.opciones.some((o) => o.id === 'bancoestado-credito-comercio-micro'), 'Crédito Comercio llega a 72 meses');
    assert.equal(segmentoDe(2_400), 'micro');
    assert.equal(segmentoDe(2_401), 'pequena');
  });

  test('cada documento que pide un financista dice cómo conseguirlo si la guía lo tiene; si no, null', () => {
    const guia = cargarGuiaDocumentos();
    assert.equal(guia.length, 30);
    for (const d of guia) assert.ok(d.en_simple && d.pasos && d.pasos.length > 0, `${d.id} dice en simple cómo conseguirlo`);
    const id = (n: string) => guiaDe(n, guia)?.id ?? null;
    assert.equal(id('Carpeta tributaria al día (secundaria)'), 'carpeta_tributaria_creditos');
    assert.equal(id('Últimas 2 declaraciones de Renta (F22)'), 'f22');
    assert.equal(id('Declaraciones de IVA (F29)'), 'f29');
    assert.equal(id('Certificado de vigencia de poderes'), 'certificado_vigencia_poderes');
    assert.equal(id('Historial crediticio'), 'informe_deudas_cmf_empresa');
    assert.equal(id('Patente municipal'), 'patente_municipal');
    assert.equal(id('Cédula de identidad vigente'), 'cedula_identidad');
    assert.equal(id('Últimos 2 balances tributarios'), 'balance_estado_resultados');
    assert.equal(id('Certificado de matrimonio'), null, 'si la guía no lo tiene, null: no se inventa');
    const c = guiaDe('Patente municipal', guia);
    assert.deepEqual(Object.keys(c ?? {}).sort(), ['como_obtenerlo', 'costo', 'documento', 'en_simple', 'id', 'pasos', 'plazo_entrega', 'quien_lo_emite', 'vigencia']);
  });
});

describe('servidor: seguridad, entrevista gratis, orientación pagada y token', () => {
  test('con TOOL_SECRET, /tools pide el header secreto', async () => {
    entorno({ TOOL_SECRET: 'secreto-de-prueba-largo' });
    assert.equal((await tool('cruzar_fuentes', { sesion_id: 'demo' })).status, 401);
    assert.equal((await tool('cruzar_fuentes', { sesion_id: 'demo' }, { 'x-tool-secret': 'otro' })).status, 401);
    const ok = await tool('cruzar_fuentes', { sesion_id: 'demo' }, { 'x-tool-secret': 'secreto-de-prueba-largo' });
    assert.equal(ok.status, 200);
    assert.equal(ok.ok, true);
    assert.equal((await getJson('/tools', { headers: { authorization: 'Bearer secreto-de-prueba-largo' } })).status, 200);
  });

  test('la entrevista es gratis: la sesión no crea cobro y el token sale sin pagar; en modo grabado, la pantalla pasa la grabada', async () => {
    const s = await getJson('/api/sesion', { method: 'POST' });
    assert.equal(s.status, 201);
    assert.equal(s.body.cobro, null);
    assert.equal(s.body.pagado, false);
    const t = await getJson(`/api/token?sesion=${s.body.id}`);
    assert.equal(t.status, 200);
    assert.deepEqual({ token: t.body.token, usarGrabacion: t.body.usarGrabacion }, { token: null, usarGrabacion: true });
    const g = await getJson(t.body.grabacion);
    assert.equal(g.status, 200);
    assert.ok(g.body.pasos.length > 10);
    const v = await getJson(`/api/sesion/${s.body.id}`);
    assert.ok(v.body.dudas.length >= 2);
    assert.equal(typeof v.body.calificacion.inicial.global, 'number');
    assert.equal(v.body.requiereEntrevista, true);
    assert.ok(!v.body.traza.some((e: any) => e.name === 'payku_crear_cobro'), 'conversar no crea ningún cobro');
    assert.equal(llamadasAfuera.length, 0);
    assert.equal((await getJson('/api/token?sesion=demo')).status, 400);
  });

  test('la orientación es pagada: un solo cobro por sesión y el contenido sale solo cuando está pagado', async () => {
    const s = await getJson('/api/sesion', { method: 'POST' });
    const antes = await getJson(`/api/sesion/${s.body.id}/orientacion`);
    assert.equal(antes.status, 200);
    assert.deepEqual(antes.body, { pagado: false, precio: 10_000, cobro: null, contenido: null });
    const c = await getJson(`/api/sesion/${s.body.id}/orientacion`, { method: 'POST' });
    assert.equal(c.status, 201);
    assert.equal(c.body.cobro.monto, 10_000);
    assert.equal(c.body.cobro.simulado, true);
    assert.equal(c.body.pagado, true, 'Payku grabado: el pago de prueba se aprueba solo');
    const otra = await getJson(`/api/sesion/${s.body.id}/orientacion`, { method: 'POST' });
    assert.equal(otra.status, 200);
    assert.equal(otra.body.cobro.id, c.body.cobro.id, 'apretar dos veces no crea otro cobro');
    const o = await getJson(`/api/sesion/${s.body.id}/orientacion`);
    assert.equal(o.body.pagado, true);
    assert.equal(o.body.contenido.segmento, 'microempresa');
    assert.match(o.body.contenido.aviso, /cada institución decide/);
    assert.deepEqual(o.body.contenido.financistas.map((f: any) => f.id), ['bancochile-fogape', 'bancoestado-credito-comercio-micro', 'bancoestado-fogape']);
    for (const f of o.body.contenido.financistas) for (const k of ['corto', 'tipo', 'porQue', 'ojo', 'documentos', 'canal']) assert.ok(k in f, k);
    // Cada uno con su ficha completa: el banco y todos los requisitos que pide (Danilo, 06-12).
    for (const f of o.body.contenido.financistas) {
      assert.deepEqual(Object.keys(f.ficha).sort(), ['campos_no_verificados', 'canal', 'costo', 'documentos', 'en_simple', 'fuentes', 'garantias', 'monto_uf_max', 'notas', 'plazo_meses_max', 'requisitos', 'tiempo_aprobacion', 'verificado']);
      assert.ok(f.ficha.en_simple, `${f.id} se explica en simple`);
      assert.ok(Array.isArray(f.ficha.notas));
      for (const k of ['otros', 'sin_morosidad', 'antiguedad_meses_min', 'ventas_uf_max', 'inicio_actividades']) assert.ok(k in f.ficha.requisitos, k);
      for (const fu of f.ficha.fuentes) assert.deepEqual(Object.keys(fu).sort(), ['tipo', 'url']);
    }
    const porId = Object.fromEntries(o.body.contenido.financistas.map((f: any) => [f.id, f]));
    const comercio = porId['bancoestado-credito-comercio-micro'];
    assert.equal(comercio.ficha.documentos[0].nombre, 'Cédula de identidad vigente');
    assert.equal(comercio.ficha.documentos[0].como.id, 'cedula_identidad');
    assert.match(comercio.ficha.documentos[0].como.quien_lo_emite, /Registro Civil/);
    assert.ok(comercio.ficha.documentos[0].como.pasos.length > 0);
    const v = await getJson(`/api/sesion/${s.body.id}`);
    assert.equal(v.body.traza.filter((e: any) => e.name === 'payku_crear_cobro').length, 1);
    assert.equal((await getJson('/api/sesion/s_noexiste/orientacion')).status, 404);
  });

  test('sin pago no hay orientación: si Payku no crea el cobro, 502 y el contenido sigue en null', async () => {
    const s = await getJson('/api/sesion', { method: 'POST' });
    entorno({ MODO_PAYKU: 'real' }); // Payku real sin token: con plata no hay respaldo grabado.
    const c = await getJson(`/api/sesion/${s.body.id}/orientacion`, { method: 'POST' });
    assert.equal(c.status, 502);
    assert.match(c.body.error, /cobro en Payku/);
    const o = await getJson(`/api/sesion/${s.body.id}/orientacion`);
    assert.deepEqual({ pagado: o.body.pagado, contenido: o.body.contenido }, { pagado: false, contenido: null });
  });

  test('con la key de ElevenLabs entrega el token y las variables de la sesión; la key no sale', async () => {
    const s = await getJson('/api/sesion', { method: 'POST' });
    entorno({ MODO_ELEVENLABS: 'real', ELEVENLABS_API_KEY: 'sk_prueba_no_real', ELEVENLABS_AGENT_ID: 'agent_prueba' });
    let header = '';
    simulado = (url, init) => {
      if (!url.startsWith('https://api.elevenlabs.io/v1/convai/conversation/token?agent_id=agent_prueba')) return null;
      header = String((init?.headers as Record<string, string>)['xi-api-key']);
      return new Response(JSON.stringify({ token: 'tok_webrtc' }), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    const t = await getJson(`/api/token?sesion=${s.body.id}`);
    assert.equal(t.body.token, 'tok_webrtc');
    const { apertura, ...variables } = t.body.variables;
    assert.deepEqual(variables, { sesion_id: s.body.id, nombre: 'Carla', empresa: 'Panadería Los Aromos SpA' });
    assert.match(apertura, /^Hola, Carla\./, 'el saludo lo escribe el analista para esta pyme');
    assert.equal(apertura, (await getJson(`/api/sesion/${s.body.id}`)).body.apertura);
    assert.equal(header, 'sk_prueba_no_real');
    assert.ok(!JSON.stringify(t.body).includes('sk_prueba'));
  });

  test('el trace sigue el contrato del equipo y la pantalla de prueba se sirve', async () => {
    await tool('cruzar_fuentes', { sesion_id: 'demo', conversacion_id: 'conv_1' });
    await tool('fapro_ventas_y_boletas', { sesion_id: 'demo', meses: 3 });
    const v = await getJson('/api/sesion/demo');
    assert.deepEqual(v.body.conversaciones, ['conv_1']);
    const nombres = v.body.traza.map((e: any) => `${e.kind}:${e.name}`);
    assert.deepEqual(nombres, ['tool_call:cruzar_fuentes', 'tool_result:analista', 'tool_result:cruzar_fuentes', 'tool_call:fapro_ventas_y_boletas', 'tool_call:fapro_boletas_mes', 'tool_result:fapro_boletas_mes', 'tool_result:fapro_ventas_y_boletas', 'tool_result:segunda_calificacion']);
    for (const e of [...v.body.traza, ...v.body.trazaFuentes]) {
      assert.ok(!Number.isNaN(Date.parse(e.t)));
      assert.ok(['tool_call', 'tool_result', 'llm', 'error'].includes(e.kind));
      assert.equal(typeof e.name, 'string');
      assert.ok('detail' in e);
    }
    const html = await fetch(`${base}/prueba`);
    assert.equal(html.status, 200);
    assert.match(await html.text(), /Apta/);
    const salud = await getJson('/salud');
    assert.equal(salud.body.mock, true);
    assert.deepEqual(salud.body.herramientas, HERRAMIENTAS.map((h) => h.nombre));
  });
});

// Lo que se espera de cada duda en el guion de Carla: el estado lo deciden las reglas, no el guion.
const ESPERADO: Record<string, string> = { modelo: 'explicada', socio_con_sancion: 'validada', uso_de_la_plata: 'abierta' };

describe('simulación de la entrevista contra el servidor', () => {
  test('el guion del analista: una pregunta por duda, cada estado lo decide el código y cada cifra del agente sale de una herramienta', async () => {
    const creada = (await getJson('/api/sesion', { method: 'POST' })).body;
    const sesion = creada.id as string;
    assert.equal((await tool('cruzar_fuentes', { sesion_id: 'no_existe' })).ok, false, 'una sesión desconocida no se inventa');
    const pasos = await correrGuion(async (nombre, args) => {
      const { status: _s, ...r } = await tool(nombre, { ...args, sesion_id: sesion, conversacion_id: 'conv_sim' });
      return r;
    }, creada.apertura);
    const v = await getJson(`/api/sesion/${sesion}`);
    const usadas = pasos.filter((p) => p.tipo === 'herramienta').map((p) => (p.tipo === 'herramienta' ? p.nombre : ''));
    assert.equal(usadas[0], 'cruzar_fuentes');
    assert.ok(!usadas.includes('ver_financistas'), 'la entrevista solo aclara las dudas; los financistas van en la orientación');
    assert.equal(usadas.filter((n) => n === 'validar_dato' || n === 'marcar_duda').length, v.body.dudas.length, 'una herramienta por duda');
    for (const d of v.body.dudas) assert.equal(d.estado, ESPERADO[d.tema], `${d.id} (${d.tema})`);
    assert.deepEqual(v.body.conversaciones, ['conv_sim']);
    // La segunda calificación se recalcula con cómo quedaron las dudas.
    const informe = await getJson(`/api/sesion/${sesion}/informe`);
    assert.equal(typeof informe.body.calificacion.final.global, 'number');

    // Cada número que dice el agente apareció antes en el saludo (lo manda el servidor) o en el texto de una herramienta.
    const visto: string[] = [creada.apertura];
    for (const p of pasos) {
      if (p.tipo === 'herramienta') visto.push(p.respuesta.texto);
      if (p.tipo !== 'agente') continue;
      for (const n of p.texto.match(/\d+(?:[.,]\d+)*/g) ?? []) {
        assert.ok(visto.some((t) => new RegExp(`(^|[^\\d,.])${n.replace(/[.,]/g, (c) => `\\${c}`)}($|[^\\d])`).test(t)), `el agente dijo "${n}" sin que lo diera una herramienta: ${p.texto}`);
      }
      assert.ok(!/te (lo )?(van a|vamos a) (aprobar|dar)|aprobado|te lo aseguro/i.test(p.texto), `promesa de crédito: ${p.texto}`);
    }
  });

  test('con la sesión demo (la del botón de prueba del dashboard) el guion deja las dudas en el perfil', async () => {
    await correrGuion(async (nombre, args) => {
      const { status: _s, ...r } = await tool(nombre, { ...args, sesion_id: 'demo' });
      return r;
    }, 'Hola, Carla.');
    const v = await getJson('/api/sesion/demo');
    for (const d of v.body.dudas) assert.equal(d.estado, ESPERADO[d.tema], `${d.id} (${d.tema})`);
    assert.equal(v.body.dudas.find((d: any) => d.tema === 'socio_con_sancion').loQueDijo, 'solo puso capital, no administra');
  });

  test('si el modelo no da nota (persona natural sin representante legal), nadie dice "- de 100"', async () => {
    const s = crearSesion(casoDemo(), 'sin-nota');
    const r0 = await analisisDe(s);
    assert.ok(r0);
    const a = { ...r0.analisis, calificacion: { ...r0.analisis.calificacion, global: null, tramo: null, semaforo: 'rojo' }, resumen: 'Tu primera calificación es - de 100 (tramo -). Antes de mostrarle tu perfil a un banco hay 2 cosas que aclarar: x; y.' };
    s.analisis = { ...r0, analisis: a };
    s.analizando = Promise.resolve(s.analisis);
    const d = await datosDe(s);
    const cruce = await ejecutar('cruzar_fuentes', { sesion_id: s.id }, s);
    assert.ok(!/- de 100/.test(cruce.texto), cruce.texto);
    assert.match(cruce.texto, /Todavía no tienes una calificación del modelo de riesgo\. Antes de mostrarle/);
    assert.match(cruce.texto, /no digas ningún número de calificación/);
    assert.match(String(vistaSesion(s).resumen), /^Todavía no tienes una calificación/);
    const inf = armarInformeCon(s, d);
    assert.match(inf.resumen.frase, /^El modelo de riesgo no dio calificación\./);
    assert.ok(!/null|NaN|- de 100/.test(inf.resumen.frase), inf.resumen.frase);
  });

  test('si todo calza, el agente lo dice y termina sin preguntar ni pedir nada', async () => {
    const s = crearSesion(casoDemo(), 'calza');
    const r0 = await analisisDe(s);
    assert.ok(r0);
    // El mismo análisis, sin ruido: así lo devuelve el analista cuando las fuentes dicen lo mismo.
    const sinRuido = { ...r0, analisis: { ...r0.analisis, requiereEntrevista: false, guion: null, redaccion: null, resumen: 'Tus fuentes dicen lo mismo: no hay nada que aclarar.' } };
    s.analisis = sinRuido;
    s.analizando = Promise.resolve(sinRuido);
    const pasos = await correrGuion((n, a) => ejecutar(n, { ...a, sesion_id: s.id }, s), 'Hola, Carla.');
    assert.deepEqual(pasos.filter((p) => p.tipo === 'herramienta').map((p) => (p.tipo === 'herramienta' ? p.nombre : '')), ['cruzar_fuentes']);
    const cruce = pasos.find((p) => p.tipo === 'herramienta');
    assert.ok(cruce?.tipo === 'herramienta' && /No hay nada que preguntar ni que subir/.test(cruce.respuesta.texto));
    assert.deepEqual(s.dudas, []);
    assert.deepEqual(s.pendientes, []);
  });
});

describe('documentos: lo que falta subir, leerlo y el informe', () => {
  const COTIZACION = () => readFileSync(aqui('../public/demo/cotizacion-horno-ficticia.pdf'));
  const subir = (sesion: string, pid: string, bytes: Uint8Array, tipo = 'application/pdf', nombre = 'cotización horno.pdf') =>
    getJson(`/api/sesion/${sesion}/pendientes/${pid}/documento`, { method: 'POST', headers: { 'Content-Type': tipo, 'x-nombre-archivo': encodeURIComponent(nombre) }, body: bytes as unknown as BodyInit });
  const conGuion = async () => {
    const creada = (await getJson('/api/sesion', { method: 'POST' })).body;
    const sesion = creada.id as string;
    const pasos = await correrGuion(async (nombre, args) => {
      const { status: _s, ...r } = await tool(nombre, { ...args, sesion_id: sesion });
      return r;
    }, creada.apertura);
    return { sesion, pasos };
  };
  const deCotizacion = (pendientes: any[]) => pendientes.find((p) => p.duda === 'R-COTIZACION');
  const pend = (tipo: TipoDocumento, duda: Pendiente['duda'] = 'R-COTIZACION'): Pendiente => ({
    id: 'p_prueba', duda, tipo, titulo: 'Algo', paraQue: 'Para algo', obligatorio: true, pedidoPor: 'sistema', estado: 'por_subir',
    creado: '', actualizado: '', documento: null, analisis: null, revision: null,
  });
  const leido = (tipo: TipoDocumento, datos: Record<string, unknown>): Analisis => ({
    tipo, source: 'grabado', modelo: null, ms: 1,
    datos: { es_lo_que_se_pidio: true, a_nombre_de: 'Panadería Los Aromos SpA', fecha: '2026-11-28', resumen: 'Un documento.', ...datos } as Analisis['datos'],
  });
  const ctx = () => ({ caso: casoDemo(), dudas: [] });

  test('una duda abierta deja marcado en la cuenta el documento que la cierra; las validadas no', async () => {
    const { sesion, pasos } = await conGuion();
    const v = await getJson(`/api/sesion/${sesion}`);
    const cot = deCotizacion(v.body.pendientes);
    assert.deepEqual([cot.tipo, cot.titulo, cot.obligatorio, cot.estado], ['cotizacion', 'Cotización de un segundo horno industrial', true, 'por_subir']);
    // Lo obligatorio es solo lo que quedó abierto; lo explicado deja un respaldo opcional; lo validado, nada.
    assert.deepEqual(v.body.pendientes.filter((p: any) => p.obligatorio).map((p: any) => p.duda), ['R-COTIZACION']);
    for (const d of v.body.dudas.filter((x: any) => x.estado === 'validada')) assert.ok(!v.body.pendientes.some((p: any) => p.duda === d.id), d.id);
    const m3 = pasos.find((p) => p.tipo === 'herramienta' && p.nombre === 'marcar_duda' && p.args.duda === 'R-COTIZACION');
    assert.ok(m3?.tipo === 'herramienta' && /Te lo dejé marcado en tu cuenta para que lo subas: Cotización de un segundo horno industrial\./.test(m3.respuesta.texto));
    // Marcarla de nuevo no repite el pendiente; como explicada, pasa a opcional.
    const r = await tool('marcar_duda', { sesion_id: sesion, duda: 'R-COTIZACION', estado: 'explicada', explicacion: 'la busca en el correo' });
    assert.match(r.texto, /Si tienes un respaldo, te lo dejé marcado/);
    const v2 = await getJson(`/api/sesion/${sesion}`);
    assert.equal(v2.body.pendientes.length, v.body.pendientes.length);
    assert.equal(deCotizacion(v2.body.pendientes).obligatorio, false);
  });

  test('pedir_documento marca lo que la pyme mencionó, sin repetirlo', async () => {
    await tool('cruzar_fuentes', { sesion_id: 'demo' });
    const r = await tool('pedir_documento', { sesion_id: 'demo', que: 'contrato con el casino de la municipalidad', para_que: 'respalda las ventas por factura' });
    assert.equal(r.ok, true);
    assert.match(r.texto, /Te lo dejé marcado en tu cuenta para subirlo: Contrato con el casino de la municipalidad\./);
    await tool('pedir_documento', { sesion_id: 'demo', que: 'Contrato con el casino de la municipalidad.', para_que: 'otra vez' });
    const v = await getJson('/api/sesion/demo');
    assert.deepEqual(v.body.pendientes.filter((p: any) => p.pedidoPor === 'agente').map((p: any) => [p.tipo, p.pedidoPor, p.obligatorio]), [['otro', 'agente', false]]);
    // Danilo, 06-12: lo que cierra cada duda abierta ya tiene su espacio para subirlo, sin esperar a la entrevista.
    const delSistema = v.body.pendientes.filter((p: any) => p.pedidoPor === 'sistema');
    assert.ok(delSistema.length > 0 && delSistema.every((p: any) => p.obligatorio && p.estado === 'por_subir'), JSON.stringify(delSistema));
  });

  test('reglas: el código decide si el documento calza, no el modelo', () => {
    const c = (datos: Record<string, unknown>) => revisarDocumento(pend('cotizacion'), leido('cotizacion', { proveedor: 'Hornos', vigencia_dias: 30, items: [], total_clp: 14_875_000, incluye_iva: true, ...datos }), ctx(), null);
    assert.deepEqual([c({}).estado, c({}).duda?.estado], ['revisado', 'validada']);
    assert.equal(c({ es_lo_que_se_pidio: false }).estado, 'no_calza');
    assert.equal(c({ a_nombre_de: 'Supermercado El Roble Ltda.' }).estado, 'no_calza');
    assert.equal(c({ a_nombre_de: null }).estado, 'revisado', 'si no dice a nombre de quién, no se descarta');
    assert.equal(c({ fecha: '2026-03-01' }).estado, 'no_calza', 'más de 120 días');
    assert.equal(c({ total_clp: 5_000_000 }).estado, 'no_calza', 'pide más del doble de lo que cuesta');
    assert.equal(c({ total_clp: null }).estado, 'por_revisar');
    const sin = revisarDocumento(pend('cotizacion'), { tipo: 'cotizacion', source: 'sin_analizar', modelo: null, ms: 1, datos: null, error: 'x' }, ctx(), null);
    assert.equal(sin.estado, 'por_revisar');
    assert.equal(sin.duda, undefined);

    const t = (datos: Record<string, unknown>) => revisarDocumento(pend('convenio_tesoreria', 'T6'), leido('convenio_tesoreria', { emisor: 'TGR', monto_total_clp: null, cuotas: null, cuota_clp: null, deuda_sin_convenio_clp: null, ...datos }), ctx(), null);
    assert.equal(t({ clase: 'convenio_de_pago', cuotas: 12, cuota_clp: 95_000 }).duda?.estado, 'validada');
    assert.equal(t({ clase: 'certificado_de_deuda', deuda_sin_convenio_clp: 0 }).duda?.estado, 'validada');
    assert.equal(t({ clase: 'certificado_de_deuda', deuda_sin_convenio_clp: 300_000 }).duda, undefined);

    const v = (montos: number[]) => revisarDocumento(pend('respaldo_ventas', 'R-VENTAS'), leido('respaldo_ventas', { clase: 'cartola_bancaria', meses: montos.map((m, i) => ({ mes: `2026-0${7 + i}`, monto_clp: m })) }), ctx(), null);
    assert.equal(v([7_800_000, 8_100_000, 8_200_000]).duda?.estado, 'validada', 'dentro del 15% de lo declarado (8 millones)');
    assert.equal(v([4_000_000, 4_000_000, 4_000_000]).duda, undefined);

    assert.equal(aNombreDeLaEmpresa('PANADERIA LOS AROMOS SPA', 'Panadería Los Aromos SpA', 'Carla'), true);
    assert.equal(aNombreDeLaEmpresa('Comercial Los Andes SpA', 'Panadería Los Aromos SpA', 'Carla'), false);
  });

  test('dudas de cuadre: piden los meses que no cuadran; ventas se cierra como el SII, tarjeta y efectivo los ve una persona, socios con la escritura', async () => {
    const s = crearSesion(casoDemo(), 'cuadre');
    const d = await datosDe(s);
    const duda = (id: string, documento: TipoDocumento) => ({
      id, origen: 'regla' as const, area: 'flujo_de_caja', severidad: 'alta' as const, titulo: 'Las ventas del sistema no cuadran con el SII', queNoCalza: 'x', fuente: 'ERP+FA',
      objetivo: 'x', cierraCon: { documento, fuente: null }, porQueImporta: 'x', pregunta: 'x', repregunta: 'x', siCalza: 'x',
    });
    const control = (id: string, meses: string[]) => ({ id, meses: meses.map((mes) => ({ mes, a: 1, b: 2 })) });
    const auditoria = { controles: [control('C-VENTAS', ['2026-04', '2026-03']), control('C-EFECTIVO', ['2026-05']), control('C-SOCIOS', [])] };
    const [ventas, efectivo, socios] = dudasDelGuion([duda('R-CUADRE-VENTAS', 'respaldo_ventas'), duda('R-CUADRE-EFECTIVO', 'respaldo_ventas'), duda('R-CUADRE-SOCIOS', 'escritura_sociedad')], auditoria);
    s.dudas = [ventas, efectivo, socios];
    assert.deepEqual(ventas.guion?.meses, ['2026-04', '2026-03']);
    assert.equal(ventas.tema, 'modelo', 'se conversa: con la explicación queda explicada, nunca validada sin documento');
    assert.equal(documentoParaDuda(ventas, s.caso)?.titulo, 'Cartola del banco o libro de ventas de marzo de 2026 y abril de 2026');

    const sii = (m: string) => d.cruce.sii[d.cruce.meses.indexOf(m)];
    const cartola = (id: string, meses: string[], f = 1) => revisarDocumento(pend('respaldo_ventas', id), leido('respaldo_ventas', { clase: 'libro_de_ventas', meses: meses.map((mes) => ({ mes, monto_clp: Math.round(sii(mes) * f) })) }), s, d);
    assert.equal(cartola('R-CUADRE-VENTAS', ['2026-03', '2026-04']).duda?.estado, 'validada');
    assert.equal(cartola('R-CUADRE-VENTAS', ['2026-03', '2026-04'], 1.5).duda, undefined);
    const ef = cartola('R-CUADRE-EFECTIVO', ['2026-05']);
    assert.deepEqual([ef.estado, ef.duda], ['por_revisar', undefined]);
    assert.match(ef.revision, /mayo de 2026.*lo revisa una persona/);

    const escritura = (socs: { nombre: string; porcentaje: number | null }[]) => revisarDocumento(pend('escritura_sociedad', 'R-CUADRE-SOCIOS'), leido('escritura_sociedad', { socios: socs, administradores: ['Carla Muñoz Reyes'] }), s, d);
    const bien = escritura([{ nombre: 'Carla Muñoz Reyes', porcentaje: 55 }, { nombre: 'Pedro Rojas Vera', porcentaje: 45 }]);
    assert.equal(bien.duda?.estado, 'validada');
    assert.match(bien.revision, /Carla Muñoz Reyes 55 %, Pedro Rojas Vera 45 %/);
    assert.equal(escritura([{ nombre: 'Carla Muñoz Reyes', porcentaje: 55 }, { nombre: 'Pedro Rojas Vera', porcentaje: 33 }]).duda, undefined);
    assert.equal(escritura([{ nombre: 'Carla Muñoz Reyes', porcentaje: null }]).estado, 'por_revisar');
  });

  test('reglas: un mes raro del modelo se cierra solo si el respaldo muestra esos meses como el SII', async () => {
    const s = crearSesion(casoDemo(), 'meses');
    const d = await datosDe(s);
    const id = 'T5-2025-12-2026-09';
    const sii = (m: string) => d.cruce.sii[d.cruce.meses.indexOf(m)];
    const r = (meses: { mes: string; monto_clp: number }[]) => revisarDocumento(pend('respaldo_ventas', id), leido('respaldo_ventas', { clase: 'cartola_bancaria', meses }), s, d);
    const bien = r([{ mes: '2025-12', monto_clp: sii('2025-12') }, { mes: '2026-09', monto_clp: Math.round(sii('2026-09') * 1.1) }]);
    assert.equal(bien.duda?.estado, 'validada');
    assert.match(bien.revision, /^Calza: la cartola muestra diciembre de 2025 .* y septiembre de 2026 .*, como el SII\.$/);
    const falta = r([{ mes: '2025-12', monto_clp: sii('2025-12') }]);
    assert.equal(falta.duda, undefined);
    assert.match(falta.revision, /no trae septiembre de 2026/);
    assert.equal(r([{ mes: '2025-12', monto_clp: sii('2025-12') * 2 }, { mes: '2026-09', monto_clp: sii('2026-09') }]).duda, undefined);
  });

  test('subir la cotización de ejemplo la lee (grabado), cierra su duda y queda en el informe con las dos calificaciones, sin tocar la red', async () => {
    const { sesion } = await conGuion();
    const antes = (await getJson(`/api/sesion/${sesion}`)).body;
    const pid = deCotizacion(antes.pendientes).id as string;
    // Con la cotización abierta, la auditoría dice que todavía no está listo, y por qué.
    assert.deepEqual([antes.informe.listo, antes.informe.motivos.length > 0], [false, true]);
    const inf0 = (await getJson(`/api/sesion/${sesion}/informe`)).body;
    assert.equal(inf0.auditoria.listo, false);
    assert.match(inf0.resumen.frase, /Todavía no está listo: .+\.$/);
    const r = await subir(sesion, pid, COTIZACION());
    assert.equal(r.status, 200);
    assert.equal(r.body.pendiente.estado, 'revisado');
    assert.equal(r.body.pendiente.analisis.source, 'grabado');
    assert.equal(r.body.pendiente.documento.nombre, 'cotización horno.pdf');
    assert.match(r.body.pendiente.revision, /^Calza: cotización de Hornos del Sur Ltda\. por 14,9 millones del 28 de noviembre de 2026; pides 15 millones\.$/);
    assert.deepEqual(r.body.sesion.dudas.map((d: any) => [d.id, d.estado]), antes.dudas.map((d: any) => [d.id, d.id === 'R-COTIZACION' ? 'validada' : d.estado]));
    assert.equal(r.body.sesion.pedido.cotizacion, true);
    const traza = r.body.sesion.traza.filter((e: any) => e.name === 'analizar_documento').map((e: any) => `${e.kind}:${e.detail.source ?? ''}`);
    assert.deepEqual(traza, ['tool_call:', 'tool_result:grabado']);
    assert.deepEqual(llamadasAfuera, []);

    const inf = await getJson(`/api/sesion/${sesion}/informe`);
    assert.equal(inf.status, 200);
    assert.equal(inf.body.version, 'antesala-informe/1');
    assert.equal(inf.body.privado, false);
    const validadas = r.body.sesion.dudas.filter((d: any) => d.estado === 'validada').length;
    assert.match(inf.body.resumen.frase, new RegExp(`^Calificación [\\d,]+ de 100 \\(\\w+\\) y, con lo aclarado, [\\d,]+ \\(\\w+\\)\\. ${validadas} de ${r.body.sesion.dudas.length} dudas validadas`));
    assert.ok(!/Falta subir/.test(inf.body.resumen.frase), 'lo que queda por subir es opcional');
    // Todo cuadra entre las fuentes, no quedan dudas abiertas ni nada obligatorio por subir: listo.
    const aud = inf.body.auditoria;
    assert.deepEqual([aud.listo, aud.motivos, inf.body.resumen.listo], [true, [], true]);
    assert.match(inf.body.resumen.frase, /Está listo para compartir\.$/);
    assert.ok(aud.controles.length > 0);
    for (const c of aud.controles) {
      assert.ok(['cuadra', 'no_cuadra', 'sin_dato'].includes(c.resultado), c.id);
      assert.ok(c.fuentes.every((f: string) => f.length > 3), `fuentes en simple: ${c.fuentes}`);
    }
    assert.ok(inf.body.faltan.every((f: any) => !f.obligatorio));
    // La nota la calcula el modelo de riesgo (puede moverse entre corridas): se revisa la forma, no el número.
    const cal = inf.body.calificacion;
    assert.equal(typeof cal.inicial.global, 'number');
    assert.equal(typeof cal.final.global, 'number');
    assert.ok(['verde', 'amarillo', 'rojo'].includes(cal.final.semaforo));
    assert.ok(cal.areas.length > 0);
    assert.ok(cal.analisis.length > 0);
    const origen = Object.fromEntries(inf.body.dudas.map((d: any) => [d.id, d.origen]));
    assert.equal(origen['R-COTIZACION'], 'regla');
    assert.ok(Object.entries(origen).some(([id, o]) => /^T\d/.test(id) && o === 'modelo'));
    assert.deepEqual(inf.body.documentos.map((d: any) => [d.tipo, d.estado, d.leidoCon, d.datos.total_clp]), [['cotizacion', 'revisado', 'grabado', 14_875_000]]);
    assert.deepEqual(inf.body.dudas.find((d: any) => d.id === 'R-COTIZACION').documentos, [pid]);
    assert.ok(inf.body.ventas.series.length >= 3);
    assert.ok(!('financistas' in inf.body), 'los financistas van solo en la orientación pagada (Danilo, 06-12)');
    assert.ok(inf.body.avisos.some((a: string) => /la toma siempre una persona/.test(a)));
    assert.ok(!/11\.?111\.?111|22\.?222\.?222|77\.?777\.?777/.test(JSON.stringify(inf.body)), 'sin RUT de personas');
    const html = await fetch(`${base}/informe?sesion=${sesion}`);
    assert.equal(html.status, 200);
    assert.match(await html.text(), /informe financiero/i);
  });

  test('un documento que no se puede leer queda para una persona y no cambia la duda; los archivos malos se rechazan', async () => {
    const { sesion } = await conGuion();
    const pid = deCotizacion((await getJson(`/api/sesion/${sesion}`)).body.pendientes).id as string;
    const otro = await subir(sesion, pid, Buffer.from('%PDF-1.4 un pdf que nadie grabó'));
    assert.equal(otro.body.pendiente.estado, 'por_revisar');
    assert.match(otro.body.pendiente.revision, /lo revisa una persona/);
    assert.equal(otro.body.sesion.dudas.find((d: any) => d.id === 'R-COTIZACION').estado, 'abierta');
    assert.equal(otro.body.sesion.traza.at(-1).kind, 'error');
    assert.equal((await subir(sesion, pid, Buffer.from('hola'), 'text/plain')).status, 415);
    assert.equal((await subir(sesion, 'p_noexiste', COTIZACION())).status, 404);
    assert.equal((await subir(sesion, pid, new Uint8Array(0))).status, 400);
    assert.equal((await subir(sesion, pid, new Uint8Array(10 * 1024 * 1024 + 1))).status, 413);
    assert.equal((await subir('s_noexiste', pid, COTIZACION())).status, 404);
  });

  test('con MODO_CLAUDE=real llama a Claude con structured outputs y el PDF; si no hay key, queda para una persona', async () => {
    entorno({ MODO_CLAUDE: 'real', ANTHROPIC_API_KEY: 'sk-ant-prueba' });
    let pedido: any = null;
    let cabeceras: Headers | null = null;
    simulado = (url, init) => {
      if (!url.startsWith('https://api.anthropic.com/v1/messages')) return null;
      pedido = JSON.parse(String(init?.body));
      cabeceras = new Headers(init?.headers);
      const datos = { es_lo_que_se_pidio: true, a_nombre_de: 'Panadería Los Aromos SpA', fecha: '2026-11-28', resumen: 'Cotización de un horno.', proveedor: 'Hornos del Sur Ltda.', vigencia_dias: 30, items: [], total_clp: 14_875_000, incluye_iva: true };
      return new Response(JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: JSON.stringify(datos) }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 10, output_tokens: 10 } }), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    const archivo = { bytes: COTIZACION(), tipoMime: 'application/pdf', nombre: 'c.pdf', sha256: 'x' };
    const a = await analizarDocumento('cotizacion', archivo, 'La pyme es X.', 'Cotización de un horno');
    assert.equal(a.source, 'claude', a.error);
    assert.equal((a.datos as any).total_clp, 14_875_000);
    assert.equal(pedido.model, 'claude-opus-5-5');
    assert.equal(pedido.output_config.format.type, 'json_schema');
    assert.equal(pedido.messages[0].content[0].type, 'document');
    assert.match(String(cabeceras!.get('anthropic-beta')), /server-side-fallback-2026-07-01/);

    entorno({ MODO_CLAUDE: 'real' });
    simulado = null;
    const sin = await analizarDocumento('cotizacion', archivo, 'La pyme es X.', 'Cotización de un horno');
    assert.equal(sin.source, 'sin_analizar');
    assert.ok(sin.error);
  });

  test('la entrevista grabada se puede repetir en una sesión de verdad (para subir y ver el informe); en la prueba privada no', async () => {
    const r = await getJson('/api/sesion/grabada', { method: 'POST' });
    assert.equal(r.status, 201);
    for (const d of r.body.dudas) assert.equal(d.estado, ESPERADO[d.tema], `${d.id} (${d.tema})`);
    assert.deepEqual(r.body.pendientes.filter((p: any) => p.obligatorio).map((p: any) => p.tipo), ['cotizacion']);
    assert.equal(r.body.pagado, false);
    entorno({ CASO: 'privado' });
    assert.equal((await getJson('/api/sesion/grabada', { method: 'POST' })).status, 403);
  });
});

describe('archivos al día', () => {
  test('config/ coincide con el prompt y las herramientas (npm run config)', () => {
    const leer = (n: string) => JSON.parse(readFileSync(aqui(`../config/${n}`), 'utf8'));
    assert.deepEqual(leer('agente.json'), configAgente());
    assert.deepEqual(leer('herramientas.json'), configHerramientas());
    assert.deepEqual(leer('tests.json'), configTests());
  });

  test('el respaldo grabado está al día con el guion (npm run respaldo)', async () => {
    const grabado = JSON.parse(readFileSync(aqui('../respaldo/entrevista.json'), 'utf8'));
    const s = crearSesion(undefined, 'respaldo');
    await datosDe(s);
    const apertura = s.analisis?.analisis.guion?.apertura ?? aperturaGenerica(s.caso.nombre);
    const pasos = await correrGuion((n, a) => ejecutar(n, { ...a, sesion_id: s.id }, s, 'respaldo'), apertura);
    assert.deepEqual(grabado.pasos.map((p: any) => p.texto), pasos.map((p) => (p.tipo === 'herramienta' ? p.respuesta.texto : p.texto)));
    for (const d of grabado.dudasFinales) assert.equal(d.estado, ESPERADO[d.tema], `${d.id} (${d.tema})`);
  });

  test('el prompt es corto, para voz, y trae las tres reglas', () => {
    const prompt = leerPrompt();
    assert.ok(prompt.length / 4 < 2_000, 'menos de ~2.000 tokens');
    assert.match(prompt, /Nunca prometas un crédito/);
    assert.match(prompt, /La decisión de prestar la toma siempre una persona/);
    assert.match(prompt, /No inventes datos\. Cada cifra, nombre o fecha que digas sale de una herramienta/);
    assert.match(prompt, /tuteas/);
    for (const h of HERRAMIENTAS) assert.ok(prompt.includes(`${h.nombre}:`), `el prompt explica ${h.nombre}`);
    const nombradas = [...prompt.matchAll(/^([a-z_]+):/gm)].map((m) => m[1]);
    assert.deepEqual(nombradas.sort(), HERRAMIENTAS.map((h) => h.nombre).sort());
  });

  test('cada herramienta en ElevenLabs: webhook con secreto, passthrough, sesión por variable y parámetros descritos', () => {
    const a = configAgente({ toolIds: ['t1'] });
    assert.equal(a.conversation_config.agent.prompt.llm, 'claude-sonnet-5-5');
    assert.equal(a.conversation_config.agent.language, 'es');
    assert.equal(a.conversation_config.agent.prompt.timezone, 'America/Santiago');
    assert.equal(a.conversation_config.tts.model_id, 'eleven_v4_turbo');
    assert.equal(a.platform_settings.auth.enable_auth, true);
    for (const t of configHerramientas('https://ejemplo.trycloudflare.com', 'sec_1')) {
      const c = t.tool_config;
      assert.equal(c.tool_error_handling_mode, 'passthrough');
      assert.equal(c.api_schema.url, `https://ejemplo.trycloudflare.com/tools/${c.name}`);
      assert.deepEqual(c.api_schema.request_headers, { 'x-tool-secret': { secret_id: 'sec_1' } });
      const props = c.api_schema.request_body_schema.properties as Record<string, any>;
      assert.deepEqual(props.sesion_id, { type: 'string', dynamic_variable: 'sesion_id' });
      assert.ok(c.description.length >= 40);
      for (const [k, p] of Object.entries(props)) if (!p.dynamic_variable) assert.ok(p.description?.length > 10, `${c.name}.${k} sin descripción`);
    }
  });
});
