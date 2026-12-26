import {
  ActiveZoneState,
  CarPreset,
  GearItem,
  PlacedItem,
  SimulatorConfig,
  ZoneEvaluation,
} from "./types";
import { REAR_FLAT_TYPE_LABEL } from "./zones";
import {
  BOX_ORIENTATION_LABELS,
  getEffectiveGear,
  getOrientedGearSize,
  hasPlacedItemOverride,
  resolveBoxOrientation,
} from "./placement";
import { SafetySummary } from "./safety";
import { resolveRakutenAffiliateLink } from "./rakuten-affiliate";

export interface ExportLoadingTextInput {
  car: CarPreset | null;
  config: SimulatorConfig;
  activeZones: ActiveZoneState[];
  evaluations: ZoneEvaluation[];
  placedItems: PlacedItem[];
  gearMap: Map<string, GearItem>;
  safetySummary: SafetySummary;
  shareUrl?: string | null;
  affiliateIdOverride?: string | null;
}

export interface ExportLoadingTextResult {
  text: string;
  hasAffiliateLinks: boolean;
}

function fmtDim(value: number | null): string {
  return value !== null ? String(value) : "不明";
}

function fmtSize(size: {
  widthCm: number | null;
  depthCm: number | null;
  heightCm: number | null;
}): string {
  if (size.widthCm === null && size.depthCm === null && size.heightCm === null) {
    return "不明";
  }
  return `${fmtDim(size.widthCm)}×${fmtDim(size.depthCm)}×${fmtDim(size.heightCm)} cm`;
}

/**
 * 積載リストを紙の積載表のようなプレーンテキストとして出力する。
 * - 不明値は null ではなく「不明」と明記
 * - 補完寸法（φ表記・2辺表記など）と目安初期値・二次情報・価格目安を明記
 * - 楽天アフィリエイトリンク（PR表記含む）はリンクが存在する場合のみ出力
 */
export function buildLoadingListText(
  input: ExportLoadingTextInput,
): ExportLoadingTextResult {
  const {
    car,
    config,
    activeZones,
    evaluations,
    placedItems,
    gearMap,
    safetySummary,
    shareUrl,
    affiliateIdOverride,
  } = input;

  const evalMap = new Map(evaluations.map((e) => [e.zoneId, e]));
  const lines: string[] = [];
  let hasAffiliateLinks = false;

  const totalWeightKg =
    Math.round(evaluations.reduce((acc, e) => acc + e.totalWeightKg, 0) * 100) / 100;
  const totalUnknownWeight = evaluations.reduce((acc, e) => acc + e.unknownWeightCount, 0);
  const totalUnknownSize = evaluations.reduce((acc, e) => acc + e.unknownSizeCount, 0);
  const totalImputed = evaluations.reduce((acc, e) => acc + e.imputedItemsCount, 0);

  lines.push("【軽キャンプ・ギアナビ｜積載リスト】");
  lines.push("※寸法・容量・価格は公開スペック等に基づく目安です。");
  lines.push("");

  // 1. 車種・条件
  lines.push("■ 車種・積載条件");
  if (car) {
    const makerPart = car.maker ? `（${car.maker}）` : "";
    lines.push(`車種: ${car.name}${makerPart}`);
    if (car.generation) {
      lines.push(`型式: ${car.generation}`);
    }
    lines.push(`後席フラット可否: ${REAR_FLAT_TYPE_LABEL[car.rearFlatType]}`);
    lines.push(
      `車両ルーフ耐荷重: ${car.roofMaxLoadKg !== null ? `${car.roofMaxLoadKg} kg` : "不明（未確認）"}`,
    );
  } else {
    lines.push("車種: 未選択（不明）");
  }

  lines.push(
    `後席モード: ${config.rearSeatFolded ? "後席を倒す（フラット化モード）" : "後席を使用（通常モード）"}`,
  );
  lines.push(
    `床下運用: ${
      config.underfloorKitRemoved
        ? "パンク修理キット等を下ろして使用（ロードサービス加入前提・自己責任）"
        : "通常（キット搭載のまま）"
    }`,
  );
  lines.push(
    `後席の子ども: ${config.childInRearFootwell ? "あり（足元は柔らかい物推奨）" : "なし"}`,
  );
  if (!config.rearSeatFolded) {
    lines.push(
      `チャイルドシート: ${config.childSeatInRear ? "使用中（後席シート上から該当分除外）" : "未使用"}`,
    );
  }
  if (config.roofBagEnabled) {
    const loadLabel =
      config.userRoofMaxLoadKg !== null ? `${config.userRoofMaxLoadKg} kg` : "未入力（判定保留）";
    lines.push(`ルーフバッグ: ON（容量目安 ${config.roofBagCapacityL} L ／ 入力耐荷重: ${loadLabel}）`);
  } else {
    lines.push("ルーフバッグ: OFF");
  }
  lines.push("");

  // 2. 全体サマリー
  lines.push("■ 合計・重心目安");
  lines.push(`配置ギア点数: ${placedItems.length}点`);
  if (placedItems.length === 0) {
    lines.push("合計重量: 0 kg（未配置）");
  } else {
    const unknownWeightNote =
      totalUnknownWeight > 0 ? `（他に重量不明 ${totalUnknownWeight}点）` : "";
    lines.push(`合計重量: ${totalWeightKg} kg${unknownWeightNote}`);
  }
  if (totalImputed > 0) {
    lines.push(`※直方体化のために一部寸法を補完したギア: ${totalImputed}点`);
  }
  if (totalUnknownSize > 0) {
    lines.push(`※収納寸法に不明辺があるギア: ${totalUnknownSize}点`);
  }
  lines.push(safetySummary.centerOfGravityNote);
  lines.push(
    `重量バランス目安: 低位置 ${safetySummary.weightByVertical.lowKg} kg ／ 上段・シート・ルーフ ${safetySummary.weightByVertical.highKg} kg ／ 前・中央寄り ${safetySummary.weightByFrontRear.frontKg} kg ／ 後方寄り ${safetySummary.weightByFrontRear.rearKg} kg`,
  );
  lines.push("");

  // 3. ゾーン別内訳
  lines.push("■ ゾーン別積載リスト");
  for (const zone of activeZones) {
    const ev = evalMap.get(zone.def.id);
    const itemsInZone = placedItems.filter((p) => p.zoneId === zone.def.id);

    if (!zone.enabled) {
      lines.push(`[${zone.def.label}] 対象外（${zone.hiddenReason ?? "無効"}）`);
      continue;
    }

    const tags: string[] = [];
    const ov = config.zoneDimensionOverrides[zone.def.id];
    const isOverridden = Boolean(
      ov && (ov.widthCm !== undefined || ov.depthCm !== undefined || ov.heightCm !== undefined),
    );
    if (zone.dimensions.isEstimatedDefault) {
      tags.push("目安の初期値・編集可能");
    }
    if (isOverridden) {
      tags.push("ユーザー調整値");
    }
    const tagText = tags.length > 0 ? ` [${tags.join(" / ")}]` : "";

    const volText =
      zone.dimensions.volumeL !== null ? `約 ${zone.dimensions.volumeL} L` : "不明";
    const usageText =
      ev && ev.usageRatioPercent !== null ? `${ev.usageRatioPercent}%` : "不明";
    const weightText = ev
      ? `${ev.totalWeightKg} kg${ev.unknownWeightCount > 0 ? `（他に重量不明 ${ev.unknownWeightCount}点）` : ""}`
      : "0 kg";
    const statusText =
      ev && ev.overflowItems.length > 0
        ? "はみ出し／超過"
        : ev && ev.itemCount > 0
          ? "収まる（直方体目安）"
          : "未配置";

    lines.push(`[${zone.def.label}]${tagText}`);
    lines.push(
      `  寸法: ${fmtSize(zone.dimensions)} ／ 容量: ${volText} ／ 使用率: ${usageText} ／ 重量: ${weightText} ／ 判定: ${statusText}`,
    );
    if (zone.dimensions.maxLoadKg !== null) {
      lines.push(`  耐荷重上限目安: ${zone.dimensions.maxLoadKg} kg`);
    }
    if (ev && ev.overflowItems.length > 0) {
      for (const overflow of ev.overflowItems) {
        lines.push(`  ! ${overflow.gearName}: ${overflow.reason}`);
      }
    }
    if (zone.safetyNote) {
      lines.push(`  注記: ${zone.safetyNote}`);
    }

    if (itemsInZone.length === 0) {
      lines.push("  （配置なし）");
    } else {
      for (const placed of itemsInZone) {
        const rawGear = gearMap.get(placed.gearId);
        if (!rawGear) continue;
        const effectiveGear = getEffectiveGear(rawGear, placed);
        const orientation = resolveBoxOrientation(placed.rotationQuarterY, placed.orientation);
        const oriented = getOrientedGearSize(effectiveGear, placed.rotationQuarterY, orientation);
        const isEdited = hasPlacedItemOverride(placed);

        const brandPart = rawGear.brand ? `（${rawGear.brand}）` : "";
        const customTag = rawGear.isCustom ? " [手持ちギア・ユーザー入力]" : "";
        const weightPart =
          effectiveGear.weightKg !== null ? `${effectiveGear.weightKg} kg` : "重量不明";
        const rotPart = `向き: ${fmtSize(oriented)}（${BOX_ORIENTATION_LABELS[orientation]}）`;
        lines.push(`  ・${rawGear.name}${brandPart}${customTag}`);
        lines.push(
          `    ${rotPart} ／ ${weightPart}${rawGear.isEstimate ? " ／ 二次情報" : ""}`,
        );
        if (isEdited) {
          const origW = rawGear.weightKg !== null ? `${rawGear.weightKg} kg` : "不明";
          lines.push(
            `    ※ユーザー編集値（元寸法: ${fmtSize(rawGear.packedSize)} ／ 元重量: ${origW}）`,
          );
        } else if (rawGear.imputedDimensions.isImputed) {
          lines.push(
            `    元寸法: ${fmtSize(rawGear.packedSize)} ／ ※補完寸法: 直方体化 ${fmtSize(rawGear.boxSizeCm)}${rawGear.imputedDimensions.note ? `（${rawGear.imputedDimensions.note}）` : ""}`,
          );
        } else if (!rawGear.isCustom) {
          lines.push(`    元寸法: ${fmtSize(rawGear.packedSize)}`);
        }
        const pricePart =
          rawGear.priceYen !== null
            ? `¥${rawGear.priceYen.toLocaleString("ja-JP")}（目安・購入はリンク先で確認）`
            : "不明";
        lines.push(`    目安価格: ${pricePart}`);

        const rakuten = resolveRakutenAffiliateLink(rawGear.rakutenUrl, affiliateIdOverride);
        if (rakuten.url) {
          if (rakuten.isPr) {
            hasAffiliateLinks = true;
            lines.push(`    楽天リンク（PR）: ${rakuten.url}`);
          } else {
            lines.push(`    楽天リンク: ${rakuten.url}`);
          }
        }
      }
    }
    lines.push("");
  }

  // 4. 安全チェック結果
  lines.push("■ 安全チェック結果");
  if (safetySummary.findings.length === 0) {
    lines.push("検出された追加警告なし（実車での最終確認は必須です）");
  } else {
    for (const f of safetySummary.findings) {
      const badge = f.severity === "danger" ? "警告" : f.severity === "warn" ? "注意" : "案内";
      lines.push(`- [${badge}] ${f.title}`);
      lines.push(`  ${f.detail}`);
    }
  }
  lines.push("");

  // 5. 共有URL（任意）
  if (shareUrl) {
    lines.push("■ 配置状態の共有URL");
    lines.push(shareUrl);
    lines.push("");
  }

  // 6. 必須安全注記
  lines.push("■ 安全表記・注記");
  lines.push("- 寸法・容量は公開スペック等に基づく目安です。実際の積載は現車で確認してください。");
  lines.push("- ルーフ積載は車両・キャリア双方の耐荷重を必ず守ってください。");
  lines.push("- パンク修理キット等を下ろす床下運用は、JAF等のロードサービス加入前提・自己責任です。");
  lines.push("- 運転席・助手席の視界およびエアバッグ展開を妨げないでください。");
  lines.push("- 不明値・未確認値は「不明」、φ表記・2辺表記の欠けた辺は直方体化のための補完と明記しています。");
  if (hasAffiliateLinks) {
    lines.push("- 一部の商品リンクには楽天アフィリエイト広告（PR）が含まれます。");
  }

  return {
    text: lines.join("\n"),
    hasAffiliateLinks,
  };
}
