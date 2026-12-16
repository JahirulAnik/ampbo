const NAMES: Record<string, string> = {
  digital: 'On/off (digital)',
  input: 'Input only',
  pwm: 'PWM: dim LEDs, drive servos',
  adc: 'Analog input: knobs, sensors',
  dac: 'Analog output (DAC)',
  interrupt: 'Interrupts',
  touch: 'Touch sensing',
  'spi-sck': 'SPI clock',
  'spi-mosi': 'SPI data out',
  'spi-miso': 'SPI data in',
  'spi-ss': 'SPI select',
  'uart-tx': 'Serial TX',
  'uart-rx': 'Serial RX',
  'power-5v': '5 V power',
  'power-3v3': '3.3 V power',
  gnd: 'Ground (0 V)',
};

/** Plain-language names for pin functions; duplicates and generic tags are hidden. */
export function functionLabels(fns: string[]): string[] {
  const out: string[] = [];
  for (const f of fns) {
    const bus = /^i2c(\d)-(sda|scl)$/.exec(f);
    if (bus) {
      out.push(`I2C${bus[1]} ${bus[2] === 'sda' ? 'data (SDA)' : 'clock (SCL)'}`);
      continue;
    }
    if (f === 'power' || f === 'i2c-sda' || f === 'i2c-scl') continue;
    out.push(NAMES[f] ?? f);
  }
  return out;
}
