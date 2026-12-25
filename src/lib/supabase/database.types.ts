
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "activity": {
                  Row: {
                    "action": string,"actor_id": string | null,"created_at": string,"expense_split": Json | null,"id": number,"ref_id": string | null,"summary": string,"trip_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_id"?: string | null,"created_at"?: string,"expense_split"?: Json | null,"id"?: never,"ref_id"?: string | null,"summary": string,"trip_id": string
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"created_at"?: string,"expense_split"?: Json | null,"id"?: never,"ref_id"?: string | null,"summary"?: string,"trip_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "activity_trip_id_fkey"
      columns: ["trip_id"]
isOneToOne: false
      referencedRelation: "trips"
      referencedColumns: ["id"]
    }
                  ]
                },"expense_shares": {
                  Row: {
                    "expense_id": string,"share_cents": number,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "expense_id": string,"share_cents": number,"user_id": string
                  }
                  Update: {
                    "expense_id"?: string,"share_cents"?: number,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "expense_shares_expense_id_fkey"
      columns: ["expense_id"]
isOneToOne: false
      referencedRelation: "expenses"
      referencedColumns: ["id"]
    }
                  ]
                },"expenses": {
                  Row: {
                    "amount_cents": number,"created_at": string,"created_by": string,"id": string,"item_id": string | null,"paid_by": string,"revision": number,"split_type": Database["public"]['Enums']["split_type"],"title": string,"trip_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"created_at"?: string,"created_by"?: string,"id"?: string,"item_id"?: string | null,"paid_by": string,"revision"?: number,"split_type"?: Database["public"]['Enums']["split_type"],"title": string,"trip_id": string,"updated_at"?: string
                  }
                  Update: {
                    "amount_cents"?: number,"created_at"?: string,"created_by"?: string,"id"?: string,"item_id"?: string | null,"paid_by"?: string,"revision"?: number,"split_type"?: Database["public"]['Enums']["split_type"],"title"?: string,"trip_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "expenses_item_id_fkey"
      columns: ["item_id"]
isOneToOne: false
      referencedRelation: "items"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "expenses_item_id_fkey"
      columns: ["item_id"]
isOneToOne: false
      referencedRelation: "itinerary_items"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "expenses_trip_id_fkey"
      columns: ["trip_id"]
isOneToOne: false
      referencedRelation: "trips"
      referencedColumns: ["id"]
    }
                  ]
                },"item_participants": {
                  Row: {
                    "added_at": string,"added_by": string,"item_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "added_at"?: string,"added_by"?: string,"item_id": string,"user_id": string
                  }
                  Update: {
                    "added_at"?: string,"added_by"?: string,"item_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "item_participants_item_id_fkey"
      columns: ["item_id"]
isOneToOne: false
      referencedRelation: "items"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "item_participants_item_id_fkey"
      columns: ["item_id"]
isOneToOne: false
      referencedRelation: "itinerary_items"
      referencedColumns: ["id"]
    }
                  ]
                },"items": {
                  Row: {
                    "created_at": string,"created_by": string,"day": string | null,"estimated_cost_cents": number | null,"everyone_participates": boolean,"id": string,"location": string | null,"notes": string | null,"revision": number,"start_time": string | null,"status": Database["public"]['Enums']["item_status"],"title": string,"trip_id": string,"type": Database["public"]['Enums']["item_type"],"updated_at": string,"url": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string,"day"?: string | null,"estimated_cost_cents"?: number | null,"everyone_participates"?: boolean,"id"?: string,"location"?: string | null,"notes"?: string | null,"revision"?: number,"start_time"?: string | null,"status"?: Database["public"]['Enums']["item_status"],"title": string,"trip_id": string,"type"?: Database["public"]['Enums']["item_type"],"updated_at"?: string,"url"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string,"day"?: string | null,"estimated_cost_cents"?: number | null,"everyone_participates"?: boolean,"id"?: string,"location"?: string | null,"notes"?: string | null,"revision"?: number,"start_time"?: string | null,"status"?: Database["public"]['Enums']["item_status"],"title"?: string,"trip_id"?: string,"type"?: Database["public"]['Enums']["item_type"],"updated_at"?: string,"url"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "items_trip_id_fkey"
      columns: ["trip_id"]
isOneToOne: false
      referencedRelation: "trips"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"display_name": string,"id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"display_name": string,"id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"display_name"?: string,"id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"settlements": {
                  Row: {
                    "amount_cents": number,"cancelled_at": string | null,"confirmed_at": string | null,"created_at": string,"created_by": string,"from_user": string,"id": string,"to_user": string,"trip_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"cancelled_at"?: string | null,"confirmed_at"?: string | null,"created_at"?: string,"created_by"?: string,"from_user": string,"id"?: string,"to_user": string,"trip_id": string
                  }
                  Update: {
                    "amount_cents"?: number,"cancelled_at"?: string | null,"confirmed_at"?: string | null,"created_at"?: string,"created_by"?: string,"from_user"?: string,"id"?: string,"to_user"?: string,"trip_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "settlements_trip_id_fkey"
      columns: ["trip_id"]
isOneToOne: false
      referencedRelation: "trips"
      referencedColumns: ["id"]
    }
                  ]
                },"trip_member_updates": {
                  Row: {
                    "created_at": string,"id": number,"kind": string,"trip_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: never,"kind": string,"trip_id": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: never,"kind"?: string,"trip_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "trip_member_updates_trip_id_fkey"
      columns: ["trip_id"]
isOneToOne: false
      referencedRelation: "trips"
      referencedColumns: ["id"]
    }
                  ]
                },"trip_members": {
                  Row: {
                    "joined_at": string,"left_at": string | null,"revision": number,"role": Database["public"]['Enums']["member_role"],"status": Database["public"]['Enums']["member_status"],"trip_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "joined_at"?: string,"left_at"?: string | null,"revision"?: number,"role"?: Database["public"]['Enums']["member_role"],"status"?: Database["public"]['Enums']["member_status"],"trip_id": string,"user_id": string
                  }
                  Update: {
                    "joined_at"?: string,"left_at"?: string | null,"revision"?: number,"role"?: Database["public"]['Enums']["member_role"],"status"?: Database["public"]['Enums']["member_status"],"trip_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "trip_members_trip_id_fkey"
      columns: ["trip_id"]
isOneToOne: false
      referencedRelation: "trips"
      referencedColumns: ["id"]
    }
                  ]
                },"trips": {
                  Row: {
                    "created_at": string,"created_by": string,"currency": string,"destination": string | null,"end_date": string | null,"id": string,"invite_code": string,"invite_revision": number,"name": string,"revision": number,"start_date": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string,"currency"?: string,"destination"?: string | null,"end_date"?: string | null,"id"?: string,"invite_code"?: string,"invite_revision"?: number,"name": string,"revision"?: number,"start_date"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string,"currency"?: string,"destination"?: string | null,"end_date"?: string | null,"id"?: string,"invite_code"?: string,"invite_revision"?: number,"name"?: string,"revision"?: number,"start_date"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                }
          }
          Views: {
            "itinerary_items": {
                  Row: {
                    "created_at": string,"created_by": string,"day": string | null,"estimated_cost_cents": number | null,"everyone_participates": boolean,"id": string,"location": string | null,"notes": string | null,"participant_ids": (string)[] | null,"revision": number,"start_time": string | null,"status": Database["public"]['Enums']["item_status"],"title": string,"trip_id": string,"type": Database["public"]['Enums']["item_type"],"updated_at": string,"url": string | null
                  }
                  ComputedFields: never
                  Insert: {
                           "created_at"?: string | null,"created_by"?: string | null,"day"?: string | null,"estimated_cost_cents"?: number | null,"everyone_participates"?: boolean | null,"id"?: string | null,"location"?: string | null,"notes"?: string | null,"participant_ids"?: never,"revision"?: number | null,"start_time"?: string | null,"status"?: Database["public"]['Enums']["item_status"] | null,"title"?: string | null,"trip_id"?: string | null,"type"?: Database["public"]['Enums']["item_type"] | null,"updated_at"?: string | null,"url"?: string | null
                         }
                        Update: {
                           "created_at"?: string | null,"created_by"?: string | null,"day"?: string | null,"estimated_cost_cents"?: number | null,"everyone_participates"?: boolean | null,"id"?: string | null,"location"?: string | null,"notes"?: string | null,"participant_ids"?: never,"revision"?: number | null,"start_time"?: string | null,"status"?: Database["public"]['Enums']["item_status"] | null,"title"?: string | null,"trip_id"?: string | null,"type"?: Database["public"]['Enums']["item_type"] | null,"updated_at"?: string | null,"url"?: string | null
                         }
                        Relationships: [
                    {
      foreignKeyName: "items_trip_id_fkey"
      columns: ["trip_id"]
isOneToOne: false
      referencedRelation: "trips"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Functions: {
            "can_manage_expense":
{ Args: { "p_expense_id": string }; Returns: boolean
                           },
"cancel_settlement":
{ Args: { "p_settlement_id": string }; Returns: undefined
                           },
"check_database_health":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"confirm_settlement":
{ Args: { "p_settlement_id": string }; Returns: undefined
                           },
"create_expense":
{ Args: { "p_actor_id": string,"p_amount_cents": number,"p_custom_shares"?: Json,"p_expected_currency"?: string,"p_item_id"?: string,"p_member_ids": (string)[],"p_paid_by": string,"p_request_id": string,"p_title": string,"p_trip_id": string }; Returns: string
                           },
"create_trip":
{ Args: { "p_currency": string,"p_destination"?: string,"p_end_date"?: string,"p_expected_creator"?: string,"p_name": string,"p_start_date"?: string,"p_trip_id": string }; Returns: string
                           },
"delete_expense":
{ Args: { "p_actor_id": string,"p_confirm_former_balances"?: boolean,"p_expense_id": string,"p_request_id": string,"p_revision": number,"p_trip_id": string }; Returns: string
                           },
"equal_shares":
{ Args: { "p_amount_cents": number,"p_users": (string)[] }; Returns: {
              "share_cents": number,"user_id": string
            }[]
                           },
"get_former_payment_names":
{ Args: { "p_trip_id": string }; Returns: {
              "display_name": string,"user_id": string
            }[]
                           },
"get_former_trip":
{ Args: { "p_before_expense"?: string,"p_trip_id": string }; Returns: Json
                           },
"get_invite_membership":
{ Args: { "p_invite_code": string }; Returns: {
              "status": Database["public"]['Enums']["member_status"],"trip_id": string
            }[]
                           },
"get_trip_invite":
{ Args: { "p_trip_id": string }; Returns: {
              "code": string,"revision": number
            }[]
                           },
"get_trip_invite_code":
{ Args: { "p_trip_id": string }; Returns: string
                           },
"get_trip_preview":
{ Args: { "p_invite_code": string }; Returns: {
              "destination": string,"end_date": string,"member_names": (string)[],"name": string,"start_date": string
            }[]
                           },
"is_active_member":
{ Args: { "p_trip_id": string,"p_user_id"?: string }; Returns: boolean
                           },
"is_trip_member":
{ Args: { "p_trip_id": string,"p_user_id"?: string }; Returns: boolean
                           },
"is_trip_organizer":
{ Args: { "p_trip_id": string }; Returns: boolean
                           },
"join_expense":
{ Args: { "p_expense_id": string }; Returns: undefined
                           },
"join_trip":
{ Args: { "p_display_name"?: string,"p_expected_user"?: string,"p_invite_code": string,"p_request_id"?: string }; Returns: string
                           },
"leave_trip":
{ Args: { "p_trip_id": string }; Returns: undefined
                           },
"log":
{ Args: { "p_action": string,"p_ref"?: string,"p_summary": string,"p_trip_id": string }; Returns: undefined
                           },
"new_invite_code":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"record_settlement":
{ Args: { "p_amount_cents": number,"p_to_user": string,"p_trip_id": string }; Returns: string
                           },
"recover_invite_join":
{ Args: { "p_display_name"?: string,"p_expected_user": string,"p_invite_code": string,"p_request_id": string }; Returns: string
                           },
"remove_from_expense":
{ Args: { "p_expense_id": string,"p_user_id": string }; Returns: undefined
                           },
"reset_invite_code":
{ Args: { "p_trip_id": string }; Returns: string
                           },
"rotate_trip_invite":
{ Args: { "p_actor_id": string,"p_request_id": string,"p_revision": number,"p_trip_id": string }; Returns: number
                           },
"set_item_participation":
{ Args: { "p_expected_user": string,"p_item_id": string,"p_taking_part": boolean,"p_user_id"?: string }; Returns: boolean
                           },
"set_member_role":
{ Args: { "p_role": Database["public"]['Enums']["member_role"],"p_trip_id": string,"p_user_id": string }; Returns: undefined
                           },
"update_expense":
{ Args: { "p_actor_id": string,"p_amount_cents": number,"p_custom_shares"?: Json,"p_expense_id": string,"p_member_ids": (string)[],"p_paid_by": string,"p_request_id": string,"p_revision": number,"p_title": string,"p_trip_id": string }; Returns: string
                           },
"update_trip":
{ Args: { "p_actor_id": string,"p_currency": string,"p_destination"?: string,"p_end_date"?: string,"p_name": string,"p_request_id": string,"p_revision": number,"p_start_date"?: string,"p_trip_id": string }; Returns: number
                           },
"write_expense_enrollment":
{ Args: { "p_actor_id": string,"p_changes": Json,"p_remove_user"?: string,"p_request_id": string,"p_trip_id": string }; Returns: number
                           },
"write_expense_shares":
{ Args: { "p_allow_left"?: (string)[],"p_expense_id": string,"p_shares": Json,"p_trip_id": string }; Returns: undefined
                           },
"write_itinerary_item":
{ Args: { "p_actor_id": string,"p_expected_currency"?: string,"p_item"?: Json,"p_item_id"?: string,"p_request_id": string,"p_revision"?: number,"p_trip_id": string }; Returns: string
                           },
"write_settlement":
{ Args: { "p_actor_id": string,"p_amount_cents"?: number,"p_operation": string,"p_request_id": string,"p_settlement_id"?: string,"p_to_user"?: string,"p_trip_id": string }; Returns: string
                           },
"write_trip_membership":
{ Args: { "p_actor_id": string,"p_request_id": string,"p_revision": number,"p_role"?: Database["public"]['Enums']["member_role"],"p_target_user"?: string,"p_trip_id": string }; Returns: string
                           }
          }
          Enums: {
            "item_status": "proposed"|"planned"|"booked","item_type": "stay"|"activity"|"transport"|"food"|"other","member_role": "organizer"|"member","member_status": "active"|"left","split_type": "equal"|"custom"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "item_status": ["proposed", "planned", "booked"],"item_type": ["stay", "activity", "transport", "food", "other"],"member_role": ["organizer", "member"],"member_status": ["active", "left"],"split_type": ["equal", "custom"]
          }
        }
} as const
