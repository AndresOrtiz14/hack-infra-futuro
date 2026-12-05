/**
 * LAS DIEZ LECCIONES EN VIDEO, paso por paso. Las graba `grabar.mjs`.
 *
 * Cada una es la misma coreografía en el computador y en el celular: lo que
 * cambia por el tamaño (abrir el menú, bajar hasta la cuenta) lo decide
 * `h.celular`. Las claves son los ids de las partes del recorrido
 * (`src/lib/recorrido.ts`), y el título y la frase que se ven debajo del video
 * viven en `src/lib/lecciones.ts`: si cambia uno, se cambian los dos.
 *
 * Las leyendas son cortas: tienen que caber en una línea del celular (unas 30
 * letras). Y dicen solo lo que el sistema hace de verdad: "se emite la
 * boleta", no "sale la boleta", porque el papel se imprime con un botón.
 */

const BUSCADOR = 'input[placeholder^="Busca"]'
const DIALOGO = '[role=dialog]'
const lista = (x) => (Array.isArray(x) ? x : x?.data ?? x?.items ?? [])

export const LECCIONES = {
  mapa: {
    numero: 1,
    titulo: 'Dónde está cada cosa',
    sub: 'Parte 1 de 10',
    inicio: '/',
    async pasos(h) {
      let n = 1
      await h.leyenda(n++, 'El Resumen: cómo va el día')
      await h.mover('main p, main div, main span', { texto: 'Ventas de hoy', exacto: true })
      await h.espera(1600)
      // En el celular el menú está detrás de un botón: la lección enseña a abrirlo.
      if (h.celular) {
        await h.leyenda(n++, 'Toca Menú para ver todo')
        await h.mover('button[aria-label="Abrir el menú"]')
        await h.espera(900)
        await h.abrirMenu()
      }
      await h.leyenda(n++, 'Vender: el mostrador')
      await h.mover('aside a[href="/pos"]')
      await h.espera(1100)
      await h.leyenda(n++, 'Caja: abres y cierras el día')
      await h.mover('aside a[href="/caja"]')
      await h.espera(1100)
      await h.leyenda(n++, 'Dinero: ventas, gastos, fiado')
      await h.tocar('aside button[aria-expanded]', { texto: 'Dinero' })
      await h.espera(1200)
      await h.leyenda(n++, 'Catálogo: productos y stock')
      await h.tocar('aside button[aria-expanded]', { texto: 'Catálogo' })
      await h.espera(1200)
      await h.leyenda(n++, 'Papeles: notas y guías')
      await h.tocar('aside button[aria-expanded]', { texto: 'Papeles' })
      await h.espera(1200)
      await h.leyenda(n++, 'Ayuda: escríbenos cuando quieras')
      await h.mover('aside a[href^="mailto:"]')
      await h.espera(1800)
    },
  },

  productos: {
    numero: 2,
    titulo: 'Tus productos',
    sub: 'Parte 2 de 10',
    inicio: '/productos',
    // Si quedó el pan de una grabación anterior, se jubila: dos "Pan amasado" chocan.
    async antes(h) {
      const productos = lista((await h.api('/productos?limit=200')).cuerpo)
      for (const p of productos.filter((p) => p.nombre === 'Pan amasado')) {
        await h.api(`/productos/${p.id}/nombre`, { method: 'PATCH', body: JSON.stringify({ nuevoNombre: `Pan amasado ${Date.now().toString(36)}` }) })
        await h.api(`/productos/${p.id}/desactivar`, { method: 'POST', body: '{}' })
      }
    },
    async pasos(h) {
      await h.leyenda(1, 'Carga un producto nuevo')
      await h.boton('+ Nuevo producto')
      await h.leyenda(2, 'Su nombre y su precio')
      await h.escribirEn('Nombre', 'Pan amasado')
      await h.escribirEn('Precio de venta', '2990')
      await h.leyenda(3, 'El código de barras es opcional')
      await h.mover(await h.campo('escanéalo aquí'))
      await h.espera(1300)
      await h.leyenda(4, 'Guarda y ya se puede vender')
      await h.boton('Guardar y cerrar', { dentro: DIALOGO, despues: 1400 })
      await h.leyenda(5, '¿Tienes tu lista en Excel?')
      await h.boton('Subir mi lista')
      await h.leyenda(5, 'Bajas la plantilla y la subes')
      await h.mover(`${DIALOGO} button`, { texto: 'Bajar la plantilla' })
      await h.espera(1500)
      await h.boton('Cancelar', { dentro: DIALOGO })
      await h.leyenda(6, 'Para cambiar un precio, búscalo')
      await h.escribirEn('Buscar por nombre', 'pan')
      await h.espera(1800)
    },
  },

  vender: {
    numero: 3,
    titulo: 'Vender y cobrar',
    sub: 'Parte 3 de 10',
    inicio: '/pos',
    async pasos(h) {
      await h.leyenda(1, 'Busca lo que te piden')
      await h.escribir(BUSCADOR, 'marra')
      await h.leyenda(1, 'Con dos letras ya aparece')
      await h.tocar('.anim-flotante button')
      await h.leyenda(2, 'O tócalo en los más vendidos')
      await h.tocar('button[aria-label^="Agregar Huevos"]')
      if (h.celular) {
        await h.leyenda(3, 'Abre la cuenta para cobrar')
        await h.boton('Ver cuenta y cobrar')
      }
      await h.leyenda(3, 'Súmale o réstale en la cuenta')
      await h.tocar('button[aria-label="Sumar"]', { indice: 1 })
      await h.leyenda(4, 'Elige cómo paga')
      await h.boton('Efectivo')
      await h.leyenda(5, 'Anota con cuánto paga')
      await h.tocar('[data-paga-con] button', { texto: '$10.000' })
      await h.leyenda(6, 'Cobra y se emite la boleta')
      await h.boton('Cobrar con boleta', { despues: 2200 })
      await h.leyenda(7, 'El vuelto queda a la vista')
      await h.mover('div', { texto: 'Vuelto' })
      await h.espera(2200)
    },
  },

  caja: {
    numero: 4,
    titulo: 'La caja',
    sub: 'Parte 4 de 10',
    inicio: '/caja',
    // La caja abierta y con plata: si no, "Saqué plata" no deja sacar lo que no hay.
    async antes(h) {
      const cuentas = lista((await h.api('/cuentas')).cuerpo)
      const caja = cuentas.find((c) => c.tipo === 'caja')
      if (!(await h.api('/cierre-caja/abierta')).cuerpo) await h.api('/cierre-caja', { method: 'POST', body: JSON.stringify({ cuentaId: caja.id, fecha: new Date().toISOString() }) })
      const saldo = Number(caja.saldo ?? 0)
      if (saldo < 30000) await h.api(`/cuentas/${caja.id}/movimientos`, { method: 'POST', body: JSON.stringify({ delta: 40000 - saldo, concepto: 'Sencillo del banco', medioPago: 'efectivo', referenciaId: `sencillo-${Date.now()}` }) })
    },
    async pasos(h) {
      await h.leyenda(1, 'Cuánto debería haber en el cajón')
      await h.mover('main', { texto: 'En el cajón debería haber' })
      await h.espera(1500)
      await h.leyenda(2, '¿Sacaste plata? Anótalo')
      await h.boton('Saqué plata')
      await h.escribirEn('¿Cuánto sacaste?', '5000')
      await h.escribirEn('Ej: pan', 'Pago al panadero')
      await h.boton('Anotar', { dentro: DIALOGO, despues: 1300 })
      await h.leyenda(3, 'El cajón se descuenta solo')
      await h.mover('main', { texto: 'En el cajón debería haber' })
      await h.espera(1500)
      const deberia = await h.pagina.evaluate(() => document.querySelector('main').innerText.match(/debería haber\s*\n?\s*\$([\d.]+)/)?.[1] ?? '0')
      await h.leyenda(4, 'Al final del día, ciérrala')
      await h.boton('Cerrar la caja')
      await h.leyenda(5, 'Cuenta la plata del cajón')
      await h.escribirEn('¿Cuánta plata contaste', deberia.replace(/\./g, ''))
      await h.leyenda(6, 'Te dice si cuadra')
      await h.mover(DIALOGO, { texto: 'Cuadra' })
      await h.espera(1600)
      await h.boton('Cerrar la caja', { dentro: DIALOGO, despues: 1500 })
      await h.leyenda(7, 'Mañana la abres con el sencillo')
      await h.mover('main button', { texto: 'Abrir la caja' })
      await h.espera(1800)
    },
    // La lección la dejó cerrada: se abre de nuevo para que la demo siga vendiendo.
    async despues(h) {
      const caja = lista((await h.api('/cuentas')).cuerpo).find((c) => c.tipo === 'caja')
      if (caja && !(await h.api('/cierre-caja/abierta')).cuerpo) {
        await h.api('/cierre-caja', { method: 'POST', body: JSON.stringify({ cuentaId: caja.id, fecha: new Date().toISOString() }) })
      }
    },
  },

  ventas: {
    numero: 5,
    titulo: 'Mis ventas',
    sub: 'Parte 5 de 10',
    inicio: '/ventas',
    async pasos(h) {
      await h.leyenda(1, 'Todas tus ventas, al día')
      await h.mover('main button', { texto: 'Hoy' })
      await h.espera(1300)
      await h.leyenda(2, 'Búscalas por número o producto')
      await h.escribirEn('Buscar por N°', 'huevos')
      await h.espera(1500)
      await h.escribirEn('Buscar por N°', '', { limpiar: true, despues: 900 })
      await h.leyenda(3, 'Toca una para ver el detalle')
      await h.tocar('[aria-label^="Ver el detalle"]', { despues: 1300 })
      await h.leyenda(4, 'Reimprime la boleta')
      await h.mover(`${DIALOGO} button`, { texto: 'Imprimir ticket' })
      await h.espera(1300)
      await h.leyenda(5, 'O anúlala con nota de crédito')
      await h.mover(`${DIALOGO} button`, { texto: 'Anular con nota' })
      await h.espera(1800)
    },
  },

  'stock-y-compras': {
    numero: 6,
    titulo: 'Stock y compras',
    sub: 'Parte 6 de 10',
    inicio: '/inventario',
    // Que haya algo para reponer: la marraqueta y el detergente, bajo su mínimo.
    async antes(h) {
      const productos = lista((await h.api('/productos?limit=200')).cuerpo)
      for (const [nombre, cantidad] of [['Marraqueta', 4], ['Detergente Omo 1 kg', 7]]) {
        const p = productos.find((x) => x.nombre === nombre)
        if (p) await h.api(`/inventario/stock/${p.id}/ajuste`, { method: 'POST', body: JSON.stringify({ cantidadNueva: cantidad, motivo: 'ajuste_manual', claveIdempotencia: `leccion-${Date.now()}-${p.id.slice(0, 6)}` }) })
      }
    },
    async pasos(h) {
      await h.leyenda(1, 'Cuánto te queda de cada cosa')
      await h.mover('main', { texto: 'Plata en el estante' })
      await h.espera(1300)
      await h.leyenda(2, 'Lo que hay que reponer')
      await h.boton('Para reponer', { despues: 1300 })
      await h.leyenda(3, '¿Llegó mercadería? Anótala')
      await h.boton('Llegó')
      await h.escribirEn('¿Cuántas llegaron?', '24')
      await h.boton('Registrar entrada', { dentro: DIALOGO, despues: 1400 })
      await h.leyenda(4, 'Lo que se pierde, también')
      await h.mover('main button', { texto: 'Se perdió' })
      await h.espera(1400)
      await h.leyenda(5, 'O registra la factura')
      await h.ir('/compras')
      await h.boton('+ Registrar factura')
      await h.elegir('Proveedor', 'Lácteos')
      await h.leyenda(6, 'Y el stock sube solo')
      await h.mover(`${DIALOGO} button`, { texto: 'Registrar' })
      await h.espera(1600)
      await h.boton('Cancelar', { dentro: DIALOGO })
    },
  },

  fiado: {
    numero: 7,
    titulo: 'Fiado',
    sub: 'Parte 7 de 10',
    inicio: '/fiado',
    async pasos(h) {
      await h.leyenda(1, 'Quién te debe y cuánto')
      await h.mover('main', { texto: 'Total por cobrar' })
      await h.espera(1500)
      await h.leyenda(2, 'Cuando te pagan, anótalo')
      // La primera de la lista es la que más debe: un pago de $5.000 no la deja a favor.
      await h.boton('Registrar pago', { indice: 0 })
      await h.escribirEn('Cuánto paga', '5000', { limpiar: true })
      await h.boton('Registrar $', { dentro: DIALOGO, despues: 1400 })
      await h.leyenda(3, 'La deuda baja sola')
      await h.mover('main', { texto: 'Carmen Soto' })
      await h.espera(1500)
      await h.leyenda(4, 'Para fiar, elige Fiado al cobrar')
      await h.ir('/pos')
      await h.tocar('button[aria-label^="Agregar Leche"]')
      if (h.celular) await h.boton('Ver cuenta y cobrar')
      await h.boton('Fiado')
      await h.leyenda(5, 'Eliges a quién y queda anotado')
      await h.elegir('A quién le fías', 'Rosa')
      await h.boton('Fiar con', { despues: 2000 })
      await h.espera(1200)
    },
  },

  'gastos-y-reportes': {
    numero: 8,
    titulo: 'Gastos y reportes',
    sub: 'Parte 8 de 10',
    inicio: '/gastos',
    async pasos(h) {
      await h.leyenda(1, 'Anota lo que sale del local')
      await h.boton('+ Anotar gasto')
      await h.escribirEn('¿Cuánto?', '28500')
      await h.elegir('¿En qué?', 'Luz y agua')
      await h.escribirEn('Cuenta de la luz', 'Cuenta de la luz')
      await h.leyenda(2, 'Y de dónde sale la plata')
      await h.mover(await h.campo('Sale de'))
      await h.espera(1200)
      await h.boton('Anotar gasto', { dentro: DIALOGO, despues: 1400 })
      await h.leyenda(3, 'En Reportes ves cuánto vendiste')
      await h.ir('/reportes', 1500)
      await h.mover('main', { texto: 'Vendido' })
      await h.espera(1400)
      await h.leyenda(4, 'Y lo que más se vende')
      await h.mover('main', { texto: 'Lo que más se vendió' })
      await h.espera(1900)
    },
  },

  equipo: {
    numero: 9,
    titulo: 'Tu equipo',
    sub: 'Parte 9 de 10',
    inicio: '/usuarios',
    async antes(h) {
      const usados = new Set(lista((await h.api('/usuarios')).cuerpo).map((u) => u.username))
      const base = h.celular ? 'pedro' : 'camila'
      let n = 1
      h.usuario = base
      while (usados.has(h.usuario)) h.usuario = `${base}${++n}`
      h.nombreCompleto = h.celular ? 'Pedro Soto' : 'Camila Rojas'
    },
    async pasos(h) {
      await h.leyenda(1, 'Agrega a quien atiende')
      await h.boton('+ Nuevo usuario')
      await h.escribirEn('María José', h.nombreCompleto)
      await h.escribirEn('maria.jose', h.usuario, { limpiar: true })
      await h.leyenda(2, 'Cada persona con su clave')
      await h.escribirEn('Contraseña', 'mostrador26')
      await h.leyenda(3, 'Elige qué puede hacer')
      await h.tocar(`${DIALOGO} label`, { texto: 'Vender y cobrar' })
      await h.espera(1200)
      await h.leyenda(4, 'Así sabes quién vendió qué')
      await h.boton('Crear usuario', { dentro: DIALOGO, despues: 1500 })
      await h.mover('main', { texto: h.nombreCompleto })
      await h.espera(1800)
    },
  },

  negocio: {
    numero: 10,
    titulo: 'Tu negocio y el SII',
    sub: 'Parte 10 de 10',
    inicio: '/configuracion',
    async pasos(h) {
      await h.leyenda(1, 'Tus datos salen en la boleta')
      await h.mover(await h.campo('Razón social'))
      await h.espera(1500)
      await h.leyenda(2, 'La boleta electrónica, paso a paso')
      await h.tocar('main [role=tab]', { texto: 'SII', despues: 1500 })
      await h.bajar(h.celular ? 420 : 320, 1400)
      await h.arriba()
      await h.leyenda(3, '¿Te cuesta leer? Agranda la letra')
      await h.tocar('button[aria-label^="Menú de "]')
      await h.boton('Letra grande', { despues: 1200 })
      await h.tecla('Escape', 1800)
    },
  },
}

// La caja va al final: su lección la cierra. Después de grabarla, `despues` la vuelve a abrir.
export const ORDEN = ['mapa', 'productos', 'vender', 'ventas', 'stock-y-compras', 'fiado', 'gastos-y-reportes', 'equipo', 'negocio', 'caja']
