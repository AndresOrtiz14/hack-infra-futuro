import type { OrganizacionDeLaVitrina } from '../lib/landing'

/**
 * El logo de una institución.
 *
 * `leible` es solo para la primera vuelta: las copias de la pista existen para
 * que la franja no se corte, y anunciarlas todas haría que un lector de
 * pantalla dijera ocho veces el mismo nombre.
 *
 * En gris y a color al pasar el mouse: es lo que mantiene la franja tranquila
 * cuando hay marcas de colores muy distintos, sin esconder a nadie.
 */
export function Logo({ organizacion, leible }: { organizacion: OrganizacionDeLaVitrina; leible: boolean }) {
  const imagen = (
    /**
     * CADA LOGO OCUPA UN ESPACIO FIJO, y esto no es estético.
     *
     * Con el ancho libre, una imagen que todavía no cargó mide CERO: la pista
     * nace casi vacía, la animación calcula su recorrido sobre esa nada, y
     * cuando los logos llegan la franja pega un salto. Con la caja fija el
     * armado es el mismo antes y después de que carguen.
     *
     * De paso empareja marcas de proporciones muy distintas, que es lo que
     * hace que una franja de logos se vea ordenada y no amontonada.
     */
    <span
      // CON FONDO, el gris va en la placa entera y no solo en la imagen: si no,
      // un azul o un verde a todo color rompería la franja tranquila, y el logo
      // blanco quedaría encima de un color que no se apaga con los demás.
      className={
        organizacion.fondo === undefined
          ? 'flex h-11 w-40 items-center justify-center sm:w-48'
          : 'flex h-11 w-40 items-center justify-center rounded-lg px-3 py-2 opacity-60 grayscale transition duration-300 hover:opacity-100 hover:grayscale-0 sm:w-48'
      }
      style={organizacion.fondo === undefined ? undefined : { backgroundColor: organizacion.fondo }}
    >
      <img
        src={organizacion.logo}
        alt={leible ? organizacion.nombre : ''}
        aria-hidden={!leible}
        // SIN `lazy`, a propósito. Adentro de una pista que se mueve sola el
        // navegador no llega a dispararlo y la franja se queda en blanco. Y no
        // se pierde nada: son unos pocos archivos chicos, y las copias salen
        // todas del caché del primero.
        className={
          organizacion.fondo === undefined
            ? 'h-full w-full object-contain opacity-60 grayscale transition duration-300 hover:opacity-100 hover:grayscale-0'
            : 'h-full w-full object-contain'
        }
      />
    </span>
  )
  if (organizacion.sitio === undefined) return imagen
  return (
    <a href={organizacion.sitio} target="_blank" rel="noreferrer noopener">
      {imagen}
    </a>
  )
}
