/**
 * MUCHOS PEDIDOS, DE A POCOS.
 *
 * `Promise.all` sobre una lista larga sale a la red con todo junto: el navegador
 * encola lo que no cabe, el servidor recibe cientos de consultas del mismo
 * tenant en el mismo instante y la pantalla que las pidió es la última en
 * dibujarse. Con un catálogo de ochocientos productos eso es ochocientos
 * pedidos de una para armar una lista.
 *
 * Acá corren de a `deA` a la vez: apenas uno termina, entra el siguiente. El
 * resultado sale EN EL MISMO ORDEN que la lista de entrada, así quien llama
 * puede aparearlo con sus ids sin preocuparse de en qué orden contestó la red.
 *
 * Vive en `lib` y no adentro de una pantalla porque es una regla que se prueba
 * sola: que nunca haya más de `deA` en vuelo, y que el orden se respete.
 */
export async function enTandas<T, R>(
  items: T[],
  deA: number,
  hacer: (item: T) => Promise<R>,
): Promise<R[]> {
  const resultados = new Array<R>(items.length)
  let siguiente = 0
  // Tantos "obreros" como permita el tope, cada uno tomando el próximo item que
  // quede libre. Es más simple que cortar la lista en bloques y esperar bloque
  // por bloque: ahí un pedido lento deja a los otros cinco esperando de brazos
  // cruzados hasta que termine.
  const obreros = Array.from({ length: Math.max(1, Math.min(deA, items.length)) }, async () => {
    while (siguiente < items.length) {
      const i = siguiente++
      resultados[i] = await hacer(items[i])
    }
  })
  await Promise.all(obreros)
  return resultados
}
