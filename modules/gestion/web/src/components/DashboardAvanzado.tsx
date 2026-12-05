import { useMemo, useState, type ReactNode } from 'react'
import { dashboardAvanzadoApi, type DashboardAvanzado as Datos } from '../api/reportes'
import { useFetch } from '../lib/useFetch'
import { clp, montoCorto, porcentaje } from '../lib/format'
import {
  VISTAS_DE_REPARTO,
  VISTAS_POR_HORA,
  horasDelGrafico,
  type VistaDeReparto,
  type VistaDeVentas,
} from '../lib/vistas-de-graficos'
import { Badge, Card, Loading } from './ui'
import { GraficoDeBarras, GraficoDeLinea, GraficoDeRueda, SelectorDeVista } from './graficos'
import { useTerminos } from '../lib/terminologia'

/**
 * El detalle que el dueño mira para DECIDIR, no para controlar el día.
 *
 * Va debajo del resumen y solo si el negocio tiene el módulo encendido: son
 * cinco preguntas distintas a las de arriba. Arriba está "cuánto vendí"; acá
 * está "qué hago con eso".
 */
export function DashboardAvanzado({ desde, hasta }: { desde: Date; hasta: Date }) {
  const t = useTerminos()
  const desdeIso = desde.toISOString()
  const hastaIso = hasta.toISOString()
  const q = useFetch<Datos>(() => dashboardAvanzadoApi.del(desdeIso, hastaIso), [desdeIso, hastaIso])

  if (q.loading) return <Loading />
  const datos = q.data
  if (!datos) return null

  return (
    <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Comparacion datos={datos} />
      <PorHora datos={datos} />
      <PorDiaSemana datos={datos} />
      <PorVendedor datos={datos} etiqueta={t.venta.pluralMin} />
      <ClientesDormidos datos={datos} />
    </div>
  )
}

function Titulo({ children, ayuda, accion }: { children: string; ayuda: string; accion?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
      <div>
        <div className="text-sm font-medium text-gris">{children}</div>
        <div className="mt-0.5 text-xs text-grisclaro">{ayuda}</div>
      </div>
      {accion}
    </div>
  )
}

/**
 * La parte de cada fila en el total, para la rueda: de mayor a menor (así el
 * azul más fuerte es el más grande) y con el monto y el porcentaje en la leyenda.
 */
function partesDeRueda<T>(filas: readonly T[], etiqueta: (f: T) => string, total: (f: T) => number) {
  const suma = filas.reduce((s, f) => s + total(f), 0) || 1
  return [...filas]
    .sort((a, b) => total(b) - total(a))
    .map((f) => ({
      etiqueta: etiqueta(f),
      proporcion: total(f) / suma,
      valor: clp(total(f)),
      nota: `${Math.round((total(f) / suma) * 100)}%`,
    }))
}

function Comparacion({ datos }: { datos: Datos }) {
  const c = datos.comparacion
  return (
    <Card className="p-5">
      <Titulo ayuda="contra el período anterior del mismo largo">Cómo vienes</Titulo>
      {!c ? (
        <div className="py-8 text-center text-sm text-gris">Sin datos del período.</div>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-x-3 gap-y-1">
            <div className="font-mono tabular-nums text-2xl font-medium tracking-tight sm:text-3xl">{clp(c.actual)}</div>
            {c.variacion === null ? (
              <Badge>sin base para comparar</Badge>
            ) : (
              <Badge tone={c.variacion >= 0 ? 'green' : 'red'}>
                {c.variacion >= 0 ? '+' : ''}
                {porcentaje(c.variacion)}
              </Badge>
            )}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3 border-t border-linea pt-3 text-sm">
            <div>
              <div className="text-xs text-grisclaro">período anterior</div>
              <div className="font-mono tabular-nums">{clp(c.anterior)}</div>
            </div>
            <div>
              <div className="text-xs text-grisclaro">documentos</div>
              <div className="font-mono tabular-nums">
                {c.documentosActual} <span className="text-grisclaro">antes {c.documentosAnterior}</span>
              </div>
            </div>
          </div>
        </>
      )}
    </Card>
  )
}

/**
 * Barras por hora del día, o una línea (04-11-2026).
 *
 * Van las horas con ventas, de la primera a la última y sin saltar las vacías
 * de en medio, con aire alrededor hasta juntar al menos ocho (ver
 * `horasDelGrafico`): un negocio que abre a las nueve no necesita ver la
 * madrugada, pero con ventas a una sola hora, la única barra se estiraba a todo
 * el ancho y no se entendía qué era. Las barras son las mismas del gráfico de
 * ventas, con su ancho fijo y el monto arriba; la hora más fuerte va marcada.
 */
function PorHora({ datos }: { datos: Datos }) {
  const filas = datos.porHora
  const pico = useMemo(
    () => filas.reduce<null | Datos['porHora'][number]>((a, b) => (a && a.total >= b.total ? a : b), null),
    [filas],
  )
  const [vista, setVista] = useState<VistaDeVentas>(VISTAS_POR_HORA[0].id)
  const horas = horasDelGrafico(filas).map((f) => ({ label: String(f.hora), valor: f.total, esActual: f.hora === pico?.hora }))
  return (
    <Card className="p-5">
      <Titulo
        ayuda="para saber a qué hora conviene tener gente"
        accion={
          filas.length > 0 && (
            <SelectorDeVista opciones={VISTAS_POR_HORA} valor={vista} onCambio={setVista} etiqueta="Ver las horas como" />
          )
        }
      >
        A qué hora vendes
      </Titulo>
      {filas.length === 0 ? (
        <div className="py-8 text-center text-sm text-gris">Todavía no hay ventas en el período.</div>
      ) : (
        <>
          {vista === 'linea' ? (
            <GraficoDeLinea alto={128} formato={montoCorto} datos={horas} />
          ) : (
            <GraficoDeBarras alto={128} formato={montoCorto} datos={horas} />
          )}
          {pico && (
            <div className="mt-3 border-t border-linea pt-3 text-sm text-gris">
              La hora más fuerte es a las {pico.hora}:00, con {clp(pico.total)}.
            </div>
          )}
        </>
      )}
    </Card>
  )
}

/** Domingo primero, como los muestra cualquier calendario chileno. */
const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']

function PorDiaSemana({ datos }: { datos: Datos }) {
  const filas = datos.porDiaSemana
  const max = Math.max(1, ...filas.map((f) => f.total))
  const [vista, setVista] = useState<VistaDeReparto>(VISTAS_DE_REPARTO[0].id)
  return (
    <Card className="p-5">
      <Titulo
        ayuda="para saber qué días reforzar y cuáles no"
        accion={
          filas.length > 0 && (
            <SelectorDeVista opciones={VISTAS_DE_REPARTO} valor={vista} onCambio={setVista} etiqueta="Ver los días como" />
          )
        }
      >
        Qué días vendes más
      </Titulo>
      {filas.length === 0 ? (
        <div className="py-8 text-center text-sm text-gris">Todavía no hay ventas en el período.</div>
      ) : vista === 'rueda' ? (
        <GraficoDeRueda
          partes={partesDeRueda(filas, (f) => DIAS[f.dia], (f) => f.total)}
          centro={{ valor: montoCorto(filas.reduce((s, f) => s + f.total, 0)), etiqueta: 'en el período' }}
        />
      ) : (
        <div className="space-y-2">
          {filas.map((f) => (
            <div key={f.dia} className="flex items-center gap-3">
              <div className="w-20 shrink-0 text-sm text-gris">{DIAS[f.dia]}</div>
              <div className="h-2 flex-1 rounded-full bg-bgsoft">
                <div
                  className="h-2 rounded-full bg-acento"
                  style={{ width: `${Math.max((f.total / max) * 100, 2)}%` }}
                />
              </div>
              <div className="w-24 shrink-0 text-right font-mono tabular-nums text-sm">{clp(f.total)}</div>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}

function PorVendedor({ datos, etiqueta }: { datos: Datos; etiqueta: string }) {
  const filas = datos.porVendedor
  const total = filas.reduce((s, f) => s + f.total, 0) || 1
  const [vista, setVista] = useState<VistaDeReparto>(VISTAS_DE_REPARTO[0].id)
  return (
    <Card className="p-5">
      <Titulo
        ayuda={`quién hizo las ${etiqueta} del período`}
        accion={
          filas.length > 0 && (
            <SelectorDeVista opciones={VISTAS_DE_REPARTO} valor={vista} onCambio={setVista} etiqueta="Ver quién vende como" />
          )
        }
      >
        Quién vende
      </Titulo>
      {filas.length === 0 ? (
        <div className="py-8 text-center text-sm text-gris">Todavía no hay ventas en el período.</div>
      ) : vista === 'rueda' ? (
        <GraficoDeRueda
          partes={partesDeRueda(filas, (f) => f.nombre, (f) => f.total)}
          centro={{ valor: montoCorto(filas.reduce((s, f) => s + f.total, 0)), etiqueta: 'en el período' }}
        />
      ) : (
        <div className="divide-y divide-linea">
          {filas.map((f) => (
            <div key={f.usuarioId ?? 'sin-vendedor'} className="py-2.5">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 truncate text-sm font-medium">{f.nombre}</div>
                <div className="font-mono tabular-nums text-sm">{clp(f.total)}</div>
              </div>
              <div className="mt-1 flex items-center gap-2">
                <div className="h-1.5 flex-1 rounded-full bg-bgsoft">
                  <div
                    className="h-1.5 rounded-full bg-acento"
                    style={{ width: `${Math.round((f.total / total) * 100)}%` }}
                  />
                </div>
                <div className="text-xs text-grisclaro">
                  {f.documentos} {f.documentos === 1 ? 'documento' : 'documentos'}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}

function ClientesDormidos({ datos }: { datos: Datos }) {
  const filas = datos.clientesDormidos
  return (
    <Card className="p-5">
      <Titulo ayuda="compraban y hace más de un mes que no vienen">A quién llamar</Titulo>
      {filas.length === 0 ? (
        <div className="py-8 text-center text-sm text-gris">
          Ningún cliente dejó de comprar. Buena señal.
        </div>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-linea text-left text-xs font-medium text-gris">
              <th className="pb-2">Cliente</th>
              <th className="pb-2">Última compra</th>
              <th className="pb-2 text-right">Compró en total</th>
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => (
              <tr key={f.clienteId} className="border-b border-linea last:border-0">
                <td className="py-2">{f.nombre}</td>
                <td className="py-2 text-gris">
                  {f.ultimaCompra} <span className="text-grisclaro">({f.diasSinComprar} días)</span>
                </td>
                <td className="py-2 text-right font-mono tabular-nums">{clp(f.totalHistorico)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  )
}
