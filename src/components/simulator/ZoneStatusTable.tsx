"use client";

import {
  ActiveZoneState,
  GearItem,
  PlacedItem,
  RotateAxis,
  ZoneEvaluation,
  ZoneId,
} from "@/lib/types";
import { evaluatePlacedItemFit, getEffectiveGear, hasPlacedItemOverride } from "@/lib/placement";
import { resolveRakutenAffiliateLink } from "@/lib/rakuten-affiliate";

interface ZoneStatusTableProps {
  activeZones: ActiveZoneState[];
  evaluations: ZoneEvaluation[];
  placedItems: PlacedItem[];
  gearMap: Map<string, GearItem>;
  selectedInstanceId: string | null;
  onSelectInstance: (id: string | null) => void;
  onMoveItemZone: (instanceId: string, nextZoneId: ZoneId) => void;
  onRotateItem: (instanceId: string, axis: RotateAxis) => void;
  onAdjustItemY: (instanceId: string, deltaCm: number) => void;
  onRemoveItem: (instanceId: string) => void;
  onAutoPlace: () => void;
  autoPlaceMessage: string | null;
}

function fmtDim(v: number | null): string {
  return v !== null ? String(v) : "不明";
}

export default function ZoneStatusTable({
  activeZones,
  evaluations,
  placedItems,
  gearMap,
  selectedInstanceId,
  onSelectInstance,
  onMoveItemZone,
  onRotateItem,
  onAdjustItemY,
  onRemoveItem,
  onAutoPlace,
  autoPlaceMessage,
}: ZoneStatusTableProps) {
  const evalMap = new Map(evaluations.map((e) => [e.zoneId, e]));
  const zoneMap = new Map(activeZones.map((z) => [z.def.id, z]));
  const movableZones = activeZones.filter((z) => z.enabled && !z.def.futureOnly);

  const totalWeightKg = evaluations.reduce((acc, e) => acc + e.totalWeightKg, 0);
  const totalUnknownWeight = evaluations.reduce((acc, e) => acc + e.unknownWeightCount, 0);

  return (
    <section className="paper-sheet p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--rule)] pb-1.5">
        <h2 className="text-sm font-bold">3. 積載表（全6分類・ゾーン別判定）</h2>
        <p className="text-xs font-semibold tabular-nums">
          合計重量: {Math.round(totalWeightKg * 100) / 100} kg
          {totalUnknownWeight > 0 ? `（他に重量不明 ${totalUnknownWeight}点）` : ""}
        </p>
      </div>

      <div className="mt-2.5 overflow-x-auto">
        <table className="paper-table">
          <thead>
            <tr>
              <th>ゾーン</th>
              <th>寸法 (幅×奥行×高 cm)</th>
              <th>容量使用率</th>
              <th>積載重量</th>
              <th>判定・注記</th>
            </tr>
          </thead>
          <tbody>
            {activeZones.map((zone) => {
              const ev = evalMap.get(zone.def.id);
              const d = zone.dimensions;
              return (
                <tr key={zone.def.id} className={!zone.enabled ? "bg-[#f0ece2] text-[var(--ink-muted)]" : ""}>
                  <td>
                    <div className="flex items-center gap-1.5 font-bold">
                      <span
                        className="inline-block h-2.5 w-2.5 shrink-0 border border-[var(--rule-strong)]"
                        style={{ backgroundColor: zone.def.colorHex }}
                      />
                      <span>{zone.def.label}</span>
                    </div>
                    {d.isEstimatedDefault && (
                      <span className="mt-0.5 inline-block border border-[var(--warn-border)] bg-[var(--warn-bg)] px-1 text-[10px] font-semibold text-[var(--warn-text)]">
                        目安の初期値（編集可能）
                      </span>
                    )}
                    {!zone.enabled && zone.hiddenReason && (
                      <p className="mt-0.5 text-[11px]">{zone.hiddenReason}</p>
                    )}
                  </td>
                  <td className="tabular-nums whitespace-nowrap">
                    {d.widthCm === null && d.depthCm === null && d.heightCm === null
                      ? "不明"
                      : `${fmtDim(d.widthCm)} × ${fmtDim(d.depthCm)} × ${fmtDim(d.heightCm)}`}
                    <p className="text-[11px] text-[var(--ink-muted)]">
                      容量: {d.volumeL !== null ? `約 ${d.volumeL} L` : "不明"}
                    </p>
                  </td>
                  <td className="tabular-nums whitespace-nowrap">
                    {ev && ev.usageRatioPercent !== null ? (
                      <span
                        className={
                          ev.usageRatioPercent > 100
                            ? "font-bold text-[var(--danger-text)]"
                            : "font-semibold"
                        }
                      >
                        {ev.usageRatioPercent}%
                      </span>
                    ) : (
                      <span className="text-[var(--ink-muted)]">不明</span>
                    )}
                    {ev && ev.itemCount > 0 && (
                      <p className="text-[11px] text-[var(--ink-muted)]">
                        ギア {ev.itemCount}点
                        {ev.unknownSizeCount > 0 ? `（寸法不明${ev.unknownSizeCount}）` : ""}
                        {ev.imputedItemsCount > 0 ? `（補完寸法${ev.imputedItemsCount}）` : ""}
                      </p>
                    )}
                  </td>
                  <td className="tabular-nums whitespace-nowrap">
                    {ev ? `${ev.totalWeightKg} kg` : "0 kg"}
                    {ev && ev.unknownWeightCount > 0 && (
                      <p className="text-[11px] text-[var(--ink-muted)]">
                        不明 {ev.unknownWeightCount}点
                      </p>
                    )}
                    {d.maxLoadKg !== null && (
                      <p className="text-[11px] text-[var(--ink-muted)]">上限目安 {d.maxLoadKg} kg</p>
                    )}
                  </td>
                  <td className="min-w-[200px] text-xs">
                    {!zone.enabled ? (
                      <span>対象外</span>
                    ) : ev && ev.overflowItems.length > 0 ? (
                      <div className="text-[var(--danger-text)]">
                        <p className="font-bold">はみ出し／超過</p>
                        <ul className="mt-0.5 list-disc pl-4">
                          {ev.overflowItems.map((o) => (
                            <li key={o.instanceId}>
                              {o.gearName}: {o.reason}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : ev && ev.itemCount > 0 ? (
                      <span className="font-semibold text-[var(--accent)]">収まる（直方体目安）</span>
                    ) : (
                      <span className="text-[var(--ink-muted)]">未配置</span>
                    )}
                    {zone.safetyNote && (
                      <p className="mt-1 text-[11px] text-[var(--warn-text)]">{zone.safetyNote}</p>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* 配置済みギア一覧（ゾーン移動・90度回転・段上げ/下げ・自動配置・削除） */}
      <div className="mt-3 border-t border-[var(--rule)] pt-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-bold">配置済みギア（{placedItems.length}点）</h3>
          <button
            type="button"
            className="paper-btn paper-btn-primary px-2.5 py-1 text-xs"
            disabled={placedItems.length === 0}
            onClick={onAutoPlace}
          >
            自動配置（重い物を低く・前寄り）
          </button>
        </div>
        {autoPlaceMessage && (
          <p className="mt-1 text-[11px] text-[var(--warn-text)]">{autoPlaceMessage}</p>
        )}
        {placedItems.length === 0 ? (
          <p className="mt-1 text-xs text-[var(--ink-muted)]">まだギアが配置されていません。</p>
        ) : (
          <ul className="mt-1.5 divide-y divide-[var(--rule)] border border-[var(--rule)] bg-[var(--paper-bg)]">
            {placedItems.map((item) => {
              const rawGear = gearMap.get(item.gearId);
              const zone = zoneMap.get(item.zoneId);
              if (!rawGear || !zone) return null;
              const gear = getEffectiveGear(rawGear, item);
              const isEdited = hasPlacedItemOverride(item);
              const fit = evaluatePlacedItemFit(zone, rawGear, item);
              const isSelected = item.instanceId === selectedInstanceId;
              const rakuten = resolveRakutenAffiliateLink(rawGear.rakutenUrl);
              const orientedText = `${fmtDim(fit.orientedSize.widthCm)}×${fmtDim(fit.orientedSize.depthCm)}×${fmtDim(fit.orientedSize.heightCm)} cm`;
              return (
                <li
                  key={item.instanceId}
                  className={`flex flex-col gap-2 p-2 text-xs ${
                    isSelected ? "bg-[#f4ebd8]" : ""
                  }`}
                >
                  <div className="flex flex-col gap-1.5 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <button
                        type="button"
                        className="text-left"
                        onClick={() => onSelectInstance(isSelected ? null : item.instanceId)}
                      >
                        <span className="font-bold">{rawGear.name}</span>
                        <span
                          className={`ml-1.5 inline-block border px-1 text-[10px] font-bold ${
                            fit.fits
                              ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[#2e4a32]"
                              : "border-[var(--danger-solid)] bg-[var(--danger-bg)] text-[var(--danger-text)]"
                          }`}
                        >
                          {fit.fits ? "収まる" : "はみ出し"}
                        </span>
                        {rawGear.isCustom && (
                          <span className="ml-1.5 border border-[var(--rule)] bg-[var(--tag-bg)] px-1 text-[10px] font-semibold">
                            手持ち
                          </span>
                        )}
                        {isEdited && (
                          <span className="ml-1.5 border border-[var(--warn-border)] bg-[var(--warn-bg)] px-1 text-[10px] font-semibold text-[var(--warn-text)]">
                            編集済
                          </span>
                        )}
                        {!isEdited && rawGear.imputedDimensions.isImputed && (
                          <span className="ml-1.5 text-[11px] text-[var(--warn-text)]">
                            ※補完寸法
                          </span>
                        )}
                      </button>
                      <p className="mt-0.5 text-[11px] text-[var(--ink-muted)] tabular-nums">
                        向き（幅×奥行×高）:{" "}
                        <strong className="text-[var(--ink)]">{orientedText}</strong>
                        （{fit.orientationLabel}） ／ 重量:{" "}
                        {gear.weightKg !== null ? `${gear.weightKg} kg` : "不明"} ／ 位置(
                        {item.localPosCm.x}, {item.localPosCm.y}, {item.localPosCm.z})cm
                      </p>
                      {!fit.fits && fit.reasons.length > 0 && (
                        <p className="mt-0.5 text-[11px] text-[var(--danger-text)]">
                          判定理由: {fit.reasons.join("・")}
                        </p>
                      )}
                      {rakuten.url && (
                        <div className="mt-0.5 flex items-center gap-1.5 text-[11px]">
                          <a
                            href={rakuten.url}
                            target="_blank"
                            rel={
                              rakuten.isAffiliate
                                ? "sponsored noopener noreferrer"
                                : "noopener noreferrer"
                            }
                            className="underline text-[var(--accent)]"
                          >
                            楽天で見る
                          </a>
                          {rakuten.isPr && (
                            <span className="border border-[var(--rule-strong)] bg-[var(--paper-header)] px-1 text-[10px] font-bold">
                              PR
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <select
                        aria-label={`${gear.name}の配置ゾーン`}
                        className="paper-select py-1 text-xs"
                        value={item.zoneId}
                        onChange={(e) => onMoveItemZone(item.instanceId, e.target.value as ZoneId)}
                      >
                        {movableZones.map((z) => (
                          <option key={z.def.id} value={z.def.id}>
                            {z.def.shortLabel}
                          </option>
                        ))}
                      </select>

                      <div
                        className="inline-flex items-center border border-[var(--rule-strong)] bg-[var(--paper-header)]"
                        role="group"
                        aria-label={`${gear.name}の90°回転`}
                      >
                        <span className="px-1.5 text-[10px] font-bold text-[var(--ink-muted)]">
                          回転
                        </span>
                        <button
                          type="button"
                          className="border-l border-[var(--rule)] bg-[var(--paper-surface)] px-1.5 py-1 text-[11px] font-semibold hover:bg-[var(--paper-header)] cursor-pointer"
                          title="現在の幅と奥行を90°入れ替え（水平回転）"
                          onClick={() => onRotateItem(item.instanceId, "y")}
                        >
                          水平
                        </button>
                        <button
                          type="button"
                          className="border-l border-[var(--rule)] bg-[var(--paper-surface)] px-1.5 py-1 text-[11px] font-semibold hover:bg-[var(--paper-header)] cursor-pointer"
                          title="現在の奥行と高さを90°入れ替え（前後倒し）"
                          onClick={() => onRotateItem(item.instanceId, "x")}
                        >
                          前後
                        </button>
                        <button
                          type="button"
                          className="border-l border-[var(--rule)] bg-[var(--paper-surface)] px-1.5 py-1 text-[11px] font-semibold hover:bg-[var(--paper-header)] cursor-pointer"
                          title="現在の幅と高さを90°入れ替え（左右倒し）"
                          onClick={() => onRotateItem(item.instanceId, "z")}
                        >
                          左右
                        </button>
                      </div>

                      <button
                        type="button"
                        className="paper-btn px-2 py-1 text-[11px]"
                        onClick={() => onAdjustItemY(item.instanceId, 10)}
                        title="高さを10cm上げる"
                      >
                        上+10
                      </button>
                      <button
                        type="button"
                        className="paper-btn px-2 py-1 text-[11px]"
                        disabled={item.localPosCm.y <= 0}
                        onClick={() => onAdjustItemY(item.instanceId, -10)}
                        title="高さを10cm下げる"
                      >
                        下-10
                      </button>
                      <button
                        type="button"
                        className="paper-btn px-2 py-1 text-[11px] text-[var(--danger-text)]"
                        onClick={() => onRemoveItem(item.instanceId)}
                      >
                        削除
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
