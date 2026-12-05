import { useState } from 'react'
import { librosApi } from '../api/reportes'
import { guiasApi } from '../api/guias'
import { informesApi } from '../api/informes'
import { useAuth } from '../lib/auth'
import { puedeBajarElExcelDeVentas, puedeVer } from '../lib/permisos'
import { descargarCsv } from '../lib/exportar'
import { columnasLibroCompras } from '../lib/libro-compras'
import { alcanceDelIva, COLUMNAS_LIBRO_VENTAS, ivaDelMes, loQueQuedaDelIva, resumenDelMes } from '../lib/libro-ventas'
import { archivoDelLibroDeVentas, avisoDelLibroDelLocal } from '../lib/libro-del-local'
import { useSucursal } from '../lib/sucursal'
import { limitesDelPeriodo } from '../lib/guias-del-periodo'
import { folioDeLaNotificacion, mesDelLibro } from '../lib/guia-electronica'
import { clp, hoyLocal } from '../lib/format'
import { useFetch } from '../lib/useFetch'
import { diasDelMes, mesPasado } from '../lib/mes-del-contador'
import { Button, Card, ErrorBox, Field, Input, Loading, PageHeader } from '../components/ui'

/**
 * PARA EL CONTADOR (24-10-2026): los libros de compra y venta del mes, y el
 * libro de guías que el SII pide cuando revisa. Vivían al final de Reportes,
 * y ahora "Para el contador" tiene su pantalla.
 */
export function ParaElContador() {
  const [mes, setMes] = useState(() => mesPasado())
  const { desde, hasta } = diasDelMes(mes)
  return (
    <div>
      <PageHeader title="Para el contador" subtitle="Lo que le mandas a tu contador cada mes." />
      <Card className="mb-4 p-5">
        <Field label="¿De qué mes?">
          <Input type="month" value={mes} max={hoyLocal().slice(0, 7)} onChange={(e) => e.target.value && setMes(e.target.value)} />
        </Field>
      </Card>
      <LibrosParaElContador desde={desde} hasta={hasta} />
    </div>
  )
}

/**
 * Los libros de compra y venta del período: lo que se le manda al contador.
 *
 * Se bajan como CSV, que es lo que él abre en Excel. Incluyen los documentos
 * ANULADOS, marcados: el SII exige que el folio anulado figure, y un salto de
 * numeración sin explicación es un problema.
 *
 * Van detrás de su propio módulo (`libro_iva`, "Para el contador") y no del de
 * Reportes. Vivían adentro de Reportes, y desde el 24-10-2026 tienen su propia
 * pantalla: el archivo para el contador lo necesita todo el que emite.
 *
 * Y TAMBIÉN DETRÁS DEL PERMISO DE LA PERSONA, no solo del módulo del negocio:
 * desde que el servidor pide `libro_iva` ruta por ruta, a quien entra a
 * Reportes con el permiso de reportes pero sin el del libro el botón le
 * respondía "no tienes acceso". Un botón que se ve y no se puede apretar es
 * peor que uno que no está.
 */
function LibrosParaElContador({ desde, hasta }: { desde: string; hasta: string }) {
  const { user, config } = useAuth()
  const encendido = puedeVer(user, 'libro_iva', config?.modulosActivos ?? [])
  // El Excel lo entrega el servidor a quien ve el Resumen o Reportes, igual
  // que en Mis ventas: a los demás no se les muestra un botón que no anda.
  const conExcel = puedeBajarElExcelDeVentas(user, config?.modulosActivos)
  const { local, nombre: nombreDelLocal } = useSucursal()
  const avisoDelLocal = avisoDelLibroDelLocal(local, nombreDelLocal)
  const [bajando, setBajando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function bajar(cual: 'ventas' | 'compras' | 'excel') {
    setBajando(true)
    setError(null)
    try {
      if (cual === 'excel') {
        // EL EXCEL DE MIS VENTAS, CON SU HOJA "PARA EL CONTADOR" (revisión del
        // 28-11-2026, #60): cada tipo de documento con su neto, exento e IVA,
        // sin lo anulado ni lo rechazado. Estaba solo en Mis ventas.
        await informesApi.ventasEnExcel(desde, hasta)
        return
      }
      const limites = limitesDelPeriodo(desde, hasta)
      const libros = await librosApi.del(limites.desde, limites.hasta)
      if (cual === 'ventas') {
        descargarCsv(
          archivoDelLibroDeVentas(`libro-ventas-${desde}-a-${hasta}`, local, nombreDelLocal),
          COLUMNAS_LIBRO_VENTAS,
          libros.ventas,
        )
      } else {
        descargarCsv(
          `libro-compras-${desde}-a-${hasta}`,
          // Con los otros impuestos y el impuesto a las bebidas por código:
          // antes se descartaban y el total no calzaba con neto más IVA.
          columnasLibroCompras(libros.compras),
          libros.compras,
        )
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudieron bajar los libros')
    } finally {
      setBajando(false)
    }
  }

  if (!encendido) return null

  return (
    <Card className="p-5">
      <h2 className="mb-1 font-semibold">Los libros de compra y venta</h2>
      <p className="mb-4 text-xs text-gris">
        Los libros de compra y venta del período elegido, en un archivo que se abre en Excel.
        Incluyen los documentos anulados y los rechazados por el SII, marcados como tales y sin sumar.
      </p>
      {avisoDelLocal !== null && (
        <p className="mb-4 rounded-lg border border-alertalinea bg-alertabg px-3 py-2 text-sm">{avisoDelLocal}</p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="ghost" disabled={bajando} onClick={() => void bajar('ventas')}>
          {bajando ? 'Preparando' : 'Libro de ventas'}
        </Button>
        <Button variant="ghost" disabled={bajando} onClick={() => void bajar('compras')}>
          {bajando ? 'Preparando' : 'Libro de compras'}
        </Button>
        {conExcel && (
          <Button variant="ghost" disabled={bajando} onClick={() => void bajar('excel')}>
            {bajando ? 'Preparando' : 'Excel con el resumen para el contador'}
          </Button>
        )}
      </div>
      {conExcel && (
        <p className="mt-2 text-xs text-gris">
          El Excel trae la hoja "Para el contador": cada tipo de documento con su neto, exento e IVA, sin lo
          anulado ni lo rechazado por el SII.
        </p>
      )}
      {error !== null && (
        <div className="mt-3">
          <ErrorBox message={error} />
        </div>
      )}
      <TotalesDelMes desde={desde} hasta={hasta} />
      {user?.esAdmin === true && <LibroDeGuias desde={desde} />}
    </Card>
  )
}

/**
 * LOS TOTALES DEL MES, SIN BAJAR EL ARCHIVO (revisión del 28-11-2026, #65):
 * por tipo de documento ante el SII, con el IVA débito del mes, y las compras
 * con su IVA crédito. Lo anulado y lo rechazado por el SII no suma, igual que
 * en el archivo.
 *
 * La tabla es del local que se mira; el IVA, del negocio entero (hallazgo J
 * del 30-11, ver `alcanceDelIva`).
 */
function TotalesDelMes({ desde, hasta }: { desde: string; hasta: string }) {
  const { local, nombre: nombreDelLocal } = useSucursal()
  const alcance = alcanceDelIva(local)
  const librosQ = useFetch(() => {
    const limites = limitesDelPeriodo(desde, hasta)
    return librosApi.del(limites.desde, limites.hasta)
  }, [desde, hasta])
  // Parado en un local, el IVA se pide aparte para todo el negocio.
  const delNegocioQ = useFetch(() => {
    if (alcance !== 'negocio-desde-un-local') return Promise.resolve(null)
    const limites = limitesDelPeriodo(desde, hasta)
    return librosApi.del(limites.desde, limites.hasta, { todoElNegocio: true })
  }, [desde, hasta, alcance])
  if (librosQ.loading) return <Loading />
  if (librosQ.error !== null) return <ErrorBox message={librosQ.error} />
  if (librosQ.data === null) return null
  const r = resumenDelMes(librosQ.data.ventas, librosQ.data.compras)
  const librosDelIva = alcance === 'negocio' ? librosQ.data : alcance === 'negocio-desde-un-local' ? delNegocioQ.data : null
  const iva = librosDelIva === null ? null : ivaDelMes(librosDelIva.ventas, librosDelIva.compras)
  return (
    <div className="mt-5 border-t border-linea pt-4">
      <h3 className="mb-2 text-sm font-semibold">Los totales del mes</h3>
      {r.porTipo.length === 0 ? (
        <p className="text-xs text-gris">Este mes no hay boletas, facturas ni notas.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-linea text-left text-xs font-medium text-gris">
                <th className="py-2 pr-3">Documento</th>
                <th className="py-2 pr-3 text-right">Cantidad</th>
                <th className="py-2 pr-3 text-right">Neto</th>
                <th className="py-2 pr-3 text-right">Exento</th>
                <th className="py-2 pr-3 text-right">IVA</th>
                <th className="py-2 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {r.porTipo.map((t) => (
                <tr key={t.codigo} className="border-b border-linea">
                  <td className="py-2 pr-3">
                    {t.nombre} ({t.codigo})
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums">{t.cantidad}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{clp(t.neto)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{clp(t.exento)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{clp(t.iva)}</td>
                  <td className="py-2 text-right tabular-nums">{clp(t.total)}</td>
                </tr>
              ))}
              <tr className="font-medium">
                <td className="py-2 pr-3">Total del mes</td>
                <td className="py-2 pr-3 text-right tabular-nums">{r.total.cantidad}</td>
                <td className="py-2 pr-3 text-right tabular-nums">{clp(r.total.neto)}</td>
                <td className="py-2 pr-3 text-right tabular-nums">{clp(r.total.exento)}</td>
                <td className="py-2 pr-3 text-right tabular-nums">{clp(r.total.iva)}</td>
                <td className="py-2 text-right tabular-nums">{clp(r.total.total)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
      {r.queNoCuentan > 0 && (
        <p className="mt-1 text-xs text-gris">
          {r.queNoCuentan === 1 ? 'Un documento va' : `${r.queNoCuentan} documentos van`} en el libro sin sumar:
          anulados, rechazados por el SII o notas que no llegaron al SII.
        </p>
      )}
      <div className="mt-3">
        {alcance === 'solo-el-local' ? (
          <p className="text-xs text-gris">
            El IVA se declara por el negocio entero, no por local: lo ve quien puede mirar todos los locales.
          </p>
        ) : iva === null ? (
          delNegocioQ.error !== null ? (
            <ErrorBox message={delNegocioQ.error} />
          ) : (
            <Loading />
          )
        ) : (
          <>
            {alcance === 'negocio-desde-un-local' && (
              <p className="mb-1 text-xs text-gris">
                El IVA es del negocio entero, no solo de {nombreDelLocal}: se declara por RUT.
              </p>
            )}
            <p className="text-sm">
              IVA débito del mes: <span className="font-semibold tabular-nums">{clp(iva.debito)}</span>
            </p>
            <p className="mt-1 text-sm">
              Compras con factura: {iva.compras.cantidad}, IVA crédito{' '}
              <span className="font-semibold tabular-nums">{clp(iva.credito)}</span>, total {clp(iva.compras.total)}.
            </p>
            <p className="mt-1 text-sm font-medium">{loQueQuedaDelIva(iva.queda, clp)}</p>
          </>
        )}
      </div>
    </div>
  )
}

/**
 * EL LIBRO DE GUÍAS DE DESPACHO (24-10-2026): el único archivo oficial que el
 * SII le sigue pidiendo a quien emite todo electrónico. El de compras y ventas
 * ya no existe: el SII arma solo el Registro de Compras y Ventas con los
 * documentos que recibe. Este se guarda y se entrega cuando el SII lo pide.
 */
function LibroDeGuias({ desde }: { desde: string }) {
  const mes = mesDelLibro(desde)
  const [notificacion, setNotificacion] = useState('')
  const [bajando, setBajando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (mes === null) return null

  async function bajar() {
    if (mes === null) return
    const folio = folioDeLaNotificacion(notificacion)
    if (folio === null) {
      setError('El número de la notificación va sin letras, solo el número.')
      return
    }
    setBajando(true)
    setError(null)
    try {
      await guiasApi.bajarLibro(mes.periodo, folio)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo armar el libro de guías')
    } finally {
      setBajando(false)
    }
  }

  return (
    <div className="mt-5 border-t border-linea pt-4">
      <h3 className="text-sm font-semibold">Libro de guías de despacho de {mes.nombre}</h3>
      <p className="mt-1 text-xs leading-relaxed text-gris">
        El archivo que el SII te pide cuando revisa tus guías de despacho, firmado con tu certificado. No hay que
        mandarlo todos los meses: guárdalo, y entrégalo si el SII te lo pide. Los libros de compra y venta no se
        mandan: el SII los arma solo con tus boletas y facturas, en el Registro de Compras y Ventas.
      </p>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <Field label="N° de la notificación del SII, si te lo pidió">
          <Input value={notificacion} onChange={(e) => setNotificacion(e.target.value)} inputMode="numeric" placeholder="Opcional" />
        </Field>
        <Button variant="ghost" disabled={bajando} onClick={() => void bajar()}>
          {bajando ? 'Preparando' : 'Bajar el libro de guías'}
        </Button>
      </div>
      {error !== null && (
        <div className="mt-3">
          <ErrorBox message={error} />
        </div>
      )}
    </div>
  )
}
