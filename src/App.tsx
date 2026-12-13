/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Plane, Volume2, VolumeX, Wrench } from 'lucide-react';
import { AviationHUD } from './components/AviationHUD';
import { ControlDock } from './components/ControlDock';
import { HelicopterSceneManager } from './three/HelicopterSceneManager';
import {
  AppMode,
  CameraPreset,
  EnvironmentId,
  FlightControlsInput,
  FlightTelemetry,
  HELICOPTER_PRESETS,
  HelicopterConfig,
  PresetId,
} from './types/helicopter';

const DEFAULT_PRESET = HELICOPTER_PRESETS[0];

const INITIAL_TELEMETRY: FlightTelemetry = {
  airspeedKnots: 0,
  altitudeMeters: 0,
  headingDeg: 20,
  verticalSpeedFpm: 0,
  pitchDeg: 0,
  rollDeg: 0,
  rotorRpmPct: 92,
  torquePct: 57,
  positionX: 0,
  positionZ: 0,
  overWater: false,
  groundClearance: 0,
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const managerRef = useRef<HelicopterSceneManager | null>(null);

  const [config, setConfig] = useState<HelicopterConfig>(DEFAULT_PRESET.config);
  const [environment, setEnvironment] = useState<EnvironmentId>(DEFAULT_PRESET.defaultEnvironment);
  const [mode, setMode] = useState<AppMode>('designer');
  const [hudVisible, setHudVisible] = useState<boolean>(true);
  const [audioEnabled, setAudioEnabled] = useState<boolean>(true);
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(false);
  const [telemetry, setTelemetry] = useState<FlightTelemetry>(INITIAL_TELEMETRY);
  const [contextLost, setContextLost] = useState<boolean>(false);

  const flightInputRef = useRef<FlightControlsInput>({
    forward: false,
    backward: false,
    left: false,
    right: false,
    yawLeft: false,
    yawRight: false,
    ascend: false,
    descend: false,
  });

  // Mount Three.js scene once in isolated ref container
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const manager = new HelicopterSceneManager({
      container: mount,
      initialConfig: DEFAULT_PRESET.config,
      initialEnvironment: DEFAULT_PRESET.defaultEnvironment,
      onTelemetry: (t) => setTelemetry(t),
      onContextLostChange: (lost) => setContextLost(lost),
    });
    managerRef.current = manager;

    return () => {
      manager.dispose();
      managerRef.current = null;
    };
  }, []);

  // Sync config updates to Three.js scene
  useEffect(() => {
    managerRef.current?.updateConfig(config);
  }, [config]);

  // Unlock Web Audio on first user interaction when audio is enabled
  useEffect(() => {
    const handleUnlock = () => {
      if (audioEnabled) {
        managerRef.current?.unlockAudio();
      }
    };
    window.addEventListener('pointerdown', handleUnlock, { passive: true });
    window.addEventListener('keydown', handleUnlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', handleUnlock);
      window.removeEventListener('keydown', handleUnlock);
    };
  }, [audioEnabled]);

  // Keyboard flight controls & 'H' dock collapse shortcut
  useEffect(() => {
    const mapKey = (code: string): keyof FlightControlsInput | null => {
      switch (code) {
        case 'KeyW':
        case 'ArrowUp':
          return 'forward';
        case 'KeyS':
        case 'ArrowDown':
          return 'backward';
        case 'KeyA':
        case 'ArrowLeft':
          return 'left';
        case 'KeyD':
        case 'ArrowRight':
          return 'right';
        case 'KeyQ':
          return 'yawLeft';
        case 'KeyE':
          return 'yawRight';
        case 'Space':
          return 'ascend';
        case 'ShiftLeft':
        case 'ShiftRight':
          return 'descend';
        default:
          return null;
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (e.code === 'KeyH') {
        setDockCollapsed((prev) => !prev);
        return;
      }
      const key = mapKey(e.code);
      if (key) {
        if (e.code === 'Space') e.preventDefault();
        flightInputRef.current[key] = true;
        managerRef.current?.setFlightInput(flightInputRef.current);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const key = mapKey(e.code);
      if (key) {
        flightInputRef.current[key] = false;
        managerRef.current?.setFlightInput(flightInputRef.current);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  const handleUpdateConfig = useCallback((patch: Partial<HelicopterConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleApplyPreset = useCallback((presetId: PresetId) => {
    const found = HELICOPTER_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setConfig({ ...found.config });
    setEnvironment(found.defaultEnvironment);
    managerRef.current?.setEnvironment(found.defaultEnvironment);
  }, []);

  const handleChangeEnvironment = useCallback((env: EnvironmentId) => {
    setEnvironment(env);
    managerRef.current?.setEnvironment(env);
  }, []);

  const handleSwitchMode = useCallback((nextMode: AppMode) => {
    setMode(nextMode);
    if (nextMode === 'flight') {
      setHudVisible(true);
      setDockCollapsed(true);
      setConfig((prev) => ({ ...prev, doorsOpen: false, rotorSpread: 0 }));
    } else {
      setDockCollapsed(false);
    }
    managerRef.current?.setMode(nextMode);
  }, []);

  const handleSelectCamera = useCallback((preset: CameraPreset) => {
    if (mode !== 'designer') {
      setMode('designer');
      managerRef.current?.setMode('designer');
    }
    managerRef.current?.applyCameraPreset(preset, false);
  }, [mode]);

  const handleHoverWaterDemo = useCallback(() => {
    if (environment === 'arid-desert') {
      setEnvironment('alpine-lake');
      managerRef.current?.setEnvironment('alpine-lake');
    }
    setMode('flight');
    setHudVisible(true);
    setDockCollapsed(true);
    setConfig((prev) => ({ ...prev, doorsOpen: false, rotorSpread: 0, rotorRpm: 0.98 }));
    managerRef.current?.hoverOverWaterDemo();
  }, [environment]);

  const handleResetPad = useCallback(() => {
    managerRef.current?.resetPosition();
  }, []);

  const handleFlightControlChange = useCallback(
    (key: keyof FlightControlsInput, active: boolean) => {
      flightInputRef.current[key] = active;
      managerRef.current?.setFlightInput(flightInputRef.current);
    },
    [],
  );

  const handleCaptureSnapshot = useCallback(() => {
    const dataUrl = managerRef.current?.captureScreenshot();
    if (!dataUrl) return;
    const link = document.createElement('a');
    link.download = `heliforge-${config.registrationCode.toLowerCase() || 'aircraft'}.png`;
    link.href = dataUrl;
    link.click();
  }, [config.registrationCode]);

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-slate-950">
      {/* Dedicated Isolated WebGL Viewport Container */}
      <div ref={canvasMountRef} className="absolute inset-0 h-full w-full" />

      {/* WebGL Context Loss Fallback */}
      {contextLost && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-slate-950/90 text-center">
          <div className="max-w-sm rounded-xl border border-slate-700 bg-slate-900 p-6">
            <h2 className="font-display text-xl font-bold text-white">Graphics Context Paused</h2>
            <p className="mt-2 text-sm text-slate-300">
              Restoring WebGL 3D viewport resources automatically.
            </p>
          </div>
        </div>
      )}

      {/* Minimal Top-Left Identity & Mode Switcher */}
      <header className="pointer-events-none fixed top-4 left-4 right-4 z-20 flex items-start justify-between gap-4">
        <div className="pointer-events-auto flex items-center gap-3 rounded-lg border border-slate-700/60 bg-slate-950/84 px-3.5 py-2">
          <div>
            <h1 className="font-display text-lg font-bold tracking-wide text-white leading-none">
              HELIFORGE 3D
            </h1>
            <p className="mt-0.5 text-[11px] text-slate-400">
              {config.registrationCode.toUpperCase()} · {config.fuselage.replace('-', ' ')}
            </p>
          </div>

          <div className="h-6 w-px bg-slate-800" />

          <div className="flex items-center gap-1 rounded-md bg-slate-900 p-0.5">
            <button
              type="button"
              onClick={() => handleSwitchMode('designer')}
              className={`flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'designer'
                  ? 'bg-amber-500 text-slate-950 font-semibold'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Wrench className="h-3.5 w-3.5" />
              <span>Designer</span>
            </button>
            <button
              type="button"
              onClick={() => handleSwitchMode('flight')}
              className={`flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'flight'
                  ? 'bg-amber-500 text-slate-950 font-semibold'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Plane className="h-3.5 w-3.5" />
              <span>Flight Test</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setHudVisible((v) => !v)}
            title="Toggle Aviation HUD"
            className="flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer whitespace-nowrap"
          >
            {hudVisible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">HUD</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const next = !audioEnabled;
              setAudioEnabled(next);
              managerRef.current?.setAudioEnabled(next);
            }}
            title="Toggle Rotor & Turbine Audio"
            className={`flex items-center gap-1 rounded px-2 py-1 text-xs font-medium cursor-pointer whitespace-nowrap ${
              audioEnabled
                ? 'text-amber-400 hover:bg-slate-800'
                : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
            }`}
          >
            {audioEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{audioEnabled ? 'Sound' : 'Muted'}</span>
          </button>
        </div>
      </header>

      {/* Aviation Telemetry & Flight Pad HUD */}
      {hudVisible && (
        <AviationHUD
          telemetry={telemetry}
          mode={mode}
          environment={environment}
          onFlightControlChange={handleFlightControlChange}
        />
      )}

      {/* Collapsible Bottom Control Dock */}
      <ControlDock
        config={config}
        environment={environment}
        mode={mode}
        collapsed={dockCollapsed}
        onToggleCollapse={() => setDockCollapsed((c) => !c)}
        onUpdateConfig={handleUpdateConfig}
        onApplyPreset={handleApplyPreset}
        onChangeEnvironment={handleChangeEnvironment}
        onSelectCamera={handleSelectCamera}
        onHoverWaterDemo={handleHoverWaterDemo}
        onResetPad={handleResetPad}
        onCaptureSnapshot={handleCaptureSnapshot}
      />
    </div>
  );
}
