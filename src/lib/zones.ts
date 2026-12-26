import {
  ActiveZoneState,
  CarPreset,
  DimensionsCm,
  RoofBagCapacityL,
  SimulatorConfig,
  ZoneDefinition,
  ZoneId,
} from "./types";

/**
 * 積載ゾーン全6分類（足元は左右別で7スロット）
 */
export const ZONE_DEFINITIONS: ZoneDefinition[] = [
  {
    id: "luggage",
    groupNumber: 1,
    label: "1. ラゲッジスペース",
    shortLabel: "ラゲッジ",
    description:
      "人数に応じて後席を倒してフラット化するモードを切替。フラット可の車種では倒すと一体化した空間として扱います。",
    colorHex: "#7b9178",
    borderHex: "#465944",
  },
  {
    id: "underfloor",
    groupNumber: 2,
    label: "2. ラゲッジ下収納（床下）",
    shortLabel: "床下収納",
    description:
      "パンク修理キット等を下ろして確保する運用に対応。必ずロードサービス加入前提・自己責任で判断してください。",
    colorHex: "#8c8273",
    borderHex: "#554d42",
  },
  {
    id: "footwell_left",
    groupNumber: 3,
    label: "3-左. 後部座席の足元（左）",
    shortLabel: "後部座席足元（左）",
    description: "子どもが座る場合は足の圧迫に配慮し、柔らかい物の配置を推奨。",
    colorHex: "#5f89a6",
    borderHex: "#2d516b",
  },
  {
    id: "footwell_right",
    groupNumber: 3,
    label: "3-右. 後部座席の足元（右）",
    shortLabel: "後部座席足元（右）",
    description: "子どもが座る場合は足の圧迫に配慮し、柔らかい物の配置を推奨。",
    colorHex: "#5f918d",
    borderHex: "#2e5c58",
  },
  {
    id: "rear_seat_top",
    groupNumber: 4,
    label: "4. 後部座席シート上",
    shortLabel: "後席シート上",
    description:
      "後席を倒してもフラットにならない車種でのみ表示。フラットになる車種ではラゲッジに統合されます。チャイルドシート使用時は除外切替できます。",
    colorHex: "#b89a67",
    borderHex: "#78613a",
  },
  {
    id: "roof_bag",
    groupNumber: 5,
    label: "5. ルーフバッグ",
    shortLabel: "ルーフバッグ",
    description: "追加装備としてON/OFF、容量選択式。車両・キャリアの耐荷重を必ず確認してください。",
    colorHex: "#a8725b",
    borderHex: "#6e4635",
  },
  {
    id: "roof_box",
    groupNumber: 6,
    label: "6. ルーフボックス（将来対応）",
    shortLabel: "ルーフボックス",
    description: "将来対応用のゾーン定義です。現在は配置不可です。",
    colorHex: "#9b9b94",
    borderHex: "#61615c",
    futureOnly: true,
  },
];

/**
 * 車種データに未収録のゾーンに置く「目安の初期値（編集可能）」
 * 公式スペックではないことをUI上で必ず明示する。
 */
export const ESTIMATED_DEFAULT_DIMENSIONS = {
  footwell: {
    widthCm: 48,
    depthCm: 30,
    heightCm: 28,
  } satisfies DimensionsCm,
  rearSeatTop: {
    widthCm: 112,
    depthCm: 48,
    heightCm: 55,
  } satisfies DimensionsCm,
  roofBagByCapacity: {
    300: { widthCm: 95, depthCm: 80, heightCm: 40 },
    420: { widthCm: 105, depthCm: 88, heightCm: 45 },
    500: { widthCm: 115, depthCm: 95, heightCm: 46 },
  } satisfies Record<RoofBagCapacityL, DimensionsCm>,
};

export const REAR_FLAT_TYPE_LABEL: Record<CarPreset["rearFlatType"], string> = {
  flat: "フラット（後席を倒すと一体化）",
  deck_board_flat: "デッキボード上段でフルフラット可（上段耐荷重20kg）",
  almost_flat_step: "ほぼフラット（段差あり）",
  sloped: "傾斜あり（完全フラットではない）",
};

export function calcVolumeL(dims: DimensionsCm): number | null {
  if (
    dims.widthCm === null ||
    dims.depthCm === null ||
    dims.heightCm === null ||
    dims.widthCm <= 0 ||
    dims.depthCm <= 0 ||
    dims.heightCm <= 0
  ) {
    return null;
  }
  return Math.round(((dims.widthCm * dims.depthCm * dims.heightCm) / 1000) * 10) / 10;
}

function applyOverride(base: DimensionsCm, override?: Partial<DimensionsCm>): DimensionsCm {
  if (!override) return base;
  return {
    widthCm: override.widthCm !== undefined ? override.widthCm : base.widthCm,
    depthCm: override.depthCm !== undefined ? override.depthCm : base.depthCm,
    heightCm: override.heightCm !== undefined ? override.heightCm : base.heightCm,
  };
}

/**
 * 選択車種と設定状態から、有効なゾーン一覧と寸法・安全注記を計算する。
 * car === null の場合（cars.json未配置時）も、ゾーン構造のプレビュー用に安全な状態を返す。
 */
export function buildActiveZones(
  car: CarPreset | null,
  config: SimulatorConfig,
): ActiveZoneState[] {
  const rearFoldsCompletely =
    car !== null &&
    (car.rearFlatType === "flat" || car.rearFlatType === "deck_board_flat");

  return ZONE_DEFINITIONS.map((def): ActiveZoneState => {
    const ov = config.zoneDimensionOverrides[def.id];

    switch (def.id) {
      case "luggage": {
        const useFolded = config.rearSeatFolded;
        const raw = car
          ? useFolded
            ? car.luggageFolded
            : car.luggageNormal
          : {
              dimensions: { widthCm: null, depthCm: null, heightCm: null },
              volumeL: null,
              isEstimate: false,
              sourceType: null,
            };

        const dims = applyOverride(raw.dimensions, ov);
        const isOverridden = Boolean(
          ov && (ov.widthCm !== undefined || ov.depthCm !== undefined || ov.heightCm !== undefined),
        );
        // 容量は元データの公表・確認済み値がある場合のみ表示する（ユーザー微調整時のみ直方体体積を再計算）
        const computedVol = isOverridden ? calcVolumeL(dims) : raw.volumeL;
        const maxLoadKg =
          car?.rearFlatType === "deck_board_flat" && useFolded
            ? car.deckBoardMaxLoadKg ?? 20
            : null;

        let safetyNote: string | null = null;
        if (car?.rearFlatType === "deck_board_flat" && useFolded) {
          safetyNote = `デッキボード上段でフルフラット化した場合、上段耐荷重は${maxLoadKg}kg目安です。`;
        } else if (car?.rearFlatType === "almost_flat_step" && useFolded) {
          safetyNote = "後席を倒しても段差があります。マット等で調整し現車で確認してください。";
        } else if (car?.rearFlatType === "sloped" && useFolded) {
          safetyNote = "傾斜があり完全フラットではありません。荷崩れ防止にご注意ください。";
        }

        const sourceLabel = raw.isEstimate
          ? `${raw.sourceType ?? "二次情報"}（目安）`
          : raw.sourceType ?? "車種データの公開スペックに基づく目安";

        return {
          def,
          enabled: true,
          hiddenReason: null,
          dimensions: {
            ...dims,
            volumeL: computedVol,
            isEstimatedDefault: false,
            sourceNote: isOverridden
              ? "ユーザー調整値"
              : car
                ? sourceLabel
                : "cars.json 未配置のため寸法不明",
            maxLoadKg,
          },
          safetyNote,
          boxCenterCm: { x: 0, y: 20, z: useFolded ? 55 : 92 },
        };
      }

      case "underfloor": {
        const rawDims = car?.underfloor.dimensions ?? {
          widthCm: null,
          depthCm: null,
          heightCm: null,
        };
        const dims = applyOverride(rawDims, ov);
        const isOverridden = Boolean(
          ov && (ov.widthCm !== undefined || ov.depthCm !== undefined || ov.heightCm !== undefined),
        );
        const volumeL = isOverridden ? calcVolumeL(dims) : car?.underfloor.volumeL ?? null;
        const baseSafetyNote =
          "パンク修理キット等を下ろして確保する運用は、JAF等のロードサービス加入前提・自己責任で行ってください。";

        return {
          def,
          enabled: true,
          hiddenReason: null,
          dimensions: {
            ...dims,
            volumeL,
            isEstimatedDefault: false,
            sourceNote: isOverridden
              ? "ユーザー調整値"
              : car
                ? car.underfloor.note ??
                  (volumeL !== null || dims.widthCm !== null
                    ? "車種データに基づく目安"
                    : "寸法・容量ともに不明（データ未確認）")
                : "cars.json 未配置のため寸法不明",
            maxLoadKg: null,
          },
          safetyNote: car?.underfloor.note
            ? `${baseSafetyNote}（${car.underfloor.note}）`
            : baseSafetyNote,
          boxCenterCm: { x: 0, y: 2, z: 95 },
        };
      }

      case "footwell_left":
      case "footwell_right": {
        const isLeft = def.id === "footwell_left";
        const dims = applyOverride(ESTIMATED_DEFAULT_DIMENSIONS.footwell, ov);
        const baseNote = config.childInRearFootwell
          ? "子どもが後席に座るため、足の圧迫に配慮し柔らかい物（寝袋・マット等）を推奨します。"
          : "運転席・助手席のスライド操作やペダル操作を妨げないようにしてください。";
        const foldedNote = config.rearSeatFolded
          ? "※後席折りたたみモード中は前席とのすき間寸法を現車で確認してください。"
          : null;
        return {
          def,
          enabled: true,
          hiddenReason: null,
          dimensions: {
            ...dims,
            volumeL: calcVolumeL(dims),
            isEstimatedDefault: true,
            sourceNote: "目安の初期値（編集可能・車種公式スペックではありません）",
            maxLoadKg: null,
          },
          safetyNote: foldedNote ? `${baseNote} ${foldedNote}` : baseNote,
          boxCenterCm: { x: isLeft ? -33 : 33, y: 12, z: 12 },
        };
      }

      case "rear_seat_top": {
        const baseDims = ESTIMATED_DEFAULT_DIMENSIONS.rearSeatTop;
        const dims = applyOverride(
          config.childSeatInRear
            ? { ...baseDims, widthCm: baseDims.widthCm !== null ? Math.round(baseDims.widthCm * 0.55) : null }
            : baseDims,
          ov,
        );
        const integratedIntoLuggage = config.rearSeatFolded && rearFoldsCompletely;
        const hiddenReason = integratedIntoLuggage
          ? "フラット可の車種で後席を倒しているため、ラゲッジスペース（1）に統合されています"
          : null;

        return {
          def,
          enabled: !integratedIntoLuggage,
          hiddenReason,
          dimensions: {
            ...dims,
            volumeL: calcVolumeL(dims),
            isEstimatedDefault: true,
            sourceNote: config.childSeatInRear
              ? "目安の初期値（チャイルドシート分を除外・編集可能）"
              : "目安の初期値（編集可能・車種公式スペックではありません）",
            maxLoadKg: null,
          },
          safetyNote:
            "急ブレーキ時の飛散・後方視界遮蔽・エアバッグ展開妨げに注意し、重い物は固定してください。",
          boxCenterCm: { x: config.childSeatInRear ? 24 : 0, y: 58, z: 32 },
        };
      }

      case "roof_bag": {
        const capDims = ESTIMATED_DEFAULT_DIMENSIONS.roofBagByCapacity[config.roofBagCapacityL];
        const dims = applyOverride(capDims, ov);
        return {
          def,
          enabled: config.roofBagEnabled,
          hiddenReason: config.roofBagEnabled ? null : "追加装備（ルーフバッグ）がOFFです",
          dimensions: {
            ...dims,
            volumeL: config.roofBagCapacityL,
            isEstimatedDefault: true,
            sourceNote: `目安の初期値（容量${config.roofBagCapacityL}L選択・編集可能）`,
            maxLoadKg: config.userRoofMaxLoadKg,
          },
          safetyNote:
            config.userRoofMaxLoadKg === null
              ? "耐荷重を入力してください（車両・キャリアとも未確認のため、勝手な基準値では判定しません）。"
              : `入力耐荷重: ${config.userRoofMaxLoadKg}kg（車両・キャリアのうち低い方を守ってください）。`,
          boxCenterCm: { x: 0, y: 185, z: 30 },
        };
      }

      case "roof_box": {
        return {
          def,
          enabled: false,
          hiddenReason: "将来対応（ゾーン定義のみ）",
          dimensions: {
            widthCm: null,
            depthCm: null,
            heightCm: null,
            volumeL: null,
            isEstimatedDefault: false,
            sourceNote: "未実装（将来対応）",
            maxLoadKg: null,
          },
          safetyNote: null,
          boxCenterCm: { x: 0, y: 190, z: 30 },
        };
      }
    }
  });
}
