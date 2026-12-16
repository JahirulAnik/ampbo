import type { Rule } from './rule';
import { pinFunction } from './pin-function';
import { voltageMismatch } from './voltage-mismatch';
import { supplyVoltage } from './supply-voltage';
import { ledResistor } from './led-resistor';
import { bootPin } from './boot-pin';
import { pinConflict } from './pin-conflict';
import { i2c } from './i2c';
import { buttonPullup } from './button-pullup';
import { adc2Wifi } from './adc2-wifi';
import { unwired } from './unwired';

/** Add new rules here. Order does not matter: check() sorts findings by severity. */
export const rules: Rule[] = [pinFunction, voltageMismatch, supplyVoltage, ledResistor, bootPin, pinConflict, i2c, buttonPullup, adc2Wifi, unwired];
export type { Rule };
