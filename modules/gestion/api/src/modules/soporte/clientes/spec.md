# Módulo clientes

> **Clasificación estratégica:** soporte — le sirve al núcleo, pero no emite
> nada ante el SII. Se puede cambiar sin tocar lo que responde ante el Estado.

## Propósito

Administrar el directorio de clientes (empresas y personas) con los que opera el tenant, almacenando su información comercial, de contacto y **tributaria** (RUT, Razón Social, Giro, Comuna, Dirección).

Este módulo es una dependencia crítica del módulo de `ventas`. Para poder emitir facturas legales (DTE 33), el SII exige datos tributarios completos del receptor. `clientes` provee un servicio síncrono para que `ventas` consulte y arme el `ReceptorFiscal` al momento de facturar.

## Lenguaje ubicuo

| Término | Definición |
|---|---|
| Cliente | Entidad o persona a la que se le vende. Agregado raíz. |
| Consumidor Final | Entidad genérica (sin RUT real) que agrupa las ventas de mostrador (boletas). No es un registro en la base de datos, es un concepto que `ventas` maneja para casos anónimos. |
| Datos Tributarios | Información fiscal estricta exigida por el SII para facturar: RUT, Razón Social, Giro, Comuna, Dirección. |
| Datos de Contacto | Email y Teléfono (opcionales). |

## Agregados y entidades

```
Cliente (AggregateRoot)
├─ rut: Rut (UniqueEntityId derivado o independiente, el dominio exige que el RUT sea único por tenant)
├─ razonSocial: string
├─ nombreFantasia: string | null
├─ giro: string | null              <-- Crítico para facturación
├─ direccion: string | null         <-- Crítico para facturación
├─ comuna: string | null            <-- Crítico para facturación
├─ email: Email | null
├─ telefono: string | null
└─ activo: boolean
```

- **Nota:** Todos los campos de datos tributarios (`giro`, `direccion`, `comuna`) son obligatorios si se pretende que el cliente sea sujeto de Factura. El dominio los modela como `string | null` para admitir el alta rápida de clientes de boleta, pero provee un método `esAptoParaFactura()` que valida su completitud.

## Invariantes y reglas de negocio

- **RN-01** — **Unicidad de RUT**: Un cliente es único por su RUT dentro de un tenant. No pueden existir dos clientes con el mismo RUT.
- **RN-03** — **Razón Social obligatoria**: Siempre que haya RUT, debe haber Razón Social.
- **RN-05** — **Baja lógica (Soft Delete)**: Desactivar un cliente le impide participar en nuevas ventas, pero conserva su historial (no se elimina físicamente).
- **RN-10 (Completitud Tributaria)**: Un cliente es "apto para factura" solo si posee RUT válido, razón social, giro, dirección y comuna. Si un cliente se da de alta para emitir factura y le falta un dato, la aplicación lo rechazará (`DatosTributariosIncompletosException`).

## Eventos de dominio

| Evento | Payload | Consumidores |
|---|---|---|
| `cliente.creado` | `aggregateId`, `rut`, `razonSocial` | Tesorería (para cuenta corriente) |
| `cliente.actualizado` | `aggregateId` | Catálogo (por si tiene reglas de precio especiales) |
| `cliente.desactivado` | `aggregateId` | Ventas (para bloquear nuevos borradores) |

## Puertos y Servicios (Exportados a otros módulos)

- **`ConsultaFiscalClienteService`** (Implementación de `ConsultaFiscalClientePort` requerido por `ventas`):
  - Recibe un `clienteId`.
  - Busca el cliente.
  - Verifica completitud (`esAptoParaFactura()`).
  - Devuelve un DTO síncrono con `{ rut, razonSocial, giro, direccion, comuna }` para que ventas ensamble su `ReceptorFiscal` y lo congele en el DTE.

## Casos de uso

- **Alta de Cliente**: Crear un nuevo cliente (básico o con datos tributarios completos).
- **Actualizar Datos Tributarios**: Completar giro/comuna para habilitarlo para facturación.
- **Desactivar / Activar Cliente**.

## Decisiones consolidadas (Antiguas PA resueltas)

- **Datos Fiscales Gated Resueltos**: Se incorporan `giro`, `direccion` y `comuna` explícitamente al agregado `Cliente`.
- **Interoperabilidad `ventas`↔`clientes`**: Se resuelve de forma síncrona mediante inyección de dependencias a nivel aplicación. Ventas no duplica los datos tributarios antes de facturar, sino que los "congela" en el instante de la emisión consultándolos a clientes.
