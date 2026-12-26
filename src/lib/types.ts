export type GearCategory =
  | "tent"
  | "chair"
  | "tarp"
  | "table"
  | "mat"
  | "cooler"
  | "lantern"
  | "firepit"
  | "container"
  | "sleeping_bag"
  | "burner"
  | "other";

export type RearFlatType =
  | "flat"             // 例: ラパン（フラット）
  | "deck_board_flat"  // 例: タント（デッキボード上段でフルフラット可・耐荷重20kg）
  | "almost_flat_step" // 例: スペーシア・ハスラー（ほぼフラットで段差あり）
  | "sloped";          // 例: N-BOX標準車（傾斜ありで完全フラットではない）

export type ZoneId =
  | "luggage"
  | "underfloor"
  | "footwell_left"
  | "footwell_right"
  | "rear_seat_top"
  | "roof_bag"
  | "roof_box";

export type RoofBagCapacityL = 300 | 420 | 500;

export interface DimensionsCm {
  widthCm: number | null;
  depthCm: number | null;
  heightCm: number | null;
}

export interface ZoneDimensionsMeta extends DimensionsCm {
  volumeL: number | null;
  /** 車種公式スペックに記載がなく、目安の初期値（編集可能）を使用しているか */
  isEstimatedDefault: boolean;
  /** 出典・補足 */
  sourceNote: string | null;
  /** 上段耐荷重などゾーン固有の上限（例: タントのデッキボード上段20kg） */
  maxLoadKg: number | null;
}

export interface LuggageSpec {
  dimensions: DimensionsCm;
  depthMinCm: number | null;
  depthMaxCm: number | null;
  volumeL: number | null;
  isEstimate: boolean;
  sourceType: string | null;
  sourceUrl: string | null;
  checkedDate: string | null;
}

export interface CarPreset {
  id: string;
  name: string;
  maker: string | null;
  generation: string | null;
  modelNote: string | null;
  rearFlatType: RearFlatType;
  rearFlatIsFlat: boolean;
  rearFlatLengthCm: number | null;
  rearFlatVolumeL: number | null;
  rearFlatNote: string | null;
  rearFlatSourceUrl: string | null;
  /** 後席通常時（乗車時）のラゲッジ */
  luggageNormal: LuggageSpec;
  /** 後席折りたたみ時のラゲッジ（一体化空間） */
  luggageFolded: LuggageSpec;
  /** ラゲッジ下収納（床下） */
  underfloor: {
    exists: boolean;
    dimensions: DimensionsCm;
    volumeL: number | null;
    note: string | null;
    sourceUrl: string | null;
    requiresKitRemoval: boolean;
  };
  /** デッキボード等の上段耐荷重（判明している車種のみ） */
  deckBoardMaxLoadKg: number | null;
  /** 車両ルーフ耐荷重（5車種とも未確認のためnullのまま保持） */
  roofMaxLoadKg: number | null;
  /** 運転席後方の視界基準高さ（未確認ならnull） */
  rearVisibilityHeightCm: number | null;
  sourceUrl: string | null;
  sourceNote: string | null;
}

export interface ImputedDimensionsMeta {
  isImputed: boolean;
  method: "none" | "diameter" | "assumed_equal_side";
  fields: Array<"widthCm" | "depthCm" | "heightCm">;
  note: string | null;
}

export interface GearItem {
  id: string;
  name: string;
  brand: string | null;
  category: GearCategory;
  /** 元データ（gear.json）そのままの収納サイズ（cm）。欠けた辺はnullのまま維持する */
  packedSize: DimensionsCm & { rawText?: string | null };
  /** 3D直方体描画・収容目安判定に使う補完後サイズ（未補完時はpackedSizeと同一） */
  boxSizeCm: DimensionsCm;
  /** 直径φ表記・2辺表記など、直方体化のために補完した寸法の情報 */
  imputedDimensions: ImputedDimensionsMeta;
  weightKg: number | null;
  priceYen: number | null;
  isEstimate: boolean;
  sourceUrl: string | null;
  checkedDate: string | null;
  notes: string | null;
  /** 以下は未収集項目。推測で埋めず null のまま保持する */
  softness: "rigid" | "semi_rigid" | "compressible" | null;
  recommendedZones: ZoneId[] | null;
  rakutenUrl: string | null;
  /** ユーザーがフォームから追加した手持ちカスタムギアか */
  isCustom?: boolean;
}

export interface ZoneDefinition {
  id: ZoneId;
  groupNumber: 1 | 2 | 3 | 4 | 5 | 6;
  label: string;
  shortLabel: string;
  description: string;
  colorHex: string;
  borderHex: string;
  futureOnly?: boolean;
}

export interface ActiveZoneState {
  def: ZoneDefinition;
  enabled: boolean;
  hiddenReason: string | null;
  dimensions: ZoneDimensionsMeta;
  safetyNote: string | null;
  /** 3D空間上の中心座標（cm、車体中心=原点、Y=床面0、Z=前方がマイナス/後方がプラス） */
  boxCenterCm: { x: number; y: number; z: number };
}

/**
 * 直方体ギアの3D向き（6通り：幅・奥行・高さの入れ替え）。
 * 0: 標準 (W, D, H)
 * 1: 水平90° (D, W, H)
 * 2: 前後倒し (W, H, D)
 * 3: 前後倒し+水平90° (D, H, W)
 * 4: 左右倒し (H, D, W)
 * 5: 左右倒し+水平90° (H, W, D)
 */
export type BoxOrientation = 0 | 1 | 2 | 3 | 4 | 5;

export type RotateAxis = "y" | "x" | "z" | "cycle";

/**
 * 配置済みギアごとのユーザー編集値（元データ gear.json は書き換えず状態として保持）。
 * undefined は「元データをそのまま使用」、null は「不明として扱う」。
 */
export interface PlacedItemOverride {
  widthCm?: number | null;
  depthCm?: number | null;
  heightCm?: number | null;
  weightKg?: number | null;
}

export interface PlacedItem {
  instanceId: string;
  gearId: string;
  zoneId: ZoneId;
  /** 90度単位のY軸回転回数（0, 1, 2, 3）— 共有URL等との互換用 */
  rotationQuarterY: 0 | 1 | 2 | 3;
  /** 3D向き（縦・横・高さの入れ替えを含む6通り）。未指定時は rotationQuarterY から補完 */
  orientation?: BoxOrientation;
  /** ゾーン内底面ローカル位置（cm、ゾーン中心=0） */
  localPosCm: { x: number; y: number; z: number };
  /** 配置済みギア個別のサイズ・重量編集値（リセットで元データへ戻す） */
  customOverride?: PlacedItemOverride;
}

export interface SimulatorConfig {
  rearSeatFolded: boolean;
  underfloorKitRemoved: boolean;
  childSeatInRear: boolean;
  childInRearFootwell: boolean;
  roofBagEnabled: boolean;
  roofBagCapacityL: RoofBagCapacityL;
  /** ユーザーが入力した車両・キャリアのルーフ耐荷重（kg）。未入力ならnull */
  userRoofMaxLoadKg: number | null;
  /** ユーザーが微調整したゾーン寸法のオーバーライド */
  zoneDimensionOverrides: Partial<Record<ZoneId, Partial<DimensionsCm>>>;
}

export interface CatalogLoadStatus {
  carsFilePresent: boolean;
  gearFilePresent: boolean;
  carsError: string | null;
  gearError: string | null;
  carsCount: number;
  gearCount: number;
}

export interface LoadedCatalog {
  cars: CarPreset[];
  gear: GearItem[];
  status: CatalogLoadStatus;
}

export interface ZoneEvaluation {
  zoneId: ZoneId;
  itemCount: number;
  totalWeightKg: number;
  unknownWeightCount: number;
  usedVolumeL: number;
  unknownSizeCount: number;
  /** ゾーン容量が分かる場合のみ算出。不明な場合はnull */
  zoneVolumeL: number | null;
  usageRatioPercent: number | null;
  overflowItems: Array<{ instanceId: string; gearName: string; reason: string }>;
  imputedItemsCount: number;
  fits: boolean;
}
