/** La hora del almacén dibujado: de 7 a 18 el día, hasta las 20:30 la tarde y después la noche. */
export type Hora = 'dia' | 'tarde' | 'noche'

/** La hora del dibujo para una hora del reloj (de 0 a 24, con los minutos como fracción). */
export function horaDelDibujo(horas: number): Hora {
  return horas >= 7 && horas < 18 ? 'dia' : horas >= 18 && horas < 20.5 ? 'tarde' : 'noche'
}
