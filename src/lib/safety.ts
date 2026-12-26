import {
  ActiveZoneState,
  GearItem,
  PlacedItem,
  SimulatorConfig,
} from "./types";
import { getEffectiveGear, getOrientedGearSize } from "./placement";

export type SafetySeverity = "danger" | "warn" | "info";

export interface SafetyFinding {
  id: string;
  severity: SafetySeverity;
  title: string;
  detail: string;
}

export interface SafetySummary {
  findings: SafetyFinding[];
  roofWeightKg: number;
  roofUnknownWeightCount: number;
  luggageMaxStackedHeightCm: number;
  centerOfGravityNote: string;
  weightByVertical: { lowKg: number; highKg: number };
  weightByFrontRear: { frontKg: number; rearKg: number };
}

const HEAVY_ITEM_THRESHOLD_KG = 5;

/**
 * 安全チェック（物理演算なし・目安ベース）。
 * - ルーフ耐荷重はユーザー入力値がある場合のみ超過判定する（未入力時は勝手に基準値で警告しない）。
 * - 車種固有の後方視界ガラス下端高はデータ未確認のため、荷室高の比率目安であることを明記して注意喚起する。
 */
export function evaluateSafety(
  activeZones: ActiveZoneState[],
  placedItems: PlacedItem[],
  gearMap: Map<string, GearItem>,
  config: SimulatorConfig,
): SafetySummary {
  const findings: SafetyFinding[] = [];
  const zoneMap = new Map(activeZones.map((z) => [z.def.id, z]));

  let roofWeightKg = 0;
  let roofUnknownWeightCount = 0;
  let luggageWeightKg = 0;
  let luggageMaxStackedHeightCm = 0;
  let rearSeatTopMaxHeightCm = 0;

  let lowKg = 0;
  let highKg = 0;
  let frontKg = 0;
  let rearKg = 0;
  let weightedYNumerator = 0;
  let weightedZNumerator = 0;
  let knownWeightTotal = 0;

  const heavyHighItems: string[] = [];
  const heavyRoofItems: string[] = [];

  for (const placed of placedItems) {
    const rawGear = gearMap.get(placed.gearId);
    const zone = zoneMap.get(placed.zoneId);
    if (!rawGear || !zone) continue;
    const gear = getEffectiveGear(rawGear, placed);

    const oriented = getOrientedGearSize(
      gear,
      placed.rotationQuarterY,
      placed.orientation,
    );
    const h = oriented.heightCm ?? 0;
    const topLocalY = placed.localPosCm.y + h;
    const centerWorldY = zone.boxCenterCm.y + placed.localPosCm.y + h / 2;
    const centerWorldZ = zone.boxCenterCm.z + placed.localPosCm.z;
    const wKg = gear.weightKg;

    if (placed.zoneId === "roof_bag") {
      if (wKg !== null) {
        roofWeightKg += wKg;
        if (wKg >= HEAVY_ITEM_THRESHOLD_KG) {
          heavyRoofItems.push(`${gear.name}(${wKg}kg)`);
        }
      } else {
        roofUnknownWeightCount += 1;
      }
    }

    if (placed.zoneId === "luggage") {
      if (wKg !== null) luggageWeightKg += wKg;
      luggageMaxStackedHeightCm = Math.max(luggageMaxStackedHeightCm, topLocalY);
    }

    if (placed.zoneId === "rear_seat_top") {
      rearSeatTopMaxHeightCm = Math.max(rearSeatTopMaxHeightCm, topLocalY);
    }

    if (wKg !== null && wKg > 0) {
      knownWeightTotal += wKg;
      weightedYNumerator += wKg * centerWorldY;
      weightedZNumerator += wKg * centerWorldZ;

      // 上下判定: ゾーン床面から35cm以上、またはシート上・ルーフにある重量物
      if (
        placed.zoneId === "roof_bag" ||
        placed.zoneId === "rear_seat_top" ||
        placed.localPosCm.y >= 20
      ) {
        highKg += wKg;
        if (wKg >= HEAVY_ITEM_THRESHOLD_KG && placed.zoneId !== "roof_bag") {
          heavyHighItems.push(`${gear.name}(${wKg}kg)`);
        }
      } else {
        lowKg += wKg;
      }

      // 前後判定: 車体中心より後ろ（Z >= 65cm）を後方寄りとする
      if (centerWorldZ >= 65) {
        rearKg += wKg;
      } else {
        frontKg += wKg;
      }
    }
  }

  roofWeightKg = Math.round(roofWeightKg * 100) / 100;
  luggageWeightKg = Math.round(luggageWeightKg * 100) / 100;
  lowKg = Math.round(lowKg * 100) / 100;
  highKg = Math.round(highKg * 100) / 100;
  frontKg = Math.round(frontKg * 100) / 100;
  rearKg = Math.round(rearKg * 100) / 100;

  // 1. ルーフ耐荷重チェック（入力値がある場合のみ超過判定）
  if (config.roofBagEnabled) {
    if (config.userRoofMaxLoadKg === null) {
      findings.push({
        id: "roof-load-unentered",
        severity: "info",
        title: "ルーフ耐荷重：未入力（判定保留）",
        detail:
          "耐荷重を入力してください。5車種とも車両ルーフ耐荷重が未確認（null）のため、勝手な基準値では警告を出しません。",
      });
    } else if (roofWeightKg > config.userRoofMaxLoadKg) {
      findings.push({
        id: "roof-load-exceeded",
        severity: "danger",
        title: `ルーフ耐荷重超過（${roofWeightKg} kg / 入力上限 ${config.userRoofMaxLoadKg} kg）`,
        detail:
          "ルーフバッグ内の荷物を減らすか、ラゲッジ下部・床下へ移動してください。車両・キャリアのうち低い方の耐荷重を守ってください。",
      });
    } else {
      findings.push({
        id: "roof-load-ok",
        severity: "info",
        title: `ルーフ耐荷重：入力上限内（${roofWeightKg} kg / ${config.userRoofMaxLoadKg} kg）`,
        detail:
          roofUnknownWeightCount > 0
            ? `※ ルーフ内に重量不明のギアが ${roofUnknownWeightCount}点あります。実測重量でも確認してください。`
            : "※ キャリア・バッグ本体の重量も含めた総重量で現車確認してください。",
      });
    }

    if (heavyRoofItems.length > 0) {
      findings.push({
        id: "roof-heavy-items",
        severity: "warn",
        title: "重いギアがルーフ上に配置されています",
        detail: `対象: ${heavyRoofItems.join("、")}。横揺れ・制動時の安定性が低下しやすいため、軽い・かさばる物（寝袋・マット等）をルーフへ回すのが目安です。`,
      });
    }
  }

  // 2. デッキボード上段耐荷重チェック（タント等、データに記載がある場合のみ）
  const luggageZone = zoneMap.get("luggage");
  if (
    luggageZone &&
    luggageZone.dimensions.maxLoadKg !== null &&
    luggageWeightKg > luggageZone.dimensions.maxLoadKg
  ) {
    findings.push({
      id: "deckboard-load-exceeded",
      severity: "danger",
      title: `デッキボード上段耐荷重超過（${luggageWeightKg} kg / 目安上限 ${luggageZone.dimensions.maxLoadKg} kg）`,
      detail:
        "フルフラット用デッキボード上段の耐荷重目安を超えています。重い荷物は下段またはシート足元・他ゾーンへ分散してください。",
    });
  }

  // 3. 後方視界を塞ぐ高さチェック
  const luggageHeight = luggageZone?.dimensions.heightCm ?? null;
  if (luggageMaxStackedHeightCm > 0 && luggageHeight !== null) {
    const ratio = luggageMaxStackedHeightCm / luggageHeight;
    if (ratio >= 0.7) {
      findings.push({
        id: "rear-visibility-luggage",
        severity: ratio >= 0.9 ? "danger" : "warn",
        title: `後方視界を塞ぐ高さの恐れ（ラゲッジ積み上げ約 ${Math.round(luggageMaxStackedHeightCm)} cm / 荷室高目安 ${luggageHeight} cm）`,
        detail:
          "車種別の公式ガラス下端高は未確認のため、荷室高の70%以上を注意喚起の目安としています。ルームミラーの後方視界を必ず現車で確認してください。",
      });
    }
  } else if (luggageMaxStackedHeightCm >= 65) {
    findings.push({
      id: "rear-visibility-luggage-fallback",
      severity: "warn",
      title: `後方視界の確認推奨（ラゲッジ積み上げ約 ${Math.round(luggageMaxStackedHeightCm)} cm）`,
      detail:
        "荷室高が未入力または不明なため、積み上げ高さのみ表示しています。ルームミラーの後方視界を現車で確認してください。",
    });
  }

  if (rearSeatTopMaxHeightCm >= 45) {
    findings.push({
      id: "rear-visibility-seat",
      severity: "warn",
      title: `後席シート上の積み上げが高い配置です（約 ${Math.round(rearSeatTopMaxHeightCm)} cm）`,
      detail:
        "ヘッドレスト付近や後方視界・サイドエアバッグ展開範囲を塞ぐ恐れがあります。急ブレーキ時の飛散防止とあわせて現車で確認してください。",
    });
  }

  // 4. 重い物が上・後ろに偏る配置の警告
  if (heavyHighItems.length > 0) {
    findings.push({
      id: "heavy-high",
      severity: "warn",
      title: "重いギアが上段・高位置にあります",
      detail: `対象: ${heavyHighItems.join("、")}。重心を低く保つため、重い物はなるべくラゲッジ床面の低い位置へ配置してください。`,
    });
  } else if (knownWeightTotal >= 10 && highKg / knownWeightTotal > 0.45) {
    findings.push({
      id: "cg-high-ratio",
      severity: "warn",
      title: `重量の上方偏り注意（上位置 ${highKg} kg / 全体 ${Math.round(knownWeightTotal * 100) / 100} kg）`,
      detail:
        "全体の45%超が上段・後席シート上・ルーフ側に寄っています。重いギアを低い位置へ下ろすと安定しやすくなります。",
    });
  }

  if (knownWeightTotal >= 12 && rearKg / knownWeightTotal >= 0.78 && frontKg < rearKg * 0.3) {
    findings.push({
      id: "cg-rear-bias",
      severity: "warn",
      title: `重量の後方偏り注意（後方寄り ${rearKg} kg / 前・中央寄り ${frontKg} kg）`,
      detail:
        "重い荷物がリアハッチ側に集中しています。後席側・前方寄りへ寄せると、発進・制動時やコーナリング時の挙動が安定しやすくなります。",
    });
  }

  const avgY = knownWeightTotal > 0 ? Math.round((weightedYNumerator / knownWeightTotal) * 10) / 10 : null;
  const avgZ = knownWeightTotal > 0 ? Math.round((weightedZNumerator / knownWeightTotal) * 10) / 10 : null;
  const centerOfGravityNote =
    avgY !== null && avgZ !== null
      ? `重心目安: 高さ ${avgY} cm ／ 前後位置 ${avgZ} cm（車体中心=0、後方ほどプラス）`
      : "重心目安: 重量判明ギア未配置";

  return {
    findings,
    roofWeightKg,
    roofUnknownWeightCount,
    luggageMaxStackedHeightCm: Math.round(luggageMaxStackedHeightCm * 10) / 10,
    centerOfGravityNote,
    weightByVertical: { lowKg, highKg },
    weightByFrontRear: { frontKg, rearKg },
  };
}
