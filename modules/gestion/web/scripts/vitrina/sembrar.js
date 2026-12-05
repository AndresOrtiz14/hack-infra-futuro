/**
 * EL MINIMARKET DE LAS FOTOS DE LA VITRINA.
 *
 * Siembra en una demo LOCAL un día creíble de "Minimarket El Sol": un almacén
 * en el plan único, en el azul de la marca, con la boleta encendida en modo
 * simulado, diez productos (dos para reponer), el fiado de cuatro vecinos, dos
 * facturas de proveedor y siete ventas con boleta que hace la cajera. Después
 * se corre `fotografiar.js`.
 *
 * Las ventas salen espaciadas un par de minutos, a propósito: siete boletas en
 * el mismo minuto se ven como lo que son, datos de prueba. Por eso tarda unos
 * once minutos.
 *
 * QUÉ NECESITA
 * - El backend local con FISCAL_MODO=simulado (por defecto en :3220).
 * - VITRINA_PFX: un archivo con el certificado de PRUEBA en base64, y
 *   VITRINA_PFX_CLAVE con su clave. Los arma `armarCertificadoDePruebas`, en el
 *   backend (src/modules/core/fiscal/infrastructure/sii/certificado-de-pruebas.ts).
 *   No vale ante el SII: solo deja encender la emisión simulada.
 *
 * SOLO CORRE CONTRA UNA API LOCAL. Sembrar ventas inventadas en producción
 * sería meterle datos falsos a un negocio de verdad.
 *
 * Las claves del dueño y de la cajera se inventan acá y se guardan en
 * node_modules/.cache/vitrina, que git no sube. Nunca se imprimen.
 *
 * Uso: VITRINA_PFX=... VITRINA_PFX_CLAVE=... node scripts/vitrina/sembrar.js [subdominio]
 */
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const API = process.env.VITRINA_API ?? 'http://localhost:3220/api'
export const SUBDOMINIO = process.argv[2] ?? 'elsolminimarket'
export const CLAVES = fileURLToPath(new URL('../../node_modules/.cache/vitrina/', import.meta.url))
export const NOMBRE_VISIBLE = 'Minimarket El Sol'
/** La que atiende: su nombre sale en la columna "Quién" de cada venta. */
export const CAJERA = 'carolina'
const AZUL_DE_LA_MARCA = '#0070F3'
/** Segundos entre una venta y la siguiente. */
const ESPERAS = [0, 95, 70, 120, 85, 110, 75]

/** La góndola. `minimo` hace que aparezca "para reponer": quedan 3 marraquetas de un mínimo de 10. */
const PRODUCTOS = [
  { nombre: 'Marraqueta', precio: 2190, costo: 1300, codigo: 'PAN-MARRA', stock: 6, minimo: 10 },
  { nombre: 'Leche entera Colun 1 L', precio: 1290, costo: 940, codigo: '7802920501123', stock: 36 },
  { nombre: 'Huevos color docena', precio: 3490, costo: 2600, codigo: 'HUEVOS-12', stock: 22 },
  { nombre: 'Cerveza Cristal lata 470 cc', precio: 1590, costo: 1050, codigo: '7802100011122', stock: 48 },
  { nombre: 'Vino Gato Negro 750 cc', precio: 3990, costo: 2800, codigo: '7804300120018', stock: 14 },
  { nombre: 'Detergente Omo 1 kg', precio: 4290, costo: 3200, codigo: '7702006544138', stock: 9, minimo: 12 },
  { nombre: 'Azúcar Iansa 1 kg', precio: 1490, costo: 1080, codigo: '7802910000123', stock: 25 },
  { nombre: 'Aceite Chef 900 cc', precio: 3290, costo: 2500, codigo: '7801930001121', stock: 12 },
  { nombre: 'Papel higiénico Confort 4 un', precio: 2990, costo: 2100, codigo: '7806500403123', stock: 30 },
  { nombre: 'Bebida Sprite 1,5 L', precio: 1890, costo: 1250, codigo: '7801610001233', stock: 27 },
]

/** Las ventas del día y con qué se pagó cada una. */
const VENTAS_DE_HOY = [
  [['Marraqueta', 'Leche entera Colun 1 L'], 'efectivo'],
  [['Cerveza Cristal lata 470 cc', 'Cerveza Cristal lata 470 cc', 'Bebida Sprite 1,5 L'], 'efectivo'],
  [['Huevos color docena'], 'debito'],
  [['Vino Gato Negro 750 cc', 'Marraqueta'], 'efectivo'],
  [['Azúcar Iansa 1 kg', 'Aceite Chef 900 cc', 'Leche entera Colun 1 L'], 'credito'],
  [['Papel higiénico Confort 4 un'], 'efectivo'],
  [['Marraqueta', 'Huevos color docena'], 'debito'],
]

/** La libreta del fiado: lo que venía del cuaderno, el tope de cada uno y un abono. */
const FIADO = [
  { nombre: 'Rosa Pérez', debe: 12500, tope: 30000, abono: 5000 },
  { nombre: 'Luis Contreras', debe: 8300, tope: 20000 },
  { nombre: 'Carmen Soto', debe: 21750, tope: 30000 },
  { nombre: 'Pedro Rojas', debe: 4900, tope: 10000 },
]

/**
 * Los proveedores y sus facturas: la primera pagada y las otras dos por pagar,
 * que son las que muestra Compras al entrar.
 */
const COMPRAS = [
  { proveedor: 'Distribuidora Andina', numero: '48213', items: [['Cerveza Cristal lata 470 cc', 24, 1050], ['Bebida Sprite 1,5 L', 12, 1250]] },
  { proveedor: 'Comercial Del Sur', numero: '10592', items: [['Aceite Chef 900 cc', 12, 2500], ['Azúcar Iansa 1 kg', 20, 1080]] },
  { proveedor: 'Lácteos del Biobío', numero: '7731', items: [['Leche entera Colun 1 L', 24, 940], ['Huevos color docena', 10, 2600]] },
]

export function soloLocal() {
  if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(API)) {
    throw new Error(`VITRINA_API apunta a ${API}: estos guiones solo corren contra una demo local.`)
  }
}

export async function pedir(ruta, opciones = {}, token, sucursal) {
  const respuesta = await fetch(`${API}${ruta}`, {
    ...opciones,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(sucursal ? { 'X-Sucursal': sucursal } : {}),
    },
  })
  const cuerpo = await respuesta.json().catch(() => null)
  if (!respuesta.ok) console.log(`  ${opciones.method ?? 'GET'} ${ruta}: ${respuesta.status} ${JSON.stringify(cuerpo).slice(0, 180)}`)
  return { ok: respuesta.ok, cuerpo }
}

const lista = (cuerpo) => (Array.isArray(cuerpo) ? cuerpo : (cuerpo?.items ?? []))
const archivoDeClave = (usuario) => join(CLAVES, `${SUBDOMINIO}-${usuario}.clave`)

/** Una clave nueva, guardada solo para el dueño del archivo. */
function claveNueva(usuario) {
  mkdirSync(CLAVES, { recursive: true })
  const clave = randomBytes(12).toString('base64url') + 'A1!'
  writeFileSync(archivoDeClave(usuario), clave, { mode: 0o600 })
  return clave
}

/** Entra al negocio como ese usuario, con la clave que se guardó al crearlo. */
export async function entrar(tenantId, usuario) {
  const sesion = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Tenant': tenantId },
    body: JSON.stringify({ username: usuario, password: readFileSync(archivoDeClave(usuario), 'utf8') }),
  }).then((r) => r.json())
  if (!sesion.accessToken) throw new Error(`No pudo entrar ${usuario}: ${JSON.stringify(sesion).slice(0, 200)}`)
  return sesion
}

export async function idDelNegocio() {
  const tenant = await pedir(`/tenants/por-subdominio/${SUBDOMINIO}`)
  return tenant.ok ? tenant.cuerpo.id : null
}

async function crearElNegocio() {
  await pedir('/tenants', {
    method: 'POST',
    body: JSON.stringify({
      nombre: NOMBRE_VISIBLE,
      subdominio: SUBDOMINIO,
      rubro: 'almacen',
      email: 'elsol@example.com',
      plan: 'inicio',
      aceptaTerminos: true,
      versionTerminos: '2026-09-19',
      admin: { username: 'admin', password: claveNueva('admin') },
    }),
  })
  return idDelNegocio()
}

/** Emisor, certificado de prueba y folios simulados: lo mismo que se le pide a un cliente. */
async function encenderLaBoleta(token, activos) {
  if (activos.includes('fiscal')) return
  const pfx = process.env.VITRINA_PFX
  const clave = process.env.VITRINA_PFX_CLAVE
  if (!pfx || !clave) throw new Error('Faltan VITRINA_PFX y VITRINA_PFX_CLAVE: ver la cabecera de este archivo.')
  // Un RUT que se lee como ejemplo: el de un negocio inventado no puede ser el de uno real.
  await pedir('/emisor', {
    method: 'PUT',
    body: JSON.stringify({
      rut: '77777777-7',
      razonSocial: 'Minimarket El Sol SpA',
      giro: 'Almacén de barrio',
      actividadEconomica: [471100],
      direccionOrigen: 'Av. Los Carrera 1234',
      comunaOrigen: 'Concepción',
      fechaResolucion: '0',
      numeroResolucion: 0,
    }),
  }, token)
  await pedir('/fiscal/certificados/leer', { method: 'POST', body: JSON.stringify({ pfxBase64: readFileSync(pfx, 'utf8').trim(), password: clave }) }, token)
  await pedir('/fiscal/cafs', { method: 'POST', body: JSON.stringify({ tipoDte: 39, cantidad: 60 }) }, token)
  await pedir('/configuracion/modulos', { method: 'PUT', body: JSON.stringify({ claves: [...activos, 'fiscal'] }) }, token)
}

async function sembrar() {
  soloLocal()
  const tenantId = (await idDelNegocio()) ?? (await crearElNegocio())
  const token = (await entrar(tenantId, 'admin')).accessToken

  const config = await pedir('/configuracion', {}, token)
  if (config.cuerpo?.colorPrimario?.toUpperCase() !== AZUL_DE_LA_MARCA) {
    await pedir('/configuracion/colores', { method: 'PATCH', body: JSON.stringify({ primario: AZUL_DE_LA_MARCA, secundario: '#00D4FF' }) }, token)
  }
  await encenderLaBoleta(token, config.cuerpo?.modulosActivos ?? [])

  if (!existsSync(archivoDeClave(CAJERA))) {
    await pedir('/usuarios', { method: 'POST', body: JSON.stringify({ username: CAJERA, password: claveNueva(CAJERA), nombre: 'Carolina', esAdmin: true }) }, token)
  }
  const tokenCajera = (await entrar(tenantId, CAJERA)).accessToken
  const sucursal = (await pedir('/sucursales', {}, token)).cuerpo[0].id

  // La caja: $20.000 de sencillo en el cajón, y abierta antes de la primera venta.
  if (!(await pedir('/cierre-caja/abierta', {}, token, sucursal)).cuerpo) {
    const caja = lista((await pedir('/cuentas', {}, token, sucursal)).cuerpo).find((c) => c.tipo === 'caja')
    await pedir(`/cuentas/${caja.id}/movimientos`, { method: 'POST', body: JSON.stringify({ delta: 20000, concepto: 'Sencillo para vueltos', medioPago: 'efectivo', referenciaId: `sencillo-${SUBDOMINIO}` }) }, token, sucursal)
    await pedir('/cierre-caja', { method: 'POST', body: JSON.stringify({ cuentaId: caja.id, fecha: new Date().toISOString() }) }, token, sucursal)
  }

  let porNombre = new Map(lista((await pedir('/productos?limit=100', {}, token)).cuerpo).map((p) => [p.nombre, p]))
  for (const p of PRODUCTOS.filter((p) => !porNombre.has(p.nombre))) {
    await pedir('/productos', { method: 'POST', body: JSON.stringify({ nombre: p.nombre, precio: p.precio, costo: p.costo, tasaIva: '19', codigo: p.codigo }) }, token)
  }
  porNombre = new Map(lista((await pedir('/productos?limit=100', {}, token)).cuerpo).map((p) => [p.nombre, p]))
  for (const p of PRODUCTOS) {
    const id = porNombre.get(p.nombre).id
    if (((await pedir(`/inventario/stock/${id}`, {}, token, sucursal)).cuerpo?.cantidad ?? 0) === 0) {
      await pedir(`/inventario/stock/${id}/entrada`, { method: 'POST', body: JSON.stringify({ cantidad: p.stock, motivo: 'compra' }) }, token, sucursal)
    }
    if (p.minimo) await pedir(`/inventario/stock/${id}/minimo`, { method: 'PATCH', body: JSON.stringify({ stockMinimo: p.minimo }) }, token, sucursal)
  }

  // Cada proveedor trae una sola factura: si el proveedor ya está, su factura también. (La
  // lista de facturas no sirve para saberlo: sin proveedor, trae solo las pendientes.)
  const proveedores = new Set(lista((await pedir('/proveedores', {}, token)).cuerpo).map((p) => p.nombre))
  for (const [i, compra] of COMPRAS.entries()) {
    if (proveedores.has(compra.proveedor)) continue
    const proveedor = await pedir('/proveedores', { method: 'POST', body: JSON.stringify({ nombre: compra.proveedor }) }, token)
    const factura = await pedir('/facturas-compra', {
      method: 'POST',
      body: JSON.stringify({
        proveedorId: proveedor.cuerpo.id,
        fecha: new Date().toISOString(),
        numeroDocumento: compra.numero,
        tipoDocumento: 'factura',
        items: compra.items.map(([nombre, cantidad, precioUnitario]) => ({ productoId: porNombre.get(nombre).id, descripcion: nombre, cantidad, precioUnitario, tasaIva: '19' })),
      }),
    }, token, sucursal)
    if (i === 0 && factura.ok) {
      const cuentas = lista((await pedir('/cuentas', {}, token, sucursal)).cuerpo)
      const banco = cuentas.find((c) => c.tipo === 'banco') ?? cuentas.find((c) => c.tipo !== 'caja')
      if (banco) await pedir(`/facturas-compra/${factura.cuerpo.id}/pagar`, { method: 'PATCH', body: JSON.stringify({ cuentaId: banco.id, medioPago: 'transferencia' }) }, token, sucursal)
    }
  }

  // Como con los proveedores: el vecino que ya tiene ficha ya tiene su deuda anotada.
  const clientes = new Set(lista((await pedir('/clientes?limit=100', {}, token)).cuerpo).map((c) => c.nombre))
  for (const [i, c] of FIADO.entries()) {
    if (clientes.has(c.nombre)) continue
    const cliente = await pedir('/clientes', { method: 'POST', body: JSON.stringify({ nombre: c.nombre }) }, token)
    await pedir(`/clientes/${cliente.cuerpo.id}/tope-fiado`, { method: 'PATCH', body: JSON.stringify({ tope: c.tope }) }, token)
    await pedir(`/cuentas-corrientes/${cliente.cuerpo.id}/cargos`, { method: 'POST', body: JSON.stringify({ monto: c.debe, claveIdempotencia: `cuaderno-${SUBDOMINIO}-${i}` }) }, token, sucursal)
    if (c.abono) await pedir(`/cuentas-corrientes/${cliente.cuerpo.id}/abonos`, { method: 'POST', body: JSON.stringify({ monto: c.abono, referenciaId: `abono-${SUBDOMINIO}-${i}` }) }, token, sucursal)
  }

  // Las ventas: cada una con su boleta y cobrada, como en el mostrador.
  const consumidor = (await pedir('/clientes/consumidor-final', { method: 'POST', body: '{}' }, token)).cuerpo.id
  const yaVendio = (await pedir('/ventas?limit=1', {}, token, sucursal)).cuerpo
  if ((yaVendio?.total ?? lista(yaVendio).length) > 0) return
  for (const [i, [nombres, medio]] of VENTAS_DE_HOY.entries()) {
    if (ESPERAS[i]) {
      console.log(`  venta ${i + 1}: espero ${ESPERAS[i]} s`)
      await new Promise((r) => setTimeout(r, ESPERAS[i] * 1000))
    }
    const lineas = nombres.map((n) => ({ productoId: porNombre.get(n).id, descripcion: n, cantidad: 1, precioUnitarioBruto: porNombre.get(n).precio, tasaIva: '19' }))
    const venta = await pedir('/ventas', { method: 'POST', body: JSON.stringify({ tipoDocumento: 'boleta', clienteId: consumidor, fecha: new Date().toISOString(), formaPago: 'contado', lineas, claveDeCobro: `vitrina-${SUBDOMINIO}-${i}` }) }, tokenCajera, sucursal)
    if (!venta.ok || !(await pedir(`/ventas/${venta.cuerpo.id}/emitir`, { method: 'POST', body: '{}' }, tokenCajera, sucursal)).ok) continue
    const monto = lineas.reduce((suma, l) => suma + l.precioUnitarioBruto, 0)
    await pedir('/cobros', { method: 'POST', body: JSON.stringify({ clienteId: consumidor, claveIdempotencia: `vitrina-cobro-${SUBDOMINIO}-${i}`, fecha: new Date().toISOString(), medioPago: medio, imputaciones: [{ ventaId: venta.cuerpo.id, monto, saldoPendiente: monto }] }) }, tokenCajera, sucursal)
  }
}

// Solo siembra si se corre directo, no cuando `fotografiar.js` le pide prestadas sus piezas.
if (fileURLToPath(import.meta.url) === resolve(process.argv[1] ?? '')) {
  await sembrar()
  console.log(`Listo: ${NOMBRE_VISIBLE} (${SUBDOMINIO}). Ahora: node scripts/vitrina/fotografiar.js ${SUBDOMINIO}`)
}
