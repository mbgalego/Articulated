export class DynamicResolution {
  private minScale = 0.5;
  private maxScale = 1.0;
  private scale = 1.0;
  private emaMs = 16.7;
  private overSec = 0;
  private underSec = 0;
  private freezeUntilMs = 0;
  private displaySamples: number[] = [];
  private measuredHz = 60;

  public getScale(): number {
    return this.scale;
  }

  public getDisplayHz(): number {
    return this.measuredHz;
  }

  public getEmaMs(): number {
    return this.emaMs;
  }

  public freezeFor(durationMs: number, nowMs = performance.now()): void {
    this.freezeUntilMs = Math.max(this.freezeUntilMs, nowMs + durationMs);
    this.overSec = 0;
    this.underSec = 0;
  }

  public reset(): void {
    this.scale = 1.0;
    this.emaMs = 16.7;
    this.overSec = 0;
    this.underSec = 0;
    this.freezeUntilMs = 0;
  }

  public recordDisplayInterval(rawDtMs: number): number {
    if (this.displaySamples.length >= 30) return this.measuredHz;
    if (rawDtMs >= 4 && rawDtMs <= 40) {
      this.displaySamples.push(rawDtMs);
      if (this.displaySamples.length >= 10) {
        const sorted = [...this.displaySamples].sort((a, b) => a - b);
        const median = sorted[Math.floor(sorted.length / 2)];
        this.measuredHz = Math.max(60, Math.min(165, Math.round(1000 / median)));
      }
    }
    return this.measuredHz;
  }

  public update(
    rawDtMs: number,
    displayHz = this.measuredHz,
    nowMs = 0,
  ): { scale: number; changed: boolean } {
    if (rawDtMs <= 0 || rawDtMs > 250 || (nowMs > 0 && nowMs < this.freezeUntilMs)) {
      this.overSec = 0;
      this.underSec = 0;
      return { scale: this.scale, changed: false };
    }

    const budgetMs = 1000 / Math.min(60, Math.max(60, displayHz));
    const dt = rawDtMs / 1000;
    this.emaMs += (rawDtMs - this.emaMs) * 0.06;

    if (this.emaMs > budgetMs * 1.12) {
      this.overSec += dt;
      this.underSec = 0;
    } else if (this.emaMs < budgetMs * 0.85) {
      this.underSec += dt;
      this.overSec = 0;
    } else {
      this.overSec = Math.max(0, this.overSec - dt);
      this.underSec = Math.max(0, this.underSec - dt);
    }

    const prev = this.scale;
    if (this.overSec > 0.8 && this.scale > this.minScale) {
      this.scale = Math.max(this.minScale, Number((this.scale - 0.1).toFixed(2)));
      this.overSec = 0;
    } else if (this.underSec > 2.0 && this.scale < this.maxScale) {
      this.scale = Math.min(this.maxScale, Number((this.scale + 0.05).toFixed(2)));
      this.underSec = 0;
    }

    return { scale: this.scale, changed: this.scale !== prev };
  }
}
