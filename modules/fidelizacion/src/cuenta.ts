// "Tu cuenta" con la forma C del lienzo (Lista agrupada): una columna al centro, tu inicial, tu nombre y tu rol, y
// dos grupos como los ajustes de un teléfono: tus datos y cómo entras (clave y Google). La ven el dueño y el cajero.
import { e } from './vistas.js';
import { icono } from './marca/panel.js';

const IC = {
  ok: 'M5 12.5l4.5 4.5L19 7.5',
  alerta: 'M12 8v5M12 16.5v.5M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  flecha: 'M9 6l6 6-6 6',
};

export interface DatosCuenta {
  nombre: string; correo: string; rol: 'dueno' | 'cajero'; local: string;
  ruta: string; tieneClave: boolean; enlaceClave: string;
  /** Google: vinculada (con qué correo), disponible para vincular (con su botón) o todavía no activo en LoyalGrowth. */
  google: { estado: 'vinculada'; correo: string } | { estado: 'disponible'; boton: string } | { estado: 'apagado' };
  aviso?: { ok?: string; error?: string };
}

const ROL = { dueno: 'A cargo del local', cajero: 'En la caja' } as const;

export function vistaCuenta(d: DatosCuenta): string {
  const inicial = (d.nombre.trim()[0] ?? 'L').toUpperCase();
  const aviso = d.aviso?.error
    ? `<div class="cu-aviso mal" role="alert">${icono(IC.alerta, 18)}${e(d.aviso.error)}</div>`
    : d.aviso?.ok ? `<div class="cu-aviso" role="status">${icono(IC.ok, 18)}${e(d.aviso.ok)}</div>` : '';
  const clave = d.tieneClave
    ? `<div class="f"><span class="et">Clave</span><span class="cu-ok"><i></i>Activa</span><span class="der"><a class="enl" href="${e(d.enlaceClave)}">Cambiar clave${icono(IC.flecha, 14)}</a></span></div>`
    : `<div class="f"><span class="et">Clave</span><span class="apagado">No tienes clave: entras con Google</span><span class="der"><a class="enl" href="${e(d.enlaceClave)}">Crear una clave${icono(IC.flecha, 14)}</a></span></div>`;
  const g = d.google;
  const google = g.estado === 'vinculada'
    ? `<div class="f"><span class="et">Google</span><span class="val">Vinculada con <b>${e(g.correo)}</b></span><span class="der">${d.tieneClave
        ? `<form method="post" action="${e(d.ruta)}/desvincular"><button class="b2">Desvincular Google</button></form>`
        : ''}</span></div>${d.tieneClave ? '' : '<p class="cu-nota rosa">Para desvincularla, primero crea una clave. Si no, no tendrías cómo entrar.</p>'}`
    : g.estado === 'disponible'
    ? `<div class="f"><span class="et">Google</span><span class="apagado">Sin vincular</span><span class="der g">${g.boton}</span></div>`
    : '<div class="f"><span class="et">Google</span><span class="apagado">Todavía no está activo en LoyalGrowth</span></div>';
  const ayudaGoogle = g.estado === 'disponible' ? 'Vincula tu cuenta de Google y entra con un toque, sin escribir la clave.'
    : g.estado === 'vinculada' ? 'Entras con un toque desde la página de entrar.' : '';

  return `<style>${CSS}</style>
<div class="cu">
  <header class="cu-cab"><span class="av-g" aria-hidden="true">${e(inicial)}</span><h1>${e(d.nombre)}</h1><p>${ROL[d.rol]} en ${e(d.local)}</p></header>
  ${aviso}
  <section class="grupo" aria-labelledby="cu-datos"><h2 class="lab" id="cu-datos">Tus datos</h2><div class="lista">
    <div class="f"><span class="et">Nombre</span><b>${e(d.nombre)}</b></div>
    <div class="f"><span class="et">Correo</span><b class="largo">${e(d.correo)}</b></div>
    <div class="f"><span class="et">Rol</span><b>${ROL[d.rol]}</b></div>
  </div></section>
  <section class="grupo" aria-labelledby="cu-entrar"><h2 class="lab" id="cu-entrar">Cómo entras</h2><div class="lista">${clave}${google}</div>
    <p class="cu-nota">${d.tieneClave ? 'Para cambiar la clave te mandamos un enlace a tu correo. ' : ''}${ayudaGoogle}</p></section>
</div>`;
}

const CSS = `
.cu{width:100%;max-width:640px;margin:0 auto;display:flex;flex-direction:column;gap:22px}
.cu-cab{display:flex;flex-direction:column;align-items:center;gap:8px;text-align:center;padding:8px 0 2px}
.av-g{width:64px;height:64px;border-radius:50%;display:flex;align-items:center;justify-content:center;font:800 24px Manrope,sans-serif;color:#fff;background:linear-gradient(135deg,#0A1A4F,#2F6BFF);box-shadow:0 8px 20px rgba(47,107,255,.3)}
.clasico .cu-cab h1{margin:6px 0 0;font:800 28px/1.15 Gabarito,Manrope,sans-serif}
.clasico .cu-cab p{margin:0;color:#4B5878;font-size:14px}
.cu-aviso{display:flex;gap:10px;align-items:center;padding:11px 14px;border-radius:12px;background:#E3F5EC;color:#1F6B45;font-weight:700;font-size:13.5px}
.cu-aviso.mal{background:#FDECEF;color:#C0264B}
.grupo{display:flex;flex-direction:column;gap:8px}
.clasico .grupo .lab{margin:0;padding:0 6px;font:700 11px Manrope,sans-serif;letter-spacing:.1em;text-transform:uppercase;color:#5D6A8A}
.lista{background:#fff;border-radius:18px;box-shadow:0 1px 0 rgba(11,21,51,.04),0 10px 30px rgba(11,21,51,.06);overflow:hidden}
.lista .f{display:flex;align-items:center;flex-wrap:wrap;gap:6px 14px;min-height:60px;padding:10px 18px;border-top:1px solid #EEF1F7}
.lista .f:first-child{border-top:0}
.lista .et{width:84px;flex:none;font-size:13.5px;color:#5D6A8A;font-weight:600}
.lista b{font-size:14.5px;font-weight:600;color:#0B1533;min-width:0}
.lista .largo{overflow-wrap:anywhere}
.lista .val{font-size:14px;color:#24304F;min-width:0;overflow-wrap:anywhere}.lista .val b{font-size:14px}
.lista .apagado{font-size:14px;color:#7A88A8;min-width:0}
.lista .der{margin-left:auto;display:flex;align-items:center;gap:10px}
.lista .der form{margin:0}
.lista .der.g{min-width:200px}
.cu-ok{display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:700;color:#1F6B45}
.cu-ok i{width:8px;height:8px;border-radius:50%;background:#1F9D60;box-shadow:0 0 0 4px rgba(31,157,96,.18)}
.clasico .enl{display:inline-flex;align-items:center;gap:4px;min-height:44px;font-weight:700;font-size:13.5px;color:#1F4FD8;text-decoration:none}
.clasico .enl:hover{text-decoration:underline}
.clasico .b2{height:40px;padding:0 14px;border-radius:11px;border:1.5px solid #D6DDEB;background:#fff;font:700 13px Manrope,sans-serif;color:#C0264B;cursor:pointer;white-space:nowrap}
.clasico .b2:hover{border-color:#A9B5CF}
.clasico .cu-nota{margin:0;padding:0 6px;font-size:13px;color:#5D6A8A;line-height:1.45}
.clasico .cu-nota.rosa{padding:0 18px 12px;color:#C0264B}
@media (max-width:520px){
  .lista .f{padding:12px 16px}
  .lista .et{width:100%}
  .lista .der{margin-left:0;width:100%}
  .lista .der.g{min-width:0}
}
`;
