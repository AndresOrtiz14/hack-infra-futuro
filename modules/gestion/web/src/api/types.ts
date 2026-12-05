export interface LoginResponse {
  accessToken: string
  refreshToken: string
}

export interface Me {
  usuarioId: string
  tenantId: string
  esAdmin: boolean
  modulos: string[]
  /**
   * El correo del propio usuario y si ya lo confirmó (PRD del onboarding,
   * O1-RF3). Opcionales a propósito: un backend anterior no los manda, y sin
   * ellos no se muestra el aviso de confirmar el correo.
   */
  correo?: string | null
  correoConfirmado?: boolean
  /**
   * El nombre de la persona, para saludarla en el Resumen (04-11-2026). `null`
   * si no tiene uno cargado; opcional porque un backend anterior no lo manda.
   */
  nombre?: string | null
}
