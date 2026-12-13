export type PresetId =
  | 'hybrid-combined'
  | 'ems-rescue'
  | 'tactical-gunship'
  | 'stealth-utility'
  | 'executive-silver';

export type FuselageStyle = 'rescue-aerodynamic' | 'tactical-gunship' | 'heavy-utility';
export type TailStyle = 'fenestron-ducted' | 'high-swept-rotor' | 'canted-stabilator';
export type LandingGearStyle = 'skids-floats' | 'skids-tactical' | 'wheeled-retractable';
export type RotorStyle = 'four-blade-tipped' | 'two-blade-wide' | 'five-blade-composite';
export type PaintFinish = 'gloss' | 'matte' | 'metallic';
export type EnvironmentId = 'alpine-lake' | 'arid-desert' | 'harbor-channel';
export type CameraPreset =
  | 'three-quarter'
  | 'profile'
  | 'rotor-hub'
  | 'tail-fenestron'
  | 'cockpit'
  | 'chase';

export type AppMode = 'designer' | 'flight';

export interface HelicopterConfig {
  presetId: PresetId;
  fuselage: FuselageStyle;
  tail: TailStyle;
  gear: LandingGearStyle;
  rotor: RotorStyle;
  primaryColor: string;
  accentColor: string;
  trimColor: string;
  finish: PaintFinish;
  doorsOpen: boolean;
  flirTurret: boolean;
  rocketPods: boolean;
  rescueHoist: boolean;
  searchlight: boolean;
  wireCutters: boolean;
  rotorRpm: number; // 0 to 1
  rotorSpread: number; // 0 to 1 (exploded inspection offset)
  registrationCode: string;
}

export interface FlightTelemetry {
  airspeedKnots: number;
  altitudeMeters: number;
  headingDeg: number;
  verticalSpeedFpm: number;
  pitchDeg: number;
  rollDeg: number;
  rotorRpmPct: number;
  torquePct: number;
  positionX: number;
  positionZ: number;
  overWater: boolean;
  groundClearance: number;
}

export interface FlightControlsInput {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  yawLeft: boolean;
  yawRight: boolean;
  ascend: boolean;
  descend: boolean;
}

export interface HelicopterPresetMeta {
  id: PresetId;
  name: string;
  subtitle: string;
  config: HelicopterConfig;
  defaultEnvironment: EnvironmentId;
}

export const HELICOPTER_PRESETS: HelicopterPresetMeta[] = [
  {
    id: 'hybrid-combined',
    name: 'SAR-Tac Hybrid',
    subtitle: 'Combined Fenestron + Gunship + Spec-Ops Utility',
    defaultEnvironment: 'alpine-lake',
    config: {
      presetId: 'hybrid-combined',
      fuselage: 'heavy-utility',
      tail: 'fenestron-ducted',
      gear: 'wheeled-retractable',
      rotor: 'four-blade-tipped',
      primaryColor: '#263244',
      accentColor: '#f5b800',
      trimColor: '#d97706',
      finish: 'metallic',
      doorsOpen: false,
      flirTurret: true,
      rocketPods: true,
      rescueHoist: true,
      searchlight: true,
      wireCutters: true,
      rotorRpm: 0.92,
      rotorSpread: 0,
      registrationCode: 'HF-014',
    },
  },
  {
    id: 'ems-rescue',
    name: 'Alpine EMS 135',
    subtitle: 'High-Vis Rescue Fenestron & Emergency Floats',
    defaultEnvironment: 'alpine-lake',
    config: {
      presetId: 'ems-rescue',
      fuselage: 'rescue-aerodynamic',
      tail: 'fenestron-ducted',
      gear: 'skids-floats',
      rotor: 'four-blade-tipped',
      primaryColor: '#f5c400',
      accentColor: '#1e293b',
      trimColor: '#dc2626',
      finish: 'gloss',
      doorsOpen: true,
      flirTurret: true,
      rocketPods: false,
      rescueHoist: true,
      searchlight: true,
      wireCutters: true,
      rotorRpm: 0.35,
      rotorSpread: 0,
      registrationCode: 'G-OSAS',
    },
  },
  {
    id: 'tactical-gunship',
    name: 'Viper Desert Tac',
    subtitle: 'Olive Drab Recon Hull & Stub-Wing Ordnance',
    defaultEnvironment: 'arid-desert',
    config: {
      presetId: 'tactical-gunship',
      fuselage: 'tactical-gunship',
      tail: 'high-swept-rotor',
      gear: 'skids-tactical',
      rotor: 'four-blade-tipped',
      primaryColor: '#4b533b',
      accentColor: '#272b1f',
      trimColor: '#ca8a04',
      finish: 'matte',
      doorsOpen: false,
      flirTurret: true,
      rocketPods: true,
      rescueHoist: false,
      searchlight: false,
      wireCutters: true,
      rotorRpm: 1.0,
      rotorSpread: 0,
      registrationCode: 'AR-702',
    },
  },
  {
    id: 'stealth-utility',
    name: 'Harbor Hawk',
    subtitle: 'Black & Gold Twin-Turbine Marine Utility',
    defaultEnvironment: 'harbor-channel',
    config: {
      presetId: 'stealth-utility',
      fuselage: 'heavy-utility',
      tail: 'canted-stabilator',
      gear: 'wheeled-retractable',
      rotor: 'four-blade-tipped',
      primaryColor: '#181a1f',
      accentColor: '#eab308',
      trimColor: '#facc15',
      finish: 'matte',
      doorsOpen: false,
      flirTurret: true,
      rocketPods: false,
      rescueHoist: true,
      searchlight: true,
      wireCutters: true,
      rotorRpm: 0.96,
      rotorSpread: 0,
      registrationCode: 'LC-2706',
    },
  },
  {
    id: 'executive-silver',
    name: 'Bayou Executive',
    subtitle: 'Brushed Silver Twin-Jet Shoreline Cruiser',
    defaultEnvironment: 'alpine-lake',
    config: {
      presetId: 'executive-silver',
      fuselage: 'rescue-aerodynamic',
      tail: 'high-swept-rotor',
      gear: 'skids-tactical',
      rotor: 'five-blade-composite',
      primaryColor: '#cbd5e1',
      accentColor: '#334155',
      trimColor: '#0ea5e9',
      finish: 'metallic',
      doorsOpen: false,
      flirTurret: false,
      rocketPods: false,
      rescueHoist: false,
      searchlight: false,
      wireCutters: false,
      rotorRpm: 0.95,
      rotorSpread: 0,
      registrationCode: 'N-640V',
    },
  },
];
