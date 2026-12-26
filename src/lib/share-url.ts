import {
  BoxOrientation,
  CarPreset,
  DimensionsCm,
  GearCategory,
  GearItem,
  PlacedItem,
  PlacedItemOverride,
  RoofBagCapacityL,
  SimulatorConfig,
  ZoneId,
} from "./types";

export const SHARE_QUERY_PARAM = "s";
const SHARE_SCHEMA_VERSION = 2;
const MAX_ENCODED_LENGTH = 32_000;
export const LONG_URL_WARN_LENGTH = 2_000;

const WRITABLE_ZONE_IDS = new Set<ZoneId>([
  "luggage",
  "underfloor",
  "footwell_left",
  "footwell_right",
  "rear_seat_top",
  "roof_bag",
]);

const VALID_ROOF_BAG_CAPACITIES = new Set<RoofBagCapacityL>([300, 420, 500]);

const VALID_CATEGORIES = new Set<GearCategory>([
  "tent",
  "chair",
  "tarp",
  "table",
  "mat",
  "cooler",
  "lantern",
  "firepit",
  "container",
  "sleeping_bag",
  "burner",
  "other",
]);

type CompactOverride = {
  w?: number;
  d?: number;
  h?: number;
};

type CompactItemOverride = {
  w?: number | null;
  d?: number | null;
  h?: number | null;
  kg?: number | null;
};

type CompactCustomGear = [
  id: string,
  name: string,
  w: number | null,
  d: number | null,
  h: number | null,
  kg: number | null,
  category: GearCategory,
];

type CompactPlacedItem = [
  gearId: string,
  zoneId: ZoneId,
  rotationQuarterY: 0 | 1 | 2 | 3,
  x: number,
  y: number,
  z: number,
  orientation?: BoxOrientation,
  override?: CompactItemOverride,
];

interface SharePayload {
  v: 1 | 2;
  carId: string;
  rsf: boolean; // rearSeatFolded
  ukr: boolean; // underfloorKitRemoved
  csr: boolean; // childSeatInRear
  crf: boolean; // childInRearFootwell
  rbe: boolean; // roofBagEnabled
  rbc: RoofBagCapacityL; // roofBagCapacityL
  rml: number | null; // userRoofMaxLoadKg
  zdo?: Partial<Record<ZoneId, CompactOverride>>; // zoneDimensionOverrides
  cg?: CompactCustomGear[]; // customGears (v2+)
  items: CompactPlacedItem[];
}

export interface ShareableSimulatorState {
  carId: string;
  config: SimulatorConfig;
  placedItems: PlacedItem[];
  customGears?: GearItem[];
}

export interface DecodeShareResult {
  ok: boolean;
  state: {
    carId: string | null;
    config: SimulatorConfig;
    placedItems: PlacedItem[];
    customGears: GearItem[];
    nextSeq: number;
  } | null;
  warnings: string[];
  error: string | null;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function encodeUtf8ToBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64 = btoa(binary);
  return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeBase64UrlToUtf8(encoded: string): string {
  const padded = encoded.replace(/-/g, "+").replace(/_/g, "/");
  const mod = padded.length % 4;
  const normalized = mod === 0 ? padded : padded + "=".repeat(4 - mod);
  const binary = atob(normalized);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

function encodeOverrides(
  overrides: Partial<Record<ZoneId, Partial<DimensionsCm>>>,
): Partial<Record<ZoneId, CompactOverride>> | undefined {
  const out: Partial<Record<ZoneId, CompactOverride>> = {};
  let hasAny = false;

  for (const [key, val] of Object.entries(overrides)) {
    const zoneId = key as ZoneId;
    if (!WRITABLE_ZONE_IDS.has(zoneId) || !val) continue;
    const entry: CompactOverride = {};
    if (typeof val.widthCm === "number" && Number.isFinite(val.widthCm) && val.widthCm > 0) {
      entry.w = round1(val.widthCm);
    }
    if (typeof val.depthCm === "number" && Number.isFinite(val.depthCm) && val.depthCm > 0) {
      entry.d = round1(val.depthCm);
    }
    if (typeof val.heightCm === "number" && Number.isFinite(val.heightCm) && val.heightCm > 0) {
      entry.h = round1(val.heightCm);
    }
    if (Object.keys(entry).length > 0) {
      out[zoneId] = entry;
      hasAny = true;
    }
  }

  return hasAny ? out : undefined;
}

function decodeOverrides(
  raw: unknown,
): Partial<Record<ZoneId, Partial<DimensionsCm>>> {
  const out: Partial<Record<ZoneId, Partial<DimensionsCm>>> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;

  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    const zoneId = key as ZoneId;
    if (!WRITABLE_ZONE_IDS.has(zoneId)) continue;
    if (!val || typeof val !== "object" || Array.isArray(val)) continue;
    const o = val as Record<string, unknown>;
    const entry: Partial<DimensionsCm> = {};
    if (typeof o.w === "number" && Number.isFinite(o.w) && o.w > 0) {
      entry.widthCm = round1(o.w);
    }
    if (typeof o.d === "number" && Number.isFinite(o.d) && o.d > 0) {
      entry.depthCm = round1(o.d);
    }
    if (typeof o.h === "number" && Number.isFinite(o.h) && o.h > 0) {
      entry.heightCm = round1(o.h);
    }
    if (Object.keys(entry).length > 0) {
      out[zoneId] = entry;
    }
  }

  return out;
}

function encodeItemOverride(ov?: PlacedItemOverride): CompactItemOverride | undefined {
  if (!ov) return undefined;
  const out: CompactItemOverride = {};
  if (ov.widthCm !== undefined) {
    out.w = ov.widthCm !== null && Number.isFinite(ov.widthCm) && ov.widthCm > 0 ? round1(ov.widthCm) : null;
  }
  if (ov.depthCm !== undefined) {
    out.d = ov.depthCm !== null && Number.isFinite(ov.depthCm) && ov.depthCm > 0 ? round1(ov.depthCm) : null;
  }
  if (ov.heightCm !== undefined) {
    out.h = ov.heightCm !== null && Number.isFinite(ov.heightCm) && ov.heightCm > 0 ? round1(ov.heightCm) : null;
  }
  if (ov.weightKg !== undefined) {
    out.kg = ov.weightKg !== null && Number.isFinite(ov.weightKg) && ov.weightKg >= 0 ? round2(ov.weightKg) : null;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function decodeItemOverride(raw: unknown): PlacedItemOverride | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const o = raw as Record<string, unknown>;
  const out: PlacedItemOverride = {};
  if ("w" in o) {
    if (o.w === null) out.widthCm = null;
    else if (typeof o.w === "number" && Number.isFinite(o.w) && o.w > 0) out.widthCm = round1(o.w);
  }
  if ("d" in o) {
    if (o.d === null) out.depthCm = null;
    else if (typeof o.d === "number" && Number.isFinite(o.d) && o.d > 0) out.depthCm = round1(o.d);
  }
  if ("h" in o) {
    if (o.h === null) out.heightCm = null;
    else if (typeof o.h === "number" && Number.isFinite(o.h) && o.h > 0) out.heightCm = round1(o.h);
  }
  if ("kg" in o) {
    if (o.kg === null) out.weightKg = null;
    else if (typeof o.kg === "number" && Number.isFinite(o.kg) && o.kg >= 0) out.weightKg = round2(o.kg);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function makeCustomGearItem(
  id: string,
  name: string,
  w: number | null,
  d: number | null,
  h: number | null,
  kg: number | null,
  category: GearCategory,
): GearItem {
  return {
    id,
    name,
    brand: null,
    category,
    packedSize: { widthCm: w, depthCm: d, heightCm: h, rawText: null },
    boxSizeCm: { widthCm: w, depthCm: d, heightCm: h },
    imputedDimensions: { isImputed: false, method: "none", fields: [], note: null },
    weightKg: kg,
    priceYen: null,
    isEstimate: false,
    sourceUrl: null,
    checkedDate: null,
    notes: "ユーザー追加の手持ちギア",
    softness: null,
    recommendedZones: null,
    rakutenUrl: null,
    isCustom: true,
  };
}

/**
 * 配置状態をURLクエリパラメータ用のコンパクト文字列（Base64url）へエンコードする。
 * カスタムギア・個別サイズ/重量編集値・6通り向き（orientation）も含む。
 */
export function encodeShareState(state: ShareableSimulatorState): string {
  const zdo = encodeOverrides(state.config.zoneDimensionOverrides);
  const usedGearIds = new Set(state.placedItems.map((i) => i.gearId));
  const cg: CompactCustomGear[] = (state.customGears ?? [])
    .filter((g) => g.isCustom && usedGearIds.has(g.id))
    .map((g) => [
      g.id,
      g.name.slice(0, 80),
      g.boxSizeCm.widthCm !== null ? round1(g.boxSizeCm.widthCm) : null,
      g.boxSizeCm.depthCm !== null ? round1(g.boxSizeCm.depthCm) : null,
      g.boxSizeCm.heightCm !== null ? round1(g.boxSizeCm.heightCm) : null,
      g.weightKg !== null ? round2(g.weightKg) : null,
      g.category,
    ]);

  const payload: SharePayload = {
    v: SHARE_SCHEMA_VERSION,
    carId: state.carId,
    rsf: state.config.rearSeatFolded,
    ukr: state.config.underfloorKitRemoved,
    csr: state.config.childSeatInRear,
    crf: state.config.childInRearFootwell,
    rbe: state.config.roofBagEnabled,
    rbc: state.config.roofBagCapacityL,
    rml:
      state.config.userRoofMaxLoadKg !== null &&
      Number.isFinite(state.config.userRoofMaxLoadKg) &&
      state.config.userRoofMaxLoadKg >= 0
        ? round1(state.config.userRoofMaxLoadKg)
        : null,
    ...(zdo ? { zdo } : {}),
    ...(cg.length > 0 ? { cg } : {}),
    items: state.placedItems.map((item) => {
      const ov = encodeItemOverride(item.customOverride);
      const entry: CompactPlacedItem = [
        item.gearId,
        item.zoneId,
        item.rotationQuarterY,
        round1(item.localPosCm.x),
        Math.max(0, round1(item.localPosCm.y)),
        round1(item.localPosCm.z),
      ];
      if (item.orientation !== undefined || ov) {
        entry.push(item.orientation ?? (item.rotationQuarterY === 1 || item.rotationQuarterY === 3 ? 1 : 0));
      }
      if (ov) {
        entry.push(ov);
      }
      return entry;
    }),
  };

  return encodeUtf8ToBase64Url(JSON.stringify(payload));
}

/**
 * エンコード済み文字列をデコード・検証し、配置状態を復元する（v1/v2互換）。
 * 不明な車種IDや存在しないギアIDはクラッシュさせず警告付きで安全に処理する。
 */
export function decodeShareState(
  encoded: string,
  cars: CarPreset[],
  gearMap: Map<string, GearItem>,
  fallbackConfig: SimulatorConfig,
): DecodeShareResult {
  const warnings: string[] = [];

  if (!encoded || encoded.trim().length === 0) {
    return { ok: false, state: null, warnings, error: "共有データが空です。" };
  }
  if (encoded.length > MAX_ENCODED_LENGTH) {
    return {
      ok: false,
      state: null,
      warnings,
      error: "共有URLのデータサイズが上限を超えているため復元できませんでした。",
    };
  }

  let parsed: unknown;
  try {
    const json = decodeBase64UrlToUtf8(encoded.trim());
    parsed = JSON.parse(json);
  } catch {
    return {
      ok: false,
      state: null,
      warnings,
      error: "共有URLの形式が正しくないため復元できませんでした。",
    };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      ok: false,
      state: null,
      warnings,
      error: "共有データの構造が不正です。",
    };
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.v !== 1 && obj.v !== SHARE_SCHEMA_VERSION) {
    return {
      ok: false,
      state: null,
      warnings,
      error: `未対応の共有データバージョンです（v=${String(obj.v)}）。`,
    };
  }

  let carId: string | null = null;
  if (typeof obj.carId === "string" && cars.some((c) => c.id === obj.carId)) {
    carId = obj.carId;
  } else if (typeof obj.carId === "string" && obj.carId.length > 0) {
    warnings.push("共有URL内の車種が見つからないため、初期車種を表示しました。");
  }

  const rbcRaw = obj.rbc;
  const roofBagCapacityL: RoofBagCapacityL =
    typeof rbcRaw === "number" && VALID_ROOF_BAG_CAPACITIES.has(rbcRaw as RoofBagCapacityL)
      ? (rbcRaw as RoofBagCapacityL)
      : fallbackConfig.roofBagCapacityL;

  const userRoofMaxLoadKg =
    obj.rml === null
      ? null
      : typeof obj.rml === "number" && Number.isFinite(obj.rml) && obj.rml >= 0
        ? round1(obj.rml)
        : null;

  const config: SimulatorConfig = {
    rearSeatFolded:
      typeof obj.rsf === "boolean" ? obj.rsf : fallbackConfig.rearSeatFolded,
    underfloorKitRemoved:
      typeof obj.ukr === "boolean" ? obj.ukr : fallbackConfig.underfloorKitRemoved,
    childSeatInRear:
      typeof obj.csr === "boolean" ? obj.csr : fallbackConfig.childSeatInRear,
    childInRearFootwell:
      typeof obj.crf === "boolean" ? obj.crf : fallbackConfig.childInRearFootwell,
    roofBagEnabled:
      typeof obj.rbe === "boolean" ? obj.rbe : fallbackConfig.roofBagEnabled,
    roofBagCapacityL,
    userRoofMaxLoadKg,
    zoneDimensionOverrides: decodeOverrides(obj.zdo),
  };

  // カスタムギア復元（v2+）
  const customGears: GearItem[] = [];
  const combinedGearMap = new Map(gearMap);
  if (Array.isArray(obj.cg)) {
    for (const rawCg of obj.cg) {
      if (!Array.isArray(rawCg) || rawCg.length < 7) continue;
      const [id, name, w, d, h, kg, cat] = rawCg;
      if (typeof id !== "string" || !id.trim() || typeof name !== "string" || !name.trim()) {
        continue;
      }
      const safeW = typeof w === "number" && Number.isFinite(w) && w > 0 ? round1(w) : null;
      const safeD = typeof d === "number" && Number.isFinite(d) && d > 0 ? round1(d) : null;
      const safeH = typeof h === "number" && Number.isFinite(h) && h > 0 ? round1(h) : null;
      const safeKg = typeof kg === "number" && Number.isFinite(kg) && kg >= 0 ? round2(kg) : null;
      const safeCat: GearCategory =
        typeof cat === "string" && VALID_CATEGORIES.has(cat as GearCategory)
          ? (cat as GearCategory)
          : "other";
      const cgItem = makeCustomGearItem(id, name.slice(0, 80), safeW, safeD, safeH, safeKg, safeCat);
      customGears.push(cgItem);
      combinedGearMap.set(cgItem.id, cgItem);
    }
  }

  const placedItems: PlacedItem[] = [];
  let skippedMissingGear = 0;
  let skippedInvalidEntry = 0;
  let seq = 1;

  if (Array.isArray(obj.items)) {
    for (const entry of obj.items) {
      if (!Array.isArray(entry) || entry.length < 6) {
        skippedInvalidEntry += 1;
        continue;
      }
      const [gearId, zoneId, rot, x, y, z, rawOrientation, rawOverride] = entry;
      if (typeof gearId !== "string" || typeof zoneId !== "string") {
        skippedInvalidEntry += 1;
        continue;
      }
      if (!WRITABLE_ZONE_IDS.has(zoneId as ZoneId)) {
        skippedInvalidEntry += 1;
        continue;
      }
      if (rot !== 0 && rot !== 1 && rot !== 2 && rot !== 3) {
        skippedInvalidEntry += 1;
        continue;
      }
      if (
        typeof x !== "number" ||
        !Number.isFinite(x) ||
        typeof y !== "number" ||
        !Number.isFinite(y) ||
        typeof z !== "number" ||
        !Number.isFinite(z)
      ) {
        skippedInvalidEntry += 1;
        continue;
      }
      if (!combinedGearMap.has(gearId)) {
        skippedMissingGear += 1;
        continue;
      }

      const orientation: BoxOrientation | undefined =
        rawOrientation === 0 ||
        rawOrientation === 1 ||
        rawOrientation === 2 ||
        rawOrientation === 3 ||
        rawOrientation === 4 ||
        rawOrientation === 5
          ? rawOrientation
          : undefined;
      const customOverride = decodeItemOverride(rawOverride);

      placedItems.push({
        instanceId: `item-${seq}`,
        gearId,
        zoneId: zoneId as ZoneId,
        rotationQuarterY: rot,
        ...(orientation !== undefined ? { orientation } : {}),
        localPosCm: {
          x: round1(x),
          y: Math.max(0, round1(y)),
          z: round1(z),
        },
        ...(customOverride ? { customOverride } : {}),
      });
      seq += 1;
    }
  }

  if (skippedMissingGear > 0) {
    warnings.push(
      `現在のギアデータに存在しない ${skippedMissingGear}点 をスキップしました。`,
    );
  }
  if (skippedInvalidEntry > 0) {
    warnings.push(`形式が不正な配置データ ${skippedInvalidEntry}点 をスキップしました。`);
  }

  return {
    ok: true,
    state: {
      carId,
      config,
      placedItems,
      customGears,
      nextSeq: seq,
    },
    warnings,
    error: null,
  };
}

/**
 * 現在のベースURLと配置状態から共有URL文字列を生成する。
 */
export function buildShareUrl(baseUrl: string, state: ShareableSimulatorState): string {
  const url = new URL(baseUrl);
  const encoded = encodeShareState(state);
  url.searchParams.set(SHARE_QUERY_PARAM, encoded);
  return url.toString();
}
