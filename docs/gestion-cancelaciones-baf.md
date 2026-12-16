# Gestión Cancelaciones BAF — etapa de base de datos

## Alcance

- Fuente única de cancelaciones: WFM. Motivo de cierre informado, distinto de
  "Instalada exitosamente" (sin distinguir mayúsculas/minúsculas y espacios
  externos). Un motivo vacío no se considera cierre.
- No se modifica el importador, las ventas, los responsables de venta ni los
  indicadores del Dashboard existentes.
- Se vincula OT de WFM con `gestion_producto_baf.orden_trabajo`. La fila WFM
  tiene OT única y clave primaria bigint. Si no existe una coincidencia única,
  se muestra Sin vincular o Ambigua; no se infiere un vendedor o responsable.
- Campos: fecha de cierre, OT, domicilio, cliente, contratista, técnico y motivo
  de cierre desde WFM; SDS, vendedor y responsable desde el producto vinculado;
  motivo real, observaciones, estado de auditoría y Auditor.
- Una auditoría por fila WFM. Al guardar por primera vez se preservan los
  campos WFM seleccionados. Una cancelación ya registrada sigue disponible si
  una importación posterior cambia el motivo de cierre a finalizada; el campo
  cancelada_actual_wfm permite distinguir estos casos.
- Los casos todavía no registrados aparecen directamente desde WFM y no
  generan auditorías vacías ni necesitan una modificación del importador.
- Es posible guardar textos antes de establecer un estado. El Auditor y la
  fecha se fijan al establecer el primer estado, nunca al guardar un borrador.
- Estado y Auditor son definitivos. Los textos se pueden complementar después
  con historial y control optimista de concurrencia. También se congela la
  vinculación de venta al establecer el estado. Las correcciones a los nombres
  del maestro no alteran el nombre de estado conservado en una auditoría.
- Maestro compartido `estados_auditoria` (ADMIN): código inmutable, nombre,
  orden, activo. Los tres estados iniciales son Aprobada, Domicilio no Validado,
  Rechazada. No hay estado artificial "Pendiente" en el maestro; es el caso
  sin resultado establecido.
- Las RPCs validan sesión y rol activo: ADMIN, SUPERVISOR o BBOO. El maestro
  es administrado únicamente por ADMIN. No se concede acceso directo a tablas
  ni a la vista, ni se acepta un actor suministrado por el cliente.

## Prueba reversible

Desde la raíz del proyecto:

```bash
{
  echo 'BEGIN;'
  echo "SET LOCAL lock_timeout = '3s';"
  echo "SET LOCAL statement_timeout = '60s';"
  sed -E '/^(BEGIN|COMMIT);[[:space:]]*$/d' \
    supabase/migrations/20261216170000_gestion_cancelaciones_baf.sql
  cat docs/sql/prueba_gestion_cancelaciones_baf.sql
  echo 'ROLLBACK;'
} > /tmp/pgl_prueba_cancelaciones_baf.sql

grep -nE '^(BEGIN|COMMIT|ROLLBACK);' /tmp/pgl_prueba_cancelaciones_baf.sql
pbcopy < /tmp/pgl_prueba_cancelaciones_baf.sql
```

Pegar y ejecutar **el script completo** en una sola pestaña del SQL Editor. El
bloque de pruebas obtiene perfiles reales y una orden cancelada únicamente
para verificar las funciones dentro de la transacción. No ejecutarlo fuera
del contenedor BEGIN/ROLLBACK. No ejecutar la migración original con COMMIT
hasta superar las pruebas y aprobar la coordinación con el frontend.

## Pendiente

Esta etapa no instala las pantallas ni modifica el Dashboard. Primero se
valida el SQL contra la estructura real de Supabase; después se desarrolla
ADMIN → Administrador de Estados → Auditoría y REPORTES → Gestión
Cancelaciones con los componentes de PGL existentes.
