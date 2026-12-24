// Pace drawing independently of input and the hydraulic simulation. Keep
// fractional frame time on displays whose refresh rate isn't divisible by 30.
export class RenderClock {
  private next = 0;

  reset() {
    this.next = 0;
  }

  due(now: number): boolean {
    const interval = 1000 / 30;
    if (now + 0.5 < this.next) return false;
    this.next = now - this.next >= interval ? now + interval : this.next + interval;
    return true;
  }
}
