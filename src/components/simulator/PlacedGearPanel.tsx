"use client";

import {
  ActiveZoneState,
  GearItem,
  PlacedItem,
  PlacedItemOverride,
  RotateAxis,
  ZoneId,
} from "@/lib/types";
import {
  evaluatePlacedItemFit,
  getEffectiveGear,
  hasPlacedItemOverride,
} from "@/lib/placement";

interface PlacedGearPanelProps {
  activeZones: ActiveZoneState[];
  placedItems: PlacedItem[];
  gearMap: Map<string, GearItem>;
  selectedInstanceId: string | null;
  onSelectInstance: (id: string | null) => void;
  onMoveItemZone: (instanceId: string, nextZoneId: ZoneId) => void;
  onRotateItem: (instanceId: string, axis: RotateAxis) => void;
  onAdjustItemY: (instanceId: string, deltaCm: number) => void;
  onUpdateItemOverride: (instanceId: string, patch: PlacedItemOverride) => void;
  onResetItemOverride: (instanceId: string) => void;
  onRemoveItem: (instanceId: string) => void;
  onAutoPlace: () => void;
  autoPlaceMessage: string | null;
}

const COMPACT_ZONE_SHORT: Record<ZoneId, string> = {
  luggage: "ラゲッジ",
  underfloor: "床下収納",
  footwell_left: "後席足元(左)",
  footwell_right: "後席足元(右)",
  rear_seat_top: "後席シート上",
  roof_bag: "ルーフバッグ",
  roof_box: "ルーフボックス",
};

function fmtDim(v: number | null): string {
  return v !== null ? String(v) : "不明";
}

function parseDimInput(raw: string): number | null {
  const t = raw.trim();
  if (t === "") return null;
  const n = Number(t);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 10) / 10;
}

function parseWeightInput(raw: string): number | null {
  const t = raw.trim();
  if (t === "") return null;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100) / 100;
}

export default function PlacedGearPanel({
  activeZones,
  placedItems,
  gearMap,
  selectedInstanceId,
  onSelectInstance,
  onMoveItemZone,
  onRotateItem,
  onAdjustItemY,
  onUpdateItemOverride,
  onResetItemOverride,
  onRemoveItem,
  onAutoPlace,
  autoPlaceMessage,
}: PlacedGearPanelProps) {
  const zoneMap = new Map(activeZones.map((z) => [z.def.id, z]));
  const movableZones = activeZones.filter((z) => z.enabled && !z.def.futureOnly);

  return (
    <section className="space-y-2" aria-label="配置済みギア管理">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xs font-bold text-[var(--ink)]">
          ③ 配置済みギア管理（{placedItems.length}点）
        </h2>
        <button
          type="button"
          className="paper-btn paper-btn-subtle px-2 py-0.5 text-[10px]"
          disabled={placedItems.length === 0}
          onClick={onAutoPlace}
        >
          自動配置
        </button>
      </div>

      {autoPlaceMessage && (
        <p className="paper-notice-warn px-2 py-1 text-[10px] leading-snug">
          {autoPlaceMessage}
        </p>
      )}

      {placedItems.length === 0 ? (
        <p className="border border-dashed border-[var(--rule)] bg-[var(--paper-bg)] px-2.5 py-3 text-center text-[11px] text-[var(--ink-muted)]">
          まだギアがありません。上から追加してください。
        </p>
      ) : (
        <ul className="space-y-1.5">
          {placedItems.map((item) => {
            const rawGear = gearMap.get(item.gearId);
            const zone = zoneMap.get(item.zoneId);
            if (!rawGear || !zone) return null;

            const effective = getEffectiveGear(rawGear, item);
            const fit = evaluatePlacedItemFit(zone, rawGear, item);
            const isSelected = item.instanceId === selectedInstanceId;
            const isEdited = hasPlacedItemOverride(item);
            const orientedText = `${fmtDim(fit.orientedSize.widthCm)}×${fmtDim(fit.orientedSize.depthCm)}×${fmtDim(fit.orientedSize.heightCm)}cm`;

            return (
              <li
                key={item.instanceId}
                className={`border p-2 text-[11px] transition-colors ${
                  isSelected
                    ? "border-[var(--accent)] bg-[#f4ebd8]"
                    : "border-[var(--rule)] bg-[var(--paper-bg)]"
                }`}
              >
                {/* 上段：名前・判定バッジ・削除 */}
                <div className="flex items-start justify-between gap-1.5">
                  <button
                    type="button"
                    className="min-w-0 flex-1 text-left cursor-pointer"
                    onClick={() => onSelectInstance(isSelected ? null : item.instanceId)}
                  >
                    <span className="font-bold text-[var(--ink)]">{rawGear.name}</span>
                    <span
                      className={`ml-1.5 inline-block border px-1 text-[9px] font-bold ${
                        fit.fits
                          ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[#2e4a32]"
                          : "border-[var(--danger-solid)] bg-[var(--danger-bg)] text-[var(--danger-text)]"
                      }`}
                    >
                      {fit.fits ? "OK" : "はみ出し"}
                    </span>
                    {rawGear.isCustom && (
                      <span className="ml-1 inline-block border border-[var(--rule)] bg-[var(--tag-bg)] px-1 text-[9px] font-semibold">
                        手持ち
                      </span>
                    )}
                    {isEdited && (
                      <span className="ml-1 inline-block border border-[var(--warn-border)] bg-[var(--warn-bg)] px-1 text-[9px] font-semibold text-[var(--warn-text)]">
                        編集済
                      </span>
                    )}
                    {!isEdited && rawGear.imputedDimensions.isImputed && (
                      <span className="ml-1 text-[9px] text-[var(--warn-text)]">※補完</span>
                    )}
                  </button>
                  <button
                    type="button"
                    aria-label={`${rawGear.name}を削除`}
                    className="paper-btn paper-btn-subtle shrink-0 px-1.5 py-0.5 text-[10px] text-[var(--danger-text)]"
                    onClick={() => onRemoveItem(item.instanceId)}
                  >
                    削除
                  </button>
                </div>

                <p className="mt-0.5 text-[10px] text-[var(--ink-muted)] tabular-nums">
                  現在向き: <strong className="text-[var(--ink)]">{orientedText}</strong>（
                  {fit.orientationLabel}） ／ Y:{item.localPosCm.y}cm
                  {!fit.fits && fit.reasons.length > 0 && (
                    <span className="ml-1 font-semibold text-[var(--danger-text)]">
                      ［{fit.reasons.join("・")}］
                    </span>
                  )}
                </p>

                {/* 中段：回転・配置先・高さY */}
                <div className="mt-1.5 flex flex-wrap items-center gap-1">
                  <div className="inline-flex items-center border border-[var(--rule-strong)] bg-[var(--paper-surface)]">
                    <button
                      type="button"
                      className="px-1.5 py-0.5 text-[10px] font-bold hover:bg-[var(--paper-header)] cursor-pointer"
                      onClick={() => onRotateItem(item.instanceId, "cycle")}
                      title="縦・横・高さを順に90°回転"
                    >
                      90°回転
                    </button>
                    <button
                      type="button"
                      className="border-l border-[var(--rule)] px-1 py-0.5 text-[10px] hover:bg-[var(--paper-header)] cursor-pointer"
                      onClick={() => onRotateItem(item.instanceId, "y")}
                      title="幅↔奥行"
                    >
                      水平
                    </button>
                    <button
                      type="button"
                      className="border-l border-[var(--rule)] px-1 py-0.5 text-[10px] hover:bg-[var(--paper-header)] cursor-pointer"
                      onClick={() => onRotateItem(item.instanceId, "x")}
                      title="奥行↔高さ"
                    >
                      前後
                    </button>
                    <button
                      type="button"
                      className="border-l border-[var(--rule)] px-1 py-0.5 text-[10px] hover:bg-[var(--paper-header)] cursor-pointer"
                      onClick={() => onRotateItem(item.instanceId, "z")}
                      title="幅↔高さ"
                    >
                      左右
                    </button>
                  </div>

                  <select
                    aria-label={`${rawGear.name}の配置先ゾーン`}
                    className="paper-select min-h-6 flex-1 py-0 text-[10px]"
                    value={item.zoneId}
                    onChange={(e) => onMoveItemZone(item.instanceId, e.target.value as ZoneId)}
                  >
                    {movableZones.map((z) => (
                      <option key={z.def.id} value={z.def.id}>
                        {COMPACT_ZONE_SHORT[z.def.id]}
                      </option>
                    ))}
                  </select>

                  <div className="inline-flex items-center border border-[var(--rule)] bg-[var(--paper-surface)]">
                    <button
                      type="button"
                      className="px-1.5 py-0.5 text-[10px] hover:bg-[var(--paper-header)] disabled:opacity-40 cursor-pointer"
                      disabled={item.localPosCm.y <= 0}
                      onClick={() => onAdjustItemY(item.instanceId, -10)}
                      title="高さを10cm下げる"
                    >
                      －
                    </button>
                    <span className="border-x border-[var(--rule)] px-1 text-[9px] text-[var(--ink-muted)]">
                      Y
                    </span>
                    <button
                      type="button"
                      className="px-1.5 py-0.5 text-[10px] hover:bg-[var(--paper-header)] cursor-pointer"
                      onClick={() => onAdjustItemY(item.instanceId, 10)}
                      title="高さを10cm上げる"
                    >
                      ＋
                    </button>
                  </div>
                </div>

                {/* 下段：幅・奥行・高さ・重量の直接編集＋リセット */}
                <div className="mt-1.5 grid grid-cols-5 items-end gap-1 border-t border-dashed border-[var(--rule)] pt-1.5">
                  <div>
                    <label
                      className="block text-[9px] text-[var(--ink-muted)]"
                      htmlFor={`ed-w-${item.instanceId}`}
                    >
                      幅cm
                    </label>
                    <input
                      id={`ed-w-${item.instanceId}`}
                      type="number"
                      min={0.5}
                      step={0.5}
                      placeholder="不明"
                      className="paper-input min-h-6 w-full px-1 py-0 text-[10px] tabular-nums"
                      value={effective.boxSizeCm.widthCm ?? ""}
                      onChange={(e) =>
                        onUpdateItemOverride(item.instanceId, {
                          widthCm: parseDimInput(e.target.value),
                        })
                      }
                    />
                  </div>
                  <div>
                    <label
                      className="block text-[9px] text-[var(--ink-muted)]"
                      htmlFor={`ed-d-${item.instanceId}`}
                    >
                      奥行cm
                    </label>
                    <input
                      id={`ed-d-${item.instanceId}`}
                      type="number"
                      min={0.5}
                      step={0.5}
                      placeholder="不明"
                      className="paper-input min-h-6 w-full px-1 py-0 text-[10px] tabular-nums"
                      value={effective.boxSizeCm.depthCm ?? ""}
                      onChange={(e) =>
                        onUpdateItemOverride(item.instanceId, {
                          depthCm: parseDimInput(e.target.value),
                        })
                      }
                    />
                  </div>
                  <div>
                    <label
                      className="block text-[9px] text-[var(--ink-muted)]"
                      htmlFor={`ed-h-${item.instanceId}`}
                    >
                      高cm
                    </label>
                    <input
                      id={`ed-h-${item.instanceId}`}
                      type="number"
                      min={0.5}
                      step={0.5}
                      placeholder="不明"
                      className="paper-input min-h-6 w-full px-1 py-0 text-[10px] tabular-nums"
                      value={effective.boxSizeCm.heightCm ?? ""}
                      onChange={(e) =>
                        onUpdateItemOverride(item.instanceId, {
                          heightCm: parseDimInput(e.target.value),
                        })
                      }
                    />
                  </div>
                  <div>
                    <label
                      className="block text-[9px] text-[var(--ink-muted)]"
                      htmlFor={`ed-kg-${item.instanceId}`}
                    >
                      重量kg
                    </label>
                    <input
                      id={`ed-kg-${item.instanceId}`}
                      type="number"
                      min={0}
                      step={0.1}
                      placeholder="不明"
                      className="paper-input min-h-6 w-full px-1 py-0 text-[10px] tabular-nums"
                      value={effective.weightKg ?? ""}
                      onChange={(e) =>
                        onUpdateItemOverride(item.instanceId, {
                          weightKg: parseWeightInput(e.target.value),
                        })
                      }
                    />
                  </div>
                  <button
                    type="button"
                    className="paper-btn paper-btn-subtle h-6 px-1 py-0 text-[9px]"
                    disabled={!isEdited}
                    onClick={() => onResetItemOverride(item.instanceId)}
                    title="元のサイズ・重量へ戻す"
                  >
                    リセット
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
