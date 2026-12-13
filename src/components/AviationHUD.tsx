import React from 'react';
import { ArrowDown, ArrowUp, RotateCcw, RotateCw } from 'lucide-react';
import { AppMode, EnvironmentId, FlightControlsInput, FlightTelemetry } from '../types/helicopter';

interface AviationHUDProps {
  telemetry: FlightTelemetry;
  mode: AppMode;
  environment: EnvironmentId;
  onFlightControlChange: (key: keyof FlightControlsInput, active: boolean) => void;
}

export const AviationHUD: React.FC<AviationHUDProps> = ({
  telemetry,
  mode,
  environment,
  onFlightControlChange,
}) => {
  // Map helicopter world coordinates (-195..195) to 112x112 minimap
  const mapX = 56 + (telemetry.positionX / 195) * 48;
  const mapY = 56 + (telemetry.positionZ / 195) * 48;
  const hasWater = environment === 'alpine-lake' || environment === 'harbor-channel';

  const holdBtn = (key: keyof FlightControlsInput) => ({
    onPointerDown: () => onFlightControlChange(key, true),
    onPointerUp: () => onFlightControlChange(key, false),
    onPointerLeave: () => onFlightControlChange(key, false),
    onPointerCancel: () => onFlightControlChange(key, false),
  });

  // Circular gauge arc math for Rotor RPM
  const rpmRatio = Math.min(1, Math.max(0, telemetry.rotorRpmPct / 100));
  const arcCircumference = 2 * Math.PI * 26;
  const rpmDash = rpmRatio * arcCircumference * 0.75;

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-4 sm:p-5">
      {/* Tactical Compass & Speed/Alt Readouts (Image 2 inspired) */}
      <div className="mt-14 sm:mt-0 sm:self-end xl:self-center flex items-center gap-5 rounded-lg border border-slate-700/60 bg-slate-950/84 px-5 py-2 text-slate-100">
        <div className="flex flex-col items-end">
          <span className="text-[11px] font-medium tracking-wider text-slate-400">IAS</span>
          <span className="font-mono-tabular text-base font-semibold text-amber-400">
            {telemetry.airspeedKnots} kt
          </span>
        </div>

        <div className="h-7 w-px bg-slate-800" />

        <div className="flex flex-col items-center min-w-[116px]">
          <span className="text-[11px] font-medium tracking-wider text-slate-400">HDG</span>
          <div className="flex items-baseline gap-2">
            <span className="font-mono-tabular text-lg font-bold tracking-tight text-white">
              {String(telemetry.headingDeg).padStart(3, '0')}°
            </span>
            <span className="text-xs font-medium text-emerald-400">
              {telemetry.overWater ? 'WATER' : 'LAND'}
            </span>
          </div>
        </div>

        <div className="h-7 w-px bg-slate-800" />

        <div className="flex flex-col items-start">
          <span className="text-[11px] font-medium tracking-wider text-slate-400">AGL</span>
          <span className="font-mono-tabular text-base font-semibold text-sky-300">
            {telemetry.altitudeMeters.toFixed(1)} m
          </span>
        </div>
      </div>

      {/* Bottom Flanks: Tactical Radar Minimap (Left) & Rotor Dial / Flight Pad (Right) */}
      <div className="flex items-end justify-between gap-4 pb-2">
        {/* Tactical Radar Minimap (Images 1 & 2) */}
        <div className="hidden sm:flex flex-col gap-1.5 rounded-lg border border-slate-700/60 bg-slate-950/82 p-2.5">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span className="font-medium tracking-wide text-slate-300">Tactical Map</span>
            <span className="font-mono-tabular">
              {Math.round(telemetry.positionX)}E / {Math.round(telemetry.positionZ)}N
            </span>
          </div>
          <svg
            width="112"
            height="112"
            viewBox="0 0 112 112"
            className="rounded border border-slate-800 bg-slate-900"
          >
            {/* Water zone indicator */}
            {hasWater && (
              <rect x="0" y="60" width="112" height="52" fill="rgba(14, 116, 144, 0.28)" />
            )}
            {/* Grid rings */}
            <circle cx="56" cy="56" r="22" fill="none" stroke="rgba(148,163,184,0.18)" strokeWidth="1" />
            <circle cx="56" cy="56" r="44" fill="none" stroke="rgba(148,163,184,0.18)" strokeWidth="1" />
            <line x1="56" y1="4" x2="56" y2="108" stroke="rgba(148,163,184,0.12)" strokeWidth="1" />
            <line x1="4" y1="56" x2="108" y2="56" stroke="rgba(148,163,184,0.12)" strokeWidth="1" />
            {/* Helipad H marker */}
            <rect x="52" y="52" width="8" height="8" rx="1" fill="none" stroke="#eab308" strokeWidth="1.2" />
            {/* Helicopter icon */}
            <g transform={`translate(${mapX}, ${mapY}) rotate(${telemetry.headingDeg})`}>
              <polygon points="0,-6 4.5,5 0,2.5 -4.5,5" fill="#f59e0b" />
            </g>
          </svg>
        </div>

        {/* Right side: Rotor Gauge + On-screen Flight Pad in Flight Mode */}
        <div className="ml-auto flex items-end gap-3">
          {mode === 'flight' && (
            <div className="pointer-events-auto flex items-center gap-2 rounded-lg border border-slate-700/60 bg-slate-950/84 p-2">
              <div className="grid grid-cols-3 gap-1">
                <button
                  type="button"
                  aria-label="Yaw Left"
                  {...holdBtn('yawLeft')}
                  className="flex h-9 w-9 items-center justify-center rounded bg-slate-800/90 text-slate-200 hover:bg-slate-700 active:bg-amber-500 active:text-slate-950"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-label="Pitch Forward"
                  {...holdBtn('forward')}
                  className="flex h-9 w-9 items-center justify-center rounded bg-slate-800/90 text-xs font-semibold text-slate-200 hover:bg-slate-700 active:bg-amber-500 active:text-slate-950"
                >
                  W
                </button>
                <button
                  type="button"
                  aria-label="Yaw Right"
                  {...holdBtn('yawRight')}
                  className="flex h-9 w-9 items-center justify-center rounded bg-slate-800/90 text-slate-200 hover:bg-slate-700 active:bg-amber-500 active:text-slate-950"
                >
                  <RotateCw className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-label="Bank Left"
                  {...holdBtn('left')}
                  className="flex h-9 w-9 items-center justify-center rounded bg-slate-800/90 text-xs font-semibold text-slate-200 hover:bg-slate-700 active:bg-amber-500 active:text-slate-950"
                >
                  A
                </button>
                <button
                  type="button"
                  aria-label="Pitch Backward"
                  {...holdBtn('backward')}
                  className="flex h-9 w-9 items-center justify-center rounded bg-slate-800/90 text-xs font-semibold text-slate-200 hover:bg-slate-700 active:bg-amber-500 active:text-slate-950"
                >
                  S
                </button>
                <button
                  type="button"
                  aria-label="Bank Right"
                  {...holdBtn('right')}
                  className="flex h-9 w-9 items-center justify-center rounded bg-slate-800/90 text-xs font-semibold text-slate-200 hover:bg-slate-700 active:bg-amber-500 active:text-slate-950"
                >
                  D
                </button>
              </div>
              <div className="flex flex-col gap-1">
                <button
                  type="button"
                  aria-label="Collective Up"
                  {...holdBtn('ascend')}
                  className="flex h-9 w-10 items-center justify-center rounded bg-slate-800/90 text-emerald-300 hover:bg-slate-700 active:bg-emerald-500 active:text-slate-950"
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-label="Collective Down"
                  {...holdBtn('descend')}
                  className="flex h-9 w-10 items-center justify-center rounded bg-slate-800/90 text-amber-300 hover:bg-slate-700 active:bg-amber-500 active:text-slate-950"
                >
                  <ArrowDown className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* Circular Rotor RPM & Torque Gauge (Image 1 inspired) */}
          <div className="hidden sm:flex items-center gap-3 rounded-lg border border-slate-700/60 bg-slate-950/82 px-3 py-2">
            <div className="relative flex h-16 w-16 items-center justify-center">
              <svg width="64" height="64" viewBox="0 0 64 64" className="-rotate-[225deg]">
                <circle
                  cx="32"
                  cy="32"
                  r="26"
                  fill="none"
                  stroke="rgba(148,163,184,0.2)"
                  strokeWidth="5"
                  strokeDasharray={`${arcCircumference * 0.75} ${arcCircumference}`}
                  strokeLinecap="round"
                />
                <circle
                  cx="32"
                  cy="32"
                  r="26"
                  fill="none"
                  stroke="#f59e0b"
                  strokeWidth="5"
                  strokeDasharray={`${rpmDash} ${arcCircumference}`}
                  strokeLinecap="round"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="font-mono-tabular text-xs font-bold text-white">
                  {telemetry.rotorRpmPct}%
                </span>
                <span className="text-[9px] font-medium text-slate-400">RPM</span>
              </div>
            </div>
            <div className="flex flex-col gap-1 text-xs">
              <div className="flex items-center justify-between gap-3">
                <span className="text-slate-400">TRQ</span>
                <span className="font-mono-tabular font-semibold text-slate-100">
                  {telemetry.torquePct}%
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-slate-400">V/S</span>
                <span className="font-mono-tabular font-semibold text-slate-100">
                  {telemetry.verticalSpeedFpm}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-slate-400">BNK</span>
                <span className="font-mono-tabular font-semibold text-slate-100">
                  {telemetry.rollDeg}°
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
