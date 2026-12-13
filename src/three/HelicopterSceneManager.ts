import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { HelicopterAudioEngine } from '../audio/helicopterAudio';
import {
  AppMode,
  CameraPreset,
  EnvironmentId,
  FlightControlsInput,
  FlightTelemetry,
  HelicopterConfig,
} from '../types/helicopter';
import { createEnvironmentRig, EnvironmentRig } from './environmentBuilder';
import { createHelicopterRig, HelicopterRig } from './helicopterBuilder';
import { createProceduralTextures, ProceduralTextureSet } from './textures';

const _camTargetPos = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();
const _forwardVec = new THREE.Vector3();
const _rightVec = new THREE.Vector3();

interface CameraPresetView {
  offset: THREE.Vector3;
  lookAt: THREE.Vector3;
}

const CAMERA_PRESETS: Record<CameraPreset, CameraPresetView> = {
  'three-quarter': {
    offset: new THREE.Vector3(7.4, 3.6, 8.2),
    lookAt: new THREE.Vector3(0, 1.4, -0.5),
  },
  profile: {
    offset: new THREE.Vector3(11.2, 2.2, -0.8),
    lookAt: new THREE.Vector3(0, 1.4, -0.8),
  },
  'rotor-hub': {
    offset: new THREE.Vector3(3.2, 4.4, 3.4),
    lookAt: new THREE.Vector3(0, 2.7, 0.1),
  },
  'tail-fenestron': {
    offset: new THREE.Vector3(4.2, 2.6, -9.2),
    lookAt: new THREE.Vector3(0, 1.7, -5.8),
  },
  cockpit: {
    offset: new THREE.Vector3(2.5, 2.1, 4.8),
    lookAt: new THREE.Vector3(0, 1.25, 1.8),
  },
  chase: {
    offset: new THREE.Vector3(0, 3.8, -13.5),
    lookAt: new THREE.Vector3(0, 1.5, 2.0),
  },
};

export interface SceneManagerOptions {
  container: HTMLElement;
  initialConfig: HelicopterConfig;
  initialEnvironment: EnvironmentId;
  onTelemetry?: (telemetry: FlightTelemetry) => void;
  onContextLostChange?: (lost: boolean) => void;
}

export class HelicopterSceneManager {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private isSoftwareGl: boolean;
  private textures: ProceduralTextureSet;
  private heliRig: HelicopterRig;
  private envRig: EnvironmentRig;
  private keyLight: THREE.DirectionalLight;
  private audioEngine: HelicopterAudioEngine;

  private config: HelicopterConfig;
  private mode: AppMode = 'designer';
  private activeCameraPreset: CameraPreset = 'three-quarter';
  private cameraTransitioning = false;
  private desiredCamPos = new THREE.Vector3(7.4, 3.6, 8.2);
  private desiredLookAt = new THREE.Vector3(0, 1.4, -0.5);

  private clock = new THREE.Clock();
  private frameId = 0;
  private disposed = false;
  private lastTelemetryEmit = 0;

  // Flight state
  private heliPos = new THREE.Vector3(0, 0.01, 0);
  private heliVel = new THREE.Vector3(0, 0, 0);
  private headingRad = -0.35; // Slight scenic angle on pad
  private yawRate = 0;
  private pitchRad = 0;
  private rollRad = 0;
  private currentRpm = 0.92;
  private controlsInput: FlightControlsInput = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    yawLeft: false,
    yawRight: false,
    ascend: false,
    descend: false,
  };

  private onTelemetry?: (telemetry: FlightTelemetry) => void;
  private onContextLostChange?: (lost: boolean) => void;

  constructor(options: SceneManagerOptions) {
    this.container = options.container;
    this.config = { ...options.initialConfig };
    this.currentRpm = this.config.rotorRpm;
    this.onTelemetry = options.onTelemetry;
    this.onContextLostChange = options.onContextLostChange;

    this.isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2),
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(width, height);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    // Procedural Studio Environment reflections for PBR metals and glass
    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    this.camera = new THREE.PerspectiveCamera(48, width / height, 0.25, 900);
    this.camera.position.set(7.4, 3.6, 8.2);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.06;
    this.controls.minDistance = 3.2;
    this.controls.maxDistance = 36;
    this.controls.maxPolarAngle = Math.PI * 0.485;
    this.controls.target.set(0, 1.4, -0.5);
    this.controls.addEventListener('start', () => {
      // Never fight manual user orbit input
      this.cameraTransitioning = false;
    });

    // Warm/cool 3-point outdoor lighting rig
    const hemi = new THREE.HemisphereLight(0xcbe2ff, 0x5c5346, 0.82);
    this.scene.add(hemi);

    this.keyLight = new THREE.DirectionalLight(0xfff4df, 2.35);
    this.keyLight.position.set(24, 34, 22);
    this.keyLight.castShadow = !this.isSoftwareGl;
    this.keyLight.shadow.mapSize.width = 2048;
    this.keyLight.shadow.mapSize.height = 2048;
    this.keyLight.shadow.camera.near = 2;
    this.keyLight.shadow.camera.far = 110;
    const d = 16;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.02;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    const rimLight = new THREE.DirectionalLight(0xa5c9ff, 0.72);
    rimLight.position.set(-22, 16, -24);
    this.scene.add(rimLight);

    // Textures, Environment, Helicopter
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTextures(maxAniso);

    this.envRig = createEnvironmentRig(options.initialEnvironment, this.textures, this.scene);
    this.scene.add(this.envRig.group);

    this.heliRig = createHelicopterRig(this.config, this.textures, this.isSoftwareGl);
    this.heliRig.root.position.copy(this.heliPos);
    this.heliRig.root.rotation.y = this.headingRad;
    this.scene.add(this.heliRig.root);

    this.audioEngine = new HelicopterAudioEngine();

    // Pre-compile shaders on real GPU
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.applyCameraPreset('three-quarter', true);
    this.tick();
  }

  private handleResize = () => {
    if (this.disposed) return;
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  };

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    this.onContextLostChange?.(true);
  };

  private handleContextRestored = () => {
    this.onContextLostChange?.(false);
  };

  private bindEvents() {
    window.addEventListener('resize', this.handleResize);
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored);
  }

  public updateConfig(nextConfig: HelicopterConfig) {
    const needsRebuild =
      nextConfig.fuselage !== this.config.fuselage ||
      nextConfig.tail !== this.config.tail ||
      nextConfig.gear !== this.config.gear ||
      nextConfig.rotor !== this.config.rotor ||
      nextConfig.primaryColor !== this.config.primaryColor ||
      nextConfig.accentColor !== this.config.accentColor ||
      nextConfig.trimColor !== this.config.trimColor ||
      nextConfig.finish !== this.config.finish ||
      nextConfig.flirTurret !== this.config.flirTurret ||
      nextConfig.rocketPods !== this.config.rocketPods ||
      nextConfig.rescueHoist !== this.config.rescueHoist ||
      nextConfig.searchlight !== this.config.searchlight ||
      nextConfig.wireCutters !== this.config.wireCutters ||
      nextConfig.registrationCode !== this.config.registrationCode;

    this.config = { ...nextConfig };
    if (needsRebuild) {
      this.heliRig.rebuild(this.config);
      if (!this.isSoftwareGl) {
        this.renderer.compile(this.scene, this.camera);
      }
    }
  }

  public setEnvironment(env: EnvironmentId) {
    this.envRig.setEnvironment(env, this.scene);
    // Reset helicopter safely onto landing pad if parked
    if (this.mode === 'designer') {
      this.resetPosition();
    }
  }

  public setMode(mode: AppMode) {
    this.mode = mode;
    if (mode === 'flight') {
      this.controls.enabled = false;
      this.cameraTransitioning = false;
      // Gently lift off if parked on pad so flight feels responsive immediately
      if (this.heliPos.y < 1.2) {
        this.heliVel.y = 3.2;
      }
      this.config.doorsOpen = false;
    } else {
      this.controls.enabled = true;
      this.resetPosition();
      this.applyCameraPreset(this.activeCameraPreset, false);
    }
  }

  public resetPosition() {
    this.heliPos.set(0, 0.01, 0);
    this.heliVel.set(0, 0, 0);
    this.headingRad = -0.35;
    this.pitchRad = 0;
    this.rollRad = 0;
    this.yawRate = 0;
    this.heliRig.root.position.copy(this.heliPos);
    this.heliRig.root.rotation.set(0, this.headingRad, 0);
    this.controls.target.set(0, 1.4, -0.5);
  }

  public hoverOverWaterDemo() {
    // Positions helicopter over the lake/harbor water at low hover altitude to showcase water downwash ripples (Image 3)
    this.mode = 'flight';
    this.controls.enabled = false;
    this.heliPos.set(0, 2.8, 28);
    this.heliVel.set(0, 0, 0);
    this.headingRad = 0.55;
    this.pitchRad = 0.03;
    this.rollRad = -0.02;
    this.currentRpm = 0.98;
  }

  public setFlightInput(input: FlightControlsInput) {
    this.controlsInput = { ...input };
  }

  public applyCameraPreset(preset: CameraPreset, instant = false) {
    this.activeCameraPreset = preset;
    const view = CAMERA_PRESETS[preset];
    // Transform relative to helicopter heading around origin in designer mode
    const rotY = this.heliRig.root.rotation.y;
    const cosY = Math.cos(rotY);
    const sinY = Math.sin(rotY);

    const ox = view.offset.x * cosY + view.offset.z * sinY;
    const oz = -view.offset.x * sinY + view.offset.z * cosY;
    const lx = view.lookAt.x * cosY + view.lookAt.z * sinY;
    const lz = -view.lookAt.x * sinY + view.lookAt.z * cosY;

    this.desiredCamPos.set(
      this.heliPos.x + ox,
      this.heliPos.y + view.offset.y,
      this.heliPos.z + oz,
    );
    this.desiredLookAt.set(
      this.heliPos.x + lx,
      this.heliPos.y + view.lookAt.y,
      this.heliPos.z + lz,
    );

    if (instant) {
      this.camera.position.copy(this.desiredCamPos);
      this.controls.target.copy(this.desiredLookAt);
      this.controls.update();
      this.cameraTransitioning = false;
    } else {
      this.cameraTransitioning = true;
    }
  }

  public captureScreenshot(): string {
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL('image/png');
  }

  public unlockAudio() {
    this.audioEngine.unlock();
  }

  public setAudioEnabled(enabled: boolean) {
    this.audioEngine.setEnabled(enabled);
  }

  private updateFlightPhysics(dt: number) {
    const clampedDt = Math.min(dt, 0.05);

    if (this.mode === 'designer') {
      // Smoothly spin to configured RPM
      this.currentRpm = THREE.MathUtils.damp(this.currentRpm, this.config.rotorRpm, 3.2, clampedDt);
      this.pitchRad = THREE.MathUtils.damp(this.pitchRad, 0, 5, clampedDt);
      this.rollRad = THREE.MathUtils.damp(this.rollRad, 0, 5, clampedDt);
      this.heliRig.root.position.copy(this.heliPos);
      this.heliRig.root.rotation.set(this.pitchRad, this.headingRad, this.rollRad, 'YXZ');
      return;
    }

    // Flight Mode: auto-spool RPM to 100%
    this.currentRpm = THREE.MathUtils.damp(this.currentRpm, 1.0, 2.5, clampedDt);

    const input = this.controlsInput;
    const pitchInput = (input.forward ? 1 : 0) - (input.backward ? 1 : 0);
    const rollInput = (input.left ? 1 : 0) - (input.right ? 1 : 0);
    const yawInput = (input.yawLeft ? 1 : 0) - (input.yawRight ? 1 : 0);
    const collectiveInput = (input.ascend ? 1 : 0) - (input.descend ? 1 : 0);

    // Helicopter angular dynamics
    const targetPitch = pitchInput * 0.28; // nose down (+x) moves forward (+z)
    const targetRoll = -rollInput * 0.34;
    const targetYawRate = yawInput * 1.35 + rollInput * 0.45;

    this.pitchRad = THREE.MathUtils.damp(this.pitchRad, targetPitch, 5.2, clampedDt);
    this.rollRad = THREE.MathUtils.damp(this.rollRad, targetRoll, 5.2, clampedDt);
    this.yawRate = THREE.MathUtils.damp(this.yawRate, targetYawRate, 6.0, clampedDt);
    this.headingRad = (this.headingRad + this.yawRate * clampedDt) % (Math.PI * 2);

    // Thrust vectoring from tilted rotor disc
    _forwardVec.set(Math.sin(this.headingRad), 0, Math.cos(this.headingRad));
    _rightVec.set(-Math.cos(this.headingRad), 0, Math.sin(this.headingRad));

    const thrustAccel = 26.0 * this.currentRpm;
    this.heliVel.addScaledVector(_forwardVec, Math.sin(this.pitchRad) * thrustAccel * clampedDt);
    this.heliVel.addScaledVector(_rightVec, -Math.sin(this.rollRad) * thrustAccel * 0.85 * clampedDt);

    // Collective vertical climb/hover
    const targetVy = collectiveInput * 11.5;
    this.heliVel.y = THREE.MathUtils.damp(this.heliVel.y, targetVy, 3.8, clampedDt);

    // Aerodynamic drag
    const hDrag = Math.exp(-0.85 * clampedDt);
    this.heliVel.x *= hDrag;
    this.heliVel.z *= hDrag;

    this.heliPos.addScaledVector(this.heliVel, clampedDt);

    // Keep within expansive navigable basin (radius 195m)
    const distFromOrigin = Math.hypot(this.heliPos.x, this.heliPos.z);
    if (distFromOrigin > 195) {
      const clampScale = 195 / distFromOrigin;
      this.heliPos.x *= clampScale;
      this.heliPos.z *= clampScale;
    }

    // Ground & water clearance clamping
    const groundInfo = this.envRig.groundHeightAt(this.heliPos.x, this.heliPos.z);
    const minY = groundInfo.isWater
      ? this.config.gear === 'skids-floats'
        ? groundInfo.height + 0.02
        : groundInfo.height + 0.85
      : groundInfo.height;

    if (this.heliPos.y < minY) {
      this.heliPos.y = minY;
      if (this.heliVel.y < 0) this.heliVel.y = 0;
    }
    if (this.heliPos.y > 95) {
      this.heliPos.y = 95;
      if (this.heliVel.y > 0) this.heliVel.y = 0;
    }

    this.heliRig.root.position.copy(this.heliPos);
    this.heliRig.root.rotation.set(this.pitchRad, this.headingRad, this.rollRad, 'YXZ');

    // Follow chase camera smoothly
    const speed = Math.hypot(this.heliVel.x, this.heliVel.z);
    const targetFov = THREE.MathUtils.clamp(48 + speed * 0.45, 48, 64);
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 3.5, clampedDt);
      this.camera.updateProjectionMatrix();
    }

    const chaseDist = 13.8;
    const chaseHeight = 4.1;
    _camTargetPos.set(
      this.heliPos.x - Math.sin(this.headingRad) * chaseDist,
      Math.max(groundInfo.height + 1.4, this.heliPos.y + chaseHeight),
      this.heliPos.z - Math.cos(this.headingRad) * chaseDist,
    );
    _lookTarget.set(
      this.heliPos.x + Math.sin(this.headingRad) * 3.5,
      this.heliPos.y + 1.35,
      this.heliPos.z + Math.cos(this.headingRad) * 3.5,
    );

    const camLambda = this.isSoftwareGl ? 12 : 5.5;
    this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camTargetPos.x, camLambda, clampedDt);
    this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _camTargetPos.y, camLambda, clampedDt);
    this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _camTargetPos.z, camLambda, clampedDt);
    this.camera.lookAt(_lookTarget);
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = () => {
    if (this.disposed) return;

    const dt = Math.min(this.clock.getDelta(), 0.08);
    const elapsed = this.clock.elapsedTime;

    this.updateFlightPhysics(dt);

    // Keep keyLight shadow frustum centered on helicopter
    this.keyLight.position.set(
      this.heliPos.x + 24,
      this.heliPos.y + 34,
      this.heliPos.z + 22,
    );
    this.keyLight.target.position.copy(this.heliPos);
    this.keyLight.target.updateMatrixWorld();

    // Update helicopter mechanical animations & environment water downwash
    this.heliRig.updateAnimation(dt, elapsed, this.config, this.currentRpm);
    this.envRig.update(
      dt,
      elapsed,
      this.heliPos.x,
      this.heliPos.y,
      this.heliPos.z,
      this.currentRpm,
    );

    const speedMsForAudio = Math.hypot(this.heliVel.x, this.heliVel.z);
    const torqueLoad = THREE.MathUtils.clamp(
      this.currentRpm * 0.62 + speedMsForAudio * 0.014 + Math.abs(this.heliVel.y) * 0.025,
      0,
      1.1,
    );
    const bladeSlap = THREE.MathUtils.clamp(
      (Math.abs(this.pitchRad) + Math.abs(this.rollRad)) * 1.45 +
        Math.abs(this.heliVel.y) * 0.04,
      0,
      1,
    );
    this.audioEngine.update({
      rpm: this.currentRpm,
      torqueLoad,
      bladeSlap,
      airspeedKnots: speedMsForAudio * 1.94384,
      rotorStyle: this.config.rotor,
      tailStyle: this.config.tail,
    });

    if (this.mode === 'designer') {
      if (this.cameraTransitioning) {
        const lambda = this.isSoftwareGl ? 14 : 6.5;
        this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, this.desiredCamPos.x, lambda, dt);
        this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, this.desiredCamPos.y, lambda, dt);
        this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, this.desiredCamPos.z, lambda, dt);
        this.controls.target.x = THREE.MathUtils.damp(this.controls.target.x, this.desiredLookAt.x, lambda, dt);
        this.controls.target.y = THREE.MathUtils.damp(this.controls.target.y, this.desiredLookAt.y, lambda, dt);
        this.controls.target.z = THREE.MathUtils.damp(this.controls.target.z, this.desiredLookAt.z, lambda, dt);

        if (
          this.camera.position.distanceToSquared(this.desiredCamPos) < 0.002 &&
          this.controls.target.distanceToSquared(this.desiredLookAt) < 0.002
        ) {
          this.cameraTransitioning = false;
        }
      }
      if (Math.abs(this.camera.fov - 48) > 0.05) {
        this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 48, 5, dt);
        this.camera.updateProjectionMatrix();
      }
      this.controls.update();
    }

    this.renderer.render(this.scene, this.camera);

    // Throttled telemetry callback (~15 Hz) so React HUD stays crisp without over-rendering
    if (this.onTelemetry && elapsed - this.lastTelemetryEmit > 0.065) {
      this.lastTelemetryEmit = elapsed;
      const groundInfo = this.envRig.groundHeightAt(this.heliPos.x, this.heliPos.z);
      const speedMs = Math.hypot(this.heliVel.x, this.heliVel.z);
      const headingDeg =
        ((THREE.MathUtils.radToDeg(-this.headingRad) % 360) + 360) % 360;

      this.onTelemetry({
        airspeedKnots: Math.round(speedMs * 1.94384),
        altitudeMeters: Math.max(0, Math.round((this.heliPos.y - groundInfo.height) * 10) / 10),
        headingDeg: Math.round(headingDeg),
        verticalSpeedFpm: Math.round(this.heliVel.y * 196.85),
        pitchDeg: Math.round(THREE.MathUtils.radToDeg(this.pitchRad) * 10) / 10,
        rollDeg: Math.round(THREE.MathUtils.radToDeg(this.rollRad) * 10) / 10,
        rotorRpmPct: Math.round(this.currentRpm * 100),
        torquePct: Math.round(
          THREE.MathUtils.clamp(
            this.currentRpm * 62 + speedMs * 1.4 + Math.abs(this.heliVel.y) * 2.5,
            0,
            105,
          ),
        ),
        positionX: this.heliPos.x,
        positionZ: this.heliPos.z,
        overWater: groundInfo.isWater,
        groundClearance: Math.max(0, this.heliPos.y - groundInfo.height),
      });
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('resize', this.handleResize);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);
    this.controls.dispose();
    this.audioEngine.dispose();
    this.heliRig.dispose();
    this.envRig.dispose();
    this.textures.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
