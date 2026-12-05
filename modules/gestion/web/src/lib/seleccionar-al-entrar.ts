/**
 * AL ENTRAR A UN CAMPO DE PLATA, EL MONTO QUE HAY QUEDA MARCADO.
 *
 * En la auditoría del 03-11, al cambiar un precio de $22.900 el clic dejó el
 * cursor al final y lo escrito se pegó detrás: quedó $229.002.290, guardado con
 * Enter. Con el monto marcado, lo que se escribe lo REEMPLAZA, que es lo que
 * quiere quien entra a un campo de plata a poner otro número. Para corregir un
 * dígito basta un segundo clic, que deja el cursor donde se apretó.
 *
 * Abrir la caja ya lo hacía con `onFocus={select}`, pero ahí el campo entra con
 * `autoFocus`. Con el CLIC no alcanza: en Safari (el iPad del mostrador) el
 * soltar del mouse que viene después del foco desmarca lo recién marcado. Así
 * que el primer soltar después de entrar con el clic no hace nada.
 *
 * Son manejadores sueltos, sin estado de React: la marca de "entró con el clic"
 * viaja en el propio campo, y se pueden probar sin navegador.
 */

/** Lo justo del campo que hace falta, para poder probarlo sin navegador. */
interface CampoQueSeMarca {
  select(): void
  dataset: Record<string, string | undefined>
  ownerDocument: { activeElement: unknown } | null
}

interface EventoDelCampo {
  currentTarget: CampoQueSeMarca
}

interface EventoDelMouse extends EventoDelCampo {
  preventDefault(): void
}

export function alApretarParaEntrar(e: EventoDelCampo): void {
  const campo = e.currentTarget
  // Solo cuando el clic es el que ENTRA: con el foco adentro, el clic pone el cursor.
  if (campo.ownerDocument?.activeElement !== campo) campo.dataset.entraConClic = '1'
}

export function alEntrar(e: EventoDelCampo): void {
  e.currentTarget.select()
}

export function alSoltarDespuesDeEntrar(e: EventoDelMouse): void {
  const campo = e.currentTarget
  if (campo.dataset.entraConClic === undefined) return
  delete campo.dataset.entraConClic
  e.preventDefault()
}
