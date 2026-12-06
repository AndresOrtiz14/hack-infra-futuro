// Pruebas del analista, sin red y sin gastar en Claude: el modelo de riesgo corre de verdad (si está el repo del
// equipo) y Claude se reemplaza por un redactor de prueba.
// Correr: npm run probar
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { analizar, auditar, auditarCierre, cerrarEntrevista, cifrasNuevas, detectarRuido, ruidoDeAuditoria } from '../src/index.ts';
import type { OpcionesAnalisis, Redactor } from '../src/index.ts';
import { armarExpediente } from '../../senales/src/expediente.ts';
import { evaluar } from '../../senales/src/riesgo.ts';
import type { EvaluacionRiesgo } from '../../senales/src/riesgo.ts';

process.env.USE_MOCKS = '1';
process.env.MODO_CLAUDE = 'grabado';
for (const v of ['MODO_FAPRO', 'MODO_PAYKU', 'MODO_FINTOC', 'MODO_CROMA', 'MODO_HIGESTIO', 'GRABAR']) delete process.env[v];

const hayModelo = existsSync(join(process.env.RIESGO_REPO ?? join(import.meta.dirname, '..', '..', '..'), 'modules', 'riesgo', '__init__.py'));
const conModelo = { skip: hayModelo ? false : 'sin el repo del equipo' };

const PANADERIA: OpcionesAnalisis = {
  hoy: '2026-12-06', razonSocial: 'Panadería Los Aromos SpA', slug: 'panaderia-los-aromos', contacto: 'Carla', subdominioHigestio: 'panaderialosaromos',
  declarado: { montoSolicitado: 15_000_000, plazoMeses: 24, destinoFondos: 'inversion', rubro: 'panaderia', ventasMes: 8_000_000 },
};

/** Lo que devolvería Claude: copia la plantilla de cada duda con un texto propio. */
const redactorBueno: Redactor = async (_s, pedido) => {
  const ids = [...pedido.matchAll(/\[([^\]]+)\]/g)].map((m) => m[1]);
  return {
    modelo: 'claude-de-prueba',
    data: {
      resumen: 'Te fue bien en casi todo; quedan unas cosas por aclarar.',
      apertura: 'Hola, Carla. Revisemos unas cosas.',
      dudas: ids.map((id) => ({ id, porQueImporta: 'Al banco le importa.', pregunta: `Pregunta de ${id}, por 15,0 millones.`, repregunta: '¿Me lo muestras?', siCalza: 'Listo.' })),
      cierre: 'Gracias, Carla.',
    },
  };
};

describe('lo que hace ruido lo decide el código', () => {
  test('la panadería: las dudas abiertas del modelo, la sanción del socio y la cotización; lo declarado calza con el SII', conModelo, async () => {
    const { expediente } = await armarExpediente('76.543.210-K', PANADERIA);
    const e = (await evaluar(expediente)).data!;
    const ruido = detectarRuido(e, expediente, PANADERIA.declarado);
    // Todo lo abierto y accionable del modelo, menos las áreas sin datos para puntuar ("cobertura"), que no se conversan.
    const delModelo = e.faltantes.filter((f) => (f.estado ?? 'abierta') === 'abierta' && f.accionable !== false && f.disparador !== 'cobertura').map((f) => f.id);
    assert.deepEqual(ruido.filter((r) => r.origen === 'modelo').map((r) => r.id).sort(), delModelo.sort());
    assert.deepEqual(ruido.filter((r) => r.origen === 'regla').map((r) => r.id).sort(), ['R-COTIZACION', 'R-SANCION-demo-cmf-0001']);
    const sancion = ruido.find((r) => r.id === 'R-SANCION-demo-cmf-0001')!;
    assert.match(sancion.queNoCalza, /INVERSIONES DEL SUR LTDA\./);
    assert.equal(sancion.cierraCon.documento, null, 'un socio que no administra se valida con el registro, sin documento');
    assert.ok(ruido.every((r, i) => i === 0 || ['alta', 'media', 'baja'].indexOf(ruido[i - 1].severidad) <= ['alta', 'media', 'baja'].indexOf(r.severidad)), 'de más a menos importante');
  });

  test('si declara bastante más de lo que informa al SII, se pregunta; con la cotización subida, eso no', conModelo, async () => {
    const declarado = { ...PANADERIA.declarado, ventasMes: 10_000_000, cotizacion: true };
    const { expediente } = await armarExpediente('76.543.210-K', { ...PANADERIA, declarado });
    const ruido = detectarRuido((await evaluar(expediente)).data!, expediente, declarado);
    const ventas = ruido.find((r) => r.id === 'R-VENTAS-DECLARADAS');
    assert.ok(ventas);
    assert.match(ventas.queNoCalza, /Declara 10,0 M al mes y el SII dice 7,9 M/);
    assert.equal(ruido.some((r) => r.id === 'R-COTIZACION'), false);
  });
});

describe('Claude redacta y el código revisa', () => {
  test('con ruido: el guion trae cada duda con lo que escribió Claude', conModelo, async () => {
    const { analisis: a } = await analizar('76.543.210-K', { ...PANADERIA, redactor: redactorBueno });
    assert.equal(a.requiereEntrevista, true);
    assert.equal(a.redaccion?.source, 'claude');
    assert.deepEqual(a.redaccion?.avisos, []);
    assert.equal(a.resumen, 'Te fue bien en casi todo; quedan unas cosas por aclarar.');
    for (const d of a.guion!.dudas) assert.equal(d.pregunta, `Pregunta de ${d.id}, por 15,0 millones.`);
  });

  test('una cifra inventada o una duda de más se descartan, y esa parte va con la plantilla', conModelo, async () => {
    const tramposo: Redactor = async (s, p) => {
      const r = await redactorBueno(s, p);
      const data = r.data as { dudas: { id: string; pregunta: string }[]; resumen: string };
      data.dudas[0].pregunta = 'Te faltan 400 mil al mes para la cuota.';
      data.dudas.push({ ...data.dudas[0], id: 'T99', pregunta: 'Otra cosa.' });
      data.resumen = 'Te vamos a prestar 20 millones.';
      return r;
    };
    const { analisis: a } = await analizar('76.543.210-K', { ...PANADERIA, redactor: tramposo });
    const primera = a.guion!.dudas[0];
    assert.notEqual(primera.pregunta, 'Te faltan 400 mil al mes para la cuota.');
    assert.equal(a.guion!.dudas.some((d) => d.id === 'T99'), false);
    assert.doesNotMatch(a.resumen, /20 millones/);
    assert.ok(a.redaccion!.avisos.some((x) => x.includes('400 mil')));
    assert.ok(a.redaccion!.avisos.some((x) => x.startsWith('T99')));
  });

  test('si Claude falla, queda la plantilla y se dice por qué', conModelo, async () => {
    const roto: Redactor = async () => { throw new Error('sin red'); };
    const { analisis: a } = await analizar('76.543.210-K', { ...PANADERIA, redactor: roto });
    assert.equal(a.redaccion?.source, 'plantilla');
    assert.ok(a.redaccion?.avisos.includes('Claude: sin red'));
    assert.ok(a.guion!.dudas.every((d) => d.pregunta.includes('?')));
  });

  test('sin ruido no hay entrevista ni llamada a Claude', async () => {
    let llamadas = 0;
    const espia: Redactor = async (s, p) => { llamadas++; return redactorBueno(s, p); };
    const limpio = async () => ({
      ok: true, source: 'riesgo', ms: 1,
      data: { calificacion: { global: 78, pd: 0.02, tramo: 'bajo', semaforo: 'verde', motivos: [] }, areas: [], disparadores: [], faltantes: [], informe: [], requiere_entrevista: false } as unknown as EvaluacionRiesgo,
    });
    const { analisis: a } = await analizar('76.543.210-K', {
      ...PANADERIA, redactor: espia, evaluador: limpio,
      declarado: { ...PANADERIA.declarado, destinoFondos: 'capital_de_trabajo' },
    });
    assert.equal(a.requiereEntrevista, false);
    assert.equal(a.guion, null);
    assert.equal(llamadas, 0);
    assert.match(a.resumen, /Revisamos 7 cuadres entre tus fuentes y todos calzan: no hay nada que aclarar/);
    assert.equal(a.auditoria.cuadra, true);
  });

  test('una persona natural que entra con su propio RUT no tiene que explicar la compuerta G1', async () => {
    const { expediente: x } = await armarExpediente('76.543.210-K', PANADERIA);
    const g1 = { id: 'G1-representante', area: 'identidad_y_socios', disparador: 'G1', severidad: 'alta', accionable: true, estado: 'abierta', pregunta_objetivo: 'conectar Fapro', evidencia: { fuente: 'FA' } };
    const e = { faltantes: [g1], disparadores: [], informe: [] } as unknown as Parameters<typeof detectarRuido>[0];
    const sinCotizacion = { ...PANADERIA.declarado, destinoFondos: 'capital_de_trabajo' as const };
    assert.deepEqual(detectarRuido(e, x, sinCotizacion).map((r) => r.id), ['G1-representante']);
    assert.equal(detectarRuido(e, x, sinCotizacion)[0].titulo, 'Quién representa a la empresa', 'en palabras, no "G1"');
    const persona = { ...x, pyme: { ...x.pyme, rut: '12.345.678-5' }, fuentes: { ...x.fuentes, KYC: { ...x.fuentes.KYC, crudo: { kyc_ok: true, representante: { rut: '12345678-5' } } } } };
    assert.deepEqual(detectarRuido(e, persona, sinCotizacion).map((r) => r.id), []);
  });

  test('un área sin datos para puntuarla (cobertura) no es una duda para la entrevista', async () => {
    const { expediente: x } = await armarExpediente('76.543.210-K', PANADERIA);
    const cobertura = { id: 'area-industria_y_negocio', area: 'industria_y_negocio', disparador: 'cobertura', severidad: 'media', accionable: true, estado: 'abierta', pregunta_objetivo: 'faltan datos para puntuar esta área', evidencia: { valor: '0.392' } };
    const t10 = { id: 'T10', area: 'flujo_de_caja', disparador: 'T10', severidad: 'alta', accionable: true, estado: 'abierta', pregunta_objetivo: 'explicar con qué paga la cuota', evidencia: { fuente: 'banco' } };
    const e = { faltantes: [cobertura, t10], disparadores: [], informe: [] } as unknown as Parameters<typeof detectarRuido>[0];
    assert.deepEqual(detectarRuido(e, x, { ...PANADERIA.declarado, destinoFondos: 'capital_de_trabajo' }).map((r) => r.id), ['T10']);
  });

  test('las cifras: se aceptan en millones, miles o por ciento; las nuevas no', () => {
    const datos = 'Pide 15,0 M. Cuota estimada 0,79 M. 2025-12: 8,57 M.';
    assert.deepEqual(cifrasNuevas('Pides 15,0 millones y la cuota es de $790.000; en diciembre de 2025 vendiste 8,57 millones.', datos), []);
    assert.deepEqual(cifrasNuevas('Te faltan 0,4 millones o 400 mil, un 49 %.', datos), ['0,4 millones', '400 mil', '49 %']);
  });
});

describe('después de la entrevista', () => {
  test('la segunda calificación sale del modelo y lo abierto con documento queda por subir', conModelo, async () => {
    const r = await analizar('76.543.210-K', { ...PANADERIA, redactor: redactorBueno });
    const dudas = r.analisis.guion!.dudas;
    const c = await cerrarEntrevista(r, dudas.map((d) => ({
      id: d.id,
      estado: d.id === 'R-COTIZACION' ? 'abierta' : d.origen === 'regla' ? 'validada' : 'explicada',
      resumen: 'respuesta de prueba',
    })));
    assert.equal(c.estado, 'segunda_calificacion');
    assert.equal(typeof c.calificacion.global, 'number');
    assert.deepEqual(c.pendientes, [{ id: 'R-COTIZACION', documento: 'cotizacion' }]);
    assert.equal(c.dudas.find((d) => d.id === 'R-SANCION-demo-cmf-0001')?.estado, 'validada');
    assert.equal(c.auditoria.listo, false, 'con la cotización sin subir, el informe no está listo');
    assert.deepEqual(c.auditoria.motivos, ['queda una duda abierta', 'falta subir un documento']);
  });
});

describe('la auditoría: que todo cuadre, fuente contra fuente', () => {
  const armar = () => armarExpediente('76.543.210-K', PANADERIA);

  test('la panadería cuadra en todo: ventas, tarjeta, efectivo, Payku al banco, lo declarado, socios y representante', async () => {
    const { expediente, banco } = await armar();
    const a = auditar(expediente, banco, PANADERIA.declarado);
    assert.equal(a.cuadra, true);
    assert.deepEqual(a.controles.map((c) => [c.id, c.resultado]), [
      ['C-VENTAS', 'cuadra'], ['C-TARJETA', 'cuadra'], ['C-EFECTIVO', 'cuadra'], ['C-PAYKU-BANCO', 'cuadra'],
      ['C-DECLARADO', 'cuadra'], ['C-SOCIOS', 'cuadra'], ['C-REPRESENTANTE', 'cuadra'],
    ]);
    assert.deepEqual(ruidoDeAuditoria(a, []), []);
  });

  test('si el efectivo de un mes no llegó al banco, no cuadra y pasa a ser una duda con ese mes', async () => {
    const { expediente, banco } = await armar();
    const sinMarzo = banco.filter((m) => !(m.post_date.startsWith('2026-03') && /EFECTIVO/.test(m.description)));
    const a = auditar(expediente, sinMarzo, PANADERIA.declarado);
    const c = a.controles.find((x) => x.id === 'C-EFECTIVO')!;
    assert.equal(a.cuadra, false);
    assert.equal(c.resultado, 'no_cuadra');
    assert.deepEqual(c.meses.map((m) => [m.mes, m.b]), [['2026-03', 0]]);
    const [duda] = ruidoDeAuditoria(a, []);
    assert.equal(duda.id, 'R-CUADRE-EFECTIVO');
    assert.match(duda.queNoCalza, /2026-03 \([\d,]+ M contra 0,0 M\)/);
    assert.equal(duda.cierraCon.documento, 'respaldo_ventas');
  });

  test('el sistema de ventas se mide desde el mes en que la pyme empezó a usarlo', async () => {
    const { expediente, banco } = await armar();
    const erp = expediente.fuentes.ERP.crudo as { documentos: { fecha: string }[]; pagos: { fecha: string }[] };
    const antes = (f: string) => f.slice(0, 7) < '2026-08';
    erp.documentos = erp.documentos.filter((d) => !antes(d.fecha));
    erp.pagos = erp.pagos.filter((p) => !antes(p.fecha));
    const a = auditar(expediente, banco, PANADERIA.declarado);
    const v = a.controles.find((c) => c.id === 'C-VENTAS')!;
    assert.equal(v.resultado, 'cuadra');
    assert.match(v.detalle, /^4 de 4 meses cuadran\..*Se mide desde agosto de 2026, cuando empezó a usar el sistema de ventas\.$/);
    assert.equal(a.controles.find((c) => c.id === 'C-EFECTIVO')!.resultado, 'cuadra');
  });

  test('socios que no suman 100 y un representante que no es el que entró', async () => {
    const { expediente, banco } = await armar();
    const fa = expediente.fuentes.FA.crudo as any;
    fa.socios.data.Socios = fa.socios.data.Socios.slice(0, 2);
    (expediente.fuentes.KYC.crudo as any).representante.rut = '99999999-9';
    const a = auditar(expediente, banco, PANADERIA.declarado);
    assert.match(a.controles.find((x) => x.id === 'C-SOCIOS')!.detalle, /2 socios vigentes suman 88 %/);
    assert.equal(a.controles.find((x) => x.id === 'C-REPRESENTANTE')!.resultado, 'no_cuadra');
    assert.deepEqual(ruidoDeAuditoria(a, []).map((r) => r.id), ['R-CUADRE-SOCIOS'], 'el representante no se conversa: sin eso no se entra');
    const fin = auditarCierre(a, [{ id: 'R-CUADRE-SOCIOS', estado: 'validada' }], 0);
    assert.equal(fin.cuadra, false);
    assert.deepEqual(fin.motivos, ['quien entró no aparece como representante de la empresa en el SII']);
  });

  test('al cerrar: lo que no cuadraba y quedó aclarado cuenta como cuadrado; sin abiertas ni pendientes, el informe está listo', async () => {
    const { expediente, banco } = await armar();
    const a = auditar(expediente, banco.filter((m) => !(m.post_date.startsWith('2026-03') && /EFECTIVO/.test(m.description))), PANADERIA.declarado);
    const abierta = auditarCierre(a, [{ id: 'R-CUADRE-EFECTIVO', estado: 'abierta' }], 1);
    assert.equal(abierta.listo, false);
    assert.ok(abierta.motivos[0].startsWith('no cuadra y no se aclaró: el efectivo'));
    const aclarada = auditarCierre(a, [{ id: 'R-CUADRE-EFECTIVO', estado: 'validada' }], 0);
    assert.equal(aclarada.cuadra, true);
    assert.equal(aclarada.listo, true);
    assert.equal(aclarada.controles.find((c) => c.id === 'C-EFECTIVO')?.aclarado, 'validada');
  });
});
