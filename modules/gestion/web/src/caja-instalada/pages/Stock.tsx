import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as EventoDeTecla,
  type ReactNode,
} from "react";
import { useSearchParams } from "react-router-dom";
import { nuevaClaveDeIntento } from "../../api/clave-de-intento";
import { tokens } from "../../api/client";
import {
  inventarioApi,
  type Stock as FichaDeStock,
} from "../../api/inventario";
import { productosApi, type Producto } from "../../api/productos";
import { useAuth } from "../../lib/auth";
import { buscadorDe, camposDeProducto } from "../../lib/buscar";
import {
  clp,
  conMiles,
  cantidad as cantidadEnTexto,
  hoyLocal,
  hora,
  soloDigitos,
} from "../../lib/format";
import {
  anotarLlegada,
  cargarStockDelProductoNuevo,
  respuestaYaEstaba,
} from "../../lib/llegada-de-mercaderia";
import { puedeVerLaRuta } from "../../lib/permisos";
import { toast } from "../../lib/toast";
import { useFetch } from "../../lib/useFetch";
import { Icono } from "../components/iconos";
import { esGranel, precioEnPantalla } from "../lib/carrito";
import { useContextoDeLaCaja } from "../lib/contexto";
import { loUltimo } from "../lib/lo-ultimo";
import {
  cuantoQueda,
  filasDelStock,
  guardarAnotado,
  leerAnotado,
  leerCantidad,
  textoDelAnotado,
  unidadesDelBulto,
  type Anotado,
  type EstadoDelStock,
  type FichaParaLaLista,
  type FilaDelStock,
  type FiltroDelStock,
  type QueSeAnoto,
} from "../lib/stock";

const AVISO_SIN_INTERNET =
  "Sin internet no se anota stock: lo lleva el sistema. Vuelve a intentarlo con la conexión.";

/** Lo que se ve al medio: nada todavía, un producto elegido o el producto nuevo. */
type Vista =
  | { tipo: "nada" }
  | { tipo: "producto"; producto: Producto }
  | { tipo: "nuevo"; codigo: string };

/**
 * STOCK (31-10-2026): sumar lo que llegó, corregir lo que hay y crear el
 * producto que no existe, sin salir de la caja. El mismo marco que Vender:
 * el buscador con el foco arriba, el producto al medio y a la derecha lo
 * anotado hoy en este computador. Desde el 15-11-2026, al entrar se ven los
 * productos con lo que hay (lo que se acaba primero) y el buscador filtra
 * esa lista: la pantalla vacía hasta buscar algo confundía.
 */
export function Stock() {
  const { user, config } = useAuth();
  if (!puedeVerLaRuta(user, "/inventario", config?.modulosActivos)) {
    return (
      <main className="grid min-h-0 flex-1 place-items-center bg-bgsoft px-7">
        <div className="max-w-md text-center">
          <div className="text-lg font-semibold">No tienes acceso a Stock</div>
          <p className="mt-2 text-sm leading-relaxed text-gris">
            Pídele al administrador que te habilite Stock para anotar lo que
            llega.
          </p>
        </div>
      </main>
    );
  }
  return <AnotarStock />;
}

function AnotarStock() {
  const { user, config } = useAuth();
  const { enLinea } = useContextoDeLaCaja();
  const negocio = tokens.tenant ?? "";
  const puedeCrear = puedeVerLaRuta(user, "/productos", config?.modulosActivos);
  const [params, setParams] = useSearchParams();

  const productosQ = useFetch<Producto[]>(() =>
    loUltimo("productos", () => productosApi.listar()),
  );
  const stocksQ = useFetch<FichaDeStock[]>(() =>
    inventarioApi.listarStocks().catch(() => []),
  );
  const activos = useMemo(
    () => (productosQ.data ?? []).filter((p) => p.activo),
    [productosQ.data],
  );
  const buscador = useMemo(
    () => buscadorDe(activos, camposDeProducto),
    [activos],
  );
  const stockDe = useMemo(
    () => new Map((stocksQ.data ?? []).map((s) => [s.productoId, s.cantidad])),
    [stocksQ.data],
  );
  const fichaDe = useMemo(
    () =>
      new Map<string, FichaParaLaLista>(
        (stocksQ.data ?? []).map((s) => [
          s.productoId,
          { cantidad: s.cantidad, stockMinimo: s.stockMinimo },
        ]),
      ),
    [stocksQ.data],
  );

  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const [filtro, setFiltro] = useState<FiltroDelStock>("todos");
  const [vista, setVista] = useState<Vista>({ tipo: "nada" });
  const [anotado, setAnotado] = useState<Anotado[]>(() =>
    leerAnotado(negocio, hoyLocal()),
  );
  const buscadorRef = useRef<HTMLInputElement>(null);

  useEffect(
    () => guardarAnotado(negocio, hoyLocal(), anotado),
    [negocio, anotado],
  );

  // Desde Vender, "Crearlo en Stock" llega con el código que no se encontró.
  useEffect(() => {
    const codigo = params.get("codigo");
    if (codigo === null) return;
    setVista(puedeCrear ? { tipo: "nuevo", codigo } : { tipo: "nada" });
    setParams({}, { replace: true });
  }, [params, setParams, puedeCrear]);

  const encontrados = useMemo(() => buscador.buscar(q.trim()), [buscador, q]);
  // Con un producto abierto, lo buscado sale en la lista desplegable de siempre.
  const desplegable = encontrados.primeros.slice(0, 6);
  // Sin producto abierto, lo buscado filtra la lista del medio.
  const lista = useMemo(
    () =>
      filasDelStock(activos, fichaDe, {
        buscados: q.trim() !== "" ? encontrados.primeros : null,
        filtro,
      }),
    [activos, fichaDe, q, encontrados, filtro],
  );
  const filasVisibles = lista.filas.slice(0, TOPE_DE_LA_LISTA);
  const candidatos =
    vista.tipo === "nada" ? filasVisibles.map((f) => f.producto) : desplegable;
  const mostrarLista =
    vista.tipo !== "nada" &&
    q.trim() !== "" &&
    !/^\d+$/.test(q.trim()) &&
    desplegable.length > 0;

  // Con nada al medio, el foco vuelve al buscador: la pistola nunca escribe en el aire.
  useEffect(() => {
    if (vista.tipo === "nada") buscadorRef.current?.focus();
  }, [vista.tipo]);

  function elegir(p: Producto) {
    setQ("");
    setSel(0);
    setVista({ tipo: "producto", producto: p });
  }

  /** Enter en el buscador: el código exacto, o el primero de la lista. */
  function buscar() {
    const t = q.trim();
    if (t === "") return;
    const porCodigo = activos.find(
      (p) => p.codigo === t || (p.codigosAlternativos ?? []).includes(t),
    );
    if (porCodigo) return elegir(porCodigo);
    if (!/^\d+$/.test(t) && candidatos[sel]) return elegir(candidatos[sel]);
    setQ("");
    if (/^\d{4,}$/.test(t) && puedeCrear) {
      setVista({ tipo: "nuevo", codigo: t });
      return;
    }
    toast(
      `No encontramos «${t}». Revisa el código o búscalo por su nombre.`,
      "error",
    );
  }

  function alApretar(e: EventoDeTecla<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSel((s) => Math.min(s + 1, Math.max(candidatos.length - 1, 0)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSel((s) => Math.max(s - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      buscar();
    } else if (e.key === "Escape") {
      setQ("");
      setSel(0);
    }
  }

  function anotar(
    producto: Pick<Producto, "id" | "nombre" | "unidad">,
    que: QueSeAnoto,
    cuanto: number,
    queda: number | null,
  ) {
    setAnotado((a) => [
      {
        id: `${producto.id}:${Date.now()}`,
        nombre: producto.nombre,
        que,
        cantidad: cuanto,
        unidad: producto.unidad,
        queda,
        cuando: new Date().toISOString(),
      },
      ...a,
    ]);
    if (queda !== null) {
      // El mínimo se queda como estaba: la lista lo usa para decir qué se está acabando.
      const minimo =
        stocksQ.data?.find((s) => s.productoId === producto.id)?.stockMinimo ?? 0;
      stocksQ.setData([
        ...(stocksQ.data ?? []).filter((s) => s.productoId !== producto.id),
        {
          productoId: producto.id,
          cantidad: queda,
          stockMinimo: minimo,
          bajoMinimo: minimo > 0 && queda <= minimo,
        },
      ]);
    }
    stocksQ.reload();
  }

  function listo() {
    setVista({ tipo: "nada" });
    buscadorRef.current?.focus();
  }

  return (
    <main className="flex min-h-0 flex-1 gap-5 bg-bgsoft px-7 py-5">
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <div className="flex h-[60px] items-center gap-3 rounded-xl border border-linea bg-white px-[18px] focus-within:border-acento">
              <span className="text-grisclaro">
                <Icono nombre="buscar" tam={22} />
              </span>
              <input
                ref={buscadorRef}
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setSel(0);
                }}
                onKeyDown={alApretar}
                placeholder="Escanea o escribe el producto que llegó"
                aria-label="Escanea o escribe el producto que llegó"
                autoComplete="off"
                className="min-w-0 flex-1 bg-transparent text-[19px] placeholder:text-grisclaro outline-none!"
              />
            </div>
            {mostrarLista && (
              <ul
                className="absolute inset-x-0 z-20 mt-1 overflow-hidden rounded-xl border border-linea bg-white shadow-lg"
                role="listbox"
              >
                {desplegable.map((p, i) => (
                  <li key={p.id} role="option" aria-selected={i === sel}>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseEnter={() => setSel(i)}
                      onClick={() => elegir(p)}
                      className={`flex w-full items-center justify-between gap-3 px-[18px] py-2.5 text-left ${i === sel ? "bg-acento/10" : "hover:bg-bgsoft"}`}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-[15px] font-semibold">
                          {p.nombre}
                        </span>
                        <span className="block truncate text-[13px] text-grisclaro">
                          {p.categoria ?? p.codigo ?? ""}
                        </span>
                      </span>
                      <span className="shrink-0 font-mono text-sm text-gris">
                        {stockDe.has(p.id)
                          ? `Hay ${cantidadEnTexto(stockDe.get(p.id) as number, p.unidad)}`
                          : ""}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {puedeCrear && (
            <button
              type="button"
              onClick={() => setVista({ tipo: "nuevo", codigo: "" })}
              className="h-[60px] shrink-0 rounded-xl border border-linea bg-white px-5 text-[15px] font-semibold text-tinta hover:bg-bgsoft"
            >
              Producto nuevo
            </button>
          )}
        </div>

        {!enLinea && (
          <p className="rounded-xl border border-alertalinea bg-alertabg px-[18px] py-3 text-sm leading-relaxed text-alerta">
            {AVISO_SIN_INTERNET}
          </p>
        )}

        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto rounded-xl border border-linea bg-white">
          {vista.tipo === "nada" && (
            <ListaDelStock
              filas={filasVisibles}
              total={lista.filas.length}
              cuenta={lista.cuenta}
              filtro={filtro}
              onFiltro={(f) => {
                setFiltro(f);
                setSel(0);
                // La pistola sigue escribiendo en el buscador.
                buscadorRef.current?.focus();
              }}
              buscado={q.trim()}
              sel={sel}
              onElegir={elegir}
              hayProductos={activos.length > 0}
              cargando={productosQ.loading && productosQ.data === null}
              cargandoStock={stocksQ.loading && stocksQ.data === null}
              error={productosQ.data === null ? productosQ.error : null}
              onReintentar={productosQ.reload}
              puedeCrear={puedeCrear}
            />
          )}
          {vista.tipo === "producto" && (
            <ProductoElegido
              key={vista.producto.id}
              producto={vista.producto}
              hay={
                stockDe.has(vista.producto.id)
                  ? (stockDe.get(vista.producto.id) as number)
                  : null
              }
              cargandoStock={stocksQ.loading}
              enLinea={enLinea}
              onAnotado={(que, cuanto, queda) => {
                anotar(vista.producto, que, cuanto, queda);
                listo();
              }}
              onVolver={listo}
            />
          )}
          {vista.tipo === "nuevo" && (
            <ProductoNuevo
              key={vista.codigo}
              codigo={vista.codigo}
              enLinea={enLinea}
              onCreado={(p, llegaron) => {
                productosQ.setData([...(productosQ.data ?? []), p]);
                productosQ.reload();
                anotar(p, "nuevo", llegaron, llegaron);
                listo();
              }}
              onVolver={listo}
            />
          )}
        </div>
      </div>

      <aside className="flex w-[360px] shrink-0 flex-col overflow-hidden rounded-xl border border-linea bg-white">
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-linea px-5">
          <span className="text-[15px] font-semibold">Anotado hoy</span>
          <span className="text-[13px] text-grisclaro">en este computador</span>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {anotado.length === 0 ? (
            <div className="grid h-full place-items-center px-6 text-center text-sm text-grisclaro">
              Lo que anotes aparece acá.
            </div>
          ) : (
            <ul className="divide-y divide-linea">
              {anotado.map((a) => (
                <li
                  key={a.id}
                  className="flex items-center justify-between gap-3 px-5 py-3"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] font-semibold">
                      {a.nombre}
                    </span>
                    <span className="block text-[13px] text-grisclaro">
                      {hora(a.cuando)}
                      {a.queda !== null &&
                        a.que === "llego" &&
                        ` · quedan ${cantidadEnTexto(a.queda, a.unidad)}`}
                    </span>
                  </span>
                  <span
                    className={`shrink-0 font-mono text-[15px] font-semibold ${a.que === "corregido" ? "text-alerta" : "text-ok"}`}
                  >
                    {textoDelAnotado(a)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>
    </main>
  );
}

/** Más filas no caben a la vista y frenan la caja; el resto se encuentra escribiendo. */
const TOPE_DE_LA_LISTA = 150;

const COLUMNAS_DE_LA_LISTA =
  "grid grid-cols-[minmax(0,1fr)_130px_100px] items-center gap-4";

const FILTROS: Array<[FiltroDelStock, string]> = [
  ["todos", "Todos"],
  ["por_acabarse", "Por acabarse"],
  ["sin_stock", "Sin stock"],
];

const COLOR_DEL_ESTADO: Record<EstadoDelStock, string> = {
  sin_stock: "text-error",
  por_acabarse: "text-alerta",
  con_stock: "text-tinta",
  sin_dato: "text-grisclaro",
};

/**
 * LA LISTA AL ENTRAR (15-11-2026): los productos con lo que hay y su mínimo,
 * lo que se acabó y lo que se está acabando arriba. Se toca una fila (o se
 * escanea) y se abre la ficha de siempre para sumar o corregir.
 */
function ListaDelStock({
  filas,
  total,
  cuenta,
  filtro,
  onFiltro,
  buscado,
  sel,
  onElegir,
  hayProductos,
  cargando,
  cargandoStock,
  error,
  onReintentar,
  puedeCrear,
}: {
  filas: FilaDelStock<Producto>[];
  total: number;
  cuenta: Record<FiltroDelStock, number>;
  filtro: FiltroDelStock;
  onFiltro: (f: FiltroDelStock) => void;
  buscado: string;
  sel: number;
  onElegir: (p: Producto) => void;
  hayProductos: boolean;
  cargando: boolean;
  cargandoStock: boolean;
  error: string | null;
  onReintentar: () => void;
  puedeCrear: boolean;
}) {
  const listaRef = useRef<HTMLDivElement>(null);
  const buscando = buscado !== "";

  // La fila elegida con las flechas se mantiene a la vista.
  useEffect(() => {
    if (!buscando) return;
    listaRef.current
      ?.querySelector(`[data-fila="${sel}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [sel, buscando]);

  function vacia(): string {
    if (!hayProductos)
      return puedeCrear
        ? "Todavía no tienes productos. Crea el primero con Producto nuevo."
        : "Todavía no hay productos.";
    if (buscando) {
      const codigoNuevo = /^\d{4,}$/.test(buscado) && puedeCrear;
      return `Ningún producto calza con «${buscado}».${codigoNuevo ? " Si es un código nuevo, aprieta Enter para crearlo." : ""}`;
    }
    if (filtro === "por_acabarse") return "Nada se está acabando.";
    if (filtro === "sin_stock") return "No hay productos sin stock.";
    return "Todavía no hay productos.";
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center justify-between gap-4 border-b border-linea px-5 py-3">
        <div className="flex gap-1.5" role="group" aria-label="Qué productos ver">
          {FILTROS.map(([f, texto]) => {
            const elegido = filtro === f;
            const tono =
              f === "por_acabarse" ? "text-alerta" : f === "sin_stock" ? "text-error" : "text-gris";
            return (
              <button
                key={f}
                type="button"
                onClick={() => onFiltro(f)}
                aria-pressed={elegido}
                className={`inline-flex h-9 items-center gap-2 rounded-lg border px-3.5 text-sm font-semibold ${elegido ? "border-tinta bg-tinta text-white" : "border-linea bg-white text-tinta hover:bg-bgsoft"}`}
              >
                {texto}
                <span className={`font-mono text-xs ${elegido ? "opacity-60" : tono}`}>
                  {cargando ? "" : cuenta[f]}
                </span>
              </button>
            );
          })}
        </div>
        <span className="truncate text-[13px] text-grisclaro">
          Toca un producto o escanéalo para sumar o corregir
        </span>
      </div>

      <div
        className={`${COLUMNAS_DE_LA_LISTA} h-9 shrink-0 border-b border-linea px-5 text-xs font-semibold text-grisclaro`}
      >
        <span>Producto</span>
        <span className="text-right">Hay</span>
        <span className="text-right">Mínimo</span>
      </div>

      <div ref={listaRef} className="min-h-0 flex-1 overflow-y-auto">
        {error !== null ? (
          <div className="flex items-center justify-between gap-3 px-5 py-4 text-sm text-error">
            <span>No pudimos traer tus productos: {error}</span>
            <button
              type="button"
              onClick={onReintentar}
              className="min-h-11 font-semibold text-acento"
            >
              Reintentar
            </button>
          </div>
        ) : cargando ? (
          <p className="py-8 text-center text-[15px] text-grisclaro">
            Trayendo tus productos
          </p>
        ) : filas.length === 0 ? (
          <p className="px-6 py-8 text-center text-[15px] text-grisclaro">
            {vacia()}
          </p>
        ) : (
          filas.map((f, i) => {
            const p = f.producto;
            const hay =
              f.ficha !== null
                ? cantidadEnTexto(f.ficha.cantidad, p.unidad)
                : p.sePrepara
                  ? "Se prepara"
                  : cargandoStock
                    ? "..."
                    : "Sin dato";
            const minimo =
              f.ficha !== null && f.ficha.stockMinimo > 0
                ? cantidadEnTexto(f.ficha.stockMinimo, p.unidad)
                : "";
            return (
              <button
                key={p.id}
                type="button"
                data-fila={i}
                onClick={() => onElegir(p)}
                className={`${COLUMNAS_DE_LA_LISTA} min-h-[52px] w-full border-b border-linea px-5 py-2 text-left last:border-b-0 ${buscando && i === sel ? "bg-acento/10" : "hover:bg-bgsoft"}`}
              >
                <span className="min-w-0">
                  <span className="block truncate text-[15px] font-semibold">
                    {p.nombre}
                  </span>
                  <span className="block truncate text-[13px] text-grisclaro">
                    {[p.categoria, p.codigo].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <span
                  className={`text-right font-mono ${f.ficha !== null ? "text-[17px] font-semibold" : "text-sm"} ${COLOR_DEL_ESTADO[f.estado]}`}
                >
                  {hay}
                </span>
                <span className="text-right font-mono text-sm text-grisclaro">
                  {minimo}
                </span>
              </button>
            );
          })
        )}
        {total > filas.length && (
          <p className="border-t border-linea px-5 py-3 text-center text-[13px] text-grisclaro">
            Se ven {filas.length} de {total.toLocaleString("es-CL")}. Escribe el
            nombre o el código para encontrar el resto.
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * EL PRODUCTO ELEGIDO: lo que hay y "¿Cuántos llegaron?" con el foco puesto.
 * Enter suma. "Corregir lo que hay" es para cuando el número no calza con la
 * góndola: pone el número contado en vez de sumar.
 */
function ProductoElegido({
  producto,
  hay,
  cargandoStock,
  enLinea,
  onAnotado,
  onVolver,
}: {
  producto: Producto;
  hay: number | null;
  cargandoStock: boolean;
  enLinea: boolean;
  onAnotado: (que: QueSeAnoto, cuanto: number, queda: number | null) => void;
  onVolver: () => void;
}) {
  const porUnidad = !esGranel({ unidad: producto.unidad });
  const bulto = unidadesDelBulto(producto);
  const [modo, setModo] = useState<"llego" | "corregir">("llego");
  const [enBultos, setEnBultos] = useState(false);
  const [texto, setTexto] = useState("");
  const [mandando, setMandando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // La identidad de ESTA llegada: la misma en cada reintento, así no se suma dos veces.
  const [clave, setClave] = useState(() => nuevaClaveDeIntento("stock"));
  const campoRef = useRef<HTMLInputElement>(null);

  useEffect(() => campoRef.current?.focus(), [modo]);

  const cuanto = leerCantidad(texto, porUnidad || enBultos);
  const porBulto = enBultos && bulto !== null ? bulto : 1;
  const queda = modo === "llego" ? cuantoQueda(hay, cuanto, porBulto) : cuanto;
  const sePrepara = producto.sePrepara === true;
  const puede =
    enLinea &&
    !mandando &&
    !sePrepara &&
    cuanto !== null &&
    (modo === "corregir" || cuanto > 0);

  async function guardar() {
    if (!puede || cuanto === null) return;
    setMandando(true);
    setError(null);
    try {
      if (modo === "llego") {
        const { yaEstaba } = await anotarLlegada(
          inventarioApi,
          {
            productoId: producto.id,
            cantidad: cuanto,
            enBultos,
            unidadesQueVencen: cuanto * porBulto,
            vence: "",
            clave,
          },
          { vencimientoAnotado: true },
        );
        if (yaEstaba)
          toast("Esta llegada ya estaba anotada: no se sumó dos veces.");
        else
          toast(
            `Sumado: ${cantidadEnTexto(cuanto * porBulto, producto.unidad)} de ${producto.nombre}`,
          );
        onAnotado("llego", cuanto * porBulto, queda);
      } else {
        const r = await inventarioApi.ajuste(
          producto.id,
          cuanto,
          "ajuste_manual",
          clave,
        );
        if (respuestaYaEstaba(r)) toast("Esta corrección ya estaba anotada.");
        else
          toast(
            `Corregido: quedan ${cantidadEnTexto(cuanto, producto.unidad)} de ${producto.nombre}`,
          );
        onAnotado("corregido", cuanto, cuanto);
      }
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "No se pudo anotar. Vuelve a intentarlo.",
      );
    } finally {
      setMandando(false);
    }
  }

  function cambiarModo(m: "llego" | "corregir") {
    setModo(m);
    setTexto("");
    setError(null);
    // Otra cosa que se anota, otra clave: corregir después de sumar no es un reintento.
    setClave(nuevaClaveDeIntento("stock"));
  }

  return (
    <div className="flex flex-1 flex-col px-8 py-7">
      <div className="flex items-start justify-between gap-6">
        <div className="min-w-0">
          <div className="truncate text-2xl font-semibold tracking-[-0.01em]">
            {producto.nombre}
          </div>
          <div className="mt-1 truncate text-sm text-gris">
            {[
              producto.codigo,
              producto.categoria,
              precioEnPantalla(clp(producto.precio), producto.unidad),
            ]
              .filter(Boolean)
              .join(" · ")}
          </div>
        </div>
        <div className="shrink-0 text-right">
          <div className="text-[13px] font-semibold text-grisclaro">
            Hay ahora
          </div>
          <div className="font-mono text-[34px] font-semibold leading-tight">
            {hay !== null
              ? cantidadEnTexto(hay, producto.unidad)
              : cargandoStock
                ? "..."
                : "Sin dato"}
          </div>
        </div>
      </div>

      {sePrepara ? (
        <p className="mt-8 rounded-xl bg-bgsoft px-5 py-4 text-[15px] text-gris">
          Este producto se prepara en el momento: no lleva stock propio, bajan
          sus ingredientes.
        </p>
      ) : (
        <form
          className="mt-8 flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void guardar();
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") onVolver();
          }}
        >
          <div className="inline-flex self-start rounded-[10px] border border-linea bg-bgsoft p-[3px]">
            {(["llego", "corregir"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => cambiarModo(m)}
                aria-pressed={modo === m}
                className={`h-9 rounded-lg px-4 text-sm font-semibold ${modo === m ? "bg-white text-tinta shadow-[0_1px_2px_rgba(26,34,49,0.12)]" : "text-gris"}`}
              >
                {m === "llego" ? "Llegó mercadería" : "Corregir lo que hay"}
              </button>
            ))}
          </div>

          <label htmlFor="cuanto" className="text-sm font-semibold text-gris">
            {modo === "llego"
              ? enBultos
                ? `¿Cuántas ${producto.presentacion?.toLowerCase()} llegaron?`
                : "¿Cuántos llegaron?"
              : "¿Cuántos hay de verdad?"}
          </label>
          <div className="flex items-center gap-3">
            <input
              id="cuanto"
              ref={campoRef}
              inputMode="decimal"
              autoComplete="off"
              value={texto}
              onChange={(e) =>
                setTexto(e.target.value.replace(/[^\d.,]/g, "").slice(0, 10))
              }
              placeholder="0"
              className="h-16 w-[220px] rounded-[10px] border-[1.5px] border-acento px-4 font-mono text-3xl font-semibold text-tinta placeholder:text-grisclaro outline-none!"
            />
            {modo === "llego" && bulto !== null && (
              <div className="inline-flex rounded-[10px] border border-linea bg-bgsoft p-[3px]">
                {[false, true].map((b) => (
                  <button
                    key={String(b)}
                    type="button"
                    onClick={() => setEnBultos(b)}
                    aria-pressed={enBultos === b}
                    className={`h-11 rounded-lg px-4 text-sm font-semibold ${enBultos === b ? "bg-white text-tinta shadow-[0_1px_2px_rgba(26,34,49,0.12)]" : "text-gris"}`}
                  >
                    {b
                      ? producto.presentacion
                      : porUnidad
                        ? "Unidades"
                        : producto.unidad}
                  </button>
                ))}
              </div>
            )}
            {!porUnidad && !enBultos && (
              <span className="text-lg text-gris">{producto.unidad}</span>
            )}
          </div>

          {modo === "llego" &&
            queda !== null &&
            cuanto !== null &&
            cuanto > 0 && (
              <p className="text-[15px] text-gris">
                Van a quedar{" "}
                <span className="font-mono font-semibold text-tinta">
                  {cantidadEnTexto(queda, producto.unidad)}
                </span>
                {enBultos &&
                  bulto !== null &&
                  ` (${cantidadEnTexto(cuanto * bulto, producto.unidad)} que llegaron)`}
              </p>
            )}
          {modo === "corregir" && (
            <p className="text-[15px] text-gris">
              Cambia el stock por lo que contaste en la góndola, en vez de
              sumar. Queda anotado en los movimientos del producto.
            </p>
          )}
          {texto !== "" && cuanto === null && (
            <p className="text-sm text-alerta">
              {porUnidad || enBultos
                ? "Escribe un número entero."
                : "Escribe un número, por ejemplo 1,5."}
            </p>
          )}
          {error !== null && (
            <p
              role="alert"
              className="rounded-lg border border-errorlinea bg-errorbg px-4 py-3 text-sm text-error"
            >
              {error}
            </p>
          )}

          <div className="mt-2 flex items-center gap-2">
            <button
              type="submit"
              disabled={!puede}
              className="inline-flex h-[52px] items-center gap-2 rounded-[10px] bg-acento px-6 text-base font-semibold text-white hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:brightness-100"
            >
              {mandando
                ? "Anotando"
                : modo === "llego"
                  ? "Sumar al stock"
                  : "Corregir"}
              {!mandando && (
                <span className="rounded-[5px] bg-white/20 px-1.5 py-0.5 font-mono text-xs font-medium">
                  Enter
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={onVolver}
              className="h-[52px] rounded-[10px] border border-linea bg-white px-[18px] text-[15px] font-semibold text-tinta hover:bg-bgsoft"
            >
              Otro producto
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

/**
 * EL PRODUCTO NUEVO: lo justo para venderlo ya (nombre, precio, IVA y cómo
 * se vende) y lo que llegó. El resto (categoría, costo, mínimo) se completa
 * después en Productos, en el sistema.
 */
function ProductoNuevo({
  codigo: codigoInicial,
  enLinea,
  onCreado,
  onVolver,
}: {
  codigo: string;
  enLinea: boolean;
  onCreado: (p: Producto, llegaron: number) => void;
  onVolver: () => void;
}) {
  const [nombre, setNombre] = useState("");
  const [codigo, setCodigo] = useState(codigoInicial);
  const [precio, setPrecio] = useState("");
  const [tasaIva, setTasaIva] = useState<"19" | "0">("19");
  const [unidad, setUnidad] = useState<"un" | "kg">("un");
  const [llegaron, setLlegaron] = useState("");
  const [mandando, setMandando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nombreRef = useRef<HTMLInputElement>(null);
  // Una sola carga del stock inicial aunque se reintente.
  const [clave] = useState(() => nuevaClaveDeIntento("stock-inicial"));

  useEffect(() => nombreRef.current?.focus(), []);

  const monto = precio === "" ? null : Number(precio);
  const cuantos =
    llegaron.trim() === "" ? 0 : leerCantidad(llegaron, unidad === "un");
  const puede =
    enLinea &&
    !mandando &&
    nombre.trim() !== "" &&
    monto !== null &&
    monto > 0 &&
    cuantos !== null;

  async function crear() {
    if (!puede || monto === null || cuantos === null) return;
    setMandando(true);
    setError(null);
    try {
      const { id } = await productosApi.crear({
        nombre: nombre.trim(),
        precio: monto,
        tasaIva,
        unidad,
        ...(codigo.trim() !== "" ? { codigo: codigo.trim() } : {}),
      });
      const producto: Producto = {
        id,
        nombre: nombre.trim(),
        codigo: codigo.trim() || null,
        precio: monto,
        costo: null,
        tasaIva,
        unidad,
        stockMinimo: 0,
        activo: true,
      };
      const { faltaEntrada } = await cargarStockDelProductoNuevo(
        inventarioApi,
        id,
        { stock: cuantos, minimo: null },
        { clave },
      );
      if (faltaEntrada)
        toast(
          `${producto.nombre} quedó creado, pero no se pudo sumar lo que llegó. Súmalo buscándolo acá.`,
          "error",
        );
      else toast(`${producto.nombre} quedó creado y ya se puede vender.`);
      onCreado(producto, faltaEntrada ? 0 : cuantos);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "No se pudo crear. Vuelve a intentarlo.",
      );
    } finally {
      setMandando(false);
    }
  }

  return (
    <form
      className="flex flex-1 flex-col gap-5 px-8 py-7"
      onSubmit={(e) => {
        e.preventDefault();
        void crear();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") onVolver();
      }}
    >
      <div>
        <div className="text-2xl font-semibold tracking-[-0.01em]">
          Producto nuevo
        </div>
        <p className="mt-1 text-sm text-gris">
          {codigoInicial !== ""
            ? `El código ${codigoInicial} no está en tus productos. `
            : ""}
          Con esto ya se puede vender; lo demás se completa en Productos.
        </p>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_220px] gap-4">
        <Campo etiqueta="Nombre" id="nuevo-nombre">
          <input
            id="nuevo-nombre"
            ref={nombreRef}
            value={nombre}
            onChange={(e) => setNombre(e.target.value.slice(0, 120))}
            placeholder="Coca-Cola 1,5 L"
            autoComplete="off"
            className={CAMPO}
          />
        </Campo>
        <Campo etiqueta="Código de barras" id="nuevo-codigo">
          <input
            id="nuevo-codigo"
            value={codigo}
            onChange={(e) =>
              setCodigo(e.target.value.replace(/\s/g, "").slice(0, 40))
            }
            placeholder="Opcional"
            autoComplete="off"
            className={`${CAMPO} font-mono`}
          />
        </Campo>
      </div>

      <div className="grid grid-cols-[220px_minmax(0,1fr)_minmax(0,1fr)] items-end gap-4">
        <Campo
          etiqueta={unidad === "kg" ? "Precio por kilo" : "Precio"}
          id="nuevo-precio"
        >
          <input
            id="nuevo-precio"
            inputMode="numeric"
            value={precio === "" ? "" : `$${conMiles(precio)}`}
            onChange={(e) => setPrecio(soloDigitos(e.target.value).slice(0, 9))}
            placeholder="$0"
            autoComplete="off"
            className={`${CAMPO} font-mono`}
          />
        </Campo>
        <Eleccion
          etiqueta="IVA"
          opciones={[
            ["19", "Con IVA"],
            ["0", "Exento"],
          ]}
          valor={tasaIva}
          onElegir={setTasaIva}
        />
        <Eleccion
          etiqueta="Se vende"
          opciones={[
            ["un", "Por unidad"],
            ["kg", "Por kilo"],
          ]}
          valor={unidad}
          onElegir={setUnidad}
        />
      </div>

      <div className="w-[220px]">
        <Campo
          etiqueta={
            unidad === "kg" ? "¿Cuántos kilos llegaron?" : "¿Cuántos llegaron?"
          }
          id="nuevo-llegaron"
        >
          <input
            id="nuevo-llegaron"
            inputMode="decimal"
            value={llegaron}
            onChange={(e) =>
              setLlegaron(e.target.value.replace(/[^\d.,]/g, "").slice(0, 10))
            }
            placeholder="0"
            autoComplete="off"
            className={`${CAMPO} font-mono`}
          />
        </Campo>
      </div>
      {cuantos === null && (
        <p className="-mt-3 text-sm text-alerta">
          {unidad === "un"
            ? "Escribe un número entero."
            : "Escribe un número, por ejemplo 1,5."}
        </p>
      )}

      {error !== null && (
        <p
          role="alert"
          className="rounded-lg border border-errorlinea bg-errorbg px-4 py-3 text-sm text-error"
        >
          {error}
        </p>
      )}

      <div className="flex items-center gap-2">
        <button
          type="submit"
          disabled={!puede}
          className="inline-flex h-[52px] items-center gap-2 rounded-[10px] bg-acento px-6 text-base font-semibold text-white hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:brightness-100"
        >
          {mandando ? "Creando" : "Crear producto"}
          {!mandando && (
            <span className="rounded-[5px] bg-white/20 px-1.5 py-0.5 font-mono text-xs font-medium">
              Enter
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={onVolver}
          className="h-[52px] rounded-[10px] border border-linea bg-white px-[18px] text-[15px] font-semibold text-tinta hover:bg-bgsoft"
        >
          Volver
        </button>
      </div>
    </form>
  );
}

const CAMPO =
  "h-12 w-full rounded-[10px] border border-linea bg-white px-4 text-[17px] text-tinta placeholder:text-grisclaro focus:border-acento outline-none!";

function Campo({
  etiqueta,
  id,
  children,
}: {
  etiqueta: string;
  id: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold text-gris">
        {etiqueta}
      </label>
      {children}
    </div>
  );
}

function Eleccion<T extends string>({
  etiqueta,
  opciones,
  valor,
  onElegir,
}: {
  etiqueta: string;
  opciones: Array<[T, string]>;
  valor: T;
  onElegir: (v: T) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-semibold text-gris">{etiqueta}</span>
      <div
        className="grid h-12 grid-cols-2 rounded-[10px] border border-linea bg-bgsoft p-[3px]"
        role="group"
        aria-label={etiqueta}
      >
        {opciones.map(([v, texto]) => (
          <button
            key={v}
            type="button"
            onClick={() => onElegir(v)}
            aria-pressed={valor === v}
            className={`rounded-lg text-sm font-semibold ${valor === v ? "bg-white text-tinta shadow-[0_1px_2px_rgba(26,34,49,0.12)]" : "text-gris"}`}
          >
            {texto}
          </button>
        ))}
      </div>
    </div>
  );
}
