# GESTIO — Especificación Global del Sistema

**SaaS ERP para pymes chilenas** enfocado en ventas, cobros, inventario, compras y emisión de documentos tributarios electrónicos (DTE) ante el SII. Diseñado bajo Arquitectura Hexagonal y Domain-Driven Design (DDD).

## 1. Visión Arquitectónica

El sistema se compone de **12 contextos delimitados (bounded contexts)** más un **Shared Kernel**, organizados en capas según su nivel estratégico:

*   **Core (Núcleo):** Ventas, Fiscal. Aquí reside el mayor valor de negocio (el motor transaccional y tributario).
*   **Soporte:** Tenancy, Identidad, Clientes, Catálogo, Inventario, Tesorería, Compras, Despacho. Proveen funcionalidad esencial que respalda al Core.
*   **Genérico:** Notificaciones. Infraestructura de avisos consumida por los demás.

El sistema sigue reglas estrictas:
*   **Dominio agnóstico:** La capa `domain` no tiene dependencias a frameworks externos (ni NestJS, ni TypeORM).
*   **Aislamiento de bases de datos:** Aunque temporalmente conviven en un solo esquema físico PostgreSQL, el diseño lógico impone fronteras estrictas. Los módulos **no comparten tablas ni importan entidades de otros módulos**. Se comunican por ID y por Eventos de Dominio.
*   **Comunicación asíncrona por eventos:** La coreografía del sistema ocurre a través de un `DomainEventBus` que transporta eventos (ej. `comprobante.emitido`, `cobro.registrado`).
*   **Capa Web excluida del dominio:** Todo lo relacionado a HTTP, Swagger, Controladores y Vistas (Nunjucks) vive fuera del alcance de estas especificaciones modulares.

## 2. Decisiones Clave y Resoluciones

*   **Identidad Tributaria:** Se resuelve la deuda de datos del receptor. El módulo `clientes` incorporará `giro` y `comuna` para emitir DTEs válidos, solucionando el bloqueo de las facturas (gated).
*   **Unicidad del Emisor:** Se modela explícitamente un único emisor por tenant para resolver la incertidumbre de emisión de CAF y Certificados.
*   **Referencia SII (CodRef):** Se incorpora el `CodRef` (1=anula, 2=corrige texto, 3=corrige montos) obligatorio para Notas de Crédito y Débito en el módulo `ventas`.
*   **Correlativo vs. Folio:** Se modelan como entidades/conceptos separados en todos los documentos (Ventas, Remitos). El `correlativo` es el número interno de control de GESTIO. El `folio` es el número tributario asignado por el SII al autorizarse el DTE. Ambos coexistirán y se persistirán por separado.
*   **Auth Diferida:** El sistema funcionará asumiendo una identidad inyectada. Auth real (JWT, roles) queda fuera del alcance inicial de persistencia lógica.
*   **Tesorería como Soporte:** Aunque crucial y con dependencias cruzadas con `ventas`, `tesorería` se mantiene como módulo de Soporte encargado exclusivamente del control de saldos y cajas, mientras que `ventas` es el origen de las cuentas por cobrar.
*   **Infraestructura SQL requerida:** Todos los módulos deberán contar con sus entidades TypeORM, adaptadores de repositorios y migraciones listas, garantizando el flujo End-to-End (E2E) funcional.

## 3. Mapa de Módulos y Dependencias

| Módulo | Tipo | Depende de (vía referencias o eventos) | Eventos que emite |
| :--- | :--- | :--- | :--- |
| **shared** | Kernel | Ninguno (Base DDD y VOs compartidos) | N/A |
| **ventas** | Core | clientes, catalogo | `comprobante.emitido`, NC/ND eventos |
| **fiscal** | Core | ventas | `dte.aceptado`, `dte.rechazado`, `caf.por_vencer` |
| **tenancy** | Soporte | Ninguno | `tenant.creado`, `tenant.trial-vencido` |
| **identidad** | Soporte | Ninguno | `usuario.creado`, auditoría (sumidero) |
| **clientes** | Soporte | Ninguno (Provee `ConsultaFiscalCliente` a ventas) | `cliente.creado`, `cliente.desactivado` |
| **catalogo** | Soporte | tenancy (flag rubro), clientes | `producto.creado`, `precio.actualizado` |
| **inventario** | Soporte | catalogo | `stock.ajustado`, `stock.bajo-detectado` |
| **tesoreria** | Soporte | clientes, ventas (pendiente) | `cobro.registrado`, `cobro.anulado`, `caja.cerrada` |
| **compras** | Soporte | Ninguno | `compra.pagada`, `gasto.registrado` |
| **despacho** | Soporte | clientes, ventas, catalogo | `remito.emitido`, `remito.anulado`, `facturado` |
| **notificaciones** | Genérico | Todos (como sumidero pasivo de eventos) | `notificacion.creada` |

## 4. Lenguaje Ubicuo General

*   **Tenant:** Empresa pyme que contrata GESTIO. Contexto raíz de aislamiento de datos.
*   **Money:** Value Object base para cualquier valor monetario (CLP, entero sin decimales).
*   **Rut:** Value Object para la identificación tributaria en Chile, con validación de dígito verificador.
*   **TasaIva:** Value Object (19% o exento).
*   **Correlativo:** Número interno, secuencial y único por tipo de documento dentro del tenant.
*   **Folio:** Número oficial tributario asignado mediante un CAF (Código de Autorización de Folios) del SII.
