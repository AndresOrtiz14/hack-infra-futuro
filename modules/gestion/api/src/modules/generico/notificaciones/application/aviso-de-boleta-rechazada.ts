import { NOMBRE_DEL_DOCUMENTO } from './aviso-de-folios';

/** Lo que trae `dte.rechazado` (fiscal, `dte-rechazado.event.ts`). */
export interface DatosDelRechazo {
  tipoDte: number;
  folio: number;
  glosa: string | null;
  /** El sobre en que viajó: si viene, puede haber otras del mismo envío. */
  sobreId?: string | null;
}

/** Dónde se arregla, según el papel. */
function dondeSeArregla(tipoDte: number): string {
  if (tipoDte === 61) return 'Revísala en Notas de crédito.';
  if (tipoDte === 56) return 'Revísala en Notas de débito.';
  if (tipoDte === 52) return 'Revísala en Despachos.';
  return 'Ábrela en Mis ventas para corregir los datos del cliente y mandarla de nuevo, o para anularla.';
}

/** La pantalla donde se arregla, para el botón del correo: la misma que dice `dondeSeArregla`. */
export function pantallaDelRechazo(tipoDte: number): { ruta: string; boton: string } {
  if (tipoDte === 61) return { ruta: '/notas-credito', boton: 'Revisar las notas de crédito' };
  if (tipoDte === 56) return { ruta: '/notas-debito', boton: 'Revisar las notas de débito' };
  if (tipoDte === 52) return { ruta: '/despacho', boton: 'Revisar los despachos' };
  return { ruta: '/ventas', boton: 'Revisar en Mis ventas' };
}

/**
 * EL AVISO DE UN DOCUMENTO QUE EL SII NO ACEPTÓ: qué pasó, por qué y dónde se
 * arregla. Uno solo por envío: si el SII rechazó un sobre entero, el aviso es
 * el del primero y dice que puede haber más (se ven con el filtro).
 */
export function textoDelAvisoDeRechazo(datos: DatosDelRechazo): { titulo: string; mensaje: string } {
  const nombre = NOMBRE_DEL_DOCUMENTO[datos.tipoDte] ?? 'documento';
  const motivo = (datos.glosa ?? '').trim();
  const queDijo = motivo ? `: ${motivo.replace(/[.\s]+$/, '')}.` : ', sin decir el motivo.';
  const otras =
    datos.sobreId && ![61, 56, 52].includes(datos.tipoDte)
      ? ' Si hay más del mismo envío, las ves en Mis ventas con el filtro "No aceptadas por el SII".'
      : '';
  return {
    titulo: `El SII no aceptó la ${nombre} N° ${datos.folio}`,
    mensaje: `El SII la devolvió${queDijo} ${dondeSeArregla(datos.tipoDte)}${otras}`,
  };
}
