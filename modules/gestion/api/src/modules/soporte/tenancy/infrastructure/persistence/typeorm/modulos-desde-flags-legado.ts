import { conDependencias } from '@shared/domain/catalogo-modulos';

/**
 * Qué módulos tenía encendidos una configuración anterior al catálogo.
 *
 * Los cuatro flags viejos solo hablaban de stock, guías y SII; el resto del
 * núcleo estaba siempre disponible, así que se enciende. Es la lectura fiel de
 * lo que ese negocio venía usando.
 */
export function modulosDesdeFlagsLegado(flags: {
  stockActivo?: boolean;
  usaRemitos?: boolean;
  emiteConSii?: boolean;
}): string[] {
  const claves = [
    'dashboard',
    'ventas',
    'clientes',
    'tesoreria',
    'gastos',
    'notas_credito',
    'cuenta_corriente',
    'reportes',
    'libro_iva',
    'auditoria',
    'config',
  ];
  if (flags.stockActivo) claves.push('inventario');
  if (flags.usaRemitos) claves.push('remitos');
  if (flags.emiteConSii) claves.push('fiscal');
  return conDependencias(claves);
}
