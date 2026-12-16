export type Workspace = 'physics' | 'vault' | 'ai' | 'twin' | 'policy'

/* ---------- Physics API ---------- */

export type RiskScore = 'SAFE' | 'CAUTION' | 'SEVERE_ARTIFACT'
export type BoundaryCondition = 'rigid_all_walls' | 'pressure_release_surface'
export type PhysicsView = 'tank' | 'particle' | 'acidification'

export interface AbsorptionRequest {
  temperature_c: number
  salinity_psu: number
  depth_m: number
  baseline_ph: number
  target_ph: number
  frequency_min_hz: number
  frequency_max_hz: number
  point_count: number
}

export interface AbsorptionResponse {
  sound_speed_m_s: number
  frequency_hz: number[]
  baseline_absorption_db_per_km: number[]
  target_absorption_db_per_km: number[]
  target_minus_baseline_db_per_km: number[]
  low_frequency_range_increase_percent: number
  range_gain_reference_frequency_hz: number
}

export interface ParticleFieldRequest {
  frequency_hz: number
  source_pressure_pa_at_reference: number
  reference_distance_m: number
  range_min_m: number
  range_max_m: number
  temperature_c: number
  salinity_psu: number
  depth_m: number
  density_kg_m3: number
  point_count: number
}

export interface ParticleFieldResponse {
  sound_speed_m_s: number
  frequency_hz: number
  distance_m: number[]
  kr: number[]
  pressure_pa: number[]
  particle_velocity_m_s: number[]
  particle_acceleration_m_s2: number[]
  near_field_boost_ratio_approx: number[]
  velocity_boost_ratio: number[]
}

export interface TankModesRequest {
  length_m: number
  width_m: number
  height_m: number
  water_depth_m: number
  boundary_condition: BoundaryCondition
  target_frequency_hz: number
  temperature_c: number
  salinity_psu: number
  density_kg_m3: number
  reverberation_time_s: number
  max_mode_order: number
  grid_resolution: number
}

export interface TankMode {
  nx: number
  ny: number
  nz: number
  frequency_hz: number
}

export interface StandingWaveSlice {
  x_m: number[]
  y_m: number[]
  z_m: number
  pressure_norm: number[][]
  particle_motion_norm: number[][]
  particle_motion_x_norm: number[][]
  particle_motion_y_norm: number[][]
  particle_motion_z_norm: number[][]
}

export interface TankModesResponse {
  sound_speed_m_s: number
  boundary_condition: BoundaryCondition
  target_frequency_hz: number
  schroeder_cutoff_hz: number
  risk_score: RiskScore
  nearest_mode: TankMode
  relative_detuning: number
  modes: TankMode[]
  standing_wave_slice: StandingWaveSlice
}

/* ---------- Vault API ---------- */

export interface RecordingCatalogEntry {
  recording_id: string
  sample_rate_hz: number
  sample_count: number
  recording_asset: {
    duration_s: number
    channels: string[]
    privacy_status?: string
    deployment?: {
      latitude_deg?: number
      longitude_deg?: number
      sensor_depth_m?: number
      seafloor_depth_m?: number
      depth_m?: number
    }
  }
}

export interface SpectrogramTile {
  recording_id: string
  level: number
  frequency_hz: number[]
  time_s: number[]
  channel_types: string[]
  units_by_channel: string[]
  psd_db: number[][][]
}

export interface SanitizerResponse {
  recording_id: string
  privacy_status: string
  notched_frequencies_hz: number[]
  preview_time_s: number[]
  before_samples: number[][]
  after_samples: number[][]
  sanitized_deployment: Record<string, unknown>
  derivative_recording_id: string | null
}

export interface MysteryAnnotationRecord {
  annotation_id: string
  recording_id: string
  annotation: {
    start_time_s: number
    end_time_s: number
    min_frequency_hz: number
    max_frequency_hz: number
    taxon_id?: string | null
    sound_code?: string | null
    sound_type: string
    behavioral_context: string
    confidence_score: number
    annotator_type: string
  }
  visual_camera_frame_uris: string[]
  edna_voucher_ids: string[]
  consensus_status: 'pending' | 'consensus_reached'
  consensus_code: string | null
  revision: number
}
