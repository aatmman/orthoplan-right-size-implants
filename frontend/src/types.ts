export interface CaseMeta {
  schema_version?: string;
  case_id: string;
  anatomy: string;
  modality: string;
  source_views: string[];
  model_name: string;
  units: string;
  is_synthetic: boolean;
  fallback_mode?: boolean;
  sha256?: string;
  notes?: string;
  has_ap_preview?: boolean;
  ap_preview?: string;
  lat_preview?: string;
}

export interface MeshPayload {
  vertices: number[][];
  faces: number[][];
  bounds: number[][];
}

export interface FemurMeasurements {
  head_diameter_mm: number;
  neck_shaft_angle_deg: number;
  canal_width_mm: number;
  cortical_outer_diameter_mm: number;
  sphere_fit_rmse_mm: number;
  head_center: [number, number, number];
  shaft_axis_start: [number, number, number];
  shaft_axis_end: [number, number, number];
  neck_junction: [number, number, number];
  /** "measured" | "low_short_shaft" | "unavailable" (see core/measure.py). Missing = unavailable. */
  neck_shaft_angle_confidence?: "measured" | "low_short_shaft" | "unavailable";
  nsa_shaft_length_mm?: number;
  label: string;
  quality: {
    vertex_count: number;
    face_count: number;
    components_found: number;
    unit_scaled_from_meters: boolean;
    is_watertight: boolean;
    sha256: string;
  };
}

export interface CatalogItem {
  size_id: number;
  size_label: string;
  head_diameter_mm: number;
  neck_shaft_angle_deg: number;
  canal_width_mm: number;
  stem_length_mm: number;
  proximal_width_mm: number;
  distal_width_mm: number;
  offset_mm: number;
  unit_cost_usd: number;
  /** True when femoral heads are separate parts that fit every stem (real catalogs). */
  head_modular?: boolean;
  is_synthetic: boolean;
  synthetic_note: string;
}

export interface SizePrediction {
  predicted_size_id: number;
  predicted_label: string;
  margin_sizes: number[];
  alternates: number[];
  confidence_band: string;
  fit_score_pct: number;
  residual_distance: number;
  catalog_match: CatalogItem;
  is_synthetic: boolean;
}

export interface SimulationParamsState {
  size_id: number;
  varus_valgus_deg: number;
  anteversion_deg: number;
  seating_offset_mm: number;
  osteotomy_height_mm: number;
  neck_offset_mode: "standard" | "high";
}

export interface MeshPartPayload {
  vertices: number[][];
  faces: number[][];
}

export interface StemPartsPayload {
  stem_body: MeshPartPayload;
  neck_trunnion: MeshPartPayload;
  femoral_head: MeshPartPayload;
}

export interface SimulationResult {
  size_id: number;
  size_label: string;
  status: "OPTIMAL_FIT" | "TIGHT_PRESS_FIT" | "CORTICAL_BREACH_RISK" | "UNDERSIZED_LOOSE";
  min_outer_wall_mm: number;
  min_endosteal_clearance_mm: number;
  canal_fill_pct: number;
  leg_length_delta_mm: number;
  femoral_offset_delta_mm: number;
  simulated_head_center: [number, number, number];
  osteotomy_origin: [number, number, number];
  osteotomy_normal: [number, number, number];
  stem_vertices: number[][];
  stem_faces: number[][];
  stem_parts?: StemPartsPayload;
  clearance_warnings: string[];
  label: string;
}

export interface SavedSimulationRecord {
  id: number;
  case_id: string;
  implant_size_id: number;
  varus_valgus_deg: number;
  anteversion_deg: number;
  seating_offset_mm: number;
  osteotomy_height_mm: number;
  neck_offset_mode: string;
  min_outer_wall_mm: number;
  min_endosteal_clearance_mm: number;
  canal_fill_pct: number;
  fit_status: string;
  surgeon_approved: number;
  created_at: string;
}

export interface KitRecommendation {
  hospital: string;
  total_historical_cases: number;
  core_sizes: number[];
  recommended_sizes: number[];
  core_coverage_achieved: number;
  buffered_coverage_achieved: number;
  target_coverage: number;
  margin_applied: number;
  sizes_shipped_before: number;
  sizes_shipped_after: number;
  size_reduction_pct: number;
  idle_units_per_case_before: number;
  idle_units_per_case_after: number;
  transport_trips_before: number;
  transport_trips_after: number;
  transport_trips_saved: number;
  resterilisations_saved_per_case: number;
  resterilisations_saved_total: number;
  is_synthetic: boolean;
}

export interface TrackingEventRecord {
  id: number;
  timestamp: string;
  case_id: string;
  hospital: string;
  implant_size: number;
  event_type: "issued" | "used" | "returned";
  notes: string;
}

export interface AIModelInfo {
  id: string;
  label: string;
  provider: string;
  envVar: string;
  role: string;
  configured: boolean;
}

