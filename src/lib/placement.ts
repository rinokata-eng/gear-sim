import {
  ActiveZoneState,
  BoxOrientation,
  GearItem,
  PlacedItem,
  RotateAxis,
  SimulatorConfig,
  ZoneEvaluation,
  ZoneId,
} from "./types";

export const GEAR_CATEGORY_LABELS: Record<GearItem["category"], string> = {
  tent: "テント",
  chair: "チェア",
  tarp: "タープ",
  table: "テーブル",
  mat: "マット",
  cooler: "クーラーボックス",
  lantern: "ランタン",
  firepit: "焚き火台",
  container: "コンテナ",
  sleeping_bag: "寝袋",
  burner: "バーナー",
  other: "その他",
};

type DimKey = "widthCm" | "depthCm" | "heightCm";

/**
 * 6通りの直方体向き（幅, 奥行, 高さ に割り当てる元寸法の順列）。
 * 水平(Y軸=幅↔奥行)・前後(X軸=奥行↔高)・左右(Z軸=幅↔高)の90°回転すべてに対して閉じている。
 */
const BOX_ORIENTATION_PERMS: Record<BoxOrientation, [DimKey, DimKey, DimKey]> = {
  0: ["widthCm", "depthCm", "heightCm"], // 標準
  1: ["depthCm", "widthCm", "heightCm"], // 水平90°（幅↔奥行）
  2: ["widthCm", "heightCm", "depthCm"], // 前後倒し（奥行↔高）
  3: ["depthCm", "heightCm", "widthCm"], // 横倒し（幅/奥行/高）
  4: ["heightCm", "depthCm", "widthCm"], // 左右倒し（幅↔高）
  5: ["heightCm", "widthCm", "depthCm"], // 縦置き（幅/奥行/高）
};

export const BOX_ORIENTATION_LABELS: Record<BoxOrientation, string> = {
  0: "標準",
  1: "水平90°",
  2: "前後倒し",
  3: "横倒しA",
  4: "左右倒し",
  5: "横倒しB",
};

const PERM_KEY_TO_ORIENTATION = new Map<string, BoxOrientation>(
  (Object.entries(BOX_ORIENTATION_PERMS) as Array<[string, [DimKey, DimKey, DimKey]]>).map(
    ([k, perm]) => [perm.join(","), Number(k) as BoxOrientation],
  ),
);

export function resolveBoxOrientation(
  rotationQuarterY: 0 | 1 | 2 | 3,
  orientation?: BoxOrientation,
): BoxOrientation {
  if (orientation !== undefined) return orientation;
  return rotationQuarterY === 1 || rotationQuarterY === 3 ? 1 : 0;
}

/**
 * 指定軸で90度回転（または6通りを順に切替）した次の向きを返す。
 * - "y": 現在の 幅↔奥行 を入れ替え（水平90°）
 * - "x": 現在の 奥行↔高さ を入れ替え（前後90°）
 * - "z": 現在の 幅↔高さ を入れ替え（左右90°）
 * - "cycle": 6通りの向きを順に切替
 */
export function rotateBoxOrientation(
  current: BoxOrientation,
  axis: RotateAxis = "cycle",
): { orientation: BoxOrientation; rotationQuarterY: 0 | 1 | 2 | 3 } {
  let next: BoxOrientation;
  if (axis === "cycle") {
    next = ((current + 1) % 6) as BoxOrientation;
  } else {
    const perm = [...BOX_ORIENTATION_PERMS[current]] as [DimKey, DimKey, DimKey];
    if (axis === "y") {
      [perm[0], perm[1]] = [perm[1], perm[0]];
    } else if (axis === "x") {
      [perm[1], perm[2]] = [perm[2], perm[1]];
    } else {
      [perm[0], perm[2]] = [perm[2], perm[0]];
    }
    next = PERM_KEY_TO_ORIENTATION.get(perm.join(",")) ?? current;
  }
  const rotationQuarterY: 0 | 1 | 2 | 3 = next === 1 || next === 3 || next === 5 ? 1 : 0;
  return { orientation: next, rotationQuarterY };
}

/**
 * 90度回転（水平・縦・横・高さの入れ替え）を考慮したギアの直方体実行寸法（cm）。
 * 元データで欠けた辺がある場合は補完後サイズ（boxSizeCm）を使い、
 * 補完フラグは gear.imputedDimensions で明示する。不明辺は null のまま返す。
 */
export function getOrientedGearSize(
  gear: GearItem,
  rotationQuarterY: 0 | 1 | 2 | 3,
  orientation?: BoxOrientation,
): { widthCm: number | null; depthCm: number | null; heightCm: number | null } {
  const o = resolveBoxOrientation(rotationQuarterY, orientation);
  const [kw, kd, kh] = BOX_ORIENTATION_PERMS[o];
  return {
    widthCm: gear.boxSizeCm[kw],
    depthCm: gear.boxSizeCm[kd],
    heightCm: gear.boxSizeCm[kh],
  };
}

export interface PlacedItemFitResult {
  fits: boolean;
  reasons: string[];
  orientedSize: { widthCm: number | null; depthCm: number | null; heightCm: number | null };
  orientation: BoxOrientation;
  orientationLabel: string;
}

const POSITION_EPS_CM = 0.2;

export function hasPlacedItemOverride(placed?: PlacedItem): boolean {
  const ov = placed?.customOverride;
  if (!ov) return false;
  return (
    ov.widthCm !== undefined ||
    ov.depthCm !== undefined ||
    ov.heightCm !== undefined ||
    ov.weightKg !== undefined
  );
}

/**
 * 配置済みギアの個別編集値（customOverride）を適用した実行用 GearItem を返す。
 * 元データ（gear.json）自体は一切書き換えず、不明値 null も推測で埋めずに維持する。
 */
export function getEffectiveGear(gear: GearItem, placed?: PlacedItem): GearItem {
  const ov = placed?.customOverride;
  if (!ov || !hasPlacedItemOverride(placed)) return gear;

  const nextWidth = ov.widthCm !== undefined ? ov.widthCm : gear.boxSizeCm.widthCm;
  const nextDepth = ov.depthCm !== undefined ? ov.depthCm : gear.boxSizeCm.depthCm;
  const nextHeight = ov.heightCm !== undefined ? ov.heightCm : gear.boxSizeCm.heightCm;
  const nextWeight = ov.weightKg !== undefined ? ov.weightKg : gear.weightKg;

  return {
    ...gear,
    boxSizeCm: {
      widthCm: nextWidth,
      depthCm: nextDepth,
      heightCm: nextHeight,
    },
    weightKg: nextWeight,
  };
}

/**
 * 配置済みギア単体がゾーン内に収まっているかを判定する（3D表示・積載表で共通利用）。
 * - 寸法そのものの超過
 * - ドラッグ移動等によるゾーン枠からのはみ出し
 * の両方をチェックする。不明寸法（null）の辺は推測せず判定対象外にする。
 */
export function evaluatePlacedItemFit(
  zone: ActiveZoneState,
  gear: GearItem,
  placed: PlacedItem,
): PlacedItemFitResult {
  const effectiveGear = getEffectiveGear(gear, placed);
  const orientation = resolveBoxOrientation(placed.rotationQuarterY, placed.orientation);
  const orientedSize = getOrientedGearSize(effectiveGear, placed.rotationQuarterY, orientation);
  const orientationLabel = BOX_ORIENTATION_LABELS[orientation];

  if (!zone.enabled) {
    return {
      fits: false,
      reasons: [zone.hiddenReason ?? "このゾーンは現在無効です"],
      orientedSize,
      orientation,
      orientationLabel,
    };
  }

  const zw = zone.dimensions.widthCm;
  const zd = zone.dimensions.depthCm;
  const zh = zone.dimensions.heightCm;
  const { widthCm: w, depthCm: d, heightCm: h } = orientedSize;
  const { x, y, z } = placed.localPosCm;

  const reasons: string[] = [];

  if (zw !== null && w !== null) {
    if (w > zw) {
      reasons.push(`幅超過(${w}>${zw}cm)`);
    } else if (Math.abs(x) + w / 2 > zw / 2 + POSITION_EPS_CM) {
      reasons.push(`左右にはみ出し`);
    }
  }

  if (zd !== null && d !== null) {
    if (d > zd) {
      reasons.push(`奥行超過(${d}>${zd}cm)`);
    } else if (Math.abs(z) + d / 2 > zd / 2 + POSITION_EPS_CM) {
      reasons.push(`前後にはみ出し`);
    }
  }

  if (zh !== null && h !== null) {
    if (h > zh) {
      reasons.push(`高さ超過(${h}>${zh}cm)`);
    } else if (y < -POSITION_EPS_CM || y + h > zh + POSITION_EPS_CM) {
      reasons.push(`高さ方向にはみ出し`);
    }
  }

  return {
    fits: reasons.length === 0,
    reasons,
    orientedSize,
    orientation,
    orientationLabel,
  };
}

/**
 * ギアの直方体体積（L）。
 * 補完寸法を使って計算したかどうかも呼び出し側が認識できるよう boxSizeCm ベースで返す。
 */
export function getGearVolumeL(gear: GearItem): number | null {
  const { widthCm, depthCm, heightCm } = gear.boxSizeCm;
  if (widthCm === null || depthCm === null || heightCm === null) return null;
  if (widthCm <= 0 || depthCm <= 0 || heightCm <= 0) return null;
  return Math.round(((widthCm * depthCm * heightCm) / 1000) * 10) / 10;
}

/**
 * ゾーン単位の収容・はみ出し・容量使用率・重量を評価する（物理演算なし・直方体ベース）
 */
export function evaluateZones(
  activeZones: ActiveZoneState[],
  placedItems: PlacedItem[],
  gearMap: Map<string, GearItem>,
): ZoneEvaluation[] {
  return activeZones.map((zone) => {
    const itemsInZone = placedItems.filter((p) => p.zoneId === zone.def.id);
    let totalWeightKg = 0;
    let unknownWeightCount = 0;
    let usedVolumeL = 0;
    let unknownSizeCount = 0;
    let imputedItemsCount = 0;
    const overflowItems: ZoneEvaluation["overflowItems"] = [];

    const zoneVolumeL = zone.dimensions.volumeL;

    for (const placed of itemsInZone) {
      const rawGear = gearMap.get(placed.gearId);
      if (!rawGear) continue;
      const gear = getEffectiveGear(rawGear, placed);

      if (gear.weightKg !== null) {
        totalWeightKg += gear.weightKg;
      } else {
        unknownWeightCount += 1;
      }

      if (gear.imputedDimensions.isImputed && !hasPlacedItemOverride(placed)) {
        imputedItemsCount += 1;
      }

      const vol = getGearVolumeL(gear);
      if (vol !== null) {
        usedVolumeL += vol;
      } else {
        unknownSizeCount += 1;
      }

      const fit = evaluatePlacedItemFit(zone, rawGear, placed);
      if (!fit.fits) {
        overflowItems.push({
          instanceId: placed.instanceId,
          gearName: gear.name,
          reason: fit.reasons.join("・"),
        });
      }
    }

    const roundedWeight = Math.round(totalWeightKg * 100) / 100;
    const roundedVolume = Math.round(usedVolumeL * 10) / 10;

    // 容量使用率は「ゾーン容量が分かる場合のみ」算出する
    const usageRatioPercent =
      zoneVolumeL !== null && zoneVolumeL > 0
        ? Math.round((roundedVolume / zoneVolumeL) * 100)
        : null;

    if (usageRatioPercent !== null && usageRatioPercent > 100 && overflowItems.length === 0) {
      overflowItems.push({
        instanceId: `volume-${zone.def.id}`,
        gearName: "合計容量",
        reason: `ゾーン容量を超過(${usageRatioPercent}%)`,
      });
    }

    return {
      zoneId: zone.def.id,
      itemCount: itemsInZone.length,
      totalWeightKg: roundedWeight,
      unknownWeightCount,
      usedVolumeL: roundedVolume,
      unknownSizeCount,
      zoneVolumeL,
      usageRatioPercent,
      overflowItems,
      imputedItemsCount,
      fits: overflowItems.length === 0,
    };
  });
}

export function getNextAvailableZoneId(activeZones: ActiveZoneState[]): ZoneId {
  const first = activeZones.find((z) => z.enabled && !z.def.futureOnly);
  return first ? first.def.id : "luggage";
}

interface PackSlot {
  x: number;
  y: number;
  z: number;
  w: number;
  d: number;
  h: number;
}

/**
 * ゾーン内の空き床面または段上に直方体を簡易配置する（物理演算なし）。
 * 収まらなければ null を返す。
 */
function findSpotInZone(
  zone: ActiveZoneState,
  w: number,
  d: number,
  h: number,
  occupied: PackSlot[],
): { x: number; y: number; z: number } | null {
  const zw = zone.dimensions.widthCm;
  const zd = zone.dimensions.depthCm;
  const zh = zone.dimensions.heightCm;
  if (zw === null || zd === null || zh === null) return null;
  if (w > zw || d > zd || h > zh) return null;

  const gap = 1;
  const halfW = zw / 2;
  const halfD = zd / 2;

  const overlapsXZ = (ax: number, az: number, aw: number, ad: number, b: PackSlot) =>
    Math.abs(ax - b.x) < (aw + b.w) / 2 + gap * 0.25 &&
    Math.abs(az - b.z) < (ad + b.d) / 2 + gap * 0.25;

  // 候補高さレベル（床面0＋既存アイテム上面）
  const yLevels = Array.from(new Set([0, ...occupied.map((s) => Math.round((s.y + s.h) * 10) / 10)]))
    .filter((y) => y + h <= zh)
    .sort((a, b) => a - b);

  // 候補X/Zステップ（ゾーン奥=マイナスZ側から前→後へ並べることで重心を前寄りに保つ）
  const step = 4;
  for (const y of yLevels) {
    // 同じ高さ帯に重なる既存物のみ衝突チェック
    const blocking = occupied.filter((s) => s.y < y + h && s.y + s.h > y);
    for (let zTop = -halfD + d / 2; zTop <= halfD - d / 2 + 0.01; zTop += step) {
      const z = Math.min(zTop, halfD - d / 2);
      for (let xLeft = -halfW + w / 2; xLeft <= halfW - w / 2 + 0.01; xLeft += step) {
        const x = Math.min(xLeft, halfW - w / 2);
        const collides = blocking.some((b) => overlapsXZ(x, z, w, d, b));
        if (collides) continue;

        // 上段に置く場合は下段に何らかの支持面積があることを確認（宙浮き防止）
        if (y > 0) {
          const supported = occupied.some(
            (s) => Math.abs(s.y + s.h - y) < 0.6 && overlapsXZ(x, z, w * 0.6, d * 0.6, s),
          );
          if (!supported) continue;
        }

        return {
          x: Math.round(x * 10) / 10,
          y: Math.round(y * 10) / 10,
          z: Math.round(z * 10) / 10,
        };
      }
    }
  }

  return null;
}

/**
 * 新規追加時の初期配置座標（ゾーンローカルcm）を返す。
 * ゾーン内に空きがあればそこに配置し、はみ出す場合や寸法不明の場合は中央（0, 0, 0）に置く。
 * これにより、足元など小さなゾーンへ追加した際に不要な初期オフセットではみ出し誤判定しないようにする。
 */
export function findInitialPosInZone(
  zone: ActiveZoneState | undefined,
  gear: GearItem | undefined,
  existingItemsInZone: PlacedItem[],
  gearMap: Map<string, GearItem>,
  rotationQuarterY: 0 | 1 | 2 | 3 = 0,
  orientation?: BoxOrientation,
): { x: number; y: number; z: number } {
  if (!zone || !gear) return { x: 0, y: 0, z: 0 };
  const oriented = getOrientedGearSize(gear, rotationQuarterY, orientation);
  const w = oriented.widthCm;
  const d = oriented.depthCm;
  const h = oriented.heightCm;
  if (w === null || d === null || h === null) {
    return { x: 0, y: 0, z: 0 };
  }

  const occupied: PackSlot[] = [];
  for (const p of existingItemsInZone) {
    const rawPg = gearMap.get(p.gearId);
    if (!rawPg) continue;
    const pg = getEffectiveGear(rawPg, p);
    const os = getOrientedGearSize(pg, p.rotationQuarterY, p.orientation);
    if (os.widthCm === null || os.depthCm === null || os.heightCm === null) continue;
    occupied.push({
      x: p.localPosCm.x,
      y: p.localPosCm.y,
      z: p.localPosCm.z,
      w: os.widthCm,
      d: os.depthCm,
      h: os.heightCm,
    });
  }

  const spot = findSpotInZone(zone, w, d, h, occupied);
  return spot ?? { x: 0, y: 0, z: 0 };
}

/**
 * 自動配置（物理演算なし）:
 * - 重い物ほど低く・前寄り（ラゲッジ床面奥側）へ優先配置
 * - まず通常・水平90°を試して、入らなければ縦・横・高さ入れ替え（6通り）も探索
 * - ルーフバッグON時は軽い物からルーフへ回す候補を含める
 * - 床下はキット下ろし運用ONかつ寸法が判明している場合（例: N-BOX）のみ利用
 * - 推測した softness / recommendedZones は使わず、実寸と実重量のみで計算する
 */
export function autoPlaceItems(
  activeZones: ActiveZoneState[],
  placedItems: PlacedItem[],
  gearMap: Map<string, GearItem>,
  config: SimulatorConfig,
): { items: PlacedItem[]; unplacedCount: number } {
  const zoneMap = new Map(activeZones.map((z) => [z.def.id, z]));
  const occupiedByZone = new Map<ZoneId, PackSlot[]>();
  const roofWeightUsed = { value: 0 };
  let unplacedCount = 0;

  const baseOrder: ZoneId[] = ["luggage"];
  if (config.underfloorKitRemoved) baseOrder.push("underfloor");
  baseOrder.push("footwell_left", "footwell_right", "rear_seat_top");
  if (config.roofBagEnabled) baseOrder.push("roof_bag");

  const enabledOrder = baseOrder.filter((id) => {
    const z = zoneMap.get(id);
    return z && z.enabled && !z.def.futureOnly;
  });

  // 重い順 → 底面積が大きい順に並べて安定配置する
  const sorted = [...placedItems].sort((a, b) => {
    const rawA = gearMap.get(a.gearId);
    const rawB = gearMap.get(b.gearId);
    const ga = rawA ? getEffectiveGear(rawA, a) : undefined;
    const gb = rawB ? getEffectiveGear(rawB, b) : undefined;
    const wa = ga?.weightKg ?? 0;
    const wb = gb?.weightKg ?? 0;
    if (wb !== wa) return wb - wa;
    const aa = (ga?.boxSizeCm.widthCm ?? 25) * (ga?.boxSizeCm.depthCm ?? 25);
    const ab = (gb?.boxSizeCm.widthCm ?? 25) * (gb?.boxSizeCm.depthCm ?? 25);
    return ab - aa;
  });

  const nextItems: PlacedItem[] = [];

  for (const item of sorted) {
    const rawGear = gearMap.get(item.gearId);
    if (!rawGear) {
      nextItems.push(item);
      continue;
    }
    const gear = getEffectiveGear(rawGear, item);

    const wKg = gear.weightKg ?? 0;
    const isLight = wKg > 0 && wKg < 3;
    // 軽いギアは足元・ルーフにも回せるよう探索順を調整
    const candidateZones =
      isLight && config.roofBagEnabled
        ? (["underfloor", "footwell_left", "footwell_right", "luggage", "roof_bag", "rear_seat_top"] as ZoneId[]).filter(
            (id) => enabledOrder.includes(id),
          )
        : enabledOrder;

    let placedSpot: {
      zoneId: ZoneId;
      orientation: BoxOrientation;
      rotationQuarterY: 0 | 1 | 2 | 3;
      localPosCm: { x: number; y: number; z: number };
      slot: PackSlot;
    } | null = null;

    for (const zId of candidateZones) {
      const zone = zoneMap.get(zId);
      if (!zone) continue;

      // ルーフ耐荷重がユーザー入力済みの場合、超過する配置は避ける
      if (
        zId === "roof_bag" &&
        config.userRoofMaxLoadKg !== null &&
        roofWeightUsed.value + wKg > config.userRoofMaxLoadKg
      ) {
        continue;
      }

      // 床下寸法が不明な車種は自動配置の宛先にしない（勝手なサイズで入れない）
      if (
        zId === "underfloor" &&
        (zone.dimensions.widthCm === null ||
          zone.dimensions.depthCm === null ||
          zone.dimensions.heightCm === null)
      ) {
        continue;
      }

      const occupied = occupiedByZone.get(zId) ?? [];

      for (const orient of [0, 1, 2, 3, 4, 5] as const) {
        const size = getOrientedGearSize(gear, orient === 1 || orient === 3 || orient === 5 ? 1 : 0, orient);
        const w = size.widthCm ?? 25;
        const d = size.depthCm ?? 25;
        const h = size.heightCm ?? 20;
        const spot = findSpotInZone(zone, w, d, h, occupied);
        if (spot) {
          placedSpot = {
            zoneId: zId,
            orientation: orient,
            rotationQuarterY: orient === 1 || orient === 3 || orient === 5 ? 1 : 0,
            localPosCm: spot,
            slot: { ...spot, w, d, h },
          };
          break;
        }
      }
      if (placedSpot) break;
    }

    if (placedSpot) {
      const list = occupiedByZone.get(placedSpot.zoneId) ?? [];
      list.push(placedSpot.slot);
      occupiedByZone.set(placedSpot.zoneId, list);
      if (placedSpot.zoneId === "roof_bag") {
        roofWeightUsed.value += wKg;
      }
      nextItems.push({
        ...item,
        zoneId: placedSpot.zoneId,
        orientation: placedSpot.orientation,
        rotationQuarterY: placedSpot.rotationQuarterY,
        localPosCm: placedSpot.localPosCm,
      });
    } else {
      // どこにも収まらなかったアイテムは元のゾーンに置いて溢れ警告で可視化する
      unplacedCount += 1;
      nextItems.push({
        ...item,
        localPosCm: { x: 0, y: 0, z: 0 },
      });
    }
  }

  return { items: nextItems, unplacedCount };
}
