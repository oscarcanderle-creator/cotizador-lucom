export type EstadoAuditoria = {
  id: number
  codigo: string
  nombre: string
  orden: number
  activo: boolean
}

export type RegistroCancelacion = {
  reporte_wfm_id: string
  ot: string
  cancelada_actual_wfm: boolean
  datos_wfm: {
    fecha_cierre: string | null
    ot: string
    domicilio: string | null
    cliente: string | null
    contratista: string | null
    tecnico: string | null
    motivo_cierre: string | null
  }
  datos_venta: {
    vinculacion: 'VINCULADA' | 'SIN_VINCULAR' | 'AMBIGUA'
    producto_operacion_id: string | null
    operacion_id: string | null
    sds: string | null
    vendedor: string | null
    responsable_id: string | null
    responsable: string | null
  }
  motivo_real: string | null
  observaciones_auditoria: string | null
  estado_auditoria_id: number | null
  estado_codigo: string | null
  estado_nombre: string | null
  auditor_id: string | null
  auditor_nombre: string | null
  fecha_auditoria: string | null
  gestion_updated_at: string | null
}

export type ListadoCancelaciones = {
  total: number
  pendientes: number
  auditadas: number
  registros: RegistroCancelacion[]
  pagina: number
  limite: number
}

export type ResultadoGuardado = { ok: true } | { ok: false; error: string }
