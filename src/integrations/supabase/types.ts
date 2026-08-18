export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      actividad_auditoria: {
        Row: {
          accion: string
          entidad: string
          entidad_id: string | null
          id: string
          ip: string | null
          timestamp: string
          usuario_id: string | null
          valor_anterior: Json | null
          valor_nuevo: Json | null
        }
        Insert: {
          accion: string
          entidad: string
          entidad_id?: string | null
          id?: string
          ip?: string | null
          timestamp?: string
          usuario_id?: string | null
          valor_anterior?: Json | null
          valor_nuevo?: Json | null
        }
        Update: {
          accion?: string
          entidad?: string
          entidad_id?: string | null
          id?: string
          ip?: string | null
          timestamp?: string
          usuario_id?: string | null
          valor_anterior?: Json | null
          valor_nuevo?: Json | null
        }
        Relationships: []
      }
      clientes: {
        Row: {
          activo: boolean
          asesor_id: string
          barrio: string | null
          codigo_cliente: string
          creado_por_usuario_id: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          direccion: string | null
          documento_identidad: string | null
          google_maps_url: string | null
          id: string
          interes_maximo: number | null
          interes_minimo: number | null
          interes_personalizado: number | null
          latitude: number | null
          longitude: number | null
          nombre_completo: string
          observaciones: string | null
          permitir_quincenal: boolean | null
          plazo_maximo: number | null
          plazo_minimo: number | null
          telefono: string | null
          total_multas: number | null
          total_refinanciaciones: number | null
          ultimo_abono_fecha: string | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          activo?: boolean
          asesor_id: string
          barrio?: string | null
          codigo_cliente: string
          creado_por_usuario_id?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          direccion?: string | null
          documento_identidad?: string | null
          google_maps_url?: string | null
          id?: string
          interes_maximo?: number | null
          interes_minimo?: number | null
          interes_personalizado?: number | null
          latitude?: number | null
          longitude?: number | null
          nombre_completo: string
          observaciones?: string | null
          permitir_quincenal?: boolean | null
          plazo_maximo?: number | null
          plazo_minimo?: number | null
          telefono?: string | null
          total_multas?: number | null
          total_refinanciaciones?: number | null
          ultimo_abono_fecha?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          activo?: boolean
          asesor_id?: string
          barrio?: string | null
          codigo_cliente?: string
          creado_por_usuario_id?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          direccion?: string | null
          documento_identidad?: string | null
          google_maps_url?: string | null
          id?: string
          interes_maximo?: number | null
          interes_minimo?: number | null
          interes_personalizado?: number | null
          latitude?: number | null
          longitude?: number | null
          nombre_completo?: string
          observaciones?: string | null
          permitir_quincenal?: boolean | null
          plazo_maximo?: number | null
          plazo_minimo?: number | null
          telefono?: string | null
          total_multas?: number | null
          total_refinanciaciones?: number | null
          ultimo_abono_fecha?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "clientes_asesor_id_fkey"
            columns: ["asesor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      configuracion_asesor: {
        Row: {
          allowed_frequencies: string[]
          allowed_terms: Json
          asesor_id: string
          created_at: string
          id: string
          interes_default: number | null
          interes_maximo: number | null
          interes_minimo: number | null
          permitir_editar_interes: boolean | null
          permitir_editar_plazo: boolean | null
          plazo_diario_default: number | null
          plazo_diario_maximo: number | null
          plazo_diario_minimo: number | null
          quincenal_enabled: boolean
          semanas_default: number | null
          updated_at: string
        }
        Insert: {
          allowed_frequencies?: string[]
          allowed_terms?: Json
          asesor_id: string
          created_at?: string
          id?: string
          interes_default?: number | null
          interes_maximo?: number | null
          interes_minimo?: number | null
          permitir_editar_interes?: boolean | null
          permitir_editar_plazo?: boolean | null
          plazo_diario_default?: number | null
          plazo_diario_maximo?: number | null
          plazo_diario_minimo?: number | null
          quincenal_enabled?: boolean
          semanas_default?: number | null
          updated_at?: string
        }
        Update: {
          allowed_frequencies?: string[]
          allowed_terms?: Json
          asesor_id?: string
          created_at?: string
          id?: string
          interes_default?: number | null
          interes_maximo?: number | null
          interes_minimo?: number | null
          permitir_editar_interes?: boolean | null
          permitir_editar_plazo?: boolean | null
          plazo_diario_default?: number | null
          plazo_diario_maximo?: number | null
          plazo_diario_minimo?: number | null
          quincenal_enabled?: boolean
          semanas_default?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "configuracion_asesor_asesor_id_fkey"
            columns: ["asesor_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      configuracion_cliente: {
        Row: {
          cliente_id: string
          created_at: string
          id: string
          interes_maximo: number | null
          interes_minimo: number | null
          interes_personalizado: number | null
          permitir_quincenal: boolean | null
          plazo_default: number | null
          plazo_maximo: number | null
          plazo_minimo: number | null
          updated_at: string
        }
        Insert: {
          cliente_id: string
          created_at?: string
          id?: string
          interes_maximo?: number | null
          interes_minimo?: number | null
          interes_personalizado?: number | null
          permitir_quincenal?: boolean | null
          plazo_default?: number | null
          plazo_maximo?: number | null
          plazo_minimo?: number | null
          updated_at?: string
        }
        Update: {
          cliente_id?: string
          created_at?: string
          id?: string
          interes_maximo?: number | null
          interes_minimo?: number | null
          interes_personalizado?: number | null
          permitir_quincenal?: boolean | null
          plazo_default?: number | null
          plazo_maximo?: number | null
          plazo_minimo?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "configuracion_cliente_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: true
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
        ]
      }
      configuracion_global: {
        Row: {
          created_at: string
          id: string
          interes_default: number
          interes_maximo: number
          interes_minimo: number
          moneda_global: Database["public"]["Enums"]["moneda"]
          multa_suma_saldo: boolean
          plazo_diario_default: number
          plazo_diario_max: number
          plazo_diario_min: number
          quincenal_habilitado: boolean
          semanas_default: number
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          interes_default?: number
          interes_maximo?: number
          interes_minimo?: number
          moneda_global?: Database["public"]["Enums"]["moneda"]
          multa_suma_saldo?: boolean
          plazo_diario_default?: number
          plazo_diario_max?: number
          plazo_diario_min?: number
          quincenal_habilitado?: boolean
          semanas_default?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          interes_default?: number
          interes_maximo?: number
          interes_minimo?: number
          moneda_global?: Database["public"]["Enums"]["moneda"]
          multa_suma_saldo?: boolean
          plazo_diario_default?: number
          plazo_diario_max?: number
          plazo_diario_min?: number
          quincenal_habilitado?: boolean
          semanas_default?: number
          updated_at?: string
        }
        Relationships: []
      }
      creditos: {
        Row: {
          asesor_id: string
          cliente_id: string
          creado_por_usuario_id: string | null
          created_at: string
          created_by: string | null
          credito_padre_id: string | null
          cuotas_esperadas: number | null
          cuotas_pagadas: number | null
          deleted_at: string | null
          dias_atraso: number | null
          estado: Database["public"]["Enums"]["estado_credito"]
          fecha_fin_estimada: string | null
          fecha_habilitacion_refinanciar: string | null
          fecha_inicio: string
          frecuencia_pago: Database["public"]["Enums"]["frecuencia_pago"]
          habilitado_refinanciar: boolean | null
          id: string
          interes_porcentaje: number
          interes_valor: number
          monto_prestado: number
          numero_credito: string
          numero_cuotas: number
          plazo_dias: number | null
          plazo_semanas: number | null
          saldo_pendiente: number
          seguro_valor: number
          tipo_credito: Database["public"]["Enums"]["tipo_credito"]
          total_a_cobrar: number
          total_pagado: number | null
          updated_at: string
          updated_by: string | null
          valor_cuota: number
        }
        Insert: {
          asesor_id: string
          cliente_id: string
          creado_por_usuario_id?: string | null
          created_at?: string
          created_by?: string | null
          credito_padre_id?: string | null
          cuotas_esperadas?: number | null
          cuotas_pagadas?: number | null
          deleted_at?: string | null
          dias_atraso?: number | null
          estado?: Database["public"]["Enums"]["estado_credito"]
          fecha_fin_estimada?: string | null
          fecha_habilitacion_refinanciar?: string | null
          fecha_inicio?: string
          frecuencia_pago: Database["public"]["Enums"]["frecuencia_pago"]
          habilitado_refinanciar?: boolean | null
          id?: string
          interes_porcentaje: number
          interes_valor?: number
          monto_prestado: number
          numero_credito: string
          numero_cuotas: number
          plazo_dias?: number | null
          plazo_semanas?: number | null
          saldo_pendiente: number
          seguro_valor?: number
          tipo_credito?: Database["public"]["Enums"]["tipo_credito"]
          total_a_cobrar: number
          total_pagado?: number | null
          updated_at?: string
          updated_by?: string | null
          valor_cuota: number
        }
        Update: {
          asesor_id?: string
          cliente_id?: string
          creado_por_usuario_id?: string | null
          created_at?: string
          created_by?: string | null
          credito_padre_id?: string | null
          cuotas_esperadas?: number | null
          cuotas_pagadas?: number | null
          deleted_at?: string | null
          dias_atraso?: number | null
          estado?: Database["public"]["Enums"]["estado_credito"]
          fecha_fin_estimada?: string | null
          fecha_habilitacion_refinanciar?: string | null
          fecha_inicio?: string
          frecuencia_pago?: Database["public"]["Enums"]["frecuencia_pago"]
          habilitado_refinanciar?: boolean | null
          id?: string
          interes_porcentaje?: number
          interes_valor?: number
          monto_prestado?: number
          numero_credito?: string
          numero_cuotas?: number
          plazo_dias?: number | null
          plazo_semanas?: number | null
          saldo_pendiente?: number
          seguro_valor?: number
          tipo_credito?: Database["public"]["Enums"]["tipo_credito"]
          total_a_cobrar?: number
          total_pagado?: number | null
          updated_at?: string
          updated_by?: string | null
          valor_cuota?: number
        }
        Relationships: [
          {
            foreignKeyName: "creditos_asesor_id_fkey"
            columns: ["asesor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "creditos_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "creditos_credito_padre_id_fkey"
            columns: ["credito_padre_id"]
            isOneToOne: false
            referencedRelation: "creditos"
            referencedColumns: ["id"]
          },
        ]
      }
      gastos: {
        Row: {
          asesor_id: string
          categoria: string
          created_at: string
          created_by: string | null
          descripcion: string
          fecha_gasto: string
          id: string
          monto: number
          updated_at: string
        }
        Insert: {
          asesor_id: string
          categoria?: string
          created_at?: string
          created_by?: string | null
          descripcion: string
          fecha_gasto?: string
          id?: string
          monto: number
          updated_at?: string
        }
        Update: {
          asesor_id?: string
          categoria?: string
          created_at?: string
          created_by?: string | null
          descripcion?: string
          fecha_gasto?: string
          id?: string
          monto?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "gastos_asesor_id_fkey"
            columns: ["asesor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      multas: {
        Row: {
          asesor_id: string
          cliente_id: string
          created_at: string
          created_by: string | null
          credito_id: string | null
          fecha_multa: string
          id: string
          motivo: string
          observaciones: string | null
          pagada: boolean
          updated_at: string
          valor_multa: number
        }
        Insert: {
          asesor_id: string
          cliente_id: string
          created_at?: string
          created_by?: string | null
          credito_id?: string | null
          fecha_multa?: string
          id?: string
          motivo: string
          observaciones?: string | null
          pagada?: boolean
          updated_at?: string
          valor_multa: number
        }
        Update: {
          asesor_id?: string
          cliente_id?: string
          created_at?: string
          created_by?: string | null
          credito_id?: string | null
          fecha_multa?: string
          id?: string
          motivo?: string
          observaciones?: string | null
          pagada?: boolean
          updated_at?: string
          valor_multa?: number
        }
        Relationships: [
          {
            foreignKeyName: "multas_asesor_id_fkey"
            columns: ["asesor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "multas_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "multas_credito_id_fkey"
            columns: ["credito_id"]
            isOneToOne: false
            referencedRelation: "creditos"
            referencedColumns: ["id"]
          },
        ]
      }
      pagos: {
        Row: {
          ajustado_por_admin: boolean
          anulado: boolean
          asesor_id: string
          cliente_id: string
          created_at: string
          created_by: string | null
          credito_id: string
          fecha_pago: string
          fecha_sincronizacion: string | null
          hora_pago: string
          id: string
          metodo_pago: Database["public"]["Enums"]["metodo_pago"]
          monto_abono: number
          motivo_ajuste: string | null
          saldo_restante: number
          sincronizado: boolean
          updated_at: string
        }
        Insert: {
          ajustado_por_admin?: boolean
          anulado?: boolean
          asesor_id: string
          cliente_id: string
          created_at?: string
          created_by?: string | null
          credito_id: string
          fecha_pago?: string
          fecha_sincronizacion?: string | null
          hora_pago?: string
          id?: string
          metodo_pago?: Database["public"]["Enums"]["metodo_pago"]
          monto_abono: number
          motivo_ajuste?: string | null
          saldo_restante: number
          sincronizado?: boolean
          updated_at?: string
        }
        Update: {
          ajustado_por_admin?: boolean
          anulado?: boolean
          asesor_id?: string
          cliente_id?: string
          created_at?: string
          created_by?: string | null
          credito_id?: string
          fecha_pago?: string
          fecha_sincronizacion?: string | null
          hora_pago?: string
          id?: string
          metodo_pago?: Database["public"]["Enums"]["metodo_pago"]
          monto_abono?: number
          motivo_ajuste?: string | null
          saldo_restante?: number
          sincronizado?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pagos_asesor_id_fkey"
            columns: ["asesor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pagos_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pagos_credito_id_fkey"
            columns: ["credito_id"]
            isOneToOne: false
            referencedRelation: "creditos"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          activo: boolean
          avatar_url: string | null
          created_at: string
          email: string
          id: string
          nombre_completo: string
          telefono: string | null
          tiene_cartera_propia: boolean
          ultimo_login: string | null
          updated_at: string
        }
        Insert: {
          activo?: boolean
          avatar_url?: string | null
          created_at?: string
          email: string
          id: string
          nombre_completo: string
          telefono?: string | null
          tiene_cartera_propia?: boolean
          ultimo_login?: string | null
          updated_at?: string
        }
        Update: {
          activo?: boolean
          avatar_url?: string | null
          created_at?: string
          email?: string
          id?: string
          nombre_completo?: string
          telefono?: string | null
          tiene_cartera_propia?: boolean
          ultimo_login?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      reasignaciones_clientes: {
        Row: {
          asesor_anterior_id: string
          asesor_nuevo_id: string
          cliente_id: string
          fecha_reasignacion: string
          id: string
          motivo: string | null
          realizado_por_admin_id: string
        }
        Insert: {
          asesor_anterior_id: string
          asesor_nuevo_id: string
          cliente_id: string
          fecha_reasignacion?: string
          id?: string
          motivo?: string | null
          realizado_por_admin_id: string
        }
        Update: {
          asesor_anterior_id?: string
          asesor_nuevo_id?: string
          cliente_id?: string
          fecha_reasignacion?: string
          id?: string
          motivo?: string | null
          realizado_por_admin_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reasignaciones_clientes_asesor_anterior_id_fkey"
            columns: ["asesor_anterior_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reasignaciones_clientes_asesor_nuevo_id_fkey"
            columns: ["asesor_nuevo_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reasignaciones_clientes_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reasignaciones_clientes_realizado_por_admin_id_fkey"
            columns: ["realizado_por_admin_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      refinanciaciones: {
        Row: {
          cliente_id: string
          created_at: string
          created_by: string | null
          credito_anterior_id: string
          fecha_operacion: string
          id: string
          monto_adicional: number
          nuevo_credito_id: string
          nuevo_total_financiado: number
          observacion: string | null
          saldo_anterior: number
          tipo: Database["public"]["Enums"]["tipo_credito"]
        }
        Insert: {
          cliente_id: string
          created_at?: string
          created_by?: string | null
          credito_anterior_id: string
          fecha_operacion?: string
          id?: string
          monto_adicional?: number
          nuevo_credito_id: string
          nuevo_total_financiado: number
          observacion?: string | null
          saldo_anterior: number
          tipo: Database["public"]["Enums"]["tipo_credito"]
        }
        Update: {
          cliente_id?: string
          created_at?: string
          created_by?: string | null
          credito_anterior_id?: string
          fecha_operacion?: string
          id?: string
          monto_adicional?: number
          nuevo_credito_id?: string
          nuevo_total_financiado?: number
          observacion?: string | null
          saldo_anterior?: number
          tipo?: Database["public"]["Enums"]["tipo_credito"]
        }
        Relationships: [
          {
            foreignKeyName: "refinanciaciones_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "refinanciaciones_credito_anterior_id_fkey"
            columns: ["credito_anterior_id"]
            isOneToOne: false
            referencedRelation: "creditos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "refinanciaciones_nuevo_credito_id_fkey"
            columns: ["nuevo_credito_id"]
            isOneToOne: false
            referencedRelation: "creditos"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_admin: { Args: { _user_id: string }; Returns: boolean }
    }
    Enums: {
      app_role: "admin" | "asesor"
      estado_credito: "activo" | "cancelado" | "refinanciado" | "vencido"
      frecuencia_pago: "diario" | "semanal" | "quincenal"
      metodo_pago: "efectivo" | "yape" | "bcp" | "plin"
      moneda: "PEN" | "COP" | "USD" | "EUR"
      tipo_credito: "nuevo" | "refinanciacion" | "ampliacion"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "asesor"],
      estado_credito: ["activo", "cancelado", "refinanciado", "vencido"],
      frecuencia_pago: ["diario", "semanal", "quincenal"],
      metodo_pago: ["efectivo", "yape", "bcp", "plin"],
      moneda: ["PEN", "COP", "USD", "EUR"],
      tipo_credito: ["nuevo", "refinanciacion", "ampliacion"],
    },
  },
} as const
