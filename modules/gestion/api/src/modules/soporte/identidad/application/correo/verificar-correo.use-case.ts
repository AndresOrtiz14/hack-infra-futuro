import { UniqueEntityId } from "@shared/domain/unique-entity-id";
import { TokenDeCorreo } from "../../domain/entities/token-de-correo.entity";
import { TokenDeCorreoRepository } from "../../domain/repositories/token-de-correo.repository";
import { UsuarioRepository } from "../../domain/repositories/usuario.repository";
import { EnlaceYaNoSirveException } from '../../identidad.exceptions';
import { ContextoDeNegocioPort } from "../ports/contexto-de-negocio.port";

/**
 * CONFIRMAR QUE EL CORREO ES SUYO, con el enlace que le llegó.
 *
 * No desbloquea nada del sistema: el comerciante ya estaba vendiendo. Lo que
 * habilita es poder recuperar la contraseña por correo el día que la olvide.
 */
export class VerificarCorreoUseCase {
  constructor(
    private readonly usuarios: UsuarioRepository,
    private readonly tokens: TokenDeCorreoRepository,
    private readonly contexto: ContextoDeNegocioPort,
  ) {}

  async execute(
    token: string,
    ahora: Date = new Date(),
  ): Promise<{ email: string | null }> {
    // Igual que al cambiar la clave: el token se busca entre TODOS (quien abre
    // el enlace no tiene sesión) y recién con él en la mano se sabe de qué
    // negocio es. Todo lo que toca repositorios va adentro de ese contexto.
    const guardado = await this.tokens.buscarPorHash(
      TokenDeCorreo.hashear(token),
    );
    if (guardado === null || guardado.token.uso !== "verificar_correo") {
      throw new EnlaceYaNoSirveException("el enlace no es válido");
    }
    return this.contexto.enElNegocio(guardado.tenantId, async () => {
      const usuario = await this.usuarios.buscarPorId(
        UniqueEntityId.desde(guardado.token.usuarioId),
      );
      if (usuario === null) {
        throw new EnlaceYaNoSirveException("el enlace no es válido");
      }

      // YA CONFIRMADO ES UN ÉXITO, no un error. Hay clientes de correo que abren
      // los enlaces solos para revisarlos, así que cuando la persona hace click
      // el token ya está usado. Decirle "el enlace no sirve" cuando su correo
      // quedó confirmado sería mentirle y mandarla a pedir otro.
      if (usuario.emailVerificadoEl !== null) {
        return { email: usuario.email?.valor ?? null };
      }
      // EL ENLACE CONFIRMA EL CORREO PARA EL QUE SE PIDIÓ, Y NINGUNO MÁS
      // (29-11-2026, #150 de la lista). Antes no recordaba a qué correo se
      // mandó: alguien se registraba con su correo, recibía el enlace, se
      // cambiaba el correo por el de otra persona y abría el enlace viejo, y
      // quedaba confirmado un correo que no era suyo. Los enlaces de antes de
      // este cambio no saben para qué correo eran: se pide otro desde adentro.
      const correo = guardado.token.correo;
      if (correo === null || !guardado.token.esParaElCorreo(usuario.email?.valor)) {
        throw new EnlaceYaNoSirveException(
          "el enlace era para otro correo. Pide uno nuevo desde el aviso de confirmar tu correo",
        );
      }
      if (!guardado.token.usar(ahora)) {
        throw new EnlaceYaNoSirveException("el enlace ya se usó o se venció");
      }
      await this.tokens.guardar(guardado.token);
      // En un solo paso y solo si sigue siendo ese correo: si se lo cambiaron
      // mientras tanto, no se confirma el nuevo.
      if (!(await this.usuarios.confirmarCorreoSiSigueSiendo(usuario.id, correo, ahora))) {
        throw new EnlaceYaNoSirveException(
          "el enlace era para otro correo. Pide uno nuevo desde el aviso de confirmar tu correo",
        );
      }
      return { email: correo };
    });
  }
}
