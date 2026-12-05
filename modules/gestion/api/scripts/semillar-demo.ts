/**
 * EL NEGOCIO DE DEMO, SIEMPRE EL MISMO.
 *
 * Uso:
 *   npm start                 # en otra terminal
 *   npm run semillar:demo
 *
 * Por qué existe: hasta acá el negocio de prueba se armaba a mano siguiendo los
 * pasos de `CONTRIBUTING.md`. Eso significa que el de cada uno queda distinto —
 * otro rubro, otro nombre, otro subdominio— y que cuando alguien dice "en mi
 * máquina el POS no muestra el producto" hay que averiguar primero contra qué
 * datos está mirando.
 *
 * Va por HTTP y no contra la base a propósito: usa el MISMO alta que usa el
 * front, así que si el registro se rompe, esto se rompe igual. Un seed que
 * escribe directo en las tablas puede dejar un negocio que la aplicación no
 * sabría crear.
 *
 * Es idempotente: si el negocio ya existe, no hace nada y lo dice.
 */

const API = process.env.GESTIO_API ?? 'http://localhost:3220';

/**
 * Los mismos datos que documenta `CONTRIBUTING.md`. Si cambian, cambian en los dos lados.
 *
 * La clave pasa por la misma regla que cualquier clave nueva (RN-33): era
 * `ChangeMe123!`, que es "changeme" con números, y el alta la rechazaba con
 * `CLAVE_INSEGURA`. `semillar-demo.spec.ts` lo verifica.
 */
export const DEMO = {
  nombre: 'Gestio Demo',
  subdominio: 'gestiodemo71099',
  rubro: 'almacen',
  admin: { username: 'admin', password: 'tetera-cometa-pino' },
};

async function pedir(ruta: string, opciones?: RequestInit): Promise<Response> {
  try {
    return await fetch(`${API}/api${ruta}`, opciones);
  } catch {
    console.error(`No se pudo hablar con la API en ${API}.`);
    console.error('¿Está corriendo? Levantala con `npm start` en otra terminal.');
    process.exit(1);
  }
}

async function main(): Promise<void> {
  console.log(`Sembrando el negocio de demo contra ${API}`);

  const disponible = await pedir(`/tenants/disponibilidad/${DEMO.subdominio}`);
  if (disponible.ok) {
    const cuerpo = (await disponible.json()) as { estado?: string };
    if (cuerpo.estado === 'tomado') {
      console.log(`Ya existe "${DEMO.subdominio}". No hago nada.`);
      console.log('');
      credenciales();
      return;
    }
  }

  const alta = await pedir('/tenants', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(DEMO),
  });

  if (!alta.ok) {
    console.error(`El alta respondió ${alta.status}:`);
    console.error(await alta.text());
    process.exit(1);
  }

  console.log('Listo.');
  console.log('');
  credenciales();
}

function credenciales(): void {
  console.log('  Empresa:', DEMO.subdominio);
  console.log('  Usuario:', DEMO.admin.username);
  console.log('  Clave:  ', DEMO.admin.password);
  console.log('');
  console.log('Son los mismos datos que documenta CONTRIBUTING.md.');
  console.log('');
  console.log('El front resuelve la empresa a su id con');
  console.log(`  GET ${API}/api/tenants/por-subdominio/${DEMO.subdominio}`);
  console.log('y manda ese id en la cabecera X-Tenant al entrar.');
}

// Solo al correrlo: el spec importa `DEMO` sin salir a buscar la API.
if (require.main === module) void main();
