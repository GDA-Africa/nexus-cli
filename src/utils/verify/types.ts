export type VerifyTier =
  | 'static'
  | 'unit-mocked'
  | 'integration-db'
  | 'runtime-server'
  | 'ui-render'
  | 'live-provider'
  | 'deployment';

export interface VerifyCheck {
  id: string;
  run: string;
  description?: string;
  tier?: VerifyTier;
}

export interface VerifyManifest {
  $schema?: string;
  checks: VerifyCheck[];
}

export interface CheckResult {
  id: string;
  run: string;
  exit: number;
  duration_ms: number;
  output_sha256?: string;
  summary?: string;
  tier?: VerifyTier;
}

export interface VerifyEvidenceBlock {
  verified_at: string;
  brain_hash: string;
  wake_token?: string;
  checks: CheckResult[];
  verified_tiers?: string[];
  not_verified?: string[];
  waiver?: string;
}
