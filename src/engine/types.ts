// Types mirror data/schema/*.schema.json. The engine never imports UI code.

export type Severity = 'error' | 'warning' | 'info';

export interface Pin {
  id: string;
  label: string;
  code?: string;
  /** A second name for the pin in code (PA5 for D13 on a Nucleo). */
  alias?: string;
  x: number;
  y: number;
  side: 'top' | 'bottom' | 'left' | 'right';
  functions: string[];
  voltage?: number;
  maxCurrentMa?: number;
  maxInputV?: number;
  adc2?: boolean;
  noPullup?: boolean;
  boot?: { severity: 'error' | 'warning'; message: string };
  notes: string[];
  sourceUrl?: string;
  unverified?: boolean;
}

export interface Board {
  id: string;
  name: string;
  mcu: string;
  logicVoltage: number;
  maxInputV: number;
  sources: string[];
  verified: boolean;
  layoutNote?: string;
  image: { width: number; height: number; body: { x: number; y: number; width: number; height: number; color?: string } };
  /** Programming language of the starter code. Default: arduino. */
  language?: 'arduino' | 'python';
  /** Arduino boards only. */
  arduino?: { fqbn: string; servoHeader: string; i2cInit: Record<string, string>; wireObjects?: Record<string, string> };
  pins: Pin[];
  model3d: Model3D;
  specs: BoardSpecs;
  /** Header holes that are not in the pin list (slots written as ~LABEL), keyed by LABEL. */
  otherPins: Record<string, OtherPin>;
  guide: BoardGuide;
}

export interface OtherPin {
  label: string;
  kind: 'power' | 'control' | 'bus' | 'other';
  description: string;
  tip?: string;
}

export interface BoardGuide {
  overview: string;
  strengths: string[];
  tradeoffs: string[];
  safety: string[];
  projects: { title: string; text: string; parts: string[] }[];
  links: { label: string; url: string }[];
}

export interface BoardSpecs {
  processor: string;
  clockMHz: number;
  flashKB: number;
  ramKB: number;
  wireless: string;
  usb: string;
  powerIn: string;
  sizeMm: string;
  bestFor: string;
  source: string;
}

export type ComponentKind =
  | 'header-female' | 'header-male' | 'header-castellated'
  | 'ic' | 'ic-dip' | 'module' | 'usb-b' | 'usb-micro' | 'dc-jack' | 'button'
  | 'led' | 'crystal' | 'regulator' | 'cap' | 'cap-smd' | 'inductor' | 'pins-male' | 'pads'
  | 'header-up' | 'soc' | 'usb-a-stack' | 'rj45' | 'usb-c' | 'hdmi-micro' | 'audio-jack' | 'ffc' | 'jumper';

/** A physical part of the board itself (chip, port, button, header...). Units: mm. */
export interface BoardComponent {
  id: string;
  name: string;
  kind: ComponentKind;
  x: number;
  y: number;
  w?: number;
  d?: number;
  h: number;
  color?: string;
  label?: string;
  facing?: 'left' | 'right' | 'front' | 'back';
  antenna?: number;
  legs?: boolean;
  cols?: number;
  rows?: number;
  /** Headers only: pin ids in order, or "~LABEL" for holes not in the pin list. */
  slots?: string[];
  /** Headers only: slots run along the board's y axis instead of x. */
  vertical?: boolean;
  /** Headers only: which side the printed pin names go (1 = +x/+y, -1 = -x/-y). Default: toward the board centre. */
  labelSide?: 1 | -1;
  /** The part sits on the underside of the board. */
  bottom?: boolean;
  /** Nodes of the board's GLB model that draw this part (instead of the built-in shape). */
  meshes?: string[];
  /** Offset of the number marker in mm, to keep markers of neighbouring parts apart. */
  callout?: [number, number];
  description: string;
  tip?: string;
}

export interface Model3D {
  note?: string;
  /** Vendor 3D model converted by scripts/convert-step.mjs. */
  glb?: { file: string; pcbNode: string; credit: string; creditUrl: string };
  /** What touches the desk: the PCB itself, or header pins under it. */
  restOn?: 'pcb' | 'pins';
  /** Small resistors and capacitors, for realism. */
  smd?: { x: number; y: number; type: 'r' | 'c' | 'c-big'; rot?: boolean; ref?: string }[];
  pcb: {
    width: number;
    depth: number;
    thickness: number;
    color: string;
    silk: string;
    radius?: number;
    holes?: { x: number; y: number; r: number }[];
    title?: { text: string; x: number; y: number; size: number };
  };
  components: BoardComponent[];
}

export type PartPinRole = 'vcc' | 'gnd' | 'drive' | 'sense' | 'bidir' | 'bus-sda' | 'bus-scl';

export interface PartPin {
  id: string;
  label: string;
  role: PartPinRole;
  requires?: string[];
  needsPullup?: boolean;
}

export interface PartDef {
  id: string;
  name: string;
  shortName: string;
  icon: string;
  prefix: string;
  description: string;
  sources: string[];
  supply: { min: number; max: number; peakCurrentMa?: number } | null;
  i2c?: { addresses: number[] };
  resistor?: { forwardVoltage: number; options: number[]; default: number };
  pins: PartPin[];
}

export interface PartProps {
  resistorOhms?: number;
  i2cAddress?: number;
}

/** A part placed in the user's project. */
export interface PlacedPart {
  uid: string; // e.g. LED1
  def: PartDef;
  props: PartProps;
}

/** One wire: a part pin to a board pin. */
export interface Connection {
  part: string; // PlacedPart.uid
  partPin: string; // PartPin.id
  pin: string; // Pin.id
}

export interface Finding {
  rule: string;
  severity: Severity;
  message: string;
  sourceUrl: string;
  pin?: string;
  part?: string;
}
