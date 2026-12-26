"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  ActiveZoneState,
  GearItem,
  PlacedItem,
  RotateAxis,
  ZoneId,
} from "@/lib/types";
import { evaluatePlacedItemFit, getEffectiveGear } from "@/lib/placement";

interface LoadScene3DProps {
  activeZones: ActiveZoneState[];
  placedItems: PlacedItem[];
  gearMap: Map<string, GearItem>;
  selectedInstanceId: string | null;
  onSelectInstance: (instanceId: string | null) => void;
  onMoveItemPos: (
    instanceId: string,
    localPosCm: { x: number; y: number; z: number },
  ) => void;
  onRotateItem?: (instanceId: string, axis: RotateAxis) => void;
  onAdjustItemY?: (instanceId: string, deltaCm: number) => void;
  onAutoPlace?: () => void;
  rearSeatFolded?: boolean;
  className?: string;
  canvasClassName?: string;
}

type InteractionMode = "orbit" | "moveXZ" | "moveY";
type CameraPreset = "iso" | "side" | "rear";

const SCALE = 0.01; // 1cm = 0.01m

const ZONE_3D_LABELS: Record<ZoneId, string> = {
  luggage: "ラゲッジスペース",
  underfloor: "床下収納",
  footwell_left: "後席足元(左)",
  footwell_right: "後席足元(右)",
  rear_seat_top: "後席シート上",
  roof_bag: "ルーフバッグ",
  roof_box: "ルーフボックス",
};

const CAMERA_PRESETS: Record<
  CameraPreset,
  { pos: [number, number, number]; target: [number, number, number] }
> = {
  iso: { pos: [3.15, 2.25, 3.0], target: [0, 0.62, 0.3] },
  side: { pos: [4.35, 0.95, 0.25], target: [0, 0.68, 0.25] },
  rear: { pos: [0, 1.32, 4.35], target: [0, 0.65, 0.4] },
};

const COLOR_FIT = "#4b6b4f";
const COLOR_FIT_SELECTED = "#5e8764";
const COLOR_OVERFLOW = "#b84a39";
const COLOR_OVERFLOW_SELECTED = "#d45a47";
const COLOR_SELECT_HALO = "#c88d2c";

interface PickableMeta {
  mesh: THREE.Mesh;
  edgeLine: THREE.LineSegments;
  haloLine: THREE.LineSegments | null;
  instanceId: string;
  zone: ActiveZoneState;
  gear: GearItem;
  placed: PlacedItem;
  zoneCenterCm: { x: number; y: number; z: number };
  localPosCm: { x: number; y: number; z: number };
  heightCm: number;
  isSelected: boolean;
}

function createLabelSprite(
  text: string,
  options: {
    borderColor?: string;
    bgColor?: string;
    textColor?: string;
    fontSizePx?: number;
    scaleHeightM?: number;
  } = {},
): THREE.Sprite {
  const {
    borderColor = "#3a3832",
    bgColor = "rgba(253, 251, 246, 0.94)",
    textColor = "#2a2926",
    fontSizePx = 28,
    scaleHeightM = 0.14,
  } = options;

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  const font = `bold ${fontSizePx}px "Hiragino Kaku Gothic ProN", "Yu Gothic", "Noto Sans JP", sans-serif`;
  const padX = 18;
  const padY = 10;

  let textWidth = 140;
  if (ctx) {
    ctx.font = font;
    textWidth = Math.ceil(ctx.measureText(text).width);
  }

  canvas.width = Math.max(64, textWidth + padX * 2);
  canvas.height = fontSizePx + padY * 2;

  if (ctx) {
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, canvas.width - 4, canvas.height - 4);

    ctx.font = font;
    ctx.fillStyle = textColor;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 1);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.minFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;

  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });

  const sprite = new THREE.Sprite(material);
  const aspect = canvas.width / canvas.height;
  sprite.scale.set(scaleHeightM * aspect, scaleHeightM, 1);
  sprite.renderOrder = 10;
  return sprite;
}

function disposeObjectTree(root: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();

  root.traverse((obj) => {
    if (
      obj instanceof THREE.Mesh ||
      obj instanceof THREE.LineSegments ||
      obj instanceof THREE.Line
    ) {
      if (obj.geometry) geometries.add(obj.geometry);
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m) materials.add(m);
      }
    } else if (obj instanceof THREE.Sprite) {
      if (obj.material.map) textures.add(obj.material.map);
      materials.add(obj.material);
    }
  });

  geometries.forEach((g) => g.dispose());
  textures.forEach((t) => t.dispose());
  materials.forEach((m) => m.dispose());

  while (root.children.length > 0) {
    root.remove(root.children[0]);
  }
}

function addOutlinedBox(
  parent: THREE.Group,
  wCm: number,
  hCm: number,
  dCm: number,
  centerX: number,
  centerY: number,
  centerZ: number,
  fillColor: string,
  fillOpacity: number,
  edgeColor: string,
  rotXRad = 0,
) {
  const geo = new THREE.BoxGeometry(wCm * SCALE, hCm * SCALE, dCm * SCALE);
  const mat = new THREE.MeshBasicMaterial({
    color: fillColor,
    transparent: fillOpacity < 1,
    opacity: fillOpacity,
    depthWrite: fillOpacity >= 0.9,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(centerX * SCALE, centerY * SCALE, centerZ * SCALE);
  mesh.rotation.x = rotXRad;
  parent.add(mesh);

  const edges = new THREE.EdgesGeometry(geo);
  const line = new THREE.LineSegments(
    edges,
    new THREE.LineBasicMaterial({ color: edgeColor }),
  );
  line.position.copy(mesh.position);
  line.rotation.x = rotXRad;
  parent.add(line);
}

function addLineSegment(
  parent: THREE.Group,
  points: Array<[number, number, number]>,
  color: string,
) {
  const flat: number[] = [];
  for (const [x, y, z] of points) {
    flat.push(x * SCALE, y * SCALE, z * SCALE);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(flat, 3));
  const line = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color }));
  parent.add(line);
}

function buildCarReferenceModel(carGroup: THREE.Group, rearSeatFolded: boolean) {
  // 軽自動車の簡略車体モデル（幅148cm × 全長338cm、Z<0が前方・Z>0が後方）
  const bodyW = 148;
  const cabinBottomY = 10;
  const roofY = 166;
  const waistY = 86;

  // 1. 床面（フロアプレート）
  addOutlinedBox(
    carGroup,
    bodyW - 6,
    2,
    330,
    0,
    cabinBottomY - 1,
    0,
    "#dcd6c6",
    0.65,
    "#8e8575",
  );

  // 2. タイヤ4輪
  const wheelGeo = new THREE.CylinderGeometry(24 * SCALE, 24 * SCALE, 14 * SCALE, 18);
  wheelGeo.rotateZ(Math.PI / 2);
  const wheelMat = new THREE.MeshBasicMaterial({
    color: "#6b655a",
    transparent: true,
    opacity: 0.36,
  });
  const wheelCoords: Array<[number, number, number]> = [
    [-76, 22, -112],
    [76, 22, -112],
    [-76, 22, 114],
    [76, 22, 114],
  ];
  for (const [x, y, z] of wheelCoords) {
    const wheel = new THREE.Mesh(wheelGeo, wheelMat);
    wheel.position.set(x * SCALE, y * SCALE, z * SCALE);
    carGroup.add(wheel);
  }

  // 3. ボンネット・フロント周り（前方 = -Z）
  addOutlinedBox(carGroup, 142, 42, 62, 0, 34, -137, "#d6cfc0", 0.2, "#7e7668");
  addOutlinedBox(carGroup, 108, 12, 6, 0, 30, -169, "#59544a", 0.78, "#3a3832");
  addOutlinedBox(carGroup, 20, 8, 4, -52, 44, -169, "#e6c97a", 0.78, "#8a6d22");
  addOutlinedBox(carGroup, 20, 8, 4, 52, 44, -169, "#e6c97a", 0.78, "#8a6d22");

  // 4. リアハッチ枠・テールランプ目安（後方 = +Z）
  addOutlinedBox(carGroup, 12, 22, 4, -62, 68, 169, "#b84a39", 0.72, "#7c2c20");
  addOutlinedBox(carGroup, 12, 22, 4, 62, 68, 169, "#b84a39", 0.72, "#7c2c20");
  addLineSegment(
    carGroup,
    [
      [-74, cabinBottomY, 168],
      [74, cabinBottomY, 168],
      [74, cabinBottomY, 168],
      [74, waistY, 168],
      [-74, cabinBottomY, 168],
      [-74, waistY, 168],
      [-74, waistY, 168],
      [-70, roofY, 152],
      [74, waistY, 168],
      [70, roofY, 152],
      [-70, roofY, 152],
      [70, roofY, 152],
    ],
    "#5d584e",
  );

  // 5. 車体サイド輪郭・ピラー・天井（ルーフ）
  addOutlinedBox(carGroup, 138, 3, 228, 0, roofY, 38, "#e6e0d2", 0.16, "#6e685d");
  for (const sx of [-72, 72]) {
    addLineSegment(
      carGroup,
      [
        [sx, waistY, -106],
        [sx, waistY, 168],
        [sx, waistY, -106],
        [sx * 0.96, roofY, -76],
        [sx, waistY, -8],
        [sx * 0.96, roofY, -8],
        [sx, waistY, 82],
        [sx * 0.96, roofY, 78],
        [sx, cabinBottomY, -106],
        [sx, cabinBottomY, 168],
        [sx, cabinBottomY, -106],
        [sx, waistY, -106],
      ],
      "#80786a",
    );
  }

  // 6. 前席（左・右：座面＋背もたれ＋ヘッドレスト）
  for (const sx of [-33, 33]) {
    addOutlinedBox(carGroup, 48, 12, 46, sx, 34, -50, "#cfc7b2", 0.44, "#7a7263");
    addOutlinedBox(carGroup, 46, 58, 12, sx, 68, -24, "#cbc2ab", 0.44, "#7a7263", -0.16);
    addOutlinedBox(carGroup, 22, 16, 10, sx, 106, -18, "#c0b69f", 0.44, "#7a7263");
  }

  // 7. 後部座席（足元ゾーン z=-3..27 のすぐ後ろ）
  addOutlinedBox(carGroup, 118, 12, 42, 0, 34, 48, "#dad3bf", 0.36, "#877e6d");
  if (rearSeatFolded) {
    addOutlinedBox(carGroup, 116, 8, 44, 0, 22, 48, "#d4cbb6", 0.2, "#9a8f7b");
  } else {
    addOutlinedBox(carGroup, 116, 54, 11, 0, 66, 68, "#d4cbb6", 0.35, "#877e6d", -0.12);
    for (const hx of [-32, 32]) {
      addOutlinedBox(carGroup, 22, 14, 9, hx, 100, 72, "#c8bea7", 0.35, "#877e6d");
    }
  }

  // 8. ラゲッジ床面アクセント
  addOutlinedBox(carGroup, 124, 2, 78, 0, 19, 114, "#cfc8b7", 0.28, "#8c8474");

  // 9. 前後ラベル
  const frontLabel = createLabelSprite("▲ 前方", {
    borderColor: "#4d483e",
    bgColor: "rgba(239, 234, 222, 0.92)",
    fontSizePx: 25,
    scaleHeightM: 0.13,
  });
  frontLabel.position.set(0, 0.08, -1.95);
  carGroup.add(frontLabel);

  const rearLabel = createLabelSprite("▼ 後方（ハッチ）", {
    borderColor: "#b84a39",
    bgColor: "rgba(248, 233, 230, 0.92)",
    textColor: "#8c2e20",
    fontSizePx: 25,
    scaleHeightM: 0.13,
  });
  rearLabel.position.set(0, 0.08, 1.95);
  carGroup.add(rearLabel);
}

function getZoneLabelPosition(
  z: ActiveZoneState,
  drawW: number,
  drawD: number,
  drawH: number,
): [number, number, number] {
  const { x, y, z: cz } = z.boxCenterCm;
  switch (z.def.id) {
    case "underfloor":
      return [x, Math.max(8, y + 6), cz + drawD / 2 + 24];
    case "footwell_left":
      return [x - drawW / 2 - 22, y + drawH + 10, cz];
    case "footwell_right":
      return [x + drawW / 2 + 22, y + drawH + 10, cz];
    case "luggage":
      return [x, y + drawH + 14, cz + drawD / 2 + 6];
    case "rear_seat_top":
      return [x, y + drawH + 14, cz];
    case "roof_bag":
      return [x, y + drawH + 18, cz];
    default:
      return [x, y + drawH + 14, cz];
  }
}

function fmtDim(v: number | null): string {
  return v !== null ? String(v) : "不明";
}

function PresetIcon({ preset }: { preset: CameraPreset }) {
  if (preset === "iso") {
    return (
      <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
        <path d="M8 1.8 13.5 5v6L8 14.2 2.5 11V5L8 1.8Z" />
        <path d="M2.5 5 8 8.2 13.5 5M8 8.2v6" />
      </svg>
    );
  }
  if (preset === "side") {
    return (
      <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
        <rect x="2" y="4.5" width="12" height="7" rx="1" />
        <path d="M5 11.5v1M11 11.5v1M6 4.5V7h5V4.5" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      <rect x="3.5" y="2.5" width="9" height="10.5" rx="1" />
      <path d="M5.5 5h5v3.5h-5zM5 13v1M11 13v1" />
    </svg>
  );
}

/**
 * 物理演算なしの簡略3D表示（車体モデル＋色分けゾーン＋ラベル＋収容判定色分けギア直方体）。
 * - カメラ回転モード: ドラッグで回転、ホイール/ピンチでズーム、箱タップで選択
 * - 水平移動モード: 箱をドラッグして水平面（X/Z）上を移動
 * - 垂直移動モード: 箱をドラッグして高さ方向（Y）へ移動
 */
export default function LoadScene3D({
  activeZones,
  placedItems,
  gearMap,
  selectedInstanceId,
  onSelectInstance,
  onMoveItemPos,
  onRotateItem,
  onAdjustItemY,
  onAutoPlace,
  rearSeatFolded,
  className = "",
  canvasClassName = "h-[300px] sm:h-[360px] lg:h-[420px]",
}: LoadScene3DProps) {
  const [interactionMode, setInteractionMode] = useState<InteractionMode>("orbit");
  const [activePreset, setActivePreset] = useState<CameraPreset>("iso");

  const containerRef = useRef<HTMLDivElement | null>(null);
  const carGroupRef = useRef<THREE.Group | null>(null);
  const dynamicGroupRef = useRef<THREE.Group | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const pickablesRef = useRef<PickableMeta[]>([]);
  const modeRef = useRef<InteractionMode>(interactionMode);
  modeRef.current = interactionMode;
  const selectedIdRef = useRef(selectedInstanceId);
  selectedIdRef.current = selectedInstanceId;
  const onSelectRef = useRef(onSelectInstance);
  onSelectRef.current = onSelectInstance;
  const onMovePosRef = useRef(onMoveItemPos);
  onMovePosRef.current = onMoveItemPos;

  const inferredFolded = useMemo(() => {
    if (rearSeatFolded !== undefined) return rearSeatFolded;
    const luggage = activeZones.find((z) => z.def.id === "luggage");
    return luggage ? luggage.boxCenterCm.z < 75 : true;
  }, [activeZones, rearSeatFolded]);

  const selectedInfo = useMemo(() => {
    if (!selectedInstanceId) return null;
    const item = placedItems.find((p) => p.instanceId === selectedInstanceId);
    if (!item) return null;
    const rawGear = gearMap.get(item.gearId);
    const zone = activeZones.find((z) => z.def.id === item.zoneId);
    if (!rawGear || !zone) return null;
    const fit = evaluatePlacedItemFit(zone, rawGear, item);
    return { item, gear: rawGear, zone, fit };
  }, [selectedInstanceId, placedItems, gearMap, activeZones]);

  const applyCameraPreset = useCallback((preset: CameraPreset) => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;
    const cfg = CAMERA_PRESETS[preset];
    camera.position.set(...cfg.pos);
    controls.target.set(...cfg.target);
    controls.update();
    setActivePreset(preset);
  }, []);

  const handleZoom = useCallback((direction: "in" | "out") => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;
    const offset = camera.position.clone().sub(controls.target);
    const factor = direction === "in" ? 0.8 : 1.25;
    const nextLen = THREE.MathUtils.clamp(
      offset.length() * factor,
      controls.minDistance,
      controls.maxDistance,
    );
    offset.setLength(nextLen);
    camera.position.copy(controls.target).add(offset);
    controls.update();
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = container.clientWidth || 320;
    const height = container.clientHeight || 300;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#f3f0e7");

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 50);
    camera.position.set(...CAMERA_PRESETS.iso.pos);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.target.set(...CAMERA_PRESETS.iso.target);
    controls.minDistance = 1.2;
    controls.maxDistance = 9.0;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.update();
    controlsRef.current = controls;

    const ambient = new THREE.AmbientLight(0xffffff, 0.94);
    scene.add(ambient);
    const dir = new THREE.DirectionalLight(0xffffff, 0.42);
    dir.position.set(4, 6, 3);
    scene.add(dir);

    const grid = new THREE.GridHelper(6.4, 32, "#cdc5b3", "#e2dccc");
    grid.position.y = 0;
    scene.add(grid);

    const carGroup = new THREE.Group();
    scene.add(carGroup);
    carGroupRef.current = carGroup;

    const dynamicGroup = new THREE.Group();
    scene.add(dynamicGroup);
    dynamicGroupRef.current = dynamicGroup;

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const dragPlane = new THREE.Plane();
    const hitPoint = new THREE.Vector3();
    const dragOffset = new THREE.Vector3();
    const camDir = new THREE.Vector3();

    let draggingMeta: PickableMeta | null = null;
    let draggingAxis: "xz" | "y" = "xz";
    let activePointerId: number | null = null;
    let downX = 0;
    let downY = 0;

    const setPointerFromEvent = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const updateLiveFitColor = (meta: PickableMeta) => {
      const liveFit = evaluatePlacedItemFit(meta.zone, meta.gear, {
        ...meta.placed,
        localPosCm: meta.localPosCm,
      });
      const mat = meta.mesh.material;
      if (mat instanceof THREE.MeshLambertMaterial) {
        const hex = liveFit.fits
          ? meta.isSelected
            ? COLOR_FIT_SELECTED
            : COLOR_FIT
          : meta.isSelected
            ? COLOR_OVERFLOW_SELECTED
            : COLOR_OVERFLOW;
        mat.color.set(hex);
        if (meta.isSelected) {
          mat.emissive.set(hex);
        }
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
      setPointerFromEvent(e);
      raycaster.setFromCamera(pointer, camera);

      const meshes = pickablesRef.current.map((p) => p.mesh);
      const hits = raycaster.intersectObjects(meshes, false);
      if (hits.length === 0) return;

      const hitMesh = hits[0].object as THREE.Mesh;
      const meta = pickablesRef.current.find((p) => p.mesh === hitMesh);
      if (!meta) return;

      const mode = modeRef.current;
      const shouldStartDrag =
        mode === "moveXZ" ||
        mode === "moveY" ||
        (mode === "orbit" && meta.instanceId === selectedIdRef.current);

      if (shouldStartDrag) {
        draggingMeta = meta;
        draggingAxis = mode === "moveY" ? "y" : "xz";
        activePointerId = e.pointerId;
        controls.enabled = false;
        onSelectRef.current(meta.instanceId);

        if (draggingAxis === "y") {
          // カメラ向きに垂直な平面を作ってY方向ドラッグを自然に行う
          camera.getWorldDirection(camDir);
          camDir.y = 0;
          if (camDir.lengthSq() < 0.0001) {
            camDir.set(0, 0, 1);
          } else {
            camDir.normalize();
          }
          dragPlane.setFromNormalAndCoplanarPoint(camDir, meta.mesh.position);
        } else {
          const planeY =
            (meta.zoneCenterCm.y + meta.localPosCm.y + meta.heightCm / 2) * SCALE;
          dragPlane.set(new THREE.Vector3(0, 1, 0), -planeY);
        }

        if (raycaster.ray.intersectPlane(dragPlane, hitPoint)) {
          dragOffset.copy(meta.mesh.position).sub(hitPoint);
        } else {
          dragOffset.set(0, 0, 0);
        }
        renderer.domElement.setPointerCapture(e.pointerId);
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (!draggingMeta || e.pointerId !== activePointerId) return;
      setPointerFromEvent(e);
      raycaster.setFromCamera(pointer, camera);

      if (!raycaster.ray.intersectPlane(dragPlane, hitPoint)) return;

      if (draggingAxis === "y") {
        const nextCenterWorldY = hitPoint.y + dragOffset.y;
        const rawLocalY =
          nextCenterWorldY / SCALE -
          draggingMeta.zoneCenterCm.y -
          draggingMeta.heightCm / 2;
        const nextLocalY = Math.max(0, Math.round(rawLocalY * 2) / 2);
        const clampedWorldY =
          (draggingMeta.zoneCenterCm.y + nextLocalY + draggingMeta.heightCm / 2) *
          SCALE;

        draggingMeta.mesh.position.y = clampedWorldY;
        draggingMeta.edgeLine.position.y = clampedWorldY;
        if (draggingMeta.haloLine) {
          draggingMeta.haloLine.position.y = clampedWorldY;
        }
        draggingMeta.localPosCm = {
          x: draggingMeta.localPosCm.x,
          y: nextLocalY,
          z: draggingMeta.localPosCm.z,
        };
      } else {
        const nextWorldX = hitPoint.x + dragOffset.x;
        const nextWorldZ = hitPoint.z + dragOffset.z;
        draggingMeta.mesh.position.x = nextWorldX;
        draggingMeta.mesh.position.z = nextWorldZ;
        draggingMeta.edgeLine.position.x = nextWorldX;
        draggingMeta.edgeLine.position.z = nextWorldZ;
        if (draggingMeta.haloLine) {
          draggingMeta.haloLine.position.x = nextWorldX;
          draggingMeta.haloLine.position.z = nextWorldZ;
        }
        const nextLocalX =
          Math.round((nextWorldX / SCALE - draggingMeta.zoneCenterCm.x) * 2) / 2;
        const nextLocalZ =
          Math.round((nextWorldZ / SCALE - draggingMeta.zoneCenterCm.z) * 2) / 2;
        draggingMeta.localPosCm = {
          x: nextLocalX,
          y: draggingMeta.localPosCm.y,
          z: nextLocalZ,
        };
      }

      updateLiveFitColor(draggingMeta);
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (draggingMeta && e.pointerId === activePointerId) {
        const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
        const committed = draggingMeta;
        draggingMeta = null;
        activePointerId = null;
        controls.enabled = true;
        try {
          renderer.domElement.releasePointerCapture(e.pointerId);
        } catch {
          // ignore if already released
        }
        if (moved > 3) {
          onMovePosRef.current(committed.instanceId, committed.localPosCm);
        }
        return;
      }

      const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (dist > 6) return;
      setPointerFromEvent(e);
      raycaster.setFromCamera(pointer, camera);
      const meshes = pickablesRef.current.map((p) => p.mesh);
      const hits = raycaster.intersectObjects(meshes, false);
      if (hits.length > 0) {
        const hitMesh = hits[0].object as THREE.Mesh;
        const found = pickablesRef.current.find((p) => p.mesh === hitMesh);
        onSelectRef.current(found ? found.instanceId : null);
      } else {
        onSelectRef.current(null);
      }
    };

    renderer.domElement.addEventListener("pointerdown", handlePointerDown);
    renderer.domElement.addEventListener("pointermove", handlePointerMove);
    renderer.domElement.addEventListener("pointerup", handlePointerUp);
    renderer.domElement.addEventListener("pointercancel", handlePointerUp);

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w < 10 || h < 10) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };

    const resizeObserver =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(handleResize) : null;
    resizeObserver?.observe(container);
    window.addEventListener("resize", handleResize);

    let rafId = 0;
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      window.removeEventListener("resize", handleResize);
      renderer.domElement.removeEventListener("pointerdown", handlePointerDown);
      renderer.domElement.removeEventListener("pointermove", handlePointerMove);
      renderer.domElement.removeEventListener("pointerup", handlePointerUp);
      renderer.domElement.removeEventListener("pointercancel", handlePointerUp);
      controls.dispose();
      disposeObjectTree(carGroup);
      disposeObjectTree(dynamicGroup);
      renderer.dispose();
      cameraRef.current = null;
      controlsRef.current = null;
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  useEffect(() => {
    const carGroup = carGroupRef.current;
    if (!carGroup) return;
    disposeObjectTree(carGroup);
    buildCarReferenceModel(carGroup, inferredFolded);
  }, [inferredFolded]);

  useEffect(() => {
    const group = dynamicGroupRef.current;
    if (!group) return;

    disposeObjectTree(group);
    pickablesRef.current = [];

    const zoneMap = new Map<string, ActiveZoneState>();
    for (const z of activeZones) {
      zoneMap.set(z.def.id, z);

      if (!z.enabled) continue;
      const w = z.dimensions.widthCm;
      const d = z.dimensions.depthCm;
      const h = z.dimensions.heightCm;
      const drawW = w ?? 90;
      const drawD = d ?? 45;
      const drawH = h ?? 12;
      const isUnknownSize = w === null || d === null || h === null;

      const geo = new THREE.BoxGeometry(drawW * SCALE, drawH * SCALE, drawD * SCALE);
      const fillMat = new THREE.MeshBasicMaterial({
        color: z.def.colorHex,
        transparent: true,
        opacity: isUnknownSize ? 0.08 : 0.14,
        depthWrite: false,
      });
      const boxMesh = new THREE.Mesh(geo, fillMat);
      boxMesh.position.set(
        z.boxCenterCm.x * SCALE,
        (z.boxCenterCm.y + drawH / 2) * SCALE,
        z.boxCenterCm.z * SCALE,
      );
      group.add(boxMesh);

      const edges = new THREE.EdgesGeometry(geo);
      const outline = new THREE.LineSegments(
        edges,
        new THREE.LineBasicMaterial({ color: z.def.borderHex }),
      );
      outline.position.copy(boxMesh.position);
      group.add(outline);

      const labelText = ZONE_3D_LABELS[z.def.id] ?? z.def.shortLabel;
      const sprite = createLabelSprite(labelText, {
        borderColor: z.def.borderHex,
        textColor: z.def.borderHex,
        fontSizePx: 26,
        scaleHeightM: 0.13,
      });
      const [lx, ly, lz] = getZoneLabelPosition(z, drawW, drawD, drawH);
      sprite.position.set(lx * SCALE, ly * SCALE, lz * SCALE);
      group.add(sprite);
    }

    for (const item of placedItems) {
      const zone = zoneMap.get(item.zoneId);
      const rawGear = gearMap.get(item.gearId);
      if (!zone || !rawGear) continue;

      const effectiveGear = getEffectiveGear(rawGear, item);
      const fit = evaluatePlacedItemFit(zone, rawGear, item);
      const w = fit.orientedSize.widthCm ?? 25;
      const d = fit.orientedSize.depthCm ?? 25;
      const h = fit.orientedSize.heightCm ?? 20;
      const hasMissingDim =
        (effectiveGear.imputedDimensions.isImputed && !item.customOverride) ||
        fit.orientedSize.widthCm === null ||
        fit.orientedSize.depthCm === null ||
        fit.orientedSize.heightCm === null;

      const isSelected = item.instanceId === selectedInstanceId;
      const fillHex = fit.fits
        ? isSelected
          ? COLOR_FIT_SELECTED
          : COLOR_FIT
        : isSelected
          ? COLOR_OVERFLOW_SELECTED
          : COLOR_OVERFLOW;

      const geo = new THREE.BoxGeometry(w * SCALE, h * SCALE, d * SCALE);
      const mat = new THREE.MeshLambertMaterial({
        color: fillHex,
        transparent: hasMissingDim,
        opacity: hasMissingDim ? 0.72 : 0.94,
        emissive: isSelected ? new THREE.Color(fillHex) : new THREE.Color("#000000"),
        emissiveIntensity: isSelected ? 0.2 : 0,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(
        (zone.boxCenterCm.x + item.localPosCm.x) * SCALE,
        (zone.boxCenterCm.y + item.localPosCm.y + h / 2) * SCALE,
        (zone.boxCenterCm.z + item.localPosCm.z) * SCALE,
      );
      group.add(mesh);

      const edges = new THREE.EdgesGeometry(geo);
      const edgeLine = new THREE.LineSegments(
        edges,
        new THREE.LineBasicMaterial({
          color: isSelected ? "#2a2926" : fit.fits ? "#2e4a32" : "#6a2016",
        }),
      );
      edgeLine.position.copy(mesh.position);
      group.add(edgeLine);

      let haloLine: THREE.LineSegments | null = null;
      if (isSelected) {
        const haloGeo = new THREE.BoxGeometry(
          (w + 2.4) * SCALE,
          (h + 2.4) * SCALE,
          (d + 2.4) * SCALE,
        );
        const haloEdges = new THREE.EdgesGeometry(haloGeo);
        haloGeo.dispose();
        haloLine = new THREE.LineSegments(
          haloEdges,
          new THREE.LineBasicMaterial({ color: COLOR_SELECT_HALO }),
        );
        haloLine.position.copy(mesh.position);
        group.add(haloLine);
      }

      pickablesRef.current.push({
        mesh,
        edgeLine,
        haloLine,
        instanceId: item.instanceId,
        zone,
        gear: rawGear,
        placed: item,
        zoneCenterCm: { ...zone.boxCenterCm },
        localPosCm: { ...item.localPosCm },
        heightCm: h,
        isSelected,
      });
    }
  }, [activeZones, placedItems, gearMap, selectedInstanceId]);

  return (
    <div className={`paper-sheet flex flex-col overflow-hidden ${className}`}>
      {/* 上部 3D操作ツールバー（クラフト調テープ風） */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-[var(--rule)] bg-[var(--paper-header)] px-2.5 py-1.5 text-[11px]">
        {/* 操作モード切替（3モード） */}
        <div
          className="inline-flex items-center border border-[var(--rule-strong)] bg-[var(--paper-surface)]"
          role="group"
          aria-label="3D操作モード"
        >
          <button
            type="button"
            className={`px-2 py-1 font-semibold cursor-pointer ${
              interactionMode === "orbit"
                ? "bg-[var(--accent)] text-[var(--accent-text)]"
                : "text-[var(--ink)] hover:bg-[var(--paper-header)]"
            }`}
            onClick={() => setInteractionMode("orbit")}
          >
            カメラ回転
          </button>
          <button
            type="button"
            className={`border-l border-[var(--rule)] px-2 py-1 font-semibold cursor-pointer ${
              interactionMode === "moveXZ"
                ? "bg-[var(--accent)] text-[var(--accent-text)]"
                : "text-[var(--ink)] hover:bg-[var(--paper-header)]"
            }`}
            onClick={() => setInteractionMode("moveXZ")}
            title="ギアを前後・左右（X/Z）にドラッグ移動"
          >
            水平移動
          </button>
          <button
            type="button"
            className={`border-l border-[var(--rule)] px-2 py-1 font-semibold cursor-pointer ${
              interactionMode === "moveY"
                ? "bg-[var(--accent)] text-[var(--accent-text)]"
                : "text-[var(--ink)] hover:bg-[var(--paper-header)]"
            }`}
            onClick={() => setInteractionMode("moveY")}
            title="ギアを上下・高さ（Y）にドラッグ移動"
          >
            垂直移動
          </button>
        </div>

        {/* ワンクリック視点切替 */}
        <div
          className="inline-flex items-center border border-[var(--rule)] bg-[var(--paper-surface)]"
          role="group"
          aria-label="視点切替"
        >
          {(
            [
              ["iso", "斜め"],
              ["side", "横から"],
              ["rear", "後ろから"],
            ] as const
          ).map(([preset, label], idx) => (
            <button
              key={preset}
              type="button"
              className={`inline-flex items-center gap-1 px-2 py-1 font-semibold cursor-pointer ${
                idx > 0 ? "border-l border-[var(--rule)]" : ""
              } ${
                activePreset === preset
                  ? "bg-[var(--tag-bg)] text-[var(--ink)]"
                  : "text-[var(--ink-muted)] hover:bg-[var(--paper-header)] hover:text-[var(--ink)]"
              }`}
              onClick={() => applyCameraPreset(preset)}
            >
              <PresetIcon preset={preset} />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* ズーム・自動配置・リセット */}
        <div className="flex flex-wrap items-center gap-1">
          <div className="inline-flex items-center border border-[var(--rule)] bg-[var(--paper-surface)]">
            <button
              type="button"
              aria-label="ズームイン"
              className="px-2 py-1 font-bold hover:bg-[var(--paper-header)] cursor-pointer"
              onClick={() => handleZoom("in")}
            >
              ＋
            </button>
            <button
              type="button"
              aria-label="ズームアウト"
              className="border-l border-[var(--rule)] px-2 py-1 font-bold hover:bg-[var(--paper-header)] cursor-pointer"
              onClick={() => handleZoom("out")}
            >
              －
            </button>
          </div>
          {onAutoPlace && (
            <button
              type="button"
              className="paper-btn px-2 py-1 text-[11px]"
              disabled={placedItems.length === 0}
              onClick={onAutoPlace}
            >
              自動配置
            </button>
          )}
          <button
            type="button"
            className="paper-btn px-2 py-1 text-[11px]"
            onClick={() => applyCameraPreset("iso")}
            title="視点を初期角度（斜め）へリセット"
          >
            リセット
          </button>
        </div>
      </div>

      {/* 3Dキャンバス */}
      <div
        ref={containerRef}
        className={`relative w-full ${canvasClassName}`}
        style={{ touchAction: "none" }}
        aria-label="3D積載シミュレーターキャンバス"
      />

      {/* 選択中ギアのクイック操作バー */}
      {selectedInfo && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--rule)] bg-[#f2e8d4] px-2.5 py-1.5 text-[11px]">
          <div className="min-w-0">
            <span className="font-bold">{selectedInfo.gear.name}</span>
            <span
              className={`ml-1.5 inline-block border px-1 text-[10px] font-bold ${
                selectedInfo.fit.fits
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[#2e4a32]"
                  : "border-[var(--danger-solid)] bg-[var(--danger-bg)] text-[var(--danger-text)]"
              }`}
            >
              {selectedInfo.fit.fits ? "収まる" : "はみ出し"}
            </span>
            <span className="ml-1.5 text-[var(--ink-muted)] tabular-nums">
              {ZONE_3D_LABELS[selectedInfo.zone.def.id]} ／{" "}
              {fmtDim(selectedInfo.fit.orientedSize.widthCm)}×
              {fmtDim(selectedInfo.fit.orientedSize.depthCm)}×
              {fmtDim(selectedInfo.fit.orientedSize.heightCm)} cm（
              {selectedInfo.fit.orientationLabel}） ／ Y:
              {selectedInfo.item.localPosCm.y}cm
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {onRotateItem && (
              <div className="inline-flex items-center border border-[var(--rule-strong)] bg-[var(--paper-surface)]">
                <button
                  type="button"
                  className="px-1.5 py-0.5 font-semibold hover:bg-[var(--paper-header)] cursor-pointer"
                  onClick={() => onRotateItem(selectedInfo.item.instanceId, "cycle")}
                  title="縦・横・高さを順に90°回転"
                >
                  90°回転
                </button>
                <button
                  type="button"
                  className="border-l border-[var(--rule)] px-1.5 py-0.5 font-semibold hover:bg-[var(--paper-header)] cursor-pointer"
                  onClick={() => onRotateItem(selectedInfo.item.instanceId, "y")}
                  title="幅と奥行を90°入れ替え"
                >
                  水平
                </button>
                <button
                  type="button"
                  className="border-l border-[var(--rule)] px-1.5 py-0.5 font-semibold hover:bg-[var(--paper-header)] cursor-pointer"
                  onClick={() => onRotateItem(selectedInfo.item.instanceId, "x")}
                  title="奥行と高さを90°入れ替え"
                >
                  前後
                </button>
                <button
                  type="button"
                  className="border-l border-[var(--rule)] px-1.5 py-0.5 font-semibold hover:bg-[var(--paper-header)] cursor-pointer"
                  onClick={() => onRotateItem(selectedInfo.item.instanceId, "z")}
                  title="幅と高さを90°入れ替え"
                >
                  左右
                </button>
              </div>
            )}
            {onAdjustItemY && (
              <div className="inline-flex items-center border border-[var(--rule)] bg-[var(--paper-surface)]">
                <button
                  type="button"
                  className="px-1.5 py-0.5 font-semibold hover:bg-[var(--paper-header)] disabled:opacity-40 cursor-pointer"
                  disabled={selectedInfo.item.localPosCm.y <= 0}
                  onClick={() => onAdjustItemY(selectedInfo.item.instanceId, -10)}
                >
                  Y-10
                </button>
                <button
                  type="button"
                  className="border-l border-[var(--rule)] px-1.5 py-0.5 font-semibold hover:bg-[var(--paper-header)] cursor-pointer"
                  onClick={() => onAdjustItemY(selectedInfo.item.instanceId, 10)}
                >
                  Y+10
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 凡例フッター */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-[var(--rule)] bg-[var(--paper-surface)] px-2.5 py-1 text-[10px] text-[var(--ink-muted)]">
        <span className="inline-flex items-center gap-1">
          <span
            className="inline-block h-2 w-2 border border-[#2e4a32]"
            style={{ backgroundColor: COLOR_FIT }}
          />
          緑=収まる
        </span>
        <span className="inline-flex items-center gap-1">
          <span
            className="inline-block h-2 w-2 border border-[#6a2016]"
            style={{ backgroundColor: COLOR_OVERFLOW }}
          />
          赤=はみ出し
        </span>
        <span className="inline-flex items-center gap-1">
          <span
            className="inline-block h-2 w-2 border-2"
            style={{ borderColor: COLOR_SELECT_HALO }}
          />
          選択中
        </span>
        <span>半透明=補完/未設定寸法</span>
        <span>
          {interactionMode === "moveXZ"
            ? "ドラッグで水平(X/Z)移動"
            : interactionMode === "moveY"
              ? "ドラッグで高さ(Y)移動"
              : "ドラッグで回転／選択済みの箱は水平ドラッグ可"}
        </span>
      </div>
    </div>
  );
}
