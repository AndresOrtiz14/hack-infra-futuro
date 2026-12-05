import { Icono, type NombreIcono } from './Icono'
import { clp } from '../lib/format'

/**
 * LA MUESTRA DEL COLOR DE LA MARCA: la pantalla de Vender, en chico.
 *
 * Antes eran tres piezas sueltas (un botón, una pastilla y un enlace) con la
 * misma forma que los botones de Configuración: parecían controles puestos de
 * más, no un ejemplo. Acá es una pantalla entera, con la barra, el menú, los
 * productos y la cuenta, que es donde el dueño va a ver su color todos los
 * días. No se puede tocar y los lectores de pantalla la saltean.
 *
 * El color aparece donde aparece en el sistema: el botón de cobrar, el medio de
 * pago elegido, la pestaña activa, el interruptor encendido, el ícono del menú,
 * el aviso de la campana y los enlaces. Todo con las clases del sistema
 * (`bg-acento`, `text-acento`): el selector ya aplica el color elegido al
 * moverse (`aplicarAcento`), así que la muestra es la pantalla real, también en
 * modo oscuro, donde el acento como letra se aclara.
 *
 * Decide qué mostrar por su propio ancho (`@container`), no por el de la
 * ventana: el menú y el buscador solo si caben.
 */
const MENU: { icono: NombreIcono; nombre: string; activo?: boolean }[] = [
  { icono: 'resumen', nombre: 'Resumen' },
  { icono: 'vender', nombre: 'Vender', activo: true },
  { icono: 'caja', nombre: 'Caja' },
  { icono: 'producto', nombre: 'Productos' },
  { icono: 'cliente', nombre: 'Clientes' },
  { icono: 'reporte', nombre: 'Reportes' },
]

const PRODUCTOS: { nombre: string; precio: number; enLaCuenta?: number }[] = [
  { nombre: 'Coca Cola 1,5 L', precio: 1990, enLaCuenta: 2 },
  { nombre: 'Pan amasado 1 kg', precio: 2400, enLaCuenta: 1 },
  { nombre: 'Leche entera 1 L', precio: 1150, enLaCuenta: 3 },
  { nombre: 'Queso gauda 250 g', precio: 2570, enLaCuenta: 1 },
  { nombre: 'Huevos x 12', precio: 3290 },
  { nombre: 'Arroz 1 kg', precio: 1390 },
]

const EN_LA_CUENTA = PRODUCTOS.filter((p) => p.enLaCuenta)
const TOTAL = EN_LA_CUENTA.reduce((s, p) => s + p.precio * (p.enLaCuenta ?? 0), 0)

const MEDIOS = ['Efectivo', 'Débito', 'Crédito', 'Transf.']
const DOCUMENTOS = ['Boleta', 'Factura', 'Interno']

export function MuestraDeColor() {
  return (
    <div className="min-w-0">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <span className="text-xs font-semibold uppercase tracking-wide text-gris">Vista previa</span>
        <span className="text-xs text-grisclaro">Así se verá con este color</span>
      </div>

      <div
        aria-hidden
        className="@container pointer-events-none select-none overflow-hidden rounded-xl border border-linea bg-bgsoft shadow-[0_8px_24px_rgba(26,34,49,.08)]"
      >
        {/* LA BARRA DE ARRIBA: la marca, el buscador, la campana con su aviso y la persona. */}
        <div className="flex items-center gap-3 border-b border-linea bg-white px-4 py-3">
          <span className="text-base font-semibold tracking-[-0.02em]">
            hi<span className="text-acento">gestio</span>
          </span>
          <span className="ml-3 hidden min-w-0 flex-1 truncate rounded-lg border border-linea bg-bgsoft px-3 py-1.5 text-sm italic text-grisclaro @[40rem]:block">
            Busca un producto o escanea el código
          </span>
          <span className="ml-auto flex shrink-0 items-center gap-2">
            <span className="relative grid size-9 place-items-center rounded-lg text-gris">
              <Icono nombre="campana" />
              <span className="absolute right-2 top-2 size-2 rounded-full bg-acento ring-2 ring-white" />
            </span>
            <span className="flex items-center gap-2 rounded-lg border border-linea px-2.5 py-1.5 text-sm text-tinta">
              <Icono nombre="usuarios" />
              Rosa
            </span>
          </span>
        </div>

        <div className="flex">
          {/* EL MENÚ: lo activo es una pastilla neutra y el color va solo en su ícono. */}
          <div className="hidden w-44 shrink-0 space-y-1 border-r border-linea bg-white p-2.5 @[46rem]:block">
            {MENU.map((m) => (
              <div
                key={m.nombre}
                className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm ${
                  m.activo ? 'bg-bgsoft font-semibold text-tinta' : 'text-gris'
                }`}
              >
                <Icono nombre={m.icono} className={m.activo ? 'text-acento' : ''} />
                {m.nombre}
              </div>
            ))}
          </div>

          <div className="@container min-w-0 flex-1 p-4">
            <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
              <div>
                <div className="text-lg font-semibold">Vender</div>
                <div className="text-xs text-gris">Escanea, busca o toca un producto. Cobra y listo.</div>
              </div>
              {/* EL DOCUMENTO, en pestañas: la activa lleva la línea del color. */}
              <div className="flex gap-5 border-b border-linea text-sm">
                {DOCUMENTOS.map((d, i) => (
                  <span
                    key={d}
                    className={`-mb-px pb-2 ${i === 0 ? 'border-b-2 border-acento font-semibold text-tinta' : 'text-gris'}`}
                  >
                    {d}
                  </span>
                ))}
              </div>
            </div>

            <div className="mt-4 grid gap-4 @[34rem]:grid-cols-[minmax(0,1fr)_16rem]">
              {/* LOS PRODUCTOS: el que ya está en la cuenta lo dice con el color. */}
              <div className="grid content-start gap-2.5 @[22rem]:grid-cols-2">
                {PRODUCTOS.map((p) => (
                  <div
                    key={p.nombre}
                    className={`flex items-center justify-between gap-2 rounded-lg border bg-white p-3 ${
                      p.enLaCuenta ? 'border-acento/40' : 'border-linea'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-tinta">{p.nombre}</div>
                      <div className="font-mono text-sm tabular-nums text-gris">{clp(p.precio)}</div>
                    </div>
                    {p.enLaCuenta ? (
                      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-acento text-xs font-semibold text-white">
                        {p.enLaCuenta}
                      </span>
                    ) : (
                      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-acento/10 text-base font-semibold text-acento">
                        +
                      </span>
                    )}
                  </div>
                ))}
              </div>

              {/* LA CUENTA. */}
              <div className="rounded-lg border border-linea bg-white p-3.5">
                <div className="flex items-baseline justify-between">
                  <span className="text-sm font-semibold text-tinta">Cuenta</span>
                  <span className="text-xs font-medium text-acento underline underline-offset-2">Ventas de hoy</span>
                </div>
                <div className="mt-2 divide-y divide-linea">
                  {EN_LA_CUENTA.map((p) => (
                    <div key={p.nombre} className="flex items-baseline justify-between gap-2 py-1.5 text-xs">
                      <span className="min-w-0 truncate text-gris">
                        {p.enLaCuenta} × {p.nombre}
                      </span>
                      <span className="font-mono tabular-nums text-tinta">{clp(p.precio * (p.enLaCuenta ?? 0))}</span>
                    </div>
                  ))}
                </div>
                <div className="mt-2 flex items-baseline justify-between border-t border-linea pt-2">
                  <span className="text-sm text-gris">Total</span>
                  <span className="font-mono text-xl font-medium tabular-nums text-tinta">{clp(TOTAL)}</span>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-1 rounded-lg bg-bgsoft p-1 text-center text-xs">
                  {MEDIOS.map((m, i) => (
                    <span
                      key={m}
                      className={`rounded-md py-1.5 ${i === 0 ? 'bg-acento/10 font-semibold text-acento ring-1 ring-acento' : 'text-gris'}`}
                    >
                      {m}
                    </span>
                  ))}
                </div>

                <div className="mt-3 flex items-center justify-between text-xs text-tinta">
                  Imprimir la boleta
                  <span className="relative h-5 w-9 shrink-0 rounded-full bg-acento">
                    <span className="absolute right-0.5 top-0.5 size-4 rounded-full bg-white shadow-sm" />
                  </span>
                </div>

                <div className="mt-3 rounded-lg bg-acento py-3 text-center text-base font-semibold text-white">
                  Cobrar {clp(TOTAL)}
                </div>
                <div className="mt-2 rounded-lg border border-linea py-2 text-center text-sm font-medium text-tinta">
                  Guardar para después
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
