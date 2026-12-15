import { describe, expect, it } from 'vitest';
import { createClearWeatherState } from '../environment';
import {
  createInitialPhysicsState,
  TruckPhysicsEngine,
  TRUCK_SPECS,
} from '../physics';
import { buildTerrainField, ROUTES } from '../routes';
import { ControlInput, PayloadClass, TrailerId, WeatherState } from '../types';

describe('TruckPhysicsEngine', () => {
  const route = ROUTES[0];
  const terrain = buildTerrainField(route);

  function simulateRun(opts: {
    trailerId?: TrailerId;
    payloadClass?: PayloadClass;
    weather?: WeatherState;
    steps: number;
    controlAtStep: (step: number) => ControlInput;
  }) {
    const engine = new TruckPhysicsEngine();
    const state = createInitialPhysicsState(route, terrain, {
      trailerId: opts.trailerId ?? 'box_van',
      payloadClass: opts.payloadClass ?? 'standard',
      weather: {
        type: opts.weather?.type ?? 'clear',
        intensity: opts.weather?.intensity ?? 0,
      },
    });
    const weather = opts.weather ?? createClearWeatherState();
    for (let i = 0; i < opts.steps; i++) {
      engine.step(state, opts.controlAtStep(i), terrain, route, 1 / 60, weather);
    }
    return state;
  }

  it('produces zero NaNs, respects kingpin lock bounds, and stays deterministic across resets', () => {
    const control = (step: number): ControlInput => ({
      throttle: step < 300 ? 0.9 : 0,
      brake: step >= 360 ? 0.8 : 0,
      reverse: 0,
      steer: step < 180 ? 0.45 : -0.35,
      handbrake: false,
    });

    const runA = simulateRun({
      trailerId: 'double_van',
      payloadClass: 'heavy',
      steps: 600,
      controlAtStep: control,
    });
    const runB = simulateRun({
      trailerId: 'double_van',
      payloadClass: 'heavy',
      steps: 600,
      controlAtStep: control,
    });

    const numericValues = [
      runA.tractorX,
      runA.tractorY,
      runA.tractorZ,
      runA.tractorYaw,
      runA.speed,
      runA.kingpinAngle,
      runA.trailerX,
      runA.trailerZ,
      runA.trailerYaw,
      runA.trailer2X,
      runA.trailer2Z,
      runA.trailer2Yaw,
    ];
    for (const v of numericValues) {
      expect(Number.isFinite(v)).toBe(true);
    }
    expect(Math.abs(runA.kingpinAngle)).toBeLessThanOrEqual(TRUCK_SPECS.maxKingpinAngle + 1e-6);

    expect(runA.tractorX).toBe(runB.tractorX);
    expect(runA.tractorZ).toBe(runB.tractorZ);
    expect(runA.tractorYaw).toBe(runB.tractorYaw);
    expect(runA.trailerYaw).toBe(runB.trailerYaw);
    expect(runA.trailer2Yaw).toBe(runB.trailer2Yaw);
  });

  it('increases stopping distance for heavier payloads and snowy/icy weather', () => {
    const accelControl = (): ControlInput => ({
      throttle: 1,
      brake: 0,
      reverse: 0,
      steer: 0,
      handbrake: false,
    });
    const brakeControl = (): ControlInput => ({
      throttle: 0,
      brake: 1,
      reverse: 0,
      steer: 0,
      handbrake: false,
    });

    const measureBrakeDist = (payloadClass: PayloadClass, weather: WeatherState) => {
      const engine = new TruckPhysicsEngine();
      const state = createInitialPhysicsState(route, terrain, {
        trailerId: 'box_van',
        payloadClass,
        weather: { type: weather.type, intensity: weather.intensity },
      });
      for (let i = 0; i < 420 && state.speed < 10.0; i++) {
        engine.step(state, accelControl(), terrain, route, 1 / 60, weather);
      }
      const brakeStartX = state.tractorX;
      const brakeStartZ = state.tractorZ;
      for (let i = 0; i < 240; i++) {
        engine.step(state, brakeControl(), terrain, route, 1 / 60, weather);
      }
      return Math.hypot(state.tractorX - brakeStartX, state.tractorZ - brakeStartZ);
    };

    const clear = createClearWeatherState();
    const blizzard: WeatherState = {
      type: 'blizzard',
      intensity: 1,
      wetness: 0.3,
      snowCover: 1,
      temperatureC: -9,
      windSpeedMs: 18,
      windDirectionRad: Math.PI * 0.5,
      precipitationRate: 8,
    };

    const lightClearDist = measureBrakeDist('light', clear);
    const oversizeClearDist = measureBrakeDist('oversize', clear);
    const oversizeBlizzardDist = measureBrakeDist('oversize', blizzard);

    expect(oversizeClearDist).toBeGreaterThan(lightClearDist);
    expect(oversizeBlizzardDist).toBeGreaterThan(oversizeClearDist);
  });

  it('applies stronger crosswind yaw drift to high-area curtainside than flatbed', () => {
    const crosswind: WeatherState = {
      type: 'storm',
      intensity: 1,
      wetness: 0.4,
      snowCover: 0,
      temperatureC: 10,
      windSpeedMs: 18,
      windDirectionRad: route.startPos.yaw + Math.PI * 0.5,
      precipitationRate: 10,
    };
    const straightDrive = (): ControlInput => ({
      throttle: 0.9,
      brake: 0,
      reverse: 0,
      steer: 0,
      handbrake: false,
    });

    const flatbed = simulateRun({
      trailerId: 'flatbed',
      payloadClass: 'standard',
      weather: crosswind,
      steps: 240,
      controlAtStep: straightDrive,
    });
    const curtainside = simulateRun({
      trailerId: 'curtainside',
      payloadClass: 'standard',
      weather: crosswind,
      steps: 240,
      controlAtStep: straightDrive,
    });

    const flatbedDrift = Math.abs(flatbed.trailerYaw - route.startPos.yaw);
    const curtainsideDrift = Math.abs(curtainside.trailerYaw - route.startPos.yaw);
    expect(curtainsideDrift).toBeGreaterThan(flatbedDrift);
  });

  it('preserves responsive low-speed turning and trailer tracking during snow maneuvering', () => {
    const slowTurn = (): ControlInput => ({
      throttle: 0.35,
      brake: 0,
      reverse: 0,
      steer: 0.85,
      handbrake: false,
    });

    const measureTurnOverDist = (weather: WeatherState) => {
      const engine = new TruckPhysicsEngine();
      const state = createInitialPhysicsState(route, terrain, {
        trailerId: 'box_van',
        payloadClass: 'standard',
        weather: { type: weather.type, intensity: weather.intensity },
      });
      let prevX = state.tractorX;
      let prevZ = state.tractorZ;
      let dist = 0;
      for (let i = 0; i < 300 && dist < 3.0; i++) {
        engine.step(state, slowTurn(), terrain, route, 1 / 60, weather);
        dist += Math.hypot(state.tractorX - prevX, state.tractorZ - prevZ);
        prevX = state.tractorX;
        prevZ = state.tractorZ;
      }
      return {
        tractorTurnPerM: Math.abs(state.tractorYaw - route.startPos.yaw) / Math.max(0.1, dist),
        trailerTurnPerM: Math.abs(state.trailerYaw - route.startPos.yaw) / Math.max(0.1, dist),
      };
    };

    const dry = measureTurnOverDist(createClearWeatherState());
    const snowy = measureTurnOverDist({
      type: 'blizzard',
      intensity: 1,
      wetness: 0.2,
      snowCover: 0.9,
      temperatureC: -8,
      windSpeedMs: 18,
      windDirectionRad: route.startPos.yaw + Math.PI * 0.5,
      precipitationRate: 8,
    });

    expect(dry.tractorTurnPerM).toBeGreaterThan(0.02);
    expect(snowy.tractorTurnPerM / dry.tractorTurnPerM).toBeGreaterThan(0.92);
    expect(snowy.trailerTurnPerM / dry.trailerTurnPerM).toBeGreaterThan(0.9);
  });

  it('uses elliptical boulder collision bounds so diagonal outer air corners do not trigger phantom hits', () => {
    const boulderRoute = {
      ...route,
      obstacles: [
        {
          id: 'test_boulder',
          kind: 'boulder' as const,
          x: 0,
          z: 0,
          width: 6,
          length: 6,
          height: 3.2,
          yaw: 0,
        },
      ],
    };
    const bTerrain = buildTerrainField(boulderRoute);
    const engine = new TruckPhysicsEngine();
    const state = createInitialPhysicsState(boulderRoute, bTerrain, {
      trailerId: 'box_van',
      payloadClass: 'standard',
      weather: { type: 'clear', intensity: 0 },
    });
    // Position tractor axle so front bumper (~+5.7m along yaw=0) sits outside the ellipse (dist from (0,0) = 3.9m > 2.58+1.18=3.76m)
    // while well inside the old rectangular OBB diagonal corner (3.0+1.18 = 4.18m on X and Z).
    state.tractorYaw = 0;
    state.trailerYaw = 0;
    state.tractorX = 3.0;
    state.tractorZ = -2.5;
    state.trailerX = 3.0;
    state.trailerZ = -10.5;

    engine.step(
      state,
      { throttle: 0, brake: 0, reverse: 0, steer: 0, handbrake: false },
      bTerrain,
      boulderRoute,
      1 / 60,
      createClearWeatherState(),
    );
    expect(state.impacts).toBe(0);
  });

  it('builds all 22 routes with expanded >=360m terrain and stable physics on large Play Areas', () => {
    expect(ROUTES.length).toBe(22);
    const proving = ROUTES.find((r) => r.id === 'grand_proving_grounds');
    expect(proving).toBeDefined();
    const pTerrain = buildTerrainField(proving!);
    expect(pTerrain.size).toBeGreaterThanOrEqual(360);

    const engine = new TruckPhysicsEngine();
    const state = createInitialPhysicsState(proving!, pTerrain, {
      trailerId: 'double_van',
      payloadClass: 'heavy',
      weather: { type: 'clear', intensity: 0 },
    });
    for (let i = 0; i < 180; i++) {
      engine.step(
        state,
        { throttle: 0.85, brake: 0, reverse: 0, steer: 0.2, handbrake: false },
        pTerrain,
        proving!,
        1 / 60,
        createClearWeatherState(),
      );
    }
    expect(state.impacts).toBe(0);
    expect(Math.hypot(state.tractorX, state.tractorZ)).toBeLessThan(proving!.boundsRadius);
  });

  it('simulates viscosity-dependent slosh and rim spill on open-top liquid trailers', () => {
    const aggressive = (step: number): ControlInput => {
      if (step < 180) {
        return { throttle: 1, brake: 0, reverse: 0, steer: step > 100 ? 0.9 : 0, handbrake: false };
      }
      if (step < 240) {
        return { throttle: 0, brake: 1, reverse: 0, steer: -0.95, handbrake: true };
      }
      return { throttle: 0.9, brake: 0, reverse: 0, steer: step % 60 < 30 ? 0.95 : -0.95, handbrake: false };
    };

    const waterState = simulateRun({
      trailerId: 'open_water',
      payloadClass: 'standard',
      steps: 360,
      controlAtStep: aggressive,
    });
    const bitumenState = simulateRun({
      trailerId: 'open_bitumen',
      payloadClass: 'standard',
      steps: 360,
      controlAtStep: aggressive,
    });
    const gentleWater = simulateRun({
      trailerId: 'open_water',
      payloadClass: 'standard',
      steps: 180,
      controlAtStep: () => ({
        throttle: 0.35,
        brake: 0,
        reverse: 0,
        steer: 0.08,
        handbrake: false,
      }),
    });

    expect(waterState.hasLiquidCargo).toBe(true);
    expect(waterState.liquidFillLevel).toBeLessThan(0.95);
    expect(waterState.liquidSpilledFraction).toBeGreaterThan(bitumenState.liquidSpilledFraction);
    expect(gentleWater.liquidFillLevel).toBeGreaterThan(0.99);
  });
});

