/**
 * EL DÍA DEL NEGOCIO EN SQL: el mismo corte de `@shared/domain/dia-del-negocio`
 * para las consultas que agrupan por día (Reportes, el Excel de ventas).
 *
 * La hora se lee de la configuración del negocio dentro de la misma consulta,
 * así cada consulta que agrupa por día no tiene que pedirla aparte. Sin fila (o
 * en un negocio de antes de la columna) es la medianoche: el día del calendario.
 *
 * El parámetro es el mismo `tenant_id` que ya filtra la consulta, comparado
 * contra una columna uuid: sirve tal cual en las tablas con `tenant_id` uuid
 * (las de ventas). Una tabla con `tenant_id` de texto necesitaría otro cast.
 */
export function finDelDiaSql(parametroDelTenant: string): string {
  return (
    `COALESCE((SELECT cfg.hora_fin_del_dia FROM tenancy_configuraciones cfg ` +
    `WHERE cfg.tenant_id = ${parametroDelTenant}), '00:00')::time::interval`
  );
}

/** El instante corrido a la hora de Chile y restado el fin del día: su fecha es el día del negocio. */
export function relojDelNegocioSql(columna: string, parametroDelTenant: string): string {
  return `((${columna} AT TIME ZONE 'America/Santiago') - ${finDelDiaSql(parametroDelTenant)})`;
}

/** El día del negocio de un instante, como 'AAAA-MM-DD'. */
export function diaDelNegocioSql(columna: string, parametroDelTenant: string): string {
  return `to_char(${relojDelNegocioSql(columna, parametroDelTenant)}, 'YYYY-MM-DD')`;
}
