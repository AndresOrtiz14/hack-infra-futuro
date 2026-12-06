// La carpeta para un banco (orientación pagada, Danilo 06-12): la ficha completa del financista, los documentos
// que pide y cómo conseguir cada uno (fuentes_documentos.json), y los datos que juntamos de la empresa (ventas
// por mes por fuente, obligaciones, socios y cómo quedó cada duda). Es una página HTML lista para imprimir o
// guardar en PDF. Lo que se descarga y lo que llega por correo es el paquete con los datos (paquete.ts): el
// informe en PDF, la planilla Excel con todo mes a mes y los documentos que subió la empresa, en un zip.
import { cargarGuiaDocumentos, fichaDe } from './financistas.ts';
import type { Financista } from './financistas.ts';
import { armarInforme } from './informe.ts';
import type { Informe } from './informe.ts';
import { anotar } from './sesiones.ts';
import type { Sesion } from './sesiones.ts';
import { mesNombre } from './texto.ts';
import { armarPaquete } from './paquete.ts';
import type { Paquete } from './paquete.ts';

const esc = (t: unknown) =>
  String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
const cl = (n: number) => n.toLocaleString('es-CL');
const pesos = (n: number | null | undefined) => (n == null ? '—' : `$${cl(Math.round(n))}`);

/** Cada requisito con dato, en una frase. Los que vienen en null no se encontraron y no se muestran. */
function requisitos(f: Financista): string[] {
  const r = f.requisitos;
  const l: string[] = [];
  if (r.inicio_actividades === true) l.push('Tener inicio de actividades en el SII.');
  if (r.inicio_actividades === false) l.push('No exige inicio de actividades en el SII.');
  if (r.antiguedad_meses_min != null) l.push(`Antigüedad mínima del negocio: ${cl(r.antiguedad_meses_min)} meses.`);
  if (r.antiguedad_rubro_meses_min != null) l.push(`Experiencia mínima en el rubro: ${cl(r.antiguedad_rubro_meses_min)} meses.`);
  if (r.ventas_uf_min != null) l.push(`Ventas anuales desde UF ${cl(r.ventas_uf_min)}.`);
  if (r.ventas_uf_max != null) l.push(`Ventas anuales hasta UF ${cl(r.ventas_uf_max)}.`);
  if (r.ventas_clp_mes_min != null) l.push(`Ventas mínimas al mes: ${pesos(r.ventas_clp_mes_min)}.`);
  if (r.ser_cliente === true) l.push('Ser cliente de la institución.');
  if (r.ser_cliente === false) l.push('No hace falta ser cliente.');
  if (r.sin_morosidad) l.push(`Morosidad: ${r.sin_morosidad}.`);
  if (r.edad_min_socios != null) l.push(`Edad mínima de los socios: ${cl(r.edad_min_socios)} años.`);
  return l;
}

const CSS = `
  body { font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; color: #0A0A0A; margin: 0; background: #fff; }
  main { max-width: 860px; margin: 0 auto; padding: 32px 28px 48px; }
  h1 { font-size: 24px; margin: 0 0 4px; letter-spacing: -0.01em; }
  h2 { font-size: 17px; margin: 32px 0 10px; padding-bottom: 6px; border-bottom: 2px solid #2B59FF; }
  .sub { color: #6B6B6B; margin: 0 0 18px; }
  .marca { font-weight: 700; color: #2B59FF; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; margin: 6px 0; }
  th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid #E6E6E6; vertical-align: top; }
  th { background: #F6F6F6; font-weight: 600; }
  td.n { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  ul { margin: 6px 0; padding-left: 20px; } li { margin: 3px 0; }
  .por-confirmar { color: #8A5A00; }
  .aviso { font-size: 12px; color: #6B6B6B; border-top: 1px solid #E6E6E6; margin-top: 32px; padding-top: 10px; }
  .vacio { color: #6B6B6B; font-style: italic; }
  @media print { main { padding: 0; } h2 { break-after: avoid; } table { break-inside: auto; } }
`;

export function carpetaHtml(f: Financista, inf: Informe, empresa: string): string {
  const ficha = fichaDe(f, cargarGuiaDocumentos());
  const req = requisitos(f);
  // Las notas de la investigación que dicen CONFLICTO son datos por confirmar con el banco.
  const otros = f.requisitos.otros.map((o) =>
    /^CONFLICTO:/i.test(o) ? `<li class="por-confirmar">Por confirmar con el banco: ${esc(o.replace(/^CONFLICTO:\s*/i, ''))}</li>` : `<li>${esc(o)}</li>`,
  );
  const condiciones = [
    f.monto_uf_max != null ? `<li>Monto máximo: UF ${cl(f.monto_uf_max)}.</li>` : '',
    f.plazo_meses_max != null ? `<li>Plazo máximo: ${cl(f.plazo_meses_max)} meses.</li>` : '',
    ...(f.garantias ?? []).map((g) => `<li>Garantía: ${esc(g)}</li>`),
    f.tiempo_aprobacion ? `<li>Tiempo de aprobación: ${esc(f.tiempo_aprobacion)}.</li>` : '',
    f.canal ? `<li>Se pide: ${esc({ online: 'en línea', ejecutivo: 'con un ejecutivo', mixto: 'en línea o con un ejecutivo' }[f.canal] ?? f.canal)}.</li>` : '',
  ].filter(Boolean);
  const docs = ficha.documentos
    ? `<table><tr><th>Documento que pide</th><th>Cómo conseguirlo</th></tr>${ficha.documentos
        .map((d) => `<tr><td>${esc(d.nombre)}</td><td>${d.como
          ? `${esc(d.como.documento)}. Lo emite: ${esc(d.como.quien_lo_emite)}.${d.como.como_obtenerlo ? ` ${esc(d.como.como_obtenerlo)}` : ''}${d.como.costo ? ` Costo: ${esc(d.como.costo)}.` : ''}${d.como.vigencia ? ` Vigencia: ${esc(d.como.vigencia)}.` : ''}`
          : '<span class="vacio">Lo tiene la empresa o se lo pide a su contador.</span>'}</td></tr>`)
        .join('')}</table>`
    : '<p class="vacio">La institución no publica la lista de documentos: hay que pedírsela al ejecutivo.</p>';
  const fuentes = ficha.fuentes.filter((x) => x.url).map((x) => `<li><a href="${esc(x.url)}">${esc(x.url)}</a> (${esc(x.tipo)})</li>`);

  const v = inf.ventas;
  const ventas = v.series.length
    ? `<table><tr><th>Mes</th>${v.series.map((x) => `<th>${esc(x.fuente)}<br><small>${esc(x.mide)}</small></th>`).join('')}</tr>${v.meses
        .map((m, i) => `<tr><td>${esc(mesNombre(m))} ${esc(m.slice(0, 4))}</td>${v.series.map((x) => `<td class="n">${x.porMes[i] ? pesos(x.porMes[i]) : '—'}</td>`).join('')}</tr>`)
        .join('')}<tr><th>Promedio</th>${v.series.map((x) => `<th class="n">${pesos(x.promedio)}</th>`).join('')}</tr></table>`
    : '<p class="vacio">Todavía no hay ventas de una fuente conectada.</p>';
  const o = inf.obligaciones;
  const obligaciones = [
    o.deudaTesoreriaSinConvenio == null ? 'Deuda con la Tesorería: sin dato.' : o.deudaTesoreriaSinConvenio > 0 ? `Deuda con la Tesorería sin convenio: ${pesos(o.deudaTesoreriaSinConvenio)}.` : 'Sin deuda con la Tesorería fuera de convenio.',
    o.f29PeriodosFaltantes == null ? null : o.f29PeriodosFaltantes > 0 ? `Declaraciones de IVA (F29) que faltan: ${cl(o.f29PeriodosFaltantes)}.` : 'Las declaraciones de IVA (F29) están al día.',
    o.observacionesSii == null ? null : o.observacionesSii > 0 ? 'Tiene observaciones vigentes en el SII.' : 'Sin observaciones vigentes en el SII.',
  ].filter((x): x is string => x !== null);
  const socios = inf.socios.length
    ? `<table><tr><th>Socio</th><th>Participación</th><th>Sanciones CMF</th><th>En la carpeta tributaria</th></tr>${inf.socios
        .map((x) => `<tr><td>${esc(x.nombre)}</td><td class="n">${esc(x.porcentaje)}%</td><td class="n">${esc(x.sancionesCmf)}</td><td>${x.validadoEnCarpeta ? 'Sí' : 'No'}</td></tr>`)
        .join('')}</table>`
    : '<p class="vacio">Sin socios registrados (o la empresa es de una persona).</p>';
  const ESTADO: Record<string, string> = { validada: 'Validada con una fuente o un documento', explicada: 'Explicada por la empresa, sin respaldo', abierta: 'Abierta' };
  const dudas = inf.dudas.length
    ? `<table><tr><th>Lo que revisamos</th><th>Cómo quedó</th></tr>${inf.dudas
        .map((d) => `<tr><td>${esc(d.titulo)}</td><td>${esc(ESTADO[d.estado] ?? d.estado)}${d.loQueDijo ? `. Dijo: «${esc(d.loQueDijo)}»` : ''}${d.conQue ? `. Con: ${esc(d.conQue)}` : ''}</td></tr>`)
        .join('')}</table>`
    : '<p class="vacio">Sus fuentes dicen lo mismo: no hubo nada que aclarar.</p>';
  const subidos = inf.documentos.length ? `<ul>${inf.documentos.map((d) => `<li>${esc(d.titulo)} (${esc(d.estado)})</li>`).join('')}</ul>` : '';
  const fecha = new Date().toLocaleDateString('es-CL', { timeZone: 'America/Santiago', day: 'numeric', month: 'long', year: 'numeric' });

  return `<!doctype html>
<html lang="es-CL"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Carpeta de ${esc(empresa)} para ${esc(f.nombre)}</title><style>${CSS}</style></head>
<body><main>
<p class="marca">Apta</p>
<h1>Carpeta para ${esc(f.nombre)}</h1>
<p class="sub">${esc(f.producto)} · ${esc(empresa)} · ${esc(fecha)}</p>

<h2>Lo que pide la empresa</h2>
<ul><li>Monto: ${pesos(inf.pedido.monto)}.</li><li>Plazo: ${cl(inf.pedido.plazoMeses)} meses.</li><li>Para: ${esc(inf.pedido.para)}.</li></ul>

<h2>Requisitos de ${esc(f.nombre)}</h2>
${req.length || otros.length ? `<ul>${req.map((x) => `<li>${esc(x)}</li>`).join('')}${otros.join('')}</ul>` : '<p class="vacio">La institución no publica sus requisitos: hay que preguntarlos al ejecutivo.</p>'}
${condiciones.length ? `<h2>Condiciones del producto</h2><ul>${condiciones.join('')}</ul>` : ''}

<h2>Documentos y cómo conseguirlos</h2>
${docs}

<h2>Ventas por mes, según cada fuente</h2>
${v.declaradoMes ? `<p>La empresa declaró ventas por ${pesos(v.declaradoMes)} al mes.</p>` : ''}
${ventas}

<h2>Obligaciones</h2>
<ul>${obligaciones.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>

<h2>Socios</h2>
${socios}

<h2>Lo que revisamos y cómo quedó</h2>
${dudas}
${subidos ? `<h2>Documentos que subió la empresa</h2>${subidos}` : ''}

<p class="aviso">Es una guía armada con los requisitos públicos de cada institución y con los datos que la empresa conectó (SII vía Fapro y su sistema de ventas). La decisión de prestar la toma siempre una persona de la institución. La lista de financistas no depende de quién le paga a Apta.${f.verificado ? '' : ' Los datos de esta institución todavía no están verificados en su página oficial.'}${ficha.campos_no_verificados.length ? ` Por confirmar en la fuente oficial: ${esc(ficha.campos_no_verificados.join(', '))}.` : ''}</p>
${fuentes.length ? `<p class="aviso">Fuentes:</p><ul class="aviso">${fuentes.join('')}</ul>` : ''}
</main></body></html>`;
}

export async function armarCarpeta(s: Sesion, f: Financista): Promise<string> {
  return carpetaHtml(f, await armarInforme(s), s.caso.empresa);
}

const CORREO = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i;
const MAX_ENVIOS = 5;
const envios = new Map<string, number>();

export type Envio = { ok: true; id: string | null } | { ok: false; status: number; error: string };

/**
 * Manda a la empresa su paquete por Resend: el informe en PDF suelto (para abrirlo en el celular) y el zip con
 * el PDF, la planilla con todos sus datos y los documentos que subió (paquete.ts). Si algo falla, lo dice:
 * nunca se finge que salió. La key no sale del servidor.
 */
export async function enviarCarpeta(s: Sesion, f: Financista, correo: string, armar: () => Promise<Paquete> = () => armarPaquete(s, f)): Promise<Envio> {
  if (!CORREO.test(correo)) return { ok: false, status: 400, error: 'El correo no parece válido.' };
  const key = process.env.RESEND_API_KEY;
  const de = process.env.CORREO_REMITENTE;
  if (!key || !de) return { ok: false, status: 503, error: 'El envío por correo todavía no está configurado en el servidor.' };
  const n = envios.get(s.id) ?? 0;
  if (n >= MAX_ENVIOS) return { ok: false, status: 429, error: `Ya se mandaron ${MAX_ENVIOS} correos desde esta sesión.` };
  envios.set(s.id, n + 1);

  const p = await armar();
  const empresa = s.caso.empresa;
  const nombre = s.caso.real?.declarado.nombre?.split(' ')[0] ?? '';
  const aLaEmpresa = s.caso.correo && correo.toLowerCase() === s.caso.correo.toLowerCase();
  const cuerpo = [
    `<p>Hola${nombre ? ` ${esc(nombre)}` : ''}:</p>`,
    `<p>Te mandamos los datos de <b>${esc(empresa)}</b> para pedir <b>${esc(f.producto)}</b> en <b>${esc(f.nombre)}</b>. Van dos archivos:</p>`,
    '<ul>',
    '<li><b>informe.pdf</b>: tus ventas mes a mes según cada fuente, tu situación en el SII y la Tesorería, tus socios y lo que revisamos contigo.</li>',
    `<li><b>${esc(p.nombre)}.zip</b>: el mismo informe, la planilla <b>datos.xlsx</b> con todos los datos mes a mes (una hoja por fuente)${p.documentos === 1 ? ' y el documento que subiste' : p.documentos > 1 ? ` y los ${p.documentos} documentos que subiste` : ''}.</li>`,
    '</ul>',
    p.sinDocumentos ? '<p>Los documentos que subiste pesan demasiado para el correo: descárgalos desde Apta con el botón "Descargar mi carpeta".</p>' : '',
    '<p>Se lo puedes reenviar tal cual a tu ejecutivo.</p>',
    '<p>Apta</p>',
  ].join('');
  let r: Response;
  try {
    r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: de,
        to: [correo],
        // Si se lo mandó a otra persona (su ejecutivo), que la respuesta le llegue a la empresa.
        ...(!aLaEmpresa && s.caso.correo && CORREO.test(s.caso.correo) ? { reply_to: s.caso.correo } : {}),
        subject: `Datos de ${empresa} para ${f.nombre}`,
        html: cuerpo,
        attachments: [
          { filename: 'informe.pdf', content: p.pdf.toString('base64') },
          { filename: `${p.nombre}.zip`, content: p.zip.toString('base64') },
        ],
      }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (e) {
    const error = `No se pudo enviar el correo: ${e instanceof Error ? e.message : String(e)}`;
    anotar(s, { kind: 'error', name: 'resend_enviar', detail: { financista: f.id, error } });
    return { ok: false, status: 502, error };
  }
  const j = (await r.json().catch(() => null)) as { id?: string; message?: string } | null;
  if (!r.ok) {
    const error = `No se pudo enviar el correo: Resend respondió ${r.status}${j?.message ? ` (${String(j.message).slice(0, 160)})` : ''}.`;
    anotar(s, { kind: 'error', name: 'resend_enviar', detail: { financista: f.id, status: r.status, error } });
    return { ok: false, status: 502, error };
  }
  anotar(s, { kind: 'tool_result', name: 'resend_enviar', detail: { financista: f.id, id: j?.id ?? null, documentos: p.documentos, bytes: p.zip.length } });
  return { ok: true, id: j?.id ?? null };
}

/** Solo para las pruebas. */
export function olvidarEnvios(): void {
  envios.clear();
}
