import { paginaClasica } from './marca/panel.js';
export const e = (valor: unknown) =>
  String(valor ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export const pesos = (n: unknown) => `$${Math.round(Number(n) || 0).toLocaleString('es-CL')}`;
export const fecha = (d: unknown) =>
  new Date(d as string).toLocaleString('es-CL', { timeZone: 'America/Santiago', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

const CSS = `
:root{--fondo:#f6f6f4;--papel:#fff;--tinta:#1c1c1a;--suave:#6b6b66;--linea:#e4e4df;--acento:#1f2937;--error:#b42318}
@media (prefers-color-scheme:dark){:root{--fondo:#151514;--papel:#1f1f1d;--tinta:#efefea;--suave:#a0a09a;--linea:#34342f;--acento:#e5e7eb}}
*{box-sizing:border-box}body{margin:0;background:var(--fondo);color:var(--tinta);font:14px/1.45 system-ui,-apple-system,sans-serif}
main{max-width:1040px;margin:0 auto;padding:24px 16px}main.angosto{max-width:420px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:15px;margin:0 0 10px}p{margin:0 0 12px}.suave{color:var(--suave)}
nav{display:flex;gap:16px;align-items:center;padding:12px 16px;background:var(--papel);border-bottom:1px solid var(--linea);flex-wrap:wrap}nav b{margin-right:auto}
a{color:inherit}.caja{background:var(--papel);border:1px solid var(--linea);border-radius:10px;padding:16px;margin-bottom:14px}
.grilla{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:14px}.dos{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:14px}
.dato{background:var(--papel);border:1px solid var(--linea);border-radius:10px;padding:12px}.dato b{display:block;font-size:20px}
.tabla{overflow-x:auto}table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:7px 8px;border-bottom:1px solid var(--linea);white-space:nowrap}th{color:var(--suave);font-weight:500}
td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}
label{display:block;margin-bottom:10px;font-weight:500}input[type=text],input[type=email],input[type=tel],input[type=password],select{display:block;width:100%;margin-top:4px;padding:10px;font:inherit;color:inherit;background:var(--papel);border:1px solid var(--linea);border-radius:8px}
.check{display:flex;gap:8px;font-weight:400}button,.boton{display:inline-block;padding:10px 14px;border:0;border-radius:8px;background:var(--acento);color:var(--papel);font:inherit;font-weight:600;text-decoration:none;cursor:pointer}
.ancho{display:block;width:100%;text-align:center;margin-bottom:8px}.error{color:var(--error);margin-bottom:12px}.ok{margin-bottom:12px;font-weight:600}
.sellos{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}.sello{width:26px;height:26px;border-radius:50%;border:1.5px solid var(--linea)}.sello.lleno{background:var(--color,var(--acento));border-color:var(--color,var(--acento))}
.qr{display:block;width:220px;max-width:100%;margin:8px auto;background:#fff;padding:8px;border-radius:8px}.centro{text-align:center}.salir{background:none;color:var(--suave);padding:0;font-weight:500}.salir:hover{color:var(--tinta)}code{font-size:12px;word-break:break-all}
`;

export function pagina(titulo: string, cuerpo: string, opciones: { angosto?: boolean; nav?: string; cabeza?: string; clase?: string } = {}): string {
  // Dentro del panel (con sesión), la página va en el marco nuevo, con el menú lateral y la marca.
  const enMarco = opciones.cabeza === undefined ? paginaClasica(titulo, cuerpo, opciones.angosto) : null;
  if (enMarco) return enMarco;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(titulo)}</title><style>${CSS}</style>${opciones.cabeza ?? ''}</head><body>${opciones.nav ?? ''}<main class="${opciones.angosto ? 'angosto' : ''} ${opciones.clase ?? ''}">${cuerpo}</main></body></html>`;
}

export function navPanel(slug: string, nombre: string, rol: 'dueno' | 'cajero' = 'dueno'): string {
  const s = e(slug);
  const salir = `<form method="post" action="/panel/${s}/salir" style="margin:0"><button class="salir">Salir</button></form>`;
  if (rol === 'cajero') return `<nav><b>${e(nombre)}</b><a href="/panel/${s}/caja">Caja</a>${salir}</nav>`;
  return `<nav><b>${e(nombre)}</b><a href="/panel/${s}">Dashboard</a><a href="/panel/${s}/avisos">Avisos</a><a href="/panel/${s}/caja">Caja</a><a href="/panel/${s}/equipo">Equipo</a><a href="/panel/${s}/tarjeta">Tu tarjeta</a><a href="/panel/${s}/ajustes">Ajustes</a><a href="/panel/${s}/compras.csv">Descargar compras</a>${salir}</nav>`;
}

export function tabla(columnas: string[], filas: string[][], numericas: number[] = []): string {
  if (filas.length === 0) return '<p class="suave">Todavía no hay datos.</p>';
  const clase = (i: number) => (numericas.includes(i) ? ' class="n"' : '');
  return `<div class="tabla"><table><thead><tr>${columnas.map((c, i) => `<th${clase(i)}>${e(c)}</th>`).join('')}</tr></thead><tbody>${filas.map((f) => `<tr>${f.map((c, i) => `<td${clase(i)}>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
