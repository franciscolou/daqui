// Nativo: sem motor — GlassSegmented anima o polegar com Animated e
// GlassSwitch usa o Switch do sistema. Ver liquidSlider.web.ts.
import type { LiquidSliderOptions } from './liquidSlider.web';

export function attachLiquidSlider(_options: LiquidSliderOptions) {
  return { setIndex(_index: number) {}, destroy() {} };
}
