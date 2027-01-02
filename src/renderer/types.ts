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
  /** Immutable original PDF widget name when seeded from a PDF/schema; undefined for manually added rows. */
  pdfFieldName?: string
  description?: string
  type: string
}

export interface ExtractedField {
  name: string
  description: string
  type: string
}

