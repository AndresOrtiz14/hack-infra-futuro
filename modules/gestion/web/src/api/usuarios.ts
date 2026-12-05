import { http, pedirSesionNueva } from './client'

export interface Usuario {
  id: string
  username: string
  nombre: string | null
  email: string | null
  esAdmin: boolean
  /**
   * Quien creó el negocio: su clave, su rol, su correo y su usuario de entrada
   * los cambia solo él. Opcional: el servidor de antes no lo manda.
   */
  esDueno?: boolean
  activo: boolean
  modulosPermitidos: string[]
  /** Su porcentaje de comisión sobre lo cobrado. `null` = no gana comisión. */
  comisionPorcentaje?: number | null
  /**
   * El local donde trabaja. `null` = todos (el administrador) o, para quien no
   * lo es, que todavía no se le asignó uno y trabaja en el local principal.
   */
  sucursalId?: string | null
  /** Los otros locales donde también trabaja (24-10-2026). Opcional: el servidor de antes no lo manda. */
  otrosLocales?: string[]
}

/**
 * Alguien a quien se le dio Fiado al desplegar porque ya fiaba desde el
 * mostrador (ver `lib/aviso-de-fiado`). El permiso lo sigue manejando el dueño.
 */
export interface FiadoPorCostumbre {
  usuarioId: string
  nombre: string
  otorgadoEl: string
}

export interface CrearUsuarioInput {
  username: string
  password: string
  nombre?: string
  email?: string | null
  esAdmin?: boolean
  /**
   * Las claves de módulo con que nace. Sin esto el servidor lo crea sin acceso
   * a nada. Tienen que existir en el catálogo: una desconocida hace fallar la
   * creación entera (`RegistrarUsuarioDto.modulos`).
   */
  modulos?: string[]
  /** El local donde trabaja. `null` = todos, solo para administradores si hay más de un local. */
  sucursalId?: string | null
  /** Los otros locales donde también trabaja; elige en cuál al entrar (24-10-2026). */
  otrosLocales?: string[]
}

export const usuariosApi = {
  listar: () => http.get<Usuario[]>('/usuarios'),
  /** Las lecciones de Aprende a usarlo que vio la persona de la sesión (19-10-2026). */
  misLecciones: () => http.get<string[]>('/usuarios/mis-lecciones'),
  anotarLeccion: (parte: string) => http.post<string[]>('/usuarios/mis-lecciones', { parte }),
  /**
   * A quién se le dio Fiado porque ya fiaba. Un servidor que todavía no conoce
   * la ruta contesta 404: eso es "nadie", no un error que mostrar.
   */
  fiadoPorCostumbre: () =>
    http.get<FiadoPorCostumbre[]>('/usuarios/fiado-por-costumbre').catch(() => [] as FiadoPorCostumbre[]),
  crear: (input: CrearUsuarioInput) => http.post<{ id: string }>('/usuarios', input),
  activar: (id: string) => http.patch(`/usuarios/${id}/activar`),
  desactivar: (id: string) => http.patch(`/usuarios/${id}/desactivar`),
  promover: (id: string) => http.patch(`/usuarios/${id}/promover`),
  degradar: (id: string) => http.patch(`/usuarios/${id}/degradar`),
  /** El backend rechaza una lista vacía, así que solo se llama con cambios. */
  otorgarModulos: (id: string, modulos: string[]) =>
    http.patch(`/usuarios/${id}/otorgar-modulos`, { modulos }),
  revocarModulos: (id: string, modulos: string[]) =>
    http.patch(`/usuarios/${id}/revocar-modulos`, { modulos }),
  /**
   * RESETEO que hace el dueño sobre otro usuario: por eso no pide la anterior.
   * Contraseña en texto plano; el servidor la hashea, igual que al crear.
   */
  cambiarPassword: (id: string, password: string) =>
    http.patch(`/usuarios/${id}/password`, { password }),
  /**
   * La propia contraseña, que puede cambiar CUALQUIER usuario (también el
   * cajero, que no es administrador). Pide la actual: una sesión dejada abierta
   * en el mostrador no puede alcanzar para quedarse con la cuenta de alguien.
   *
   * Al cambiarla, el servidor corta en el acto TODAS las sesiones de esa
   * persona (quien tenía la clave vieja queda afuera), también la de este
   * equipo, y le devuelve una nueva. `pedirSesionNueva` la guarda antes de
   * dejar salir cualquier otro pedido, para que ninguno vaya con la vieja y
   * cierre la sesión. Dice si las otras quedaron cerradas: un servidor de antes
   * no manda la sesión y no cierra nada.
   */
  cambiarMiPassword: async (
    passwordActual: string,
    passwordNueva: string,
  ): Promise<{ otrasSesionesCerradas: boolean }> => {
    const { guardada } = await pedirSesionNueva('/usuarios/mi-password', {
      method: 'PATCH',
      body: JSON.stringify({ passwordActual, passwordNueva }),
    })
    return { otrasSesionesCerradas: guardada }
  },
  /**
   * Corrige nombre, usuario de entrada, correo y local. Lo que no viene, no se
   * toca.
   *
   * CAMBIAR EL LOCAL CORTA LAS SESIONES de esa persona. Si el administrador se
   * cambia el local a sí mismo (`esElMismo`), el servidor le devuelve una sesión
   * nueva y va por `pedirSesionNueva`, igual que el cambio de la clave propia:
   * sin eso, el siguiente pedido salía con la sesión cortada y lo sacaba.
   */
  corregir: async (
    id: string,
    cambios: {
      nombre?: string
      username?: string
      email?: string | null
      /** Su comisión sobre lo COBRADO. `null` la saca. */
      comisionPorcentaje?: number | null
      sucursalId?: string | null
      /** Los otros locales donde también trabaja (24-10-2026). */
      otrosLocales?: string[]
    },
    opciones: { esElMismo?: boolean } = {},
  ): Promise<void> => {
    if (opciones.esElMismo === true && (cambios.sucursalId !== undefined || cambios.otrosLocales !== undefined)) {
      await pedirSesionNueva(`/usuarios/${id}`, { method: 'PATCH', body: JSON.stringify(cambios) })
      return
    }
    await http.patch(`/usuarios/${id}`, cambios)
  },
}

/**
 * Los módulos que el admin puede repartir, con el nombre que ve el comerciante.
 * Espeja el catálogo cerrado del backend (`modulo-sistema.vo.ts`): si aparece
 * uno nuevo allá, hay que agregarlo acá o no se va a poder otorgar.
 */
/**
 * Los módulos que se le pueden repartir a una persona.
 *
 * Se leen del CATÁLOGO del backend, no de una lista propia: la lista de acá
 * mostraba 10 de las 15 claves que existían, así que cinco módulos no se podían
 * otorgar desde ninguna pantalla. Ahora un módulo nuevo aparece solo.
 */
export async function modulosOtorgables(): Promise<
  { clave: string; label: string; ayuda: string }[]
> {
  const categorias = await http.get<
    { modulos: { clave: string; nombre: string; descripcion: string }[] }[]
  >('/configuracion/modulos')
  const vistos = new Set<string>()
  const modulos: { clave: string; label: string; ayuda: string }[] = []
  for (const categoria of categorias) {
    for (const m of categoria.modulos) {
      // Un módulo puede estar en varias categorías (la merma sirve a panadería
      // y verdulería): en esta pantalla va una sola vez.
      if (vistos.has(m.clave)) continue
      vistos.add(m.clave)
      modulos.push({ clave: m.clave, label: m.nombre, ayuda: m.descripcion })
    }
  }
  return modulos
}


/*
 * LOS CÓDIGOS DE INVITACIÓN NO ESTÁN, A PROPÓSITO.
 *
 * La idea era buena: que la persona entre sola con un código, en vez de que el
 * dueño le dicte la clave por teléfono y termine anotada en un papel al lado de
 * la caja. Y el backend tiene el endpoint para crearlos.
 *
 * Lo que NO existe en ningún lado es dónde canjearlos. Se buscó en los dos
 * repos el 30-08: la pantalla de registro no los pide, ningún caso de uso los
 * consume, y el endpoint de canje no lo llama nadie. La entidad del backend
 * dice de dónde venía la idea: "llave de registro para la cohorte Biobío".
 *
 * Con la mitad que falta, la función hacía lo contrario de lo que prometía: el
 * dueño generaba el código, se lo pasaba a su garzón, el garzón no tenía dónde
 * meterlo, y terminaban dictando la clave por teléfono igual.
 *
 * El backend queda intacto. Cuando exista la pantalla de "entra con tu código",
 * esto vuelve en tres líneas.
 */
