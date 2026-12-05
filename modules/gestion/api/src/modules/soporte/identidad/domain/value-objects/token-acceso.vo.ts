import { ValueObject } from "@shared/domain/value-object";

interface TokenAccesoProps { 
    usuarioId: string;
    tenantId: string; 
    esAdmin: boolean; 
    modulos: string[]; 
    /** En qué local trabaja. `null` = todos los locales (el admin). */
    sucursalId?: string | null;
    /**
     * Todos los locales donde trabaja, el principal primero (24-10-2026).
     * Vacío o ausente: uno solo, o todos si no tiene principal.
     */
    locales?: string[];
}

export class TokenAcceso extends ValueObject<TokenAccesoProps> {
    private constructor(props: TokenAccesoProps){
        super(props);

    }
    static crear(props: TokenAccesoProps):TokenAcceso{ 
        return new TokenAcceso({
            usuarioId: props.usuarioId, 
            tenantId: props.tenantId,
            esAdmin: props.esAdmin,
            modulos: [...props.modulos],
            sucursalId: props.sucursalId ?? null,
            locales: [...(props.locales ?? [])],
        });
    }

    get usuarioId(): string { return this.props.usuarioId}
    get tenantId(): string { return this.props.tenantId;}
    get esAdmin(): boolean{return this.props.esAdmin;}
    get modulos(): string[] { return[...this.props.modulos];}
    get sucursalId(): string | null { return this.props.sucursalId ?? null;}
    get locales(): string[] { return [...(this.props.locales ?? [])]; }

}