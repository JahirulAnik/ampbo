// Interactive 3D board on a desk, built from the model3d section of the board JSON.
// Units are millimetres. Board x runs right, board y runs toward the viewer (world z), height is world y.
// Boards with a vendor model (model3d.glb) use its real geometry; other parts use the detailed shapes in parts.tsx.
import { Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Edges, Html, OrbitControls, RoundedBox, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import type { Board, BoardComponent, Pin } from '../../engine';
import { useTheme } from '../../theme';
import { PIN_COLORS } from '../colors';
import { sameSelection, type PinStatus, type Selection, type ViewName } from '../selection';
import { LedLight, MAT, PITCH, PartShape, SmdParts, slotPos } from './parts';
import { chipTexture, matTexture, pcbTextures, shade } from './textures';
import { Underside } from './underside';
import { PART_3D, partBox, type Box } from '../../circuit/arrange';
import { BenchParts, benchBounds, toMM, type BenchState } from './BenchParts';

const MODEL_URLS = import.meta.glob('../../../assets/models/*.glb', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
const modelUrl = (file: string) => Object.entries(MODEL_URLS).find(([k]) => k.endsWith(`/${file}`))?.[1];

export interface LiveState {
  pins: Record<string, number>;
  leds: Record<string, number>;
}

/** "Assemble it" game: parts appear as they are placed; empty spots and solder joints can be tapped. */
export interface AssemblyState {
  placed: Set<string>;
  /** Footprint to highlight as a hint. */
  hint: string | null;
  joints: { id: string; x: number; y: number; done: boolean; bottom: boolean }[];
  onFootprint: (componentId: string) => void;
  onJoint: (jointId: string) => void;
  /** Parts still in the tray, in tray order, and the one picked up. */
  tray?: string[];
  picked?: string | null;
  onPick?: (componentId: string) => void;
}

export interface Board3DProps {
  board: Board;
  selection: Selection;
  pinStatus: Record<string, PinStatus>;
  highlightPins: Set<string>;
  showLabels: boolean;
  /** Hide part names in hover tips (for the "Find the part" game). */
  hideNames?: boolean;
  /** Board turned over, underside up. */
  flipped?: boolean;
  /** While a sketch runs: pin levels (0..1) and brightness of on-board LEDs by component id. */
  live?: LiveState | null;
  assembly?: AssemblyState | null;
  /** Workbench: the project's parts and cables around the board. */
  bench?: BenchState | null;
  /** Left-drag slides the view instead of turning it. */
  panMode?: boolean;
  autoRotate: boolean;
  view: ViewName;
  viewNonce: number;
  onSelect: (s: Selection) => void;
}

type Hover = { key: string; label: string; pos: [number, number, number] } | null;

/** Height of the desk below the PCB: boards with header pins underneath stand on them. */
function deskLevel(board: Board): number {
  if (board.model3d.restOn !== 'pins') return 0;
  const strip = Math.max(...board.model3d.components.filter((c) => c.kind === 'header-male').map((c) => c.h));
  return -(strip + 6.3);
}

export default function Board3D(props: Board3DProps) {
  const { pcb } = props.board.model3d;
  // While a part is dragged the framing stays put, so the part does not slide away from the mouse.
  const kept = useRef<ReturnType<typeof benchBounds> | null>(null);
  let bounds = props.bench ? benchBounds(props.board, props.bench.project) : null;
  if (props.bench?.dragging && kept.current) bounds = kept.current;
  else kept.current = bounds;
  // With a bench, frame the board and every part; the scene is shifted so they are centred.
  const tray = props.assembly?.tray ? trayLayout(props.board) : null;
  const trayW = tray ? tray.width + 10 : 0;
  const size = bounds
    ? Math.max(pcb.width, pcb.depth, bounds.size * 0.95)
    : tray
      ? Math.max(pcb.width + trayW, pcb.depth, tray.depth) * 0.7
      : Math.max(pcb.width, pcb.depth);
  const shift: [number, number, number] = bounds ? [pcb.width / 2 - bounds.cx, 0, pcb.depth / 2 - bounds.cz] : [-trayW / 2, 0, 0];
  const desk = deskLevel(props.board);
  return (
    <Canvas
      key={props.board.id}
      shadows
      dpr={[1, 2]}
      camera={{ position: viewPosition('angle', size, 1, Boolean(props.bench)), fov: 35, near: 1, far: 3000 }}
      gl={{ antialias: true, preserveDrawingBuffer: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 0.85 }}
    >
      <EnvironmentLight />
      <hemisphereLight args={['#fff8ec', '#b9b2a4', 0.35]} />
      <directionalLight
        position={[size * 0.55, size * 1.7, size * 0.9]}
        intensity={1.8}
        color="#fff1dc"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0003}
        shadow-normalBias={0.03}
        shadow-radius={4}
        shadow-camera-left={-size * 1.3}
        shadow-camera-right={size * 1.3}
        shadow-camera-top={size * 1.3}
        shadow-camera-bottom={-size * 1.3}
        shadow-camera-near={1}
        shadow-camera-far={size * 6}
      />
      <directionalLight position={[-size, size * 0.8, -size * 0.6]} intensity={0.5} color="#dfe8ff" />
      <group position={shift}>
        <FlipRig board={props.board} flipped={Boolean(props.flipped)} desk={desk} size={size}>
          <Suspense
            fallback={
              <Html center>
                <div className="loading-3d">Loading the 3D desk…</div>
              </Html>
            }
          >
            <Scene {...props} showLabels={props.showLabels && !props.bench} />
          </Suspense>
        </FlipRig>
        {props.assembly?.tray && (
          <group position={[-pcb.width / 2, 0, -pcb.depth / 2]}>
            <AssemblyTray board={props.board} desk={desk} assembly={props.assembly} />
          </group>
        )}
        {props.bench && (
          <group position={[-pcb.width / 2, 0, -pcb.depth / 2]}>
            <BenchParts board={props.board} bench={props.bench} desk={desk} labels={props.showLabels} />
          </group>
        )}
      </group>
      <Desk size={size} y={desk} />
      <CameraRig size={size} desk={desk} view={props.view} nonce={props.viewNonce} autoRotate={props.autoRotate} panMode={Boolean(props.panMode)} iso={Boolean(props.bench)} />
    </Canvas>
  );
}

function viewPosition(view: ViewName, size: number, k = 1, iso = false): [number, number, number] {
  if (view === 'top') return [0, size * 1.9 * k, size * 0.05 + 0.5];
  if (view === 'front') return [0, size * 0.32 * k, size * 1.6 * k];
  // the Workbench desk is seen more from the corner, like an isometric drawing
  if (iso) return [size * 0.72 * k, size * 1.12 * k, size * 1.18 * k];
  return [size * 0.38 * k, size * 1.15 * k, size * 1.3 * k];
}

/** Narrow (portrait) screens need the camera further away so the whole board fits. */
const fitScale = (aspect: number) => Math.max(1, 1.45 / aspect);

/** Soft studio reflections for metal parts, generated locally (no download). */
function EnvironmentLight() {
  const { gl, scene } = useThree();
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    return () => {
      scene.environment = null;
      env.dispose();
      pmrem.dispose();
    };
  }, [gl, scene]);
  return null;
}

/** Orbit controls plus smooth moves to the preset views. */
function CameraRig({ size, desk, view, nonce, autoRotate, panMode, iso = false }: { size: number; desk: number; view: ViewName; nonce: number; autoRotate: boolean; panMode: boolean; iso?: boolean }) {
  const controls = useRef<OrbitControlsImpl>(null);
  const goal = useRef<THREE.Vector3 | null>(null);
  const { camera, size: viewport } = useThree();
  const k = fitScale(viewport.width / Math.max(1, viewport.height));
  const center = useMemo(() => new THREE.Vector3(0, desk / 3, size * 0.04), [desk, size]);
  useEffect(() => {
    if (nonce > 0) goal.current = new THREE.Vector3(...viewPosition(view, size, k, iso));
  }, [view, nonce, size, k, iso]);
  useEffect(() => {
    if (nonce === 0) {
      camera.position.set(...viewPosition('angle', size, k, iso));
      controls.current?.update();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [k]);
  useFrame(() => {
    if (!goal.current || !controls.current) return;
    camera.position.lerp(goal.current, 0.14);
    controls.current.target.lerp(center, 0.14);
    controls.current.update();
    if (camera.position.distanceTo(goal.current) < 0.05) goal.current = null;
  });
  return (
    <OrbitControls
      ref={controls}
      makeDefault
      target={center}
      enableDamping
      autoRotate={autoRotate}
      autoRotateSpeed={0.7}
      minDistance={size * 0.08}
      zoomToCursor
      maxDistance={size * 3 * k}
      maxPolarAngle={Math.PI * 0.47}
      // Move mode: left-drag slides the desk, right-drag turns. Turn mode: the other way round (Shift + drag also slides).
      mouseButtons={{ LEFT: panMode ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: panMode ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN }}
      touches={{ ONE: panMode ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN }}
      screenSpacePanning
      onStart={() => (goal.current = null)}
    />
  );
}

/** Highest point of the parts on top of the board. */
function topHeight(board: Board): number {
  const T = board.model3d.pcb.thickness;
  return Math.max(T + 1, ...board.model3d.components.filter((c) => !c.bottom).map((c) => componentBox(c, T).max.y));
}

/** Turns the board over (around its long axis) in a short arc, so it lands underside-up on the desk. */
function FlipRig({ board, flipped, desk, size, children }: { board: Board; flipped: boolean; desk: number; size: number; children: ReactNode }) {
  const group = useRef<THREE.Group>(null);
  const progress = useRef(flipped ? 1 : 0);
  const lift = desk + topHeight(board) + 0.05;
  useFrame((_, dt) => {
    const g = group.current;
    if (!g) return;
    const goal = flipped ? 1 : 0;
    const p = progress.current;
    if (Math.abs(goal - p) < 0.001 && g.rotation.x === p * Math.PI) return;
    const next = p + Math.sign(goal - p) * Math.min(Math.abs(goal - p), dt * 1.6);
    progress.current = next;
    const ease = next * next * (3 - 2 * next);
    g.rotation.x = ease * Math.PI;
    g.position.y = ease * lift + Math.sin(ease * Math.PI) * size * 0.35;
  });
  return <group ref={group}>{children}</group>;
}

/** The tint of the mat, its edge, and the table around it. Dark is not black: black parts, cables and wires must stay visible on it. */
const DESK = { light: { mat: '#ebe6dc', edge: '#e4ddcf', table: '#e9e2d2' }, dark: { mat: '#ffffff', edge: '#2a322f', table: '#1d2421' } };

/** A cutting mat on a desk, both catching the board's shadow. */
function Desk({ size, y }: { size: number; y: number }) {
  const theme = useTheme();
  const colors = DESK[theme];
  const matW = size * 2.6;
  const matD = size * 1.9;
  const mat = useMemo(() => {
    const t = matTexture(theme).clone();
    t.repeat.set(matW / 320, matD / 320);
    // keep the grid lines crisp when the desk is seen at a low angle
    t.anisotropy = 8;
    t.needsUpdate = true;
    // a touch darker than white, so the bright lights do not wash the grid out
    return new THREE.MeshStandardMaterial({ map: t, color: DESK[theme].mat, roughness: 0.9 });
  }, [matW, matD, theme]);
  return (
    <group position={[0, y, 0]}>
      <mesh position={[0, -1.2, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[size * 30, size * 30]} />
        <meshStandardMaterial color={colors.table} roughness={0.95} />
      </mesh>
      <RoundedBox args={[matW, 1.2, matD]} radius={0.5} smoothness={2} position={[size * 0.12, -0.6, size * 0.1]} receiveShadow>
        <meshStandardMaterial color={colors.edge} roughness={0.9} />
      </RoundedBox>
      {/* the squared top of the mat: a flat sheet, whose texture coordinates run 0 to 1 across it */}
      <mesh position={[size * 0.12, 0.01, size * 0.1]} rotation={[-Math.PI / 2, 0, 0]} material={mat} receiveShadow>
        <planeGeometry args={[matW - 1, matD - 1]} />
      </mesh>
    </group>
  );
}

function Scene({ board, selection, pinStatus, highlightPins, showLabels, hideNames, flipped = false, live, assembly, bench, onSelect }: Board3DProps) {
  const benchParts = bench?.project.parts;
  /** What the USB cable goes around (board millimetres). */
  const obstacles = useMemo(
    () =>
      (benchParts ?? []).map((p) => {
        const b = partBox(p, p.type === 'breadboard' ? 1 : PART_3D);
        const [x0, y0] = toMM(board, b.x0, b.y0);
        const [x1, y1] = toMM(board, b.x1, b.y1);
        return { x0, y0, x1, y1 };
      }),
    [board, benchParts],
  );
  const { pcb, components, smd = [], glb } = board.model3d;
  const [hover, setHover] = useState<Hover>(null);
  const pins = useMemo(() => new Map(board.pins.map((p) => [p.id, p])), [board]);
  const T = pcb.thickness;
  const desk = deskLevel(board);

  useEffect(() => {
    document.body.style.cursor = hover ? 'pointer' : '';
    return () => {
      document.body.style.cursor = '';
    };
  }, [hover]);

  /** Shared pointer handlers: ignore drags (rotating the board is not a tap). */
  const handlers = (key: string, label: string, pos: [number, number, number], sel: Selection) => ({
    onClick: (e: ThreeEvent<MouseEvent>) => {
      e.stopPropagation();
      if (e.delta > 6) return;
      onSelect(sel);
    },
    onPointerOver: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      setHover({ key, label, pos });
    },
    onPointerOut: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      setHover((h) => (h?.key === key ? null : h));
    },
  });

  const url = glb ? modelUrl(glb.file) : undefined;

  return (
    <group position={[-pcb.width / 2, 0, -pcb.depth / 2]}>
      {url ? <VendorModel url={url} board={board} pins={pins} handlers={handlers} hidden={assembly ? new Set(components.filter((c) => !assembly.placed.has(c.id)).map((c) => c.id)) : undefined} /> : <Pcb board={board} pins={pins} />}
      {assembly && <Joints joints={assembly.joints} T={T} onJoint={assembly.onJoint} />}
      <SmdParts list={smd} T={T} />
      <Underside board={board} pins={pins} joints={!assembly} />
      {!flipped && !assembly && <UsbCable board={board} desk={desk} parts={obstacles} />}
      {components.map((c, i) => {
        const sel: Selection = { kind: 'component', id: c.id };
        const isSel = sameSelection(selection, sel);
        const isHover = hover?.key === `c:${c.id}`;
        const box = componentBox(c, T);
        const top = box.max.y;
        const cx = (box.min.x + box.max.x) / 2;
        const cz = (box.min.z + box.max.z) / 2;
        // Markers and tips go on the side that faces up.
        const up = flipped ? (c.kind === 'header-male' ? box.min.y - 7 : box.min.y) : top;
        const dir = flipped ? -1 : 1;
        const h = handlers(`c:${c.id}`, c.name, [cx, up + dir * 1.5, cz], sel);
        const visibleSide = Boolean(c.slots) || (flipped ? c.bottom : !c.bottom);
        const fromModel = Boolean(url && c.meshes?.length);
        const [ox, oz] = c.callout ?? [0, 0];
        if (assembly && !c.bottom && !assembly.placed.has(c.id)) {
          return <Footprint key={c.id} box={box} T={T} hint={assembly.hint === c.id} onPick={() => assembly.onFootprint(c.id)} />;
        }
        return (
          <group key={c.id}>
            {!fromModel && !c.bottom && !c.vertical && (
              <group {...h}>
                <PartShape c={c} T={T} level={live ? (live.leds[c.id] ?? (/power|on/i.test(c.name) ? 0.3 : 0)) : undefined} />
              </group>
            )}
            {c.vertical && (
              <group {...h} position={[c.x, 0, c.y]} rotation={[0, -Math.PI / 2, 0]}>
                <PartShape c={{ ...c, x: 0, y: 0 }} T={T} />
              </group>
            )}
            {c.bottom && (
              <group {...h} position={[0, T, 0]} scale={[1, -1, 1]}>
                <PartShape c={c} T={T} />
              </group>
            )}
            {fromModel && c.kind === 'ic' && (c.w ?? 0) >= 2 && <ChipMarking c={c} T={T} />}
            {fromModel && c.kind === 'led' && (live ? <LedLight x={c.x + (c.w ?? 0) / 2} z={c.y + (c.d ?? 0) / 2} floor={T} color={c.color ?? '#43a047'} level={live.leds[c.id] ?? (/power|on/i.test(c.name) ? 0.3 : 0)} /> : <LedGlow c={c} T={T} level={1} />)}
            {(isSel || isHover) && <Halo box={box} color={isSel ? PIN_COLORS.selected : '#475569'} />}
            {c.slots?.map((slot, j) => {
              const pin = pins.get(slot);
              const [px, pz] = slotPos(c, j);
              const key = `p:${slot}:${c.id}:${j}`;
              const pinSel: Selection = pin ? { kind: 'pin', id: pin.id } : { kind: 'other', id: slot.slice(1) };
              const color: string | undefined = pin
                ? sameSelection(selection, pinSel)
                  ? PIN_COLORS.selected
                  : highlightPins.has(pin.id)
                    ? PIN_COLORS.highlight
                    : live && (live.pins[pin.id] ?? 0) > 0.02
                      ? PIN_COLORS.live
                      : pinStatus[pin.id]
                      ? PIN_COLORS[pinStatus[pin.id]]
                      : hover?.key === key
                        ? PIN_COLORS.hover
                        : undefined
                : sameSelection(selection, pinSel)
                  ? PIN_COLORS.selected
                  : hover?.key === key
                    ? PIN_COLORS.hover
                    : undefined;
              const other = board.otherPins[slot.slice(1)];
              const label = pin ? `${pin.id} · ${pin.label}` : `${slot.slice(1)} · ${other?.label ?? 'not described yet'}`;
              const ph = handlers(key, label, [px, flipped ? pinBottom(c) - 1.2 : pinTop(c, T) + 1.2, pz], pinSel);
              return <PinSpot key={key} c={c} x={px} z={pz} T={T} color={color} handlers={ph} flipped={flipped} />;
            })}
            {showLabels && visibleSide && (
              <Html position={[cx + ox, up + dir * 2.4, cz + oz]} center zIndexRange={[20, 0]}>
                <button className={`callout${isSel ? ' active' : ''}`} onClick={() => onSelect(sel)} title={hideNames ? undefined : c.name} aria-label={hideNames ? `Marker ${i + 1}` : `${i + 1}: ${c.name}`}>
                  {i + 1}
                </button>
              </Html>
            )}
          </group>
        );
      })}
      {hover && !(hideNames && hover.key.startsWith('c:')) && (
        <Html position={hover.pos} center zIndexRange={[30, 0]} style={{ pointerEvents: 'none' }}>
          <div className="hover-tip">{hover.label}</div>
        </Html>
      )}
    </group>
  );
}

// ---------- geometry helpers ----------

function componentBox(c: BoardComponent, T: number): THREE.Box3 {
  if (c.slots) {
    const n = c.slots.length;
    const top = c.kind === 'header-female' || c.kind === 'header-up' ? T + c.h : c.kind === 'header-male' ? T + 1.4 : T + 0.1;
    const bottom = c.kind === 'header-male' ? -c.h : 0;
    if (c.vertical) return new THREE.Box3(new THREE.Vector3(c.x - PITCH / 2, bottom, c.y - PITCH / 2), new THREE.Vector3(c.x + PITCH / 2, top, c.y + (n - 0.5) * PITCH));
    return new THREE.Box3(new THREE.Vector3(c.x - PITCH / 2, bottom, c.y - PITCH / 2), new THREE.Vector3(c.x + (n - 0.5) * PITCH, top, c.y + PITCH / 2));
  }
  const rows = c.kind === 'led' ? (c.rows ?? 1) : 1;
  if (c.bottom) return new THREE.Box3(new THREE.Vector3(c.x, -Math.max(c.h, 0.2), c.y), new THREE.Vector3(c.x + (c.w ?? 0), 0, c.y + (c.d ?? 0)));
  return new THREE.Box3(new THREE.Vector3(c.x, T, c.y), new THREE.Vector3(c.x + (c.w ?? 0), T + Math.max(c.h, 0.2), c.y + (c.d ?? 0) + (rows - 1) * 2));
}

/** Lowest point of a header pin, where its marker goes when the board is upside down. */
function pinBottom(c: BoardComponent): number {
  if (c.kind === 'header-male') return -c.h - 6.3;
  return -0.6;
}

function pinTop(c: BoardComponent, T: number): number {
  if (c.kind === 'header-female' || c.kind === 'header-up') return T + c.h;
  if (c.kind === 'header-male') return T + 1.4;
  return T;
}

/** Cells of the parts tray beside the board: each part gets a slot sized to its footprint. */
function trayLayout(board: Board) {
  const T = board.model3d.pcb.thickness;
  const parts = board.model3d.components.filter((c) => !c.bottom);
  const cells = parts.map((c) => {
    const box = componentBox(c, T);
    return { c, w: box.max.x - box.min.x + 4, d: box.max.z - box.min.z + 4, box };
  });
  // Shelf packing: fill rows up to the board's width, tallest parts first.
  const maxW = Math.max(board.model3d.pcb.width, ...cells.map((x) => x.w));
  const pos = new Map<string, { x: number; z: number }>();
  let x = 0;
  let z = 0;
  let rowD = 0;
  let width = 0;
  for (const cell of [...cells].sort((p, q) => q.d - p.d)) {
    if (x + cell.w > maxW && x > 0) {
      z += rowD;
      x = 0;
      rowD = 0;
    }
    pos.set(cell.c.id, { x: x + cell.w / 2, z: z + cell.d / 2 });
    x += cell.w;
    rowD = Math.max(rowD, cell.d);
    width = Math.max(width, x);
  }
  return { cells, pos, width, depth: z + rowD };
}

/** The kit's parts laid out in a tray next to the bare board. Tap one to pick it up. */
function AssemblyTray({ board, desk, assembly }: { board: Board; desk: number; assembly: AssemblyState }) {
  const T = board.model3d.pcb.thickness;
  const dark = useTheme() === 'dark';
  const layout = useMemo(() => trayLayout(board), [board]);
  const { pcb } = board.model3d;
  const x0 = pcb.width + 10;
  const z0 = pcb.depth / 2 - layout.depth / 2;
  const left = new Set(assembly.tray ?? []);
  return (
    <group position={[x0, desk, z0]}>
      <RoundedBox args={[layout.width + 6, 2, layout.depth + 6]} radius={1.2} position={[layout.width / 2, 1, layout.depth / 2]} receiveShadow>
        <meshStandardMaterial color={dark ? '#39433f' : '#efe9dc'} roughness={0.8} />
      </RoundedBox>
      {layout.cells.map(({ c, box }) => {
        if (!left.has(c.id)) return null;
        const p = layout.pos.get(c.id)!;
        const cx = (box.min.x + box.max.x) / 2;
        const cz = (box.min.z + box.max.z) / 2;
        const on = assembly.picked === c.id;
        return (
          <group
            key={c.id}
            position={[p.x - cx, 2 - Math.min(0, box.min.y) + (on ? 4 : 0), p.z - cz]}
            onClick={(e) => {
              e.stopPropagation();
              if (e.delta > 6) return;
              assembly.onPick?.(c.id);
            }}
            onPointerOver={() => (document.body.style.cursor = 'pointer')}
            onPointerOut={() => (document.body.style.cursor = '')}
          >
            <PartShape c={c} T={T} />
            <mesh position={[cx, -T + 0.4, cz]} visible={false}>
              <boxGeometry args={[box.max.x - box.min.x + 3, 6, box.max.z - box.min.z + 3]} />
            </mesh>
            {on && <Halo box={box} color={PIN_COLORS.selected} />}
          </group>
        );
      })}
    </group>
  );
}

/** An empty spot on the bare board where a part goes: a tappable outline. */
function Footprint({ box, T, hint, onPick }: { box: THREE.Box3; T: number; hint: boolean; onPick: () => void }) {
  const [over, setOver] = useState(false);
  const w = box.max.x - box.min.x + 0.6;
  const d = box.max.z - box.min.z + 0.6;
  const color = hint ? '#facc15' : over ? '#93c5fd' : '#ffffff';
  return (
    <mesh
      position={[(box.min.x + box.max.x) / 2, T + 0.06, (box.min.z + box.max.z) / 2]}
      onClick={(e) => {
        e.stopPropagation();
        if (e.delta > 6) return;
        onPick();
      }}
      onPointerOver={(e) => {
        e.stopPropagation();
        setOver(true);
        document.body.style.cursor = 'pointer';
      }}
      onPointerOut={() => {
        setOver(false);
        document.body.style.cursor = '';
      }}
    >
      <boxGeometry args={[w, 0.08, d]} />
      <meshBasicMaterial color={color} transparent opacity={hint ? 0.55 : over ? 0.4 : 0.16} depthWrite={false} />
      <Edges color={color} />
    </mesh>
  );
}

/** Solder joints: dull orange rings until tapped, then shiny solder. */
function Joints({ joints, T, onJoint }: { joints: AssemblyState['joints']; T: number; onJoint: (id: string) => void }) {
  return (
    <group>
      {joints.map((j) =>
        j.done ? (
          <mesh key={j.id} position={[j.x, j.bottom ? -0.3 : T + 0.3, j.y]} rotation={[j.bottom ? Math.PI : 0, 0, 0]} material={MAT.tin} castShadow>
            <coneGeometry args={[0.85, 0.6, 18]} />
          </mesh>
        ) : (
          <group
            key={j.id}
            onClick={(e) => {
              e.stopPropagation();
              if (e.delta > 6) return;
              onJoint(j.id);
            }}
            onPointerOver={() => (document.body.style.cursor = 'pointer')}
            onPointerOut={() => (document.body.style.cursor = '')}
          >
            <mesh position={[j.x, j.bottom ? -0.06 : T + 0.06, j.y]} rotation={[j.bottom ? Math.PI / 2 : -Math.PI / 2, 0, 0]}>
              <ringGeometry args={[0.55, 1.05, 24]} />
              <meshBasicMaterial color="#f97316" />
            </mesh>
            <mesh position={[j.x, j.bottom ? -0.5 : T + 0.5, j.y]} visible={false}>
              <boxGeometry args={[2.6, 1.4, 2.6]} />
            </mesh>
          </group>
        ),
      )}
    </group>
  );
}

/** Outline around the selected or hovered part. */
function Halo({ box, color }: { box: THREE.Box3; color: string }) {
  const size = box.getSize(new THREE.Vector3()).addScalar(0.9);
  const center = box.getCenter(new THREE.Vector3());
  return (
    <mesh position={center} raycast={() => null}>
      <boxGeometry args={[size.x, size.y, size.z]} />
      <meshBasicMaterial color={color} transparent opacity={0.1} depthWrite={false} />
      <Edges color={color} lineWidth={2} />
    </mesh>
  );
}

// ---------- PCB with solder mask, traces and silkscreen ----------

function usePcbMaterial(board: Board, pins: Map<string, Pin>, uvFromShape: boolean) {
  const { pcb } = board.model3d;
  const tex = useMemo(() => pcbTextures(board, pins), [board, pins]);
  const top = useMemo(() => {
    for (const t of [tex.map, tex.bump]) {
      if (uvFromShape) {
        t.repeat.set(1 / pcb.width, 1 / pcb.depth);
        t.offset.set(0, 1);
      }
    }
    return new THREE.MeshPhysicalMaterial({
      map: tex.map,
      bumpMap: tex.bump,
      bumpScale: 0.6,
      roughness: 0.42,
      clearcoat: 0.2,
      clearcoatRoughness: 0.35,
      envMapIntensity: 0.3,
    });
  }, [tex, pcb, uvFromShape]);
  const edge = useMemo(() => new THREE.MeshStandardMaterial({ color: shade(pcb.color, -0.12), roughness: 0.75 }), [pcb.color]);
  useEffect(
    () => () => {
      tex.map.dispose();
      tex.bump.dispose();
      top.dispose();
      edge.dispose();
    },
    [tex, top, edge],
  );
  return { top, edge };
}

function Pcb({ board, pins }: { board: Board; pins: Map<string, Pin> }) {
  const { pcb } = board.model3d;
  const geometry = useMemo(() => {
    const { width: W, depth: D, radius = 0.8 } = pcb;
    const s = new THREE.Shape();
    // Shape y is negated so that board y maps to world +z after the rotation below.
    s.moveTo(radius, 0);
    s.lineTo(W - radius, 0);
    s.quadraticCurveTo(W, 0, W, -radius);
    s.lineTo(W, -D + radius);
    s.quadraticCurveTo(W, -D, W - radius, -D);
    s.lineTo(radius, -D);
    s.quadraticCurveTo(0, -D, 0, -D + radius);
    s.lineTo(0, -radius);
    s.quadraticCurveTo(0, 0, radius, 0);
    for (const h of pcb.holes ?? []) {
      const p = new THREE.Path();
      p.absarc(h.x, -h.y, h.r, 0, Math.PI * 2, true);
      s.holes.push(p);
    }
    const bevel = 0.1;
    return new THREE.ExtrudeGeometry(s, { depth: pcb.thickness - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 28 });
  }, [pcb]);
  const { top, edge } = usePcbMaterial(board, pins, true);
  return (
    <group>
      <mesh geometry={geometry} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.1, 0]} material={[top, edge]} castShadow receiveShadow />
      {/* tinned rings around the mounting holes */}
      {(pcb.holes ?? []).map((h, i) => (
        <mesh key={i} position={[h.x, pcb.thickness + 0.01, h.y]} rotation={[-Math.PI / 2, 0, 0]} material={MAT.tin}>
          <ringGeometry args={[h.r, h.r + 0.9, 32]} />
        </mesh>
      ))}
    </group>
  );
}

// ---------- vendor model (GLB converted from the maker's STEP file) ----------

function modelMaterial(c: BoardComponent): THREE.Material {
  switch (c.kind) {
    case 'usb-micro':
    case 'usb-b':
    case 'crystal':
      return MAT.metal;
    case 'button':
      return MAT.white;
    case 'inductor':
      return MAT.inductor;
    case 'cap-smd':
      return MAT.ceramic;
    case 'led':
      return new THREE.MeshStandardMaterial({ color: '#f4f1e8', emissive: c.color ?? '#43a047', emissiveIntensity: 0.6, roughness: 0.3 });
    default:
      return MAT.chip;
  }
}

function VendorModel({ url, board, pins, handlers, hidden }: { url: string; board: Board; pins: Map<string, Pin>; handlers: (key: string, label: string, pos: [number, number, number], sel: Selection) => object; hidden?: Set<string> }) {
  const gltf = useGLTF(url);
  const { glb, components, pcb } = board.model3d;
  const meshes = useMemo(() => {
    const list: THREE.Mesh[] = [];
    gltf.scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) list.push(o as THREE.Mesh);
    });
    return list;
  }, [gltf]);
  const { top } = usePcbMaterial(board, pins, false);
  const matches = (name: string, base: string) => name === base || name.startsWith(`${base}_`);
  const pcbMesh = meshes.find((m) => matches(m.name, glb!.pcbNode));
  return (
    <group>
      {pcbMesh && <mesh geometry={pcbMesh.geometry} material={top} castShadow receiveShadow />}
      {components.map((c) => {
        if (!c.meshes?.length || hidden?.has(c.id)) return null;
        const own = meshes.filter((m) => c.meshes!.some((b) => matches(m.name, b)));
        const mat = modelMaterial(c);
        const cx = c.x + (c.w ?? 0) / 2;
        const cz = c.y + (c.d ?? 0) / 2;
        return (
          <group key={c.id} {...handlers(`c:${c.id}`, c.name, [cx, pcb.thickness + c.h + 1.5, cz], { kind: 'component', id: c.id })}>
            {own.map((m) => (
              <mesh key={m.uuid} geometry={m.geometry} material={mat} castShadow receiveShadow />
            ))}
          </group>
        );
      })}
    </group>
  );
}

function ChipMarking({ c, T }: { c: BoardComponent; T: number }) {
  const w = c.w!;
  const d = c.d!;
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ map: chipTexture(c.label ?? '', w, d), roughness: 0.6 }), [c.label, w, d]);
  return (
    <mesh position={[c.x + w / 2, T + c.h + 0.006, c.y + d / 2]} rotation={[-Math.PI / 2, 0, 0]} material={mat} raycast={() => null}>
      <planeGeometry args={[w - 0.05, d - 0.05]} />
    </mesh>
  );
}

function LedGlow({ c, T, level }: { c: BoardComponent; T: number; level: number }) {
  if (level <= 0.02) return null;
  return (
    <mesh position={[c.x + (c.w ?? 0) / 2, T + c.h + 0.2, c.y + (c.d ?? 0) / 2]} raycast={() => null}>
      <sphereGeometry args={[1.2, 16, 16]} />
      <meshBasicMaterial color={c.color ?? '#43a047'} transparent opacity={0.18 + 0.4 * level} depthWrite={false} />
    </mesh>
  );
}

// ---------- pins ----------

/** Invisible tap target over each pin, plus a coloured marker when the pin has a state. */
function PinSpot({ c, x, z, T, color, handlers, flipped = false }: { c: BoardComponent; x: number; z: number; T: number; color?: string; handlers: object; flipped?: boolean }) {
  const mat = useMemo(
    () => (color ? new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.7, roughness: 0.4 }) : null),
    [color],
  );
  let marker = null;
  let hit: { y: number; size: [number, number, number] };
  if (c.kind === 'header-female' || c.kind === 'header-up') {
    const y = T + c.h;
    if (mat) {
      marker = (
        <mesh position={[x, y + 0.02, z]} material={mat}>
          <boxGeometry args={[1.9, 0.05, 1.9]} />
        </mesh>
      );
    }
    hit = { y, size: [2.4, 1.4, 2.4] };
    if (flipped) {
      // underside: the marker sits on the solder joint
      if (mat) {
        marker = (
          <mesh position={[x, -1.65, z]} material={mat}>
            <boxGeometry args={[1.5, 0.1, 1.5]} />
          </mesh>
        );
      }
      hit = { y: -0.9, size: [2.4, 1.8, 2.4] };
    }
  } else if (c.kind === 'header-male') {
    if (mat) {
      marker = (
        <group>
          <mesh position={[x, T + 0.06, z]} rotation={[-Math.PI / 2, 0, 0]} material={mat}>
            <ringGeometry args={[0.95, 1.25, 28]} />
          </mesh>
          <mesh position={[x, T + 0.8, z]} material={mat}>
            <boxGeometry args={[0.72, 1.1, 0.72]} />
          </mesh>
        </group>
      );
    }
    hit = { y: T + 0.8, size: [2.4, 2.2, 2.4] };
    if (flipped) {
      // underside: the long pins point up
      if (mat) {
        marker = (
          <mesh position={[x, -c.h - 3.2, z]} material={mat}>
            <boxGeometry args={[0.85, 5.6, 0.85]} />
          </mesh>
        );
      }
      hit = { y: -c.h - 3.2, size: [2.4, 6.6, 2.4] };
    }
  } else {
    // castellated pad on the board edge
    const edge = z < 5 ? -1 : 1;
    if (mat) {
      marker = (
        <mesh position={[x, flipped ? -0.04 : T + 0.03, z + edge * 0.4]} material={mat}>
          <boxGeometry args={[1.7, 0.06, 2.5]} />
        </mesh>
      );
    }
    hit = { y: T, size: [2.4, 1.6, 3] };
  }
  return (
    <group {...handlers}>
      {marker}
      <mesh position={[x, hit.y, z]} visible={false}>
        <boxGeometry args={hit.size} />
      </mesh>
    </group>
  );
}

// ---------- USB cable plugged into the board ----------

function UsbCable({ board, desk, parts }: { board: Board; desk: number; parts: Box[] }) {
  const { components, pcb } = board.model3d;
  const usb = components.find((c) => c.kind === 'usb-b' || c.kind === 'usb-micro' || c.kind === 'usb-c');
  const geo = useMemo(() => {
    if (!usb) return null;
    const T = pcb.thickness;
    const big = usb.kind === 'usb-b';
    const front = usb.facing === 'front';
    const dir = usb.facing === 'left' ? -1 : 1;
    // Local frame: "a" runs out of the socket, "s" sideways; P() maps it to board coordinates.
    const face = front ? usb.y + usb.d! : dir < 0 ? usb.x : usb.x + usb.w!;
    const cy = T + usb.h / 2;
    const cs = front ? usb.x + usb.w! / 2 : usb.y + usb.d! / 2;
    const P = (a: number, y: number, side: number) =>
      front ? new THREE.Vector3(cs + side, y, face + a) : new THREE.Vector3(face + dir * a, y, cs + side);
    const plug = big ? { l: 15, h: 10.5, d: 12.5, r: 2.6 } : { l: 10, h: 5.5, d: 9, r: 1.6 };
    const lift = desk === 0 ? 0 : desk;
    const start = plug.l + 0.3;
    const low = lift + plug.r;
    // a wide bend, or a tight one where parts are close; to the side with nothing in the way
    // (board coordinates: the board group is not shifted here)
    const ways = [
      { a: [0, 8, 20, 30, 38, 44, 46], s: [0, 0, 4, 14, 34, 70, 140], y: [cy, cy, (cy + low) / 2, low, low, low, low] },
      { a: [0, 5, 10, 13, 14, 14, 14], s: [0, 0, 4, 14, 34, 70, 140], y: [cy, cy, (cy + low) / 2 + 1, low + 1, low, low, low] },
    ].flatMap((w) =>
      [1, -1].map((k) => {
        const curve = new THREE.CatmullRomCurve3(w.a.map((da, i) => P(start + da, w.y[i], w.s[i] * k)), false, 'centripetal');
        const m = plug.r + 2;
        const hits = curve.getPoints(60).filter((q) => parts.some((o) => q.x > o.x0 - m && q.x < o.x1 + m && q.z > o.y0 - m && q.z < o.y1 + m)).length;
        return { curve, hits };
      }),
    );
    const { curve } = ways.reduce((best, w) => (w.hits < best.hits ? w : best));
    const tube = new THREE.TubeGeometry(curve, 120, plug.r, 16, false);
    const plugPos = P(plug.l / 2 + 0.3, cy, 0);
    const reliefPos = P(start + 2.5, cy, 0);
    const box: [number, number, number] = front ? [plug.d, plug.h, plug.l] : [plug.l, plug.h, plug.d];
    const reliefRot: [number, number, number] = front ? [Math.PI / 2, 0, 0] : [0, 0, Math.PI / 2];
    return { tube, plug, plugPos, reliefPos, box, reliefRot };
  }, [usb, pcb, desk, parts]);
  useEffect(() => () => geo?.tube.dispose(), [geo]);
  if (!geo) return null;
  const { plug, plugPos, reliefPos, box, reliefRot, tube } = geo;
  return (
    <group>
      <RoundedBox args={box} radius={1.2} smoothness={3} position={plugPos} castShadow receiveShadow>
        <meshStandardMaterial color="#2a2c30" roughness={0.55} />
      </RoundedBox>
      <mesh position={reliefPos} rotation={reliefRot} castShadow>
        <cylinderGeometry args={[plug.r * 1.35, plug.r * 1.05, 5, 24]} />
        <meshStandardMaterial color="#2a2c30" roughness={0.6} />
      </mesh>
      <mesh geometry={tube} castShadow receiveShadow>
        <meshStandardMaterial color="#2e3035" roughness={0.6} />
      </mesh>
    </group>
  );
}
