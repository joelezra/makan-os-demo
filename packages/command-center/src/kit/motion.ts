/**
 * The floating layer's motion (glass.tsx), in Apple's two spring numbers: a damping ratio
 * (1 settles without overshoot) and a response in seconds (how quickly it
 * gets there). `springEasing` turns one into a CSS `linear()` curve, so a
 * transition between states is a spring yet stays interruptible (a CSS
 * transition retargets from where it is) and runs on the compositor.
 * `Spring2D` is the same spring integrated per frame for a drag release:
 * it starts from the live position with the finger's velocity.
 */
export interface SpringSpec {
  readonly damping: number;
  readonly response: number;
}

export const MORPH: SpringSpec = { damping: 0.9, response: 0.34 };
export const THROW: SpringSpec = { damping: 0.78, response: 0.38 };

function springAt({ damping, response }: SpringSpec, t: number): number {
  const omega = (2 * Math.PI) / response;
  if (damping >= 1) return 1 - Math.exp(-omega * t) * (1 + omega * t);
  const decay = damping * omega;
  const damped = omega * Math.sqrt(1 - damping * damping);
  return 1 - Math.exp(-decay * t) * (Math.cos(damped * t) + (decay / damped) * Math.sin(damped * t));
}

export function springEasing(spec: SpringSpec): { readonly easing: string; readonly ms: number } {
  let settle = 0.05;
  for (let t = 0.05; t < 3; t += 0.01) {
    if (Math.abs(1 - springAt(spec, t)) > 0.001) settle = t + 0.01;
  }
  const points = 48;
  const stops = Array.from({ length: points + 1 }, (_, i) => springAt(spec, (settle * i) / points).toFixed(4));
  stops[points] = '1';
  return { easing: `linear(${stops.join(', ')})`, ms: Math.round(settle * 1000) };
}

export function project(velocity: number, deceleration = 0.99): number {
  return ((velocity / 1000) * deceleration) / (1 - deceleration);
}

export class Spring2D {
  private x = 0;
  private y = 0;
  private vx = 0;
  private vy = 0;
  private target = { x: 0, y: 0 };
  private frame = 0;
  private last = 0;
  private readonly spec: SpringSpec;
  private readonly draw: (x: number, y: number) => void;

  constructor(spec: SpringSpec, draw: (x: number, y: number) => void) {
    this.spec = spec;
    this.draw = draw;
  }

  set(x: number, y: number): void {
    this.stop();
    this.x = x;
    this.y = y;
    this.vx = 0;
    this.vy = 0;
    this.draw(x, y);
  }

  position(): { readonly x: number; readonly y: number } {
    return { x: this.x, y: this.y };
  }

  to(x: number, y: number, velocity: { readonly x: number; readonly y: number } = { x: this.vx, y: this.vy }, done?: () => void): void {
    this.target = { x, y };
    this.vx = velocity.x;
    this.vy = velocity.y;
    cancelAnimationFrame(this.frame);
    this.last = performance.now();
    const omega = (2 * Math.PI) / this.spec.response;
    const stiffness = omega * omega;
    const friction = 2 * this.spec.damping * omega;
    const tick = (now: number) => {
      let dt = Math.min(0.064, (now - this.last) / 1000);
      this.last = now;
      // Fixed small steps keep the integration stable at any frame rate.
      while (dt > 0) {
        const h = Math.min(dt, 1 / 240);
        this.vx += (-stiffness * (this.x - this.target.x) - friction * this.vx) * h;
        this.vy += (-stiffness * (this.y - this.target.y) - friction * this.vy) * h;
        this.x += this.vx * h;
        this.y += this.vy * h;
        dt -= h;
      }
      const resting = Math.hypot(this.x - this.target.x, this.y - this.target.y) < 0.3 && Math.hypot(this.vx, this.vy) < 8;
      if (resting) {
        this.x = this.target.x;
        this.y = this.target.y;
        this.vx = 0;
        this.vy = 0;
      }
      this.draw(this.x, this.y);
      if (resting) done?.();
      else this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }

  stop(): void {
    cancelAnimationFrame(this.frame);
  }
}

export const reducedMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;
