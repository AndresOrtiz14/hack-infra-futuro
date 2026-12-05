// El marco del panel con la marca: menú lateral en computador y barra con menú en el celular.
// Diseño aprobado en el lienzo "LoyalGrowth · entrar", mesa "Tu tarjeta · B".
import { AsyncLocalStorage } from 'node:async_hooks';
import { e } from '../vistas.js';
import { FAVICON, LOGO_CLARO } from './logos.js';

export const FUENTES_PANEL = '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>';

const I = (d: string, t = 18) => `<svg width="${t}" height="${t}" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
export const ICONOS_PANEL = {
  inicio: 'M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z',
  caja: 'M4 9h16v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1zM7 9V5h10v4M8 13h3M8 16h6',
  avisos: 'M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0',
  tarjeta: 'M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 10h18M7 15h4',
  equipo: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  ajustes: 'M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4',
  bajar: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  menu: 'M4 7h16M4 12h16M4 17h16',
  cuenta: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 20a8 8 0 0 1 16 0',
  salir: 'M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l4-4-4-4M14 12H4',
} as const;
export const icono = I;

export type Seccion = 'inicio' | 'caja' | 'avisos' | 'tarjeta' | 'equipo' | 'ajustes' | 'cuenta';

/** Quién está usando el panel y dónde: lo deja la sesión al entrar a cualquier ruta del panel. */
export interface ContextoPanel { negocio: { slug: string; nombre: string }; usuario: { nombre: string; rol: 'dueno' | 'cajero' }; logo: string; ruta: string }
const contexto = new AsyncLocalStorage<ContextoPanel>();
export const enPanel = <T>(c: ContextoPanel, fn: () => T): T => contexto.run(c, fn);
export const panelActual = () => contexto.getStore();
const SECCIONES: Seccion[] = ['caja', 'avisos', 'tarjeta', 'equipo', 'ajustes', 'cuenta'];
export function seccionDe(c: ContextoPanel): Seccion {
  const primera = c.ruta.slice(`/panel/${c.negocio.slug}`.length).split('/')[1] ?? '';
  return (SECCIONES as string[]).includes(primera) ? primera as Seccion : 'inicio';
}

/** Las pantallas de siempre (dashboard, caja, avisos, equipo, ajustes) dentro del marco nuevo y con la marca. */
export function paginaClasica(titulo: string, cuerpo: string, angosto = false): string | null {
  const c = panelActual();
  if (!c) return null;
  return paginaPanel({ titulo, negocio: c.negocio, usuario: c.usuario, activo: seccionDe(c), logo: c.logo,
    cabeza: `<link href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&family=Gabarito:wght@800&display=swap" rel="stylesheet"><style>${CSS_CLASICO}</style>`,
    cuerpo: `<main class="clasico${angosto ? ' angosto' : ''}">${cuerpo}</main>` });
}

const CSS_CLASICO = `
.clasico{width:100%;max-width:1120px;padding:30px 34px 60px;font-size:14px;line-height:1.5}
.clasico.angosto{max-width:520px}
.clasico h1{margin:0 0 6px;font:800 28px/1.15 Gabarito,Manrope,sans-serif;color:#0B1533}
.clasico h2{margin:0 0 12px;font:800 17px Gabarito,Manrope,sans-serif;color:#0B1533}
.clasico p{margin:0 0 12px}.clasico .suave{color:#5D6A8A}
.clasico a{color:#2F6BFF;font-weight:600}
.clasico .caja{background:#fff;border-radius:18px;padding:20px 22px;margin:18px 0 0;box-shadow:0 1px 0 rgba(11,21,51,.04),0 10px 30px rgba(11,21,51,.06)}
.clasico .grilla{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin:18px 0 0}
.clasico .dos{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:4px 18px}
.clasico .dato{background:#fff;border-radius:16px;padding:16px 18px;box-shadow:0 1px 0 rgba(11,21,51,.04),0 10px 30px rgba(11,21,51,.06);color:#5D6A8A;font-weight:600;font-size:13px}
.clasico .dato b{display:block;font:800 26px/1.15 Gabarito,Manrope,sans-serif;color:#0B1533;margin-bottom:2px}
.clasico .tabla{overflow-x:auto;margin:0 -4px}
.clasico table{width:100%;border-collapse:collapse;font-size:13.5px}
.clasico th,.clasico td{text-align:left;padding:10px 8px;border-bottom:1px solid #EEF1F7;white-space:nowrap;vertical-align:middle}
.clasico th{font:700 11px Manrope,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#7A88A8}
.clasico tr:last-child td{border-bottom:0}
.clasico td.n,.clasico th.n{text-align:right;font-variant-numeric:tabular-nums}
.clasico label{display:block;margin:0 0 12px;font:700 11px Manrope,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#5D6A8A}
.clasico input[type=text],.clasico input[type=email],.clasico input[type=tel],.clasico input[type=password],.clasico input:not([type]),.clasico select{display:block;width:100%;height:44px;margin-top:6px;padding:0 13px;font:500 15px Manrope,sans-serif;letter-spacing:0;text-transform:none;color:#0B1533;background:#fff;border:1.5px solid #D6DDEB;border-radius:11px;transition:border-color .15s,box-shadow .15s}
.clasico input:focus,.clasico select:focus{outline:none;border-color:#2F6BFF;box-shadow:0 0 0 4px rgba(47,107,255,.18)}
.clasico .check{display:flex;gap:10px;align-items:center;font:600 13.5px Manrope,sans-serif;letter-spacing:0;text-transform:none;color:#24304F}
.clasico .check input{width:20px;height:20px;accent-color:#2F6BFF;margin:0}
.clasico button,.clasico .boton{display:inline-flex;align-items:center;justify-content:center;gap:8px;height:42px;padding:0 18px;border:0;border-radius:12px;background:linear-gradient(120deg,#0A1A4F 0%,#2F6BFF 60%);color:#fff;font:700 14px Manrope,sans-serif;text-decoration:none;cursor:pointer;box-shadow:0 8px 20px rgba(47,107,255,.25);transition:transform .08s,box-shadow .15s}
.clasico button:active,.clasico .boton:active{transform:scale(.97)}
.clasico td button,.clasico td .boton{height:34px;padding:0 12px;border-radius:10px;background:#fff;color:#24304F;border:1.5px solid #D6DDEB;box-shadow:none;font-size:13px}
.clasico td button:hover{border-color:#A9B5CF}.clasico button.secundario{background:#fff;color:#24304F;border:1.5px solid #D6DDEB;box-shadow:none}.clasico button.secundario:hover{border-color:#C0264B;color:#C0264B}.clasico .cuenta-google .g-caja{justify-content:flex-start;max-width:320px}.clasico .caja p+form{margin-top:10px}
.clasico td form{margin:0}
.clasico .ancho{display:flex;width:100%;margin-bottom:8px}
.clasico .ok{display:flex;align-items:center;gap:10px;padding:12px 16px;border-radius:14px;background:#E3F5EC;color:#1F7A4D;font-weight:700;margin:16px 0 0}
.clasico .error{display:flex;align-items:center;gap:10px;padding:12px 16px;border-radius:14px;background:#FCE8EE;color:#C0264B;font-weight:700;margin:16px 0 0}
.clasico code{display:block;padding:12px 14px;border-radius:12px;background:#F3F6FC;font:600 13px ui-monospace,Menlo,monospace;color:#0B1533;word-break:break-all}
.clasico .sellos{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}.clasico .sello{width:26px;height:26px;border-radius:50%;border:1.5px solid #D6DDEB}.clasico .sello.lleno{background:#2F6BFF;border-color:#2F6BFF}
.clasico .qr{display:block;width:220px;max-width:100%;margin:8px auto;background:#fff;padding:8px;border-radius:12px}
.clasico .centro{text-align:center}
@media (max-width:900px){.clasico{padding:20px 16px 50px}}
`;

const CSS_PANEL = `
*{box-sizing:border-box}
html,body{margin:0;height:100%}
body{background:#F3F6FC;color:#0B1533;font-family:Manrope,system-ui,-apple-system,sans-serif;-webkit-font-smoothing:antialiased}
a{color:inherit}
[hidden]{display:none!important}
.app{display:grid;grid-template-columns:236px minmax(0,1fr);min-height:100vh;min-height:100dvh}
.principal{min-width:0}
html,body{overflow-x:hidden}
.lat{position:sticky;top:0;height:100vh;height:100dvh;background:#fff;border-right:1px solid #E3E8F3;display:flex;flex-direction:column;padding:20px 14px;gap:18px;z-index:30}
.lat-logo{padding:2px 8px;line-height:0}.lat-logo svg{height:20px;width:auto}
.local{display:flex;align-items:center;gap:10px;padding:8px;border-radius:12px;border:1px solid #E3E8F3}
.local .lg{width:32px;height:32px;border-radius:8px;flex:none;overflow:hidden;line-height:0}.local .lg svg,.local .lg img{width:32px;height:32px}
.local span{display:flex;flex-direction:column;min-width:0}.local b{font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.local small{font-size:11.5px;color:#7A88A8}
.lat nav{position:relative;display:flex;flex-direction:column;gap:2px}
.lat nav a{position:relative;z-index:1}
.lat nav .ind{position:absolute;left:0;right:0;top:0;height:38px;border-radius:10px;background:#EAF0FF;box-shadow:inset 3px 0 0 #2F6BFF;transition:transform .32s cubic-bezier(.2,.8,.2,1);z-index:0}
.lat nav a.llegando[aria-current=page]{background:transparent;box-shadow:none}
.lat nav a{display:flex;align-items:center;gap:11px;height:38px;padding:0 11px;border-radius:10px;font-weight:600;font-size:14px;color:#4B5878;text-decoration:none;transition:background .15s,color .15s}
.lat nav a:hover{background:#F3F6FC;color:#0B1533}
.lat nav a[aria-current=page]{background:#EAF0FF;color:#0B1533;font-weight:700;box-shadow:inset 3px 0 0 #2F6BFF}
.lat nav a[aria-current=page] svg{color:#2F6BFF}
.lat .abajo{margin-top:auto;display:flex;flex-direction:column;gap:6px}
.lat .abajo a{display:flex;align-items:center;gap:10px;height:34px;padding:0 11px;border-radius:10px;font-weight:600;font-size:13px;color:#7A88A8;text-decoration:none}
.lat .abajo a:hover{color:#0B1533;background:#F3F6FC}
.yo{display:flex;align-items:center;gap:10px;padding:8px;border-top:1px solid #EEF1F7;padding-top:14px}
.av{width:32px;height:32px;border-radius:50%;background:#0B1533;color:#fff;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:13px;flex:none}
.yo-txt b,.yo-txt small{flex-shrink:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.lat .abajo .yo-txt{display:flex;flex-direction:column;align-items:flex-start;justify-content:center;gap:0;height:auto;text-align:left;flex:1;min-width:0;color:#24304F;font-weight:400;text-decoration:none;border-radius:10px;padding:3px 6px;margin:-3px -6px}.lat .abajo .yo-txt:hover,.lat .abajo .yo-txt[aria-current]{background:#F3F6FC}.yo b{font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.yo small{font-size:11.5px;color:#7A88A8}
.yo form{margin:0}.yo button{width:34px;height:34px;border-radius:10px;border:0;background:none;color:#7A88A8;cursor:pointer;display:flex;align-items:center;justify-content:center}.yo button:hover{background:#F3F6FC;color:#C0264B}
.movil{display:none}
.velo{display:none}
#menu-abierto{display:none}
@media (max-width:900px){
  .app{grid-template-columns:minmax(0,1fr)}
  .movil{display:flex;position:sticky;top:0;z-index:25;height:56px;align-items:center;gap:12px;padding:0 14px;background:rgba(255,255,255,.92);backdrop-filter:blur(10px);border-bottom:1px solid #E3E8F3}
  .movil label{width:40px;height:40px;border-radius:10px;display:flex;align-items:center;justify-content:center;cursor:pointer}
  .movil b{flex:1;font:800 18px Gabarito,Manrope,sans-serif}
  .lat{position:fixed;left:0;top:0;width:270px;transform:translateX(-102%);transition:transform .25s cubic-bezier(.2,.8,.2,1);box-shadow:0 20px 60px rgba(11,21,51,.25)}
  .velo{display:block;position:fixed;inset:0;background:rgba(11,21,51,.35);z-index:29;opacity:0;pointer-events:none;transition:opacity .2s}
  #menu-abierto:checked~.app .lat{transform:none}
  #menu-abierto:checked~.app .velo{opacity:1;pointer-events:auto}
}
@media (prefers-reduced-motion: reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
`;

export function paginaPanel(o: {
  titulo: string; negocio: { slug: string; nombre: string }; usuario: { nombre: string; rol: 'dueno' | 'cajero' };
  activo: Seccion; logo: string; cabeza?: string; cuerpo: string;
}): string {
  const s = e(o.negocio.slug);
  const items: [Seccion, string, string][] = o.usuario.rol === 'cajero'
    ? [['caja', 'Caja', `/panel/${s}/caja`]]
    : [['inicio', 'Inicio', `/panel/${s}`], ['caja', 'Caja', `/panel/${s}/caja`], ['avisos', 'Avisos', `/panel/${s}/avisos`],
       ['tarjeta', 'Tu tarjeta', `/panel/${s}/tarjeta`], ['equipo', 'Equipo', `/panel/${s}/equipo`], ['ajustes', 'Ajustes', `/panel/${s}/ajustes`]];
  const nav = items.map(([k, t, href]) => `<a href="${href}"${k === o.activo ? ' aria-current="page"' : ''}>${I(ICONOS_PANEL[k])}<span>${t}</span></a>`).join('');
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#ffffff"><link rel="icon" href="${FAVICON}"><title>${e(o.titulo)} · LoyalGrowth</title>${FUENTES_PANEL}<style>${CSS_PANEL}</style>${o.cabeza ?? ''}</head><body>
<input type="checkbox" id="menu-abierto" aria-hidden="true">
<div class="app">
  <aside class="lat" aria-label="Menú">
    <div class="lat-logo">${LOGO_CLARO}</div>
    <div class="local"><span class="lg">${o.logo}</span><span><b>${e(o.negocio.nombre)}</b><small>Tu local</small></span></div>
    <nav>${nav}</nav>
    <div class="abajo">${o.usuario.rol === 'dueno' ? `<a href="/panel/${s}/compras.csv">${I(ICONOS_PANEL.bajar, 16)}Descargar compras</a>` : ''}
      <div class="yo"><span class="av">${e((o.usuario.nombre.trim()[0] ?? 'L').toUpperCase())}</span><a class="yo-txt" href="/panel/${s}/cuenta" title="Tu cuenta"${o.activo === 'cuenta' ? ' aria-current="page"' : ''}><b>${e(o.usuario.nombre)}</b><small>${o.usuario.rol === 'dueno' ? 'A cargo del local' : 'En la caja'}</small></a>
        <form method="post" action="/panel/${s}/salir"><button aria-label="Salir" title="Salir">${I(ICONOS_PANEL.salir, 18)}</button></form></div></div>
  </aside>
  <label class="velo" for="menu-abierto" aria-hidden="true"></label>
  <div class="principal">
    <div class="movil"><label for="menu-abierto" aria-label="Abrir el menú">${I(ICONOS_PANEL.menu, 22)}</label><b>${e(o.titulo)}</b></div>
    ${o.cuerpo}
  </div>
</div>
<script>
// La marca azul del menú se desliza desde la sección anterior a la nueva.
(function(){
  var nav = document.querySelector('.lat nav'), act = nav && nav.querySelector('[aria-current=page]'); if (!act) return;
  try {
    var antes = sessionStorage.getItem('lg-menu'); sessionStorage.setItem('lg-menu', String(act.offsetTop));
    if (antes === null || Number(antes) === act.offsetTop || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var ind = document.createElement('span'); ind.className = 'ind'; ind.style.transform = 'translateY(' + antes + 'px)'; nav.appendChild(ind);
    act.classList.add('llegando');
    requestAnimationFrame(function(){ requestAnimationFrame(function(){ ind.style.transform = 'translateY(' + act.offsetTop + 'px)'; }); });
    setTimeout(function(){ ind.remove(); act.classList.remove('llegando'); }, 420);
  } catch (e) {}
})();
</script></body></html>`;
}
