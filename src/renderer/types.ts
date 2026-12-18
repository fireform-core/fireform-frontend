export interface Template {
  id: number
  name: string
  description: string
  pdf_path: string
  fields: Record<string, any>
  field_count?: number
}

export interface FieldRow {
  id: string
  name: string
  description?: string
  type: string
}

export interface ExtractedField {
  name: string
  description: string
  type: string
}

export interface SimilarIncidentSearchRequest {
  query_text: string
  limit?: number
  min_similarity?: number
  exclude_incident_id?: string | null
}

export interface SimilarIncidentResult {
  incident_id: string
  incident_number: string | null
  incident_name: string | null
  incident_type: string | null
  incident_date: string | null
  tags: unknown[] | null
  notes: string | null
  similarity_score: number
}

export interface SimilarIncidentSearchResponse {
  query_text: string
  results: SimilarIncidentResult[]
  total: number
}
