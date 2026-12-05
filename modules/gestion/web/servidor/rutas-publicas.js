/**
 * Que rutas pueden recibir la aplicacion cuando el archivo pedido no existe.
 *
 * El front se servia con `serve -s`, que contesta index.html con un 200 a
 * cualquier ruta que no encuentre. Para un escaner eso significa "este archivo
 * existe": el 6 de septiembre de 2026 una sola IP pidio /.env en once
 * variantes, /.git/config, /.aws/credentials y /secrets.json, y los treinta y
 * cinco pedidos recibieron 200. No se filtro nada (lo que llegaba era el HTML
 * de la portada), pero un 200 deja a higestio.com en las listas de objetivos
 * que responden, y esos vuelven.
 *
 * La regla: solo las rutas que puede tener la aplicacion reciben index.html.
 * Lo que parece un archivo y no esta contesta 404, como corresponde.
 */
export function esRutaDeLaApp(ruta) {
  const tramos = ruta.split('/').filter(Boolean)

  // Nada que empiece con punto: /.env, /.git/config, /.aws/credentials. De
  // paso deja afuera los ".." con los que se intenta salir de dist.
  if (tramos.some((tramo) => tramo.startsWith('.'))) return false

  // Lo que parece un archivo: wp-config.php, secrets.json, docker-compose.yml.
  // Las rutas de la aplicacion no llevan punto en el ultimo tramo.
  const ultimo = tramos[tramos.length - 1]
  if (ultimo && ultimo.includes('.')) return false

  return true
}
