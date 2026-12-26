import fs from "node:fs";
import path from "node:path";
import {
  CarPreset,
  CatalogLoadStatus,
  DimensionsCm,
  GearCategory,
  GearItem,
  ImputedDimensionsMeta,
  LoadedCatalog,
  LuggageSpec,
  RearFlatType,
  ZoneId,
} from "./types";

const DATA_DIR = path.join(process.cwd(), "data");
const CARS_FILE = path.join(DATA_DIR, "cars.json");
const GEAR_FILE = path.join(DATA_DIR, "gear.json");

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

function toNullableNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  return null;
}

function toNullableString(value: unknown): string | null {
  if (typeof value === "string" && value.trim().length > 0) return value.trim();
  return null;
}

function slugifyId(prefix: string, name: string, idx: number): string {
  const ascii = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return ascii.length > 0 ? `${prefix}-${ascii}-${idx + 1}` : `${prefix}-${idx + 1}`;
}

function normalizeDims(input: unknown): DimensionsCm {
  if (!input || typeof input !== "object") {
    return { widthCm: null, depthCm: null, heightCm: null };
  }
  const obj = input as Record<string, unknown>;
  return {
    widthCm: toNullableNumber(obj.widthCm ?? obj.width_cm ?? obj.w ?? obj.width),
    depthCm: toNullableNumber(obj.depthCm ?? obj.depth_cm ?? obj.d ?? obj.depth ?? obj.length_cm),
    heightCm: toNullableNumber(obj.heightCm ?? obj.height_cm ?? obj.h ?? obj.height),
  };
}

function inferRearFlatType(
  raw: Record<string, unknown>,
  flatObj: Record<string, unknown>,
): RearFlatType {
  const direct = String(raw.rearFlatType ?? raw.flat_type ?? raw.flatType ?? "");
  if (
    direct === "flat" ||
    direct === "deck_board_flat" ||
    direct === "almost_flat_step" ||
    direct === "sloped"
  ) {
    return direct;
  }

  const isFlat = flatObj.is_flat;
  const note = String(flatObj.note ?? raw.rearFlatNote ?? raw.notes ?? "");

  if (isFlat === true) {
    if (note.includes("デッキボード") || note.includes("上段")) {
      return "deck_board_flat";
    }
    return "flat";
  }

  if (isFlat === false) {
    if (note.includes("段差") && note.includes("ほぼフラット")) {
      return "almost_flat_step";
    }
    if (note.includes("傾斜") && (note.includes("ダイブダウン") || note.includes("完全なフラットではない"))) {
      return "sloped";
    }
    if (note.includes("ほぼフラット")) {
      return "almost_flat_step";
    }
    return "sloped";
  }

  const name = String(raw.model ?? raw.name ?? "");
  if (name.includes("タント")) return "deck_board_flat";
  if (name.includes("N-BOX")) return "sloped";
  if (name.includes("ラパン")) return "flat";
  return "almost_flat_step";
}

function normalizeLuggageSpec(input: unknown): LuggageSpec {
  const obj = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const dims = normalizeDims(obj.dimensions ?? obj);
  return {
    dimensions: dims,
    depthMinCm: toNullableNumber(obj.depth_cm_min ?? obj.depthMinCm) ?? dims.depthCm,
    depthMaxCm: toNullableNumber(obj.depth_cm_max ?? obj.depthMaxCm) ?? dims.depthCm,
    volumeL: toNullableNumber(obj.volume_l ?? obj.volumeL),
    isEstimate: Boolean(obj.is_estimate ?? obj.isEstimate ?? false),
    sourceType: toNullableString(obj.source_type ?? obj.sourceType),
    sourceUrl: toNullableString(obj.source_url ?? obj.sourceUrl),
    checkedDate: toNullableString(obj.checked_date ?? obj.checkedDate),
  };
}

/**
 * 床下収納の公式仕様記載（例: N-BOXの「最大深さ182mm×最大奥行192mm×横幅666mm」「約18L」）のみ抽出する。
 * 推測や二次情報の部分寸法からの補完は一切行わず、該当記載がない車種は null のままにする。
 */
function parseUnderfloorFromNote(note: string | null): {
  dimensions: DimensionsCm;
  volumeL: number | null;
} {
  if (!note) {
    return {
      dimensions: { widthCm: null, depthCm: null, heightCm: null },
      volumeL: null,
    };
  }

  const widthMatch = note.match(/横幅\s*([0-9]+(?:\.[0-9]+)?)\s*mm/);
  const depthMatch = note.match(/最大奥行\s*([0-9]+(?:\.[0-9]+)?)\s*mm/);
  const heightMatch = note.match(/最大深さ\s*([0-9]+(?:\.[0-9]+)?)\s*mm/);
  const volMatch = note.match(/約\s*([0-9]+(?:\.[0-9]+)?)\s*L/);

  const widthCm = widthMatch ? Math.round((Number(widthMatch[1]) / 10) * 10) / 10 : null;
  const depthCm = depthMatch ? Math.round((Number(depthMatch[1]) / 10) * 10) / 10 : null;
  const heightCm = heightMatch ? Math.round((Number(heightMatch[1]) / 10) * 10) / 10 : null;
  const hasFullDims = widthCm !== null && depthCm !== null && heightCm !== null;

  return {
    dimensions: hasFullDims
      ? { widthCm, depthCm, heightCm }
      : { widthCm: null, depthCm: null, heightCm: null },
    volumeL: volMatch ? Number(volMatch[1]) : null,
  };
}

function parseDeckBoardMaxLoadKg(flatNote: string | null): number | null {
  if (!flatNote) return null;
  const m = flatNote.match(/デッキボード上段の耐荷重\s*([0-9]+(?:\.[0-9]+)?)\s*kg/);
  return m ? Number(m[1]) : null;
}

function normalizeCar(rawItem: unknown, idx: number): CarPreset | null {
  if (!rawItem || typeof rawItem !== "object") return null;
  const raw = rawItem as Record<string, unknown>;
  const name = toNullableString(raw.model ?? raw.name);
  if (!name) return null;

  const flatObj = (raw.rear_seat_flat ?? raw.rearSeatFlat ?? {}) as Record<string, unknown>;
  const underfloorObj = (raw.under_floor_storage ?? raw.underfloor ?? raw.under_floor ?? {}) as Record<
    string,
    unknown
  >;
  const rearFlatType = inferRearFlatType(raw, flatObj);
  const rearFlatNote = toNullableString(flatObj.note ?? raw.rearFlatNote);
  const underfloorNote = toNullableString(underfloorObj.note);
  const parsedUnderfloor = parseUnderfloorFromNote(underfloorNote);

  const explicitUnderfloorDims = normalizeDims(underfloorObj.dimensions ?? underfloorObj);
  const hasExplicitUnderfloorDims =
    explicitUnderfloorDims.widthCm !== null ||
    explicitUnderfloorDims.depthCm !== null ||
    explicitUnderfloorDims.heightCm !== null;

  const luggageNormal = normalizeLuggageSpec(raw.luggage_rear_seat_up ?? raw.luggageNormal);
  const luggageFolded = normalizeLuggageSpec(raw.luggage_rear_seat_down ?? raw.luggageFolded);
  const rearFlatVolumeL = toNullableNumber(flatObj.flat_volume_l ?? flatObj.flatVolumeL);

  return {
    id: toNullableString(raw.id) ?? slugifyId("car", name, idx),
    name,
    maker: toNullableString(raw.maker ?? raw.brand),
    generation: toNullableString(raw.generation),
    modelNote: toNullableString(raw.notes ?? raw.modelNote ?? raw.model_note),
    rearFlatType,
    rearFlatIsFlat:
      typeof flatObj.is_flat === "boolean"
        ? flatObj.is_flat
        : rearFlatType === "flat" || rearFlatType === "deck_board_flat",
    rearFlatLengthCm: toNullableNumber(flatObj.flat_length_cm ?? flatObj.flatLengthCm),
    rearFlatVolumeL: rearFlatVolumeL ?? luggageFolded.volumeL,
    rearFlatNote,
    rearFlatSourceUrl: toNullableString(flatObj.source_url ?? flatObj.sourceUrl),
    luggageNormal,
    luggageFolded: {
      ...luggageFolded,
      volumeL: luggageFolded.volumeL ?? rearFlatVolumeL,
    },
    underfloor: {
      exists: Boolean(underfloorObj.exists ?? true),
      dimensions: hasExplicitUnderfloorDims ? explicitUnderfloorDims : parsedUnderfloor.dimensions,
      volumeL:
        toNullableNumber(underfloorObj.volume_l ?? underfloorObj.volumeL) ??
        parsedUnderfloor.volumeL,
      note: underfloorNote,
      sourceUrl: toNullableString(underfloorObj.source_url ?? underfloorObj.sourceUrl),
      requiresKitRemoval: Boolean(
        underfloorObj.requiresKitRemoval ?? underfloorObj.requires_kit_removal ?? true,
      ),
    },
    deckBoardMaxLoadKg:
      toNullableNumber(raw.deckBoardMaxLoadKg ?? raw.deck_board_max_load_kg) ??
      parseDeckBoardMaxLoadKg(rearFlatNote),
    // ルーフ耐荷重は5車種とも未確認のため、JSONの null をそのまま保持する
    roofMaxLoadKg: toNullableNumber(raw.roof_load_kg ?? raw.roofMaxLoadKg),
    rearVisibilityHeightCm: toNullableNumber(
      raw.rearVisibilityHeightCm ?? raw.rear_visibility_height_cm,
    ),
    sourceUrl: luggageFolded.sourceUrl ?? luggageNormal.sourceUrl,
    sourceNote: luggageFolded.sourceType ?? luggageNormal.sourceType,
  };
}

function normalizeCategory(value: unknown): GearCategory {
  const s = String(value ?? "").trim();
  const lower = s.toLowerCase();
  if (VALID_CATEGORIES.has(lower as GearCategory)) return lower as GearCategory;
  if (s === "テント" || lower.includes("tent")) return "tent";
  if (s === "チェア" || s.includes("椅子") || lower.includes("chair")) return "chair";
  if (s === "タープ" || lower.includes("tarp")) return "tarp";
  if (s === "テーブル" || lower.includes("table")) return "table";
  if (s === "マット" || lower.includes("mat")) return "mat";
  if (s === "クーラーボックス" || s.includes("クーラー") || lower.includes("cooler")) return "cooler";
  if (s === "ランタン" || lower.includes("lantern")) return "lantern";
  if (s === "焚き火台" || s.includes("たき火") || lower.includes("fire")) return "firepit";
  if (s.includes("コンテナ") || s.includes("収納ボックス") || lower.includes("container"))
    return "container";
  if (s === "寝袋" || s.includes("シュラフ") || lower.includes("sleep")) return "sleeping_bag";
  if (s.includes("バーナー") || s.includes("コンロ") || lower.includes("burner")) return "burner";
  return "other";
}

/**
 * 元データ packedSize の null を維持したまま、
 * 直方体描画・収容目安判定用の boxSizeCm と明示的な補完メタデータを返す。
 */
function buildImputedBoxSize(
  rawDims: DimensionsCm,
  notes: string | null,
): { boxSizeCm: DimensionsCm; imputedDimensions: ImputedDimensionsMeta } {
  const missingFields: Array<"widthCm" | "depthCm" | "heightCm"> = [];
  if (rawDims.widthCm === null) missingFields.push("widthCm");
  if (rawDims.depthCm === null) missingFields.push("depthCm");
  if (rawDims.heightCm === null) missingFields.push("heightCm");

  if (missingFields.length === 0) {
    return {
      boxSizeCm: { ...rawDims },
      imputedDimensions: {
        isImputed: false,
        method: "none",
        fields: [],
        note: null,
      },
    };
  }

  const isDiameterNotation = Boolean(notes && /[φΦ]/.test(notes));
  const boxSizeCm: DimensionsCm = { ...rawDims };

  // パターン1: 幅・高さあり、奥行null（φ表記の円筒/円盤、または2辺表記）
  if (rawDims.widthCm !== null && rawDims.depthCm === null && rawDims.heightCm !== null) {
    boxSizeCm.depthCm = rawDims.widthCm;
    return {
      boxSizeCm,
      imputedDimensions: {
        isImputed: true,
        method: isDiameterNotation ? "diameter" : "assumed_equal_side",
        fields: ["depthCm"],
        note: isDiameterNotation
          ? `φ表記のため、直方体化で奥行を直径と同値(${rawDims.widthCm}cm)で補完（元データ奥行はnull）`
          : `2辺表記のため、直方体化で奥行を幅と同値(${rawDims.widthCm}cm)で仮補完（元データ奥行はnull）`,
      },
    };
  }

  // パターン2: 幅・奥行あり、高さnull（2辺表記）
  if (rawDims.widthCm !== null && rawDims.depthCm !== null && rawDims.heightCm === null) {
    const assumed = Math.min(rawDims.widthCm, rawDims.depthCm);
    boxSizeCm.heightCm = assumed;
    return {
      boxSizeCm,
      imputedDimensions: {
        isImputed: true,
        method: "assumed_equal_side",
        fields: ["heightCm"],
        note: `2辺表記のため、直方体化で高さを短辺と同値(${assumed}cm)で仮補完（元データ高さはnull）`,
      },
    };
  }

  // その他（複数辺nullなど）は補完せずそのまま保持
  return {
    boxSizeCm,
    imputedDimensions: {
      isImputed: true,
      method: "none",
      fields: missingFields,
      note: `収納サイズの${missingFields.length}辺が未設定（null）のため不明扱い`,
    },
  };
}

function normalizeGear(rawItem: unknown, idx: number): GearItem | null {
  if (!rawItem || typeof rawItem !== "object") return null;
  const raw = rawItem as Record<string, unknown>;
  const name = toNullableString(raw.name ?? raw.title);
  if (!name) return null;

  const sizeObj = (raw.storage_size_cm ??
    raw.packedSize ??
    raw.packed_size ??
    raw.size ??
    raw) as Record<string, unknown>;
  const rawDims = normalizeDims(sizeObj);
  const notes = toNullableString(raw.notes);
  const { boxSizeCm, imputedDimensions } = buildImputedBoxSize(rawDims, notes);

  return {
    id: toNullableString(raw.id) ?? slugifyId("gear", name, idx),
    name,
    brand: toNullableString(raw.maker ?? raw.brand),
    category: normalizeCategory(raw.category),
    packedSize: {
      ...rawDims,
      rawText: toNullableString(sizeObj.rawText ?? sizeObj.raw_text ?? raw.sizeText ?? raw.size_text),
    },
    boxSizeCm,
    imputedDimensions,
    weightKg: toNullableNumber(raw.weight_kg ?? raw.weightKg ?? raw.weight),
    priceYen: toNullableNumber(raw.price_yen ?? raw.priceYen ?? raw.price),
    isEstimate: Boolean(raw.is_estimate ?? raw.isEstimate ?? false),
    sourceUrl: toNullableString(raw.source_url ?? raw.sourceUrl ?? raw.url),
    checkedDate: toNullableString(raw.checked_date ?? raw.checkedDate),
    notes,
    // 未収集フィールドは推測せず null のまま維持
    softness:
      raw.softness === "rigid" || raw.softness === "semi_rigid" || raw.softness === "compressible"
        ? raw.softness
        : null,
    recommendedZones: Array.isArray(raw.recommendedZones ?? raw.recommended_zones)
      ? ((raw.recommendedZones ?? raw.recommended_zones) as ZoneId[])
      : null,
    rakutenUrl: toNullableString(raw.rakutenUrl ?? raw.rakuten_url),
  };
}

function readJsonArray(filePath: string): { present: boolean; items: unknown[]; error: string | null } {
  if (!fs.existsSync(filePath)) {
    return { present: false, items: [], error: null };
  }
  try {
    const content = fs.readFileSync(filePath, "utf-8");
    const parsed = JSON.parse(content) as unknown;
    if (Array.isArray(parsed)) {
      return { present: true, items: parsed, error: null };
    }
    if (parsed && typeof parsed === "object") {
      const obj = parsed as Record<string, unknown>;
      const arr = obj.cars ?? obj.gear ?? obj.items ?? obj.data;
      if (Array.isArray(arr)) {
        return { present: true, items: arr, error: null };
      }
    }
    return { present: true, items: [], error: "JSONが配列形式ではありません。" };
  } catch (err) {
    return {
      present: true,
      items: [],
      error: err instanceof Error ? err.message : "JSONの読み込みに失敗しました。",
    };
  }
}

export function loadLocalCatalog(): LoadedCatalog {
  const carsRes = readJsonArray(CARS_FILE);
  const gearRes = readJsonArray(GEAR_FILE);

  const cars = carsRes.items
    .map((item, idx) => normalizeCar(item, idx))
    .filter((c): c is CarPreset => c !== null);

  const gear = gearRes.items
    .map((item, idx) => normalizeGear(item, idx))
    .filter((g): g is GearItem => g !== null);

  const status: CatalogLoadStatus = {
    carsFilePresent: carsRes.present,
    gearFilePresent: gearRes.present,
    carsError: carsRes.error,
    gearError: gearRes.error,
    carsCount: cars.length,
    gearCount: gear.length,
  };

  return { cars, gear, status };
}
