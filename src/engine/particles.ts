import type { ParticleEmitterConfig } from '../types/studio';
import { clamp, lerp } from './math';
import { hexToRgb } from './pixelPipeline';

export interface SimParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  rotation: number;
  colorOffset: number;
}

export const PARTICLE_PRESETS: Record<ParticleEmitterConfig['preset'], ParticleEmitterConfig> = {
  fire: {
    preset: 'fire',
    emissionRate: 28,
    lifetime: 0.9,
    velocity: 26,
    direction: -90,
    spread: 34,
    gravity: -18,
    size: 3,
    sizeVariation: 1.5,
    color: '#ffb703',
    colorEnd: '#d62828',
    colorVariation: 0.2,
    opacity: 0.9,
    rotationSpeed: 40,
    maxParticles: 120,
  },
  smoke: {
    preset: 'smoke',
    emissionRate: 14,
    lifetime: 2.0,
    velocity: 14,
    direction: -90,
    spread: 26,
    gravity: -6,
    size: 5,
    sizeVariation: 2.5,
    color: '#9ca3af',
    colorEnd: '#374151',
    colorVariation: 0.15,
    opacity: 0.55,
    rotationSpeed: 20,
    maxParticles: 90,
  },
  sparks: {
    preset: 'sparks',
    emissionRate: 36,
    lifetime: 0.7,
    velocity: 55,
    direction: -70,
    spread: 90,
    gravity: 65,
    size: 1.5,
    sizeVariation: 0.8,
    color: '#fef08a',
    colorEnd: '#f97316',
    colorVariation: 0.1,
    opacity: 1,
    rotationSpeed: 90,
    maxParticles: 140,
  },
  rain: {
    preset: 'rain',
    emissionRate: 60,
    lifetime: 1.4,
    velocity: 95,
    direction: 100,
    spread: 8,
    gravity: 40,
    size: 1.5,
    sizeVariation: 0.5,
    color: '#93c5fd',
    colorEnd: '#3b82f6',
    colorVariation: 0.1,
    opacity: 0.75,
    rotationSpeed: 0,
    maxParticles: 180,
  },
  snow: {
    preset: 'snow',
    emissionRate: 24,
    lifetime: 3.2,
    velocity: 16,
    direction: 90,
    spread: 40,
    gravity: 4,
    size: 2,
    sizeVariation: 1.2,
    color: '#f8fafc',
    colorEnd: '#cbd5e1',
    colorVariation: 0.05,
    opacity: 0.9,
    rotationSpeed: 25,
    maxParticles: 150,
  },
  magic: {
    preset: 'magic',
    emissionRate: 22,
    lifetime: 1.5,
    velocity: 22,
    direction: -90,
    spread: 360,
    gravity: -8,
    size: 2.5,
    sizeVariation: 1.2,
    color: '#8b79ff',
    colorEnd: '#38c9b0',
    colorVariation: 0.3,
    opacity: 0.95,
    rotationSpeed: 120,
    maxParticles: 120,
  },
  dust: {
    preset: 'dust',
    emissionRate: 12,
    lifetime: 3.5,
    velocity: 8,
    direction: -45,
    spread: 180,
    gravity: 1,
    size: 1.5,
    sizeVariation: 0.8,
    color: '#fde68a',
    colorEnd: '#d97706',
    colorVariation: 0.25,
    opacity: 0.5,
    rotationSpeed: 15,
    maxParticles: 80,
  },
  custom: {
    preset: 'custom',
    emissionRate: 20,
    lifetime: 1.2,
    velocity: 30,
    direction: -90,
    spread: 45,
    gravity: 0,
    size: 2,
    sizeVariation: 1,
    color: '#38c9b0',
    colorEnd: '#8b79ff',
    colorVariation: 0.2,
    opacity: 0.9,
    rotationSpeed: 30,
    maxParticles: 100,
  },
};

function hash01(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Deterministic frame-based particle evaluator so scrubbing & exporting GIFs/spritesheets
 * produces consistent particle motion at any timestamp.
 */
export function evaluateParticlesAtTime(
  originX: number,
  originY: number,
  config: ParticleEmitterConfig,
  timeSec: number,
  seedOffset = 1
): Array<{ x: number; y: number; size: number; r: number; g: number; b: number; alpha: number; rotation: number }> {
  const rate = Math.max(1, config.emissionRate);
  const lifetime = Math.max(0.1, config.lifetime);
  const dtSpawn = 1 / rate;
  const maxCheck = Math.min(config.maxParticles, Math.ceil(lifetime * rate) + 2);
  const currentIndex = Math.floor(timeSec / dtSpawn);

  const cStart = hexToRgb(config.color);
  const cEnd = hexToRgb(config.colorEnd || config.color);

  const particles: Array<{ x: number; y: number; size: number; r: number; g: number; b: number; alpha: number; rotation: number }> = [];

  for (let i = 0; i < maxCheck; i++) {
    const idx = currentIndex - i;
    if (idx < 0) break;
    const spawnTime = idx * dtSpawn;
    const age = timeSec - spawnTime;
    if (age < 0 || age > lifetime) continue;

    const s1 = hash01(idx * 3.1 + seedOffset);
    const s2 = hash01(idx * 7.7 + seedOffset + 19);
    const s3 = hash01(idx * 11.3 + seedOffset + 41);
    const s4 = hash01(idx * 17.9 + seedOffset + 73);

    const pLife = lifetime * (0.75 + s4 * 0.5);
    if (age > pLife) continue;
    const t = clamp(age / pLife, 0, 1);

    const angleDeg = config.direction + (s1 - 0.5) * config.spread;
    const angleRad = (angleDeg * Math.PI) / 180;
    const speed = config.velocity * (0.7 + s2 * 0.6);

    const vx = Math.cos(angleRad) * speed;
    const vy = Math.sin(angleRad) * speed;

    const x = originX + vx * age;
    const y = originY + vy * age + 0.5 * config.gravity * age * age;

    const size = Math.max(1, config.size + (s3 - 0.5) * 2 * config.sizeVariation);
    const r = Math.round(lerp(cStart.r, cEnd.r, t));
    const g = Math.round(lerp(cStart.g, cEnd.g, t));
    const b = Math.round(lerp(cStart.b, cEnd.b, t));
    const alpha = config.opacity * (1 - t);

    particles.push({
      x,
      y,
      size,
      r,
      g,
      b,
      alpha,
      rotation: config.rotationSpeed * age,
    });
  }

  return particles;
}
