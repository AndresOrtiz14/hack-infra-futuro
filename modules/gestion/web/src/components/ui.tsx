import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { ButtonHTMLAttributes, ChangeEvent, FocusEvent, InputHTMLAttributes, MouseEvent, ReactNode, Ref } from 'react'
import {
  cantidadParaEscribir,
  leerCantidad,
  pesosParaEscribir,
  teclearCantidad,
  teclearPesos,
  type Tecleado,
} from '../lib/numero-escrito'
import { teclearDescuento } from '../lib/descuento-escrito'
import { formatearRut, rutValido } from '../lib/rut'
import { onToast } from '../lib/toast'
import { useErrorMostrado } from '../lib/analitica'
import { enfocarPrimerCampoAlAbrir, hayTecladoFisico } from '../lib/foco-tactil'
import { focoAGuardar, focoParaDevolver } from '../lib/foco-del-modal'
import { alApretarParaEntrar, alEntrar, alSoltarDespuesDeEntrar } from '../lib/seleccionar-al-entrar'

type Variant = 'primary' | 'ghost' | 'danger' | 'aviso'

export function Button({
  variant = 'primary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  const styles: Record<Variant, string> = {
    // Una sombra mínima del propio acento en vez de un bloque plano: da relieve
    // sin agregar un color más a la pantalla.
    primary: 'bg-acento text-white shadow-sm hover:brightness-110 active:brightness-95',
    ghost: 'border border-linea bg-white text-tinta hover:border-grisclaro hover:bg-bgsoft',
    danger: 'border border-errorlinea bg-white text-error hover:bg-errorbg',
    // Para la acción que se puede hacer pero conviene mirar dos veces: cobrar
    // sin boleta. Ámbar, que en el sistema es "atención", no "error".
    aviso: 'bg-alerta text-white shadow-sm hover:brightness-110 active:brightness-95',
  }
  // El deshabilitado no puede depender del color del tenant: con un acento
  // apagado, opacity-50 se confunde con el botón activo y el cajero no sabe si
  // puede cobrar. Se apaga a un gris plano, igual para cualquier whitelabel.
  const apagado =
    'disabled:cursor-not-allowed disabled:border disabled:border-linea disabled:bg-bgsoft disabled:text-grisclaro disabled:opacity-100 disabled:hover:opacity-100'
  return (
    <button
      className={`min-h-11 rounded-lg px-4 py-2 text-sm font-medium transition-colors duration-150 ${apagado} ${styles[variant]} ${className}`}
      {...props}
    />
  )
}

export function PageHeader({
  title,
  subtitle,
  action,
}: {
  title: string
  subtitle?: string
  action?: ReactNode
}) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold tracking-[-0.01em]">{title}</h1>
        {/* El subtítulo se lee, no se escanea: se le pone ancho de lectura. */}
        {subtitle && <p className="mt-1 max-w-2xl text-sm leading-relaxed text-gris">{subtitle}</p>}
      </div>
      {action}
    </div>
  )
}

export function Card({
  children,
  className = '',
  sinBorde = false,
}: {
  children: ReactNode
  className?: string
  /**
   * Para lo que YA tiene su propio dibujo adentro, que en este sistema es la
   * tabla: con el borde de la tarjeta más las líneas de cada fila, la pantalla
   * termina siendo una rejilla. Sin el borde queda la superficie blanca sobre
   * el fondo gris, que alcanza de sobra para separarla.
   */
  sinBorde?: boolean
}) {
  // Sombra apenas insinuada: separa la tarjeta del fondo sin que la pantalla se
  // llene de cajas flotando, que es lo que vuelve pesada una herramienta densa.
  return (
    <div
      className={`rounded-xl bg-white ${
        sinBorde ? 'shadow-[0_1px_3px_rgba(26,34,49,.06)]' : 'border border-linea shadow-[0_1px_2px_rgba(26,34,49,.04)]'
      } ${className}`}
    >
      {children}
    </div>
  )
}

/**
 * SI EL QUE LLAMA PIDE UN ANCHO, EL ANCHO POR DEFECTO NO SE PONE.
 *
 * En Tailwind no gana la clase que va ultima en el texto: gana la que va ultima
 * en la hoja de estilos. `w-full` esta despues de `w-20`, asi que un
 * `className="w-20"` llegaba y NO HACIA NADA, en silencio.
 *
 * Lo que se veia: en Produccion del dia el campo de cantidad pedia 80px, se
 * tomaba 333 de los 367 de la fila, y el nombre del plato quedaba aplastado a
 * ancho CERO. Quince cajas identicas sin decir de que producto era cada una, en
 * la pantalla donde una panaderia anota cuanto pan hizo. El nombre estaba en el
 * HTML todo el tiempo.
 *
 * Se mira SOLO el ancho y no se intenta un merge general de clases: resolver
 * bien todas las familias de Tailwind es lo que hace `tailwind-merge`, y
 * hacerlo a mano se equivoca en los bordes. Esto arregla lo que esta roto y se
 * puede verificar.
 */
function anchoPropio(className: string): boolean {
  // Solo `w-`: un `max-w-xs` es un TOPE, y sin `w-full` el campo se encoge al
  // ancho que el navegador le da a un input (los buscadores de Producción,
  // Caja, Proveedores y Precio del día quedaban chicos).
  return /(^|\s)w-\S+/.test(className)
}

export function Input({
  className = '',
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) {
  const ancho = anchoPropio(className) ? '' : 'w-full'
  return (
    <input
      className={`min-h-11 ${ancho} rounded-lg border border-linea bg-white px-3 py-2 text-sm transition-colors placeholder:text-grisclaro hover:border-grisclaro focus:border-acento ${className}`}
      {...props}
    />
  )
}

type PropsDeCampoNumerico = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & {
  value: string
  onChange: (valor: string) => void
  /**
   * Para el lugar que ya tiene su propio dibujo (el renglón de la cuenta, el
   * "Paga con" del mostrador): el campo lleva SOLO las clases que se le pasan.
   * Sumarle las del campo común las pisaba a medias y cambiaba el tamaño.
   */
  estiloPropio?: boolean
  /** Para enfocarlo desde afuera (volver al precio después de "Corregir"). */
  ref?: Ref<HTMLInputElement>
}

/**
 * LO QUE SE VE NO ES LO QUE SE ENTREGA, y así tiene que ser.
 *
 * El campo guarda el texto tal cual se está escribiendo ("0,", "1.500,5") y le
 * entrega a la pantalla el número ya leído ("0", "1501"). Si el texto saliera
 * del número, la coma recién tipeada desaparecía (0, no es un número distinto
 * de 0) y lo que venía después se pegaba: así "0,5" terminaba en 5 o en 105.
 *
 * El texto solo se reescribe cuando el número cambia desde afuera (los botones
 * de más y menos, una sugerencia de monto, el formulario que se limpia) o al
 * salir del campo, para que quede a la vista lo que se entendió.
 */
function CampoNumerico({
  value,
  onChange,
  estiloPropio = false,
  className = '',
  onBlur,
  onFocus,
  onMouseDown,
  onMouseUp,
  ref: refDeAfuera,
  teclear,
  paraEscribir,
  aviso,
  seleccionarAlEntrar = false,
  ...props
}: PropsDeCampoNumerico & {
  teclear: (escrito: string) => Tecleado
  paraEscribir: (valor: string) => string
  /** Qué decir cuando lo escrito no sirve; vacío si sirve. */
  aviso: (texto: string, valor: string) => string
  /** Marcar lo que hay al entrar, para que lo escrito lo reemplace (ver `lib/seleccionar-al-entrar`). */
  seleccionarAlEntrar?: boolean
}) {
  const [texto, setTexto] = useState(() => paraEscribir(value))
  const [valorVisto, setValorVisto] = useState(value)
  if (value !== valorVisto) {
    setValorVisto(value)
    if (teclear(texto).valor !== value) setTexto(paraEscribir(value))
  }
  const mensaje = aviso(texto, value)
  // El aviso lo muestra el propio navegador al guardar, y el formulario no se
  // manda: un número que no se entendió nunca llega al servidor como un cero.
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    ref.current?.setCustomValidity(mensaje)
  }, [mensaje])

  const campo = {
    autoComplete: 'off',
    ...props,
    ref: (el: HTMLInputElement | null) => {
      ref.current = el
      if (typeof refDeAfuera === 'function') refDeAfuera(el)
      else if (refDeAfuera) refDeAfuera.current = el
    },
    type: 'text',
    value: texto,
    'aria-invalid': mensaje !== '' ? true : undefined,
    onChange: (e: ChangeEvent<HTMLInputElement>) => {
      const t = teclear(e.target.value)
      setTexto(t.texto)
      onChange(t.valor)
    },
    onBlur: (e: FocusEvent<HTMLInputElement>) => {
      // Lo que no se entendió se deja escrito, para que se vea qué corregir.
      if (value !== '' || mensaje === '') setTexto(paraEscribir(value))
      onBlur?.(e)
    },
    onFocus: (e: FocusEvent<HTMLInputElement>) => {
      if (seleccionarAlEntrar) alEntrar(e)
      onFocus?.(e)
    },
    onMouseDown: (e: MouseEvent<HTMLInputElement>) => {
      if (seleccionarAlEntrar) alApretarParaEntrar(e)
      onMouseDown?.(e)
    },
    onMouseUp: (e: MouseEvent<HTMLInputElement>) => {
      if (seleccionarAlEntrar) alSoltarDespuesDeEntrar(e)
      onMouseUp?.(e)
    },
  }
  return estiloPropio ? (
    <input {...campo} className={`${className} aria-[invalid=true]:border-error`} />
  ) : (
    <Input {...campo} className={`font-mono tabular-nums aria-[invalid=true]:border-error ${className}`} />
  )
}

/**
 * UN CAMPO DE PLATA. Acepta "1.500", "$ 1.500", "1500" o "1.234,56", muestra
 * los puntos de miles mientras se escribe y entrega SOLO DÍGITOS, en pesos
 * enteros ("1500"), así `Number()` del otro lado sigue funcionando. Teclado
 * numérico en tablet y celular.
 *
 * `mayorQueCero` es para el monto que no puede ser cero (un pago, un retiro):
 * el `min` de un campo numérico no existe en uno de texto.
 */
export function CampoPesos({
  mayorQueCero = false,
  aceptaPorcentaje = false,
  ...props
}: Omit<PropsDeCampoNumerico, 'onChange'> & {
  onChange: (digitos: string) => void
  mayorQueCero?: boolean
  /**
   * Deja escribir "10%" y lo entrega así, con su "%" (el descuento del
   * renglón, `lib/descuento-escrito`). Sin esto el "%" se bota.
   */
  aceptaPorcentaje?: boolean
}) {
  return (
    <CampoNumerico
      inputMode="numeric"
      {...props}
      teclear={aceptaPorcentaje ? teclearDescuento : teclearPesos}
      paraEscribir={pesosParaEscribir}
      // Al entrar se marca el monto: lo escrito lo reemplaza en vez de pegarse
      // detrás ($22.900 que terminaba en $229.002.290).
      seleccionarAlEntrar
      aviso={(texto, valor) =>
        texto.trim() !== '' && valor === ''
          ? aceptaPorcentaje
            ? 'Escribe el monto con números, por ejemplo 1.500, o el porcentaje, por ejemplo 10%'
            : 'Escribe el monto con números, por ejemplo 1.500'
          : mayorQueCero && valor === '0'
            ? 'Tiene que ser más que cero'
            : ''
      }
    />
  )
}

/**
 * UN CAMPO DE CANTIDAD: kilos, litros o unidades. Acepta coma y punto decimal
 * ("0,5" y "0.5" son medio kilo), muestra la coma, y entrega el número como lo
 * lee `Number()` ("0.5"). En el celular abre el teclado numérico con la coma.
 *
 * `porUnidad` es para lo que se cuenta de a uno: ahí "1.500" son mil
 * quinientas. Lo que no se entiende ("1,2,3") queda marcado y el formulario no
 * se manda.
 */
export function CampoCantidad({
  porUnidad = false,
  ...props
}: Omit<PropsDeCampoNumerico, 'onChange'> & {
  onChange: (valor: string) => void
  porUnidad?: boolean
}) {
  return (
    <CampoNumerico
      inputMode="decimal"
      {...props}
      teclear={(escrito) => teclearCantidad(escrito, { porUnidad })}
      paraEscribir={cantidadParaEscribir}
      aviso={(texto) =>
        texto.trim() !== '' && leerCantidad(texto, { porUnidad }) === null
          ? 'Escribe la cantidad con números, por ejemplo 0,5'
          : ''
      }
    />
  )
}

/**
 * UN CAMPO DE RUT. Se escribe como se sabe ("123456785", "12345678-5" o
 * "12.345.678-5"), se ve con puntos y guion mientras se escribe, y avisa al
 * lado si el dígito verificador no calza. Quien lo usa manda `normalizarRut(valor)`.
 */
export function CampoRut({
  value,
  onChange,
  className = '',
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & {
  value: string
  onChange: (formateado: string) => void
}) {
  const invalido = value.trim() !== '' && value.replace(/[^0-9kK]/g, '').length >= 8 && !rutValido(value)
  return (
    <>
      <Input
        {...props}
        type="text"
        autoComplete="off"
        aria-invalid={invalido}
        className={`font-mono tabular-nums ${invalido ? 'border-errorlinea' : ''} ${className}`}
        value={value}
        onChange={(e) => onChange(formatearRut(e.target.value))}
      />
      {invalido && <span className="mt-1 block text-sm text-error">Revisa el RUT: el dígito verificador no calza.</span>}
    </>
  )
}

/**
 * UNA ACCIÓN DE FILA (Entrada, Historial, Pagar, Quitar…) que parece botón.
 * Antes eran textos de 12 px sin borde: la persona mayor no los veía como algo
 * que se toca, y en tablet no acertaba. Miden 44 px de alto, y lo destructivo
 * se pinta distinto y con espacio a la izquierda.
 */
export function AccionDeFila({
  tono = 'normal',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { tono?: 'normal' | 'acento' | 'peligro' }) {
  const tonos = {
    normal: 'border-linea text-tinta hover:bg-bgsoft',
    acento: 'border-linea text-acento hover:bg-bgsoft',
    peligro: 'ml-2 border-errorlinea text-error hover:bg-errorbg',
  }
  return (
    <button
      type="button"
      className={`inline-flex min-h-11 items-center rounded-lg border bg-white px-3 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${tonos[tono]} ${className}`}
      {...props}
    />
  )
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-medium text-gris">{label}</span>
      {children}
    </label>
  )
}

export function Badge({
  children,
  tone = 'gray',
}: {
  children: ReactNode
  tone?: 'green' | 'gray' | 'red' | 'amber'
}) {
  const tones = {
    green: 'bg-okbg text-ok ring-1 ring-inset ring-oklinea',
    gray: 'bg-bgsoft text-gris ring-1 ring-inset ring-linea',
    red: 'bg-errorbg text-error ring-1 ring-inset ring-errorlinea',
    // Para lo que todavía se puede salvar: lo que vence en unos días no es una
    // pérdida, es un aviso. Con el mismo rojo del faltante, el que mira la
    // pantalla no distingue lo urgente de lo grave.
    amber: 'bg-alertabg text-alerta ring-1 ring-inset ring-alertalinea',
  }
  return (
    <span
      className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${tones[tone]}`}
    >
      {children}
    </span>
  )
}

export function Loading({ label = 'Cargando' }: { label?: string }) {
  return (
    <div className="grid place-items-center gap-2 py-16 text-sm text-gris">
      {/* Tres puntos que laten: dice "está pasando algo" sin ocupar espacio ni
          tapar lo que ya se cargó. `motion-safe` para quien pidió menos
          movimiento en su sistema. */}
      <div className="flex gap-1" aria-hidden>
        <span className="h-1.5 w-1.5 rounded-full bg-grisclaro motion-safe:animate-pulse" />
        <span className="h-1.5 w-1.5 rounded-full bg-grisclaro motion-safe:animate-pulse [animation-delay:150ms]" />
        <span className="h-1.5 w-1.5 rounded-full bg-grisclaro motion-safe:animate-pulse [animation-delay:300ms]" />
      </div>
      {label}
    </div>
  )
}

/**
 * LA ESPERA DE UNA TABLA, con la forma de la tabla.
 *
 * `Loading` deja la pantalla en blanco y después aparece todo de golpe: la
 * pantalla salta y el ojo tiene que volver a buscar dónde estaba. Con el
 * esqueleto, el espacio ya está tomado y lo único que cambia es que las líneas
 * grises se vuelven datos.
 *
 * No se usa para todo: solo donde lo que viene es una lista larga y previsible.
 * En un formulario o en una ficha, un esqueleto miente sobre lo que va a haber.
 */
export function EsqueletoDeTabla({ filas = 6, columnas = 4 }: { filas?: number; columnas?: number }) {
  return (
    <div className="rounded-xl bg-white p-4 shadow-[0_1px_3px_rgba(26,34,49,.06)]" aria-hidden>
      <div className="mb-3 h-3 w-24 rounded bg-bgsoft" />
      <div className="space-y-3">
        {Array.from({ length: filas }).map((_, f) => (
          <div key={f} className="flex gap-3">
            {Array.from({ length: columnas }).map((_, c) => (
              <div
                key={c}
                className="h-4 flex-1 rounded bg-bgsoft motion-safe:animate-pulse"
                // Cada fila late un poco después que la anterior: el conjunto
                // se lee como una lista cargando y no como un parpadeo.
                style={{ animationDelay: `${f * 80}ms` }}
              />
            ))}
          </div>
        ))}
      </div>
      <span className="sr-only">Cargando</span>
    </div>
  )
}

export function ErrorBox({ message }: { message: string }) {
  // Se cuenta que se vio (pantalla y código, nunca el texto): ver `lib/analitica`.
  useErrorMostrado(message)
  return (
    <div
      role="alert"
      className="rounded-lg border border-errorlinea bg-errorbg px-4 py-3 text-sm leading-relaxed text-error"
    >
      {message}
    </div>
  )
}

export function EmptyState({
  message,
  hint,
  accion,
}: {
  message: string
  hint?: string
  /** El botón que hace lo obvio: en una lista vacía, "agregar el primero". */
  accion?: { texto: string; onClick: () => void }
}) {
  // Vacío NO es un error: se dice con calma, centrado y con aire. Antes era una
  // línea de texto suelta pegada a un borde, y una pantalla recién estrenada
  // parecía rota en vez de nueva. Y si hay algo obvio que hacer, el botón va
  // acá mismo: que la persona no tenga que ir a buscarlo arriba a la derecha.
  return (
    <div className="rounded-xl border border-dashed border-linea bg-white px-6 py-14 text-center">
      <p className="text-sm font-medium text-tinta">{message}</p>
      {hint && <p className="mx-auto mt-1 max-w-sm text-sm leading-relaxed text-gris">{hint}</p>}
      {accion && (
        <div className="mt-5">
          <Button type="button" onClick={accion.onClick}>
            {accion.texto}
          </Button>
        </div>
      )}
    </div>
  )
}

const FOCUSABLES =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

export function Modal({
  open,
  onClose,
  title,
  children,
  ancho = 'md',
  sinPreguntarAlCerrar = false,
}: {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
  /** `lg` para formularios con varias columnas (una compra, una mesa): 448 px los apretaba. */
  /** `2xl` para revisar algo con su foto al lado. */
  ancho?: 'md' | 'lg' | 'xl' | '2xl'
  /**
   * Para una ventana donde lo escrito no se guarda (ver un precio): cada
   * pistoleo cuenta como escribir, y Esc preguntaba "vas a perder lo que
   * escribiste" sin que hubiera nada que perder.
   */
  sinPreguntarAlCerrar?: boolean
}) {
  const panelRef = useRef<HTMLDivElement>(null)
  const tituloId = useId()
  /**
   * EL FOCO DE ANTES SE GUARDA AL RENDERIZAR LA APERTURA, no en el efecto: el
   * efecto corre después del `autoFocus` del primer campo y guardaba ese campo,
   * que al cerrar ya no existe (ver `lib/foco-del-modal`).
   */
  const abiertoAntesRef = useRef(false)
  const focoDeAntesRef = useRef<HTMLElement | null>(null)
  focoDeAntesRef.current = focoAGuardar(
    abiertoAntesRef.current,
    open,
    typeof document === 'undefined' ? null : (document.activeElement as HTMLElement | null),
    focoDeAntesRef.current,
  )
  abiertoAntesRef.current = open
  // Por ref: casi todos los que llaman pasan una arrow nueva en cada render y
  // el efecto se rearmaría (robándole el foco a quien esté escribiendo).
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  /**
   * ¿La persona ESCRIBIÓ algo acá adentro? Se marca con los eventos reales de
   * teclado y de cambio, no comparando valores: antes se comparaba contra una
   * foto tomada al abrir, y un select que se llenaba solo un segundo después
   * (la cuenta por defecto, la primera categoría) contaba como "cambio", así
   * que "Vas a perder lo que escribiste" salía sin haber escrito nada.
   */
  const tocadoRef = useRef(false)
  const [confirmandoCierre, setConfirmandoCierre] = useState(false)
  /**
   * EL ÚLTIMO ERROR, ADENTRO DEL FORMULARIO. Cuando algo falla al guardar, el
   * aviso sale arriba de la pantalla; pero la persona está mirando el
   * formulario, y en un modal largo o en un teléfono el aviso queda lejos. Así
   * que el mismo texto se copia acá, debajo del título, y se va cuando ella
   * vuelve a escribir. No reemplaza al aviso de arriba: lo acerca.
   */
  const [errorAnclado, setErrorAnclado] = useState<string | null>(null)
  const errorRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) {
      setErrorAnclado(null)
      return
    }
    return onToast((t) => {
      if (t.tone === 'error') setErrorAnclado(t.text)
    })
  }, [open])
  useEffect(() => {
    if (errorAnclado) errorRef.current?.scrollIntoView({ block: 'nearest' })
  }, [errorAnclado])

  const sinPreguntarRef = useRef(sinPreguntarAlCerrar)
  sinPreguntarRef.current = sinPreguntarAlCerrar
  const hayCambios = useCallback((): boolean => tocadoRef.current && !sinPreguntarRef.current, [])

  /** Cierre por gesto accidental (backdrop o Esc): pregunta si hay algo escrito. */
  const intentarCerrar = useCallback(() => {
    if (hayCambios()) {
      setConfirmandoCierre(true)
      return
    }
    onCloseRef.current()
  }, [hayCambios])

  useEffect(() => {
    if (!open) {
      setConfirmandoCierre(false)
      return
    }
    const panel = panelRef.current

    tocadoRef.current = false
    // Solo lo que hace la persona: escribir o cambiar un campo con la mano.
    const marcarTocado = () => {
      tocadoRef.current = true
      setErrorAnclado(null)
    }
    panel?.addEventListener('input', marcarTocado)
    panel?.addEventListener('change', marcarTocado)

    const focusables = () =>
      Array.from(panel?.querySelectorAll<HTMLElement>(FOCUSABLES) ?? []).filter(
        (el) => el.offsetParent !== null,
      )

    // Si algo adentro ya tiene el foco (un autoFocus), se respeta. Si no, el
    // foco va al PRIMER CAMPO del formulario y no a la × de cerrar: antes un
    // Enter apenas abierto el modal lo cerraba.
    // En pantalla táctil el cursor en un campo abre el teclado encima de la
    // ficha: ahí la persona toca el campo que quiere cambiar.
    if (panel && !panel.contains(document.activeElement)) {
      const f = focusables()
      const conTeclado = hayTecladoFisico(window.matchMedia?.bind(window))
      const primerCampo = f.find((el) => el.matches('input, select, textarea') && !el.matches('[type=checkbox], [type=radio]'))
      if (!enfocarPrimerCampoAlAbrir(conTeclado)) panel.focus()
      else (primerCampo ?? f.find((el) => el.getAttribute('aria-label') !== 'Cerrar') ?? panel).focus()
    }

    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        // Frena el atajo global del POS: acá Esc cierra el modal, nada más.
        e.stopPropagation()
        intentarCerrar()
        return
      }
      if (e.key !== 'Tab') return
      const f = focusables()
      if (f.length === 0) {
        e.preventDefault()
        return
      }
      const primero = f[0]
      const ultimo = f[f.length - 1]
      const activo = document.activeElement
      const afuera = !panel?.contains(activo)
      if (e.shiftKey && (activo === primero || afuera)) {
        e.preventDefault()
        ultimo.focus()
      } else if (!e.shiftKey && (activo === ultimo || afuera)) {
        e.preventDefault()
        primero.focus()
      }
    }

    document.addEventListener('keydown', onKey)
    const overflowPrevio = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      panel?.removeEventListener('input', marcarTocado)
      panel?.removeEventListener('change', marcarTocado)
      document.body.style.overflow = overflowPrevio
      focoParaDevolver(focoDeAntesRef.current, (el) => panel?.contains(el) ?? false)?.focus?.()
    }
  }, [open, intentarCerrar])

  if (!open) return null
  return (
    <div
      className="anim-velo fixed inset-0 z-50 grid place-items-center bg-tinta/20 p-4 backdrop-blur-[2px]"
      onClick={intentarCerrar}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={tituloId}
        tabIndex={-1}
        className={`anim-panel max-h-full w-full overflow-y-auto rounded-2xl border border-linea bg-white p-6 shadow-[0_16px_48px_rgba(26,34,49,.14)] outline-none ${
          ancho === '2xl' ? 'max-w-6xl' : ancho === 'xl' ? 'max-w-4xl' : ancho === 'lg' ? 'max-w-2xl' : 'max-w-md'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 id={tituloId} className="text-base font-medium">
            {title}
          </h2>
          {/* La × es intención explícita de cerrar: no pregunta. El click afuera
              y Esc sí, porque son los gestos que se disparan sin querer. */}
          <button
            onClick={onClose}
            aria-label="Cerrar"
            className="-mr-2 -mt-2 grid h-11 w-11 place-items-center rounded-lg text-2xl text-gris transition-colors hover:bg-bgsoft hover:text-tinta"
          >
            ×
          </button>
        </div>

        {errorAnclado && (
          <div
            ref={errorRef}
            role="alert"
            className="mb-4 flex items-start gap-3 rounded-lg border border-errorlinea bg-errorbg px-3 py-2.5 text-sm text-error"
          >
            <span className="min-w-0 flex-1 break-words">{errorAnclado}</span>
            <button
              type="button"
              onClick={() => setErrorAnclado(null)}
              aria-label="Cerrar el aviso"
              className="-mr-1 -mt-1 grid h-8 w-8 shrink-0 place-items-center rounded-full text-current opacity-70 hover:opacity-100"
            >
              ×
            </button>
          </div>
        )}

        {confirmandoCierre && (
          <div className="mb-4 rounded-lg border border-alertalinea bg-alertabg p-3">
            <p className="text-sm text-alerta">
              Vas a perder lo que escribiste. ¿Cerrar igual?
            </p>
            <div className="mt-2 flex gap-2">
              <Button variant="ghost" onClick={() => setConfirmandoCierre(false)}>
                Seguir editando
              </Button>
              <Button variant="danger" onClick={onClose}>
                Cerrar sin guardar
              </Button>
            </div>
          </div>
        )}

        {children}
      </div>
    </div>
  )
}

export function Select({
  className = '',
  children,
  ...props
}: InputHTMLAttributes<HTMLSelectElement> & { children: ReactNode }) {
  return (
    <select
      className={`min-h-11 w-full rounded-lg border border-linea bg-white px-3 py-2 text-sm transition-colors hover:border-grisclaro focus:border-acento ${className}`}
      {...props}
    >
      {children}
    </select>
  )
}
