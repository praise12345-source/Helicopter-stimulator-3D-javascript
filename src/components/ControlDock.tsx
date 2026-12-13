import React, { useState } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Download,
  Globe,
  Paintbrush,
  RotateCcw,
  Sliders,
  Waves,
  Wrench,
} from 'lucide-react';
import {
  AppMode,
  CameraPreset,
  EnvironmentId,
  FuselageStyle,
  HELICOPTER_PRESETS,
  HelicopterConfig,
  LandingGearStyle,
  PaintFinish,
  RotorStyle,
  TailStyle,
} from '../types/helicopter';

type DockTab = 'design' | 'equipment' | 'livery' | 'world' | 'camera';

interface ControlDockProps {
  config: HelicopterConfig;
  environment: EnvironmentId;
  mode: AppMode;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onUpdateConfig: (patch: Partial<HelicopterConfig>) => void;
  onApplyPreset: (presetId: HelicopterConfig['presetId']) => void;
  onChangeEnvironment: (env: EnvironmentId) => void;
  onSelectCamera: (preset: CameraPreset) => void;
  onHoverWaterDemo: () => void;
  onResetPad: () => void;
  onCaptureSnapshot: () => void;
}

const SWATCHES = [
  { label: 'Spec-Ops Charcoal', primary: '#1c2128', accent: '#f5b800', trim: '#d97706' },
  { label: 'EMS Rescue Yellow', primary: '#f5c400', accent: '#1e293b', trim: '#dc2626' },
  { label: 'Tactical Olive', primary: '#4b533b', accent: '#272b1f', trim: '#ca8a04' },
  { label: 'Bayou Silver', primary: '#cbd5e1', accent: '#334155', trim: '#0ea5e9' },
  { label: 'Coast Guard Orange', primary: '#ea580c', accent: '#f8fafc', trim: '#1e293b' },
  { label: 'Arctic Blue', primary: '#1e3a5f', accent: '#e2e8f0', trim: '#38bdf8' },
];

export const ControlDock: React.FC<ControlDockProps> = ({
  config,
  environment,
  mode,
  collapsed,
  onToggleCollapse,
  onUpdateConfig,
  onApplyPreset,
  onChangeEnvironment,
  onSelectCamera,
  onHoverWaterDemo,
  onResetPad,
  onCaptureSnapshot,
}) => {
  const [activeTab, setActiveTab] = useState<DockTab>('design');

  const tabs: { id: DockTab; label: string; icon: React.ReactNode }[] = [
    { id: 'design', label: 'Airframe', icon: <Sliders className="h-3.5 w-3.5" /> },
    { id: 'equipment', label: 'Systems', icon: <Wrench className="h-3.5 w-3.5" /> },
    { id: 'livery', label: 'Livery', icon: <Paintbrush className="h-3.5 w-3.5" /> },
    { id: 'world', label: 'World', icon: <Globe className="h-3.5 w-3.5" /> },
    { id: 'camera', label: 'Camera', icon: <Camera className="h-3.5 w-3.5" /> },
  ];

  const segmentedBtn = (active: boolean) =>
    `px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
      active
        ? 'bg-amber-500 text-slate-950 font-semibold'
        : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700/90 hover:text-white'
    }`;

  return (
    <div
      className="fixed bottom-4 left-1/2 z-20 flex w-[min(680px,92vw)] -translate-x-1/2 flex-col items-center transition-transform duration-300 ease-out"
      style={{
        transform: collapsed
          ? 'translate(-50%, calc(100% - 34px))'
          : 'translate(-50%, 0)',
      }}
    >
      {/* Collapse / Expand Handle */}
      <button
        type="button"
        onClick={onToggleCollapse}
        className="flex items-center gap-1.5 rounded-t-lg border border-b-0 border-slate-700/70 bg-slate-950/90 px-4 py-1.5 text-xs font-medium text-slate-200 hover:text-amber-400 cursor-pointer whitespace-nowrap"
      >
        {collapsed ? (
          <>
            <ChevronUp className="h-3.5 w-3.5" />
            <span>Show Controls</span>
          </>
        ) : (
          <>
            <ChevronDown className="h-3.5 w-3.5" />
            <span>Hide Controls</span>
          </>
        )}
      </button>

      {/* Main Dock Container */}
      <div className="w-full rounded-xl border border-slate-700/70 bg-slate-950/92 p-3 shadow-2xl">
        {/* Tab Row */}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
          <div className="flex items-center gap-1 overflow-x-auto">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === tab.id
                    ? 'bg-slate-800 text-amber-400'
                    : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onHoverWaterDemo}
              className="flex items-center gap-1.5 rounded-md bg-sky-500/20 px-2.5 py-1.5 text-xs font-medium text-sky-300 hover:bg-sky-500/30 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Waves className="h-3.5 w-3.5" />
              <span>Water Hover</span>
            </button>
            <button
              type="button"
              onClick={onCaptureSnapshot}
              title="Export PNG Snapshot"
              className="flex items-center gap-1.5 rounded-md bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Snapshot</span>
            </button>
          </div>
        </div>

        {/* Tab Content */}
        {activeTab === 'design' && (
          <div className="space-y-2.5">
            {/* Presets row */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs font-medium text-slate-400">Presets</span>
              {HELICOPTER_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onApplyPreset(p.id)}
                  className={segmentedBtn(config.presetId === p.id)}
                >
                  {p.name}
                </button>
              ))}
            </div>

            {/* Modular Geometry Selectors */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1">
                <div className="text-[11px] font-medium text-slate-400">Fuselage Hull</div>
                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      ['rescue-aerodynamic', 'Rescue'],
                      ['tactical-gunship', 'Gunship'],
                      ['heavy-utility', 'Utility'],
                    ] as [FuselageStyle, string][]
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => onUpdateConfig({ fuselage: val })}
                      className={segmentedBtn(config.fuselage === val)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <div className="text-[11px] font-medium text-slate-400">Tail Architecture</div>
                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      ['fenestron-ducted', 'Fenestron'],
                      ['high-swept-rotor', 'Swept'],
                      ['canted-stabilator', 'Canted'],
                    ] as [TailStyle, string][]
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => onUpdateConfig({ tail: val })}
                      className={segmentedBtn(config.tail === val)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <div className="text-[11px] font-medium text-slate-400">Landing Gear</div>
                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      ['skids-floats', 'Floats'],
                      ['skids-tactical', 'Skids'],
                      ['wheeled-retractable', 'Wheels'],
                    ] as [LandingGearStyle, string][]
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => onUpdateConfig({ gear: val })}
                      className={segmentedBtn(config.gear === val)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <div className="text-[11px] font-medium text-slate-400">Main Rotor</div>
                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      ['four-blade-tipped', '4-Blade'],
                      ['two-blade-wide', '2-Blade'],
                      ['five-blade-composite', '5-Blade'],
                    ] as [RotorStyle, string][]
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => onUpdateConfig({ rotor: val })}
                      className={segmentedBtn(config.rotor === val)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'equipment' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => onUpdateConfig({ doorsOpen: !config.doorsOpen })}
                className={segmentedBtn(config.doorsOpen)}
              >
                {config.doorsOpen ? 'Close Cabin Doors' : 'Open Cabin Doors'}
              </button>
              <button
                type="button"
                onClick={() => onUpdateConfig({ flirTurret: !config.flirTurret })}
                className={segmentedBtn(config.flirTurret)}
              >
                FLIR Sensor Ball
              </button>
              <button
                type="button"
                onClick={() => onUpdateConfig({ rocketPods: !config.rocketPods })}
                className={segmentedBtn(config.rocketPods)}
              >
                Stub-Wing Rockets
              </button>
              <button
                type="button"
                onClick={() => onUpdateConfig({ rescueHoist: !config.rescueHoist })}
                className={segmentedBtn(config.rescueHoist)}
              >
                Rescue Hoist
              </button>
              <button
                type="button"
                onClick={() => onUpdateConfig({ searchlight: !config.searchlight })}
                className={segmentedBtn(config.searchlight)}
              >
                Searchlight
              </button>
              <button
                type="button"
                onClick={() => onUpdateConfig({ wireCutters: !config.wireCutters })}
                className={segmentedBtn(config.wireCutters)}
              >
                Wire Cutters
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="flex items-center gap-3 text-xs text-slate-300">
                <span className="w-28 shrink-0 text-slate-400">Rotor Throttle</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={config.rotorRpm}
                  onChange={(e) => onUpdateConfig({ rotorRpm: parseFloat(e.target.value) })}
                  className="heli-slider flex-1"
                />
                <span className="font-mono-tabular w-10 text-right text-amber-400">
                  {Math.round(config.rotorRpm * 100)}%
                </span>
              </label>

              <label className="flex items-center gap-3 text-xs text-slate-300">
                <span className="w-28 shrink-0 text-slate-400">Exploded View</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={config.rotorSpread}
                  onChange={(e) => onUpdateConfig({ rotorSpread: parseFloat(e.target.value) })}
                  className="heli-slider flex-1"
                />
                <span className="font-mono-tabular w-10 text-right text-sky-300">
                  {Math.round(config.rotorSpread * 100)}%
                </span>
              </label>
            </div>
          </div>
        )}

        {activeTab === 'livery' && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {SWATCHES.map((sw) => {
                const active =
                  config.primaryColor.toLowerCase() === sw.primary.toLowerCase() &&
                  config.accentColor.toLowerCase() === sw.accent.toLowerCase();
                return (
                  <button
                    key={sw.label}
                    type="button"
                    onClick={() =>
                      onUpdateConfig({
                        primaryColor: sw.primary,
                        accentColor: sw.accent,
                        trimColor: sw.trim,
                      })
                    }
                    className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs cursor-pointer whitespace-nowrap ${
                      active
                        ? 'border-amber-400 bg-slate-800 text-white'
                        : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    <span
                      className="h-3 w-3 rounded-sm border border-white/20"
                      style={{ backgroundColor: sw.primary }}
                    />
                    <span>{sw.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-1">
                {(['gloss', 'matte', 'metallic'] as PaintFinish[]).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => onUpdateConfig({ finish: f })}
                    className={segmentedBtn(config.finish === f)}
                  >
                    {f.charAt(0).toUpperCase() + f.slice(1)}
                  </button>
                ))}
              </div>

              <label className="flex items-center gap-1.5 text-xs text-slate-400">
                <span>Primary</span>
                <input
                  type="color"
                  value={config.primaryColor}
                  onChange={(e) => onUpdateConfig({ primaryColor: e.target.value })}
                  className="h-6 w-7 cursor-pointer rounded border border-slate-700 bg-transparent"
                />
              </label>

              <label className="flex items-center gap-1.5 text-xs text-slate-400">
                <span>Accent</span>
                <input
                  type="color"
                  value={config.accentColor}
                  onChange={(e) => onUpdateConfig({ accentColor: e.target.value })}
                  className="h-6 w-7 cursor-pointer rounded border border-slate-700 bg-transparent"
                />
              </label>

              <label className="flex items-center gap-1.5 text-xs text-slate-400">
                <span>Tail ID</span>
                <input
                  type="text"
                  maxLength={8}
                  value={config.registrationCode}
                  onChange={(e) => onUpdateConfig({ registrationCode: e.target.value })}
                  className="font-mono-tabular w-20 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs uppercase text-slate-100 focus:border-amber-400 focus:outline-none"
                />
              </label>
            </div>
          </div>
        )}

        {activeTab === 'world' && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs font-medium text-slate-400">Environment</span>
              {(
                [
                  ['alpine-lake', 'Alpine Valley & Lake'],
                  ['arid-desert', 'Arid Desert Basin'],
                  ['harbor-channel', 'Harbor Quay & Channel'],
                ] as [EnvironmentId, string][]
              ).map(([envId, label]) => (
                <button
                  key={envId}
                  type="button"
                  onClick={() => onChangeEnvironment(envId)}
                  className={segmentedBtn(environment === envId)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 text-xs text-slate-400">
              {mode === 'flight' ? (
                <span>WASD / Arrows: Pitch & Roll · Q/E: Yaw · Space/Shift: Climb</span>
              ) : (
                <span>Drag to orbit · Scroll to zoom</span>
              )}
              <button
                type="button"
                onClick={onResetPad}
                className="flex items-center gap-1 rounded-md bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset Pad</span>
              </button>
            </div>
          </div>
        )}

        {activeTab === 'camera' && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['three-quarter', '3/4 Hero'],
                  ['profile', 'Side Profile'],
                  ['rotor-hub', 'Rotor Mast'],
                  ['tail-fenestron', 'Tail Assembly'],
                  ['cockpit', 'Cockpit Glass'],
                ] as [CameraPreset, string][]
              ).map(([camId, label]) => (
                <button
                  key={camId}
                  type="button"
                  onClick={() => onSelectCamera(camId)}
                  className={segmentedBtn(false)}
                >
                  {label}
                </button>
              ))}
            </div>
            <span className="text-xs text-slate-400">
              Press H to toggle controls · Orbit anytime with mouse
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
