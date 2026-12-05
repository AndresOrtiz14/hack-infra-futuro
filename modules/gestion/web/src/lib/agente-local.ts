/**
 * EL AGENTE DEL COMPUTADOR DE LA CAJA (29-10-2026, traído del restaurant).
 *
 * Getnet en modo integrado solo se deja hablar desde el wifi del local, y
 * Transbank POS Integrado va por el cable al computador: el servidor no llega
 * a ninguna de las dos. Las habla un programa chico instalado en el computador
 * de la caja, el agente (el mismo del restaurant), que escucha en
 * http://localhost:7772 y pide un token en cada pedido.
 *
 * Este módulo es lo que la pantalla sabe del agente: dónde está, su token (se
 * saca con el código de seis números que muestra el computador al instalarlo),
 * y cómo pedirle un cobro, preguntar cómo va, cancelarlo y probar la máquina.
 * Cuando un cobro termina, el agente lo firma con una llave que nunca sale de
 * él; la pantalla le lleva esa constancia al servidor, que solo cree lo
 * firmado.
 *
 * El token y la dirección son de ESTE aparato (localStorage): cada computador
 * de caja se empareja con su agente.
 */

export const AGENTE_POR_DEFECTO = 'http://localhost:7772'
const K_AGENTE = 'gestio.agente'
const K_TOKEN = 'gestio.agente.token'
/** Cuánto se espera al agente: está en el mismo computador o en la red del local. */
const ESPERA_MS = 4_000

/** De dónde se baja el instalador del agente: el mismo que usa el restaurant. */
export const INSTALADOR_DEL_AGENTE = 'https://restaurant.higestio.com/agente/instalar.ps1'

/** Las máquinas que cobran por el agente: Getnet por el wifi y Transbank por el cable. */
export type MarcaPorElAgente = 'getnet' | 'transbank'

export function esMarcaPorElAgente(proveedor: string | null | undefined): proveedor is MarcaPorElAgente {
  return proveedor === 'getnet' || proveedor === 'transbank'
}

/** Un cobro con la máquina de tarjetas, como lo cuenta el agente. */
export interface CobroEnElAgente {
  idCobro: string
  estado: 'en_maquina' | 'aprobado' | 'rechazado' | 'cancelado' | 'dudoso'
  monto: number
  /** Lo que muestra la máquina mientras tanto ("Ingresando la clave"). */
  aviso?: string
  mensaje?: string
  /** La constancia firmada, cuando terminó: va al servidor sin tocarla. */
  firmado?: string
  firma?: string
}

/** Lo que el agente dice de sí mismo: con su llave pública, el servidor revisa sus firmas. */
export interface IdentidadDelAgente {
  id: string | null
  llaveCobros: string | null
  version: string | null
}

/** El agente no hizo lo pedido. `sinRespuesta`: no contestó (no llegó al computador). El mensaje es para la persona. */
export class AgenteNoContesta extends Error {
  readonly sinRespuesta: boolean

  constructor(message: string, sinRespuesta: boolean) {
    super(message)
    this.sinRespuesta = sinRespuesta
  }
}

/** Dónde guarda el aparato su agente. Se inyecta en las pruebas. */
export interface AlmacenDelAgente {
  leer(clave: string): string | null
  escribir(clave: string, valor: string): void
}

function delNavegador(): AlmacenDelAgente {
  return {
    leer: (clave) => {
      try {
        return localStorage.getItem(clave)
      } catch {
        return null
      }
    },
    escribir: (clave, valor) => {
      try {
        localStorage.setItem(clave, valor)
      } catch {
        /* sin almacenamiento: el aparato queda sin emparejar */
      }
    },
  }
}

export class AgenteLocal {
  private readonly almacen: AlmacenDelAgente
  private readonly pedirAfuera: typeof fetch

  constructor(almacen: AlmacenDelAgente = delNavegador(), pedirAfuera: typeof fetch = (...a) => fetch(...a)) {
    this.almacen = almacen
    this.pedirAfuera = pedirAfuera
  }

  /** La dirección del agente para ESTE aparato. Casi siempre el mismo computador. */
  get url(): string {
    return (this.almacen.leer(K_AGENTE) ?? AGENTE_POR_DEFECTO).replace(/\/+$/, '')
  }

  get token(): string {
    return this.almacen.leer(K_TOKEN) ?? ''
  }

  /** Este aparato ya tiene un token del agente. */
  get emparejado(): boolean {
    return this.token !== ''
  }

  /**
   * EMPAREJAR ESTE APARATO con el código de seis números que muestra el
   * computador del agente al instalarlo (o que saca otro aparato ya
   * emparejado). Devuelve la identidad del agente, con su llave de cobros.
   */
  async emparejar(codigoEscrito: string, direccion: string = AGENTE_POR_DEFECTO): Promise<IdentidadDelAgente> {
    const base = normalizarDireccionDelAgente(direccion)
    const codigo = limpiarCodigo(codigoEscrito)
    if (!codigo) throw new AgenteNoContesta('El código son los seis números que muestra el computador del agente.', false)
    let res: Response
    try {
      res = await this.pedir('/emparejar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ codigo }) }, { base, sinToken: true })
    } catch {
      throw new AgenteNoContesta(
        `El agente no contesta en ${base}. Revisa que esté instalado en este computador y que el computador esté prendido.`,
        true,
      )
    }
    const cuerpo = (await res.json().catch(() => ({}))) as { token?: unknown; error?: unknown }
    if (!res.ok || typeof cuerpo.token !== 'string') {
      const error = typeof cuerpo.error === 'string' && cuerpo.error ? cuerpo.error : `El agente contestó ${res.status}`
      throw new AgenteNoContesta(conPunto(error), false)
    }
    this.almacen.escribir(K_TOKEN, cuerpo.token)
    this.almacen.escribir(K_AGENTE, base)
    return this.identidad()
  }

  /** Quién es el agente. Lanza si no contesta o no deja entrar a este aparato. */
  async identidad(): Promise<IdentidadDelAgente> {
    const cuerpo = (await this.leer(await this.intentar('/identidad'))) as { id?: unknown; llaveCobros?: unknown; version?: unknown }
    return {
      id: typeof cuerpo.id === 'string' ? cuerpo.id : null,
      llaveCobros: typeof cuerpo.llaveCobros === 'string' ? cuerpo.llaveCobros : null,
      version: typeof cuerpo.version === 'string' ? cuerpo.version : null,
    }
  }

  /**
   * Le pide el cobro a la máquina, y vuelve en el acto: cómo va se pregunta
   * con `cobro`. Repetirlo con el mismo id devuelve el mismo cobro, no cobra
   * dos veces.
   */
  async cobrar(pedido: { idCobro: string; marca: MarcaPorElAgente; direccion: string; monto: number }): Promise<CobroEnElAgente> {
    const cuerpo = JSON.stringify({ idCobro: pedido.idCobro, maquina: { marca: pedido.marca, direccion: pedido.direccion }, monto: pedido.monto })
    return this.leerCobro(await this.intentar('/cobrar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: cuerpo }))
  }

  /** Cómo va un cobro en el agente. `null` si el agente no lo tiene: nunca le llegó. */
  async cobro(idCobro: string): Promise<CobroEnElAgente | null> {
    const res = await this.intentar(`/cobros/${encodeURIComponent(idCobro)}`)
    if (res.status === 404) return null
    return this.leerCobro(res)
  }

  /**
   * Le pide a la máquina que suelte el cobro. Getnet solo antes de la clave;
   * Transbank nunca (se cancela en la máquina): ahí `pudo` es false y el
   * mensaje lo dice.
   */
  async cancelar(idCobro: string): Promise<{ pudo: boolean; mensaje: string | null; loTiene: boolean }> {
    const res = await this.intentar(`/cobros/${encodeURIComponent(idCobro)}/cancelar`, { method: 'POST' })
    if (res.ok) return { pudo: true, mensaje: null, loTiene: true }
    const cuerpo = (await res.json().catch(() => ({}))) as { error?: string }
    // 404: el agente nunca tuvo el cobro, así que la máquina tampoco.
    return { pudo: false, mensaje: cuerpo.error ?? null, loTiene: res.status !== 404 }
  }

  /** "Ya se cobró" con un cobro que la máquina no alcanzó a contar: el agente le pide su último comprobante. */
  async revisar(idCobro: string): Promise<CobroEnElAgente | null> {
    const res = await this.intentar(`/cobros/${encodeURIComponent(idCobro)}/revisar`, { method: 'POST' })
    if (res.status === 404) return null
    return this.leerCobro(res)
  }

  /** Si la máquina contesta y está en modo integrado. No cobra nada. */
  async probar(marca: MarcaPorElAgente, direccion: string): Promise<{ ok: boolean; detalle: string }> {
    let res: Response
    try {
      res = await this.intentar('/maquinas/probar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ marca, direccion }) })
    } catch (e) {
      return { ok: false, detalle: e instanceof Error ? e.message : 'El agente no contesta.' }
    }
    const cuerpo = (await res.json().catch(() => ({}))) as { ok?: boolean; detalle?: string; error?: string }
    if (res.status === 404) return { ok: false, detalle: 'El agente de este computador no cobra con máquina de tarjetas: actualízalo.' }
    return { ok: cuerpo.ok === true, detalle: cuerpo.detalle ?? cuerpo.error ?? `El agente contestó ${res.status}` }
  }

  /** Los puertos del computador, para elegir el de la máquina Transbank. `null` si el agente no contesta. */
  async puertos(): Promise<string[] | null> {
    try {
      const res = await this.intentar('/maquinas/puertos')
      if (!res.ok) return null
      const cuerpo = (await res.json()) as { puertos?: unknown }
      return Array.isArray(cuerpo.puertos) ? cuerpo.puertos.filter((p): p is string => typeof p === 'string') : null
    } catch {
      return null
    }
  }

  /** Un pedido con token; si el agente no contesta, lanza `AgenteNoContesta` con qué revisar. */
  private async intentar(ruta: string, init: RequestInit = {}): Promise<Response> {
    let res: Response
    try {
      res = await this.pedir(ruta, init)
    } catch {
      throw new AgenteNoContesta(`El agente no contesta en ${this.url}. Revisa que el computador de la caja esté prendido y con el agente instalado.`, true)
    }
    if (res.status === 401) {
      throw new AgenteNoContesta('Este aparato no está emparejado con el agente: emparéjalo en Configuración, Máquinas.', false)
    }
    return res
  }

  private async leer(res: Response): Promise<unknown> {
    const cuerpo = (await res.json().catch(() => ({}))) as { error?: string }
    if (!res.ok) throw new AgenteNoContesta(conPunto(cuerpo.error ?? `El agente contestó ${res.status}`), false)
    return cuerpo
  }

  private async leerCobro(res: Response): Promise<CobroEnElAgente> {
    const cuerpo = (await this.leer(res)) as Partial<CobroEnElAgente>
    if (typeof cuerpo.idCobro !== 'string' || typeof cuerpo.estado !== 'string') {
      throw new AgenteNoContesta('El agente de este computador no cobra con máquina de tarjetas: actualízalo.', false)
    }
    return cuerpo as CobroEnElAgente
  }

  private pedir(ruta: string, init: RequestInit = {}, { base = this.url, sinToken = false }: { base?: string; sinToken?: boolean } = {}): Promise<Response> {
    const headers = new Headers(init.headers)
    if (this.token && !sinToken) headers.set('X-Agente-Token', this.token)
    const control = new AbortController()
    const reloj = setTimeout(() => control.abort(), ESPERA_MS)
    // `targetAddressSpace` le dice a Chrome a qué red va el pedido (Local
    // Network Access): así una página en internet puede llegarle al agente.
    // Tiene que decir la verdad: el agente en este mismo equipo es "loopback".
    const opciones = { ...init, headers, signal: control.signal, targetAddressSpace: espacioDe(base) } as RequestInit
    return this.pedirAfuera(`${base}${ruta}`, opciones).finally(() => clearTimeout(reloj))
  }
}

/** Una dirección escrita a mano, con el http y el puerto de siempre si faltan. */
export function normalizarDireccionDelAgente(valor: string): string {
  const limpia = valor.trim().replace(/\/+$/, '')
  if (!limpia) return AGENTE_POR_DEFECTO
  if (/^https?:\/\//i.test(limpia)) return limpia
  return /:\d+$/.test(limpia) ? `http://${limpia}` : `http://${limpia}:7772`
}

/** Los seis números del código, aunque vengan con espacios o guiones. */
export function limpiarCodigo(texto: string): string | null {
  const limpio = texto.replace(/[\s.-]/g, '')
  return /^\d{6}$/.test(limpio) ? limpio : null
}

export function espacioDe(url: string): 'loopback' | 'local' {
  try {
    const host = new URL(url).hostname.replace(/^\[|\]$/g, '')
    if (host === 'localhost' || host === '::1' || host.startsWith('127.')) return 'loopback'
  } catch {
    /* una dirección mal escrita cae como local, y el pedido fallará igual */
  }
  return 'local'
}

/**
 * La línea que instala el agente en el computador de la caja, para pegar en
 * PowerShell. Lleva la dirección de este negocio: el agente solo atiende a las
 * páginas que se le dicen al instalarlo.
 */
export function comandoDeInstalacion(origen: string): string {
  return `$env:HIGESTIO_AGENTE_ORIGEN = '${origen}'; irm ${INSTALADOR_DEL_AGENTE} | iex`
}

function conPunto(texto: string): string {
  return /[.!?]$/.test(texto) ? texto : `${texto}.`
}

/** El agente de este aparato. */
export const agenteLocal = new AgenteLocal()
