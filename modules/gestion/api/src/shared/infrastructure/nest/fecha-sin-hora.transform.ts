import { Transform } from 'class-transformer';

/**
 * UNA FECHA SIN HORA ES UN DÍA, NO UN INSTANTE.
 *
 * El front manda "2026-08-16" para el gasto de hoy. `@Type(() => Date)` lo lee
 * como la medianoche UTC de ese día, que en Chile es la tarde del día ANTERIOR;
 * la columna `date` guarda la fecha local del instante y el gasto amanecía con
 * fecha de ayer, siempre. Acá un "YYYY-MM-DD" se convierte al MEDIODÍA local:
 * cualquier corrimiento de zona horaria lo deja en el mismo día calendario.
 * Un ISO con hora ("2026-08-16T15:00:00.000Z") pasa como siempre.
 */
export function fechaSinHoraAMediodiaLocal(valor: unknown): unknown {
  if (typeof valor === 'string') {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor.trim());
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0);
    return new Date(valor);
  }
  return valor;
}

/** Decorador para los DTO: `@FechaSinHora() fecha!: Date;` (reemplaza a `@Type(() => Date)`). */
export function FechaSinHora(): PropertyDecorator {
  return Transform(({ value }) => fechaSinHoraAMediodiaLocal(value));
}
