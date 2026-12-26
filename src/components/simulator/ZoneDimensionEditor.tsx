"use client";

import { ActiveZoneState, DimensionsCm, ZoneId } from "@/lib/types";

interface ZoneDimensionEditorProps {
  activeZones: ActiveZoneState[];
  overrides: Partial<Record<ZoneId, Partial<DimensionsCm>>>;
  onUpdateZoneDim: (zoneId: ZoneId, field: keyof DimensionsCm, value: number | null) => void;
  onResetZone: (zoneId: ZoneId) => void;
  onResetAll: () => void;
}

export default function ZoneDimensionEditor({
  activeZones,
  overrides,
  onUpdateZoneDim,
  onResetZone,
  onResetAll,
}: ZoneDimensionEditorProps) {
  const editableZones = activeZones.filter((z) => !z.def.futureOnly && z.enabled);
  const hasAnyOverride = Object.keys(overrides).length > 0;

  const parseValue = (raw: string): number | null => {
    const trimmed = raw.trim();
    if (trimmed === "") return null;
    const n = Number(trimmed);
    if (!Number.isFinite(n) || n <= 0) return null;
    return Math.round(n * 10) / 10;
  };

  return (
    <details className="paper-sheet">
      <summary className="cursor-pointer select-none border-b border-[var(--rule)] bg-[var(--paper-header)] px-3 py-2 text-xs font-bold">
        ゾーン寸法・目安初期値の微調整（編集可能）
        {hasAnyOverride ? "（調整中あり）" : ""}
      </summary>
      <div className="space-y-2.5 p-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[var(--ink-muted)]">
          <p>
            実車計測値に合わせて幅・奥行・高さを微調整できます。空欄にすると元の値（または不明＝null）に戻ります。
          </p>
          {hasAnyOverride && (
            <button type="button" className="paper-btn px-2 py-1 text-xs" onClick={onResetAll}>
              すべて初期値へ戻す
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="paper-table text-xs">
            <thead>
              <tr>
                <th>ゾーン／区分</th>
                <th>幅 (cm)</th>
                <th>奥行 (cm)</th>
                <th>高さ (cm)</th>
                <th>戻す</th>
              </tr>
            </thead>
            <tbody>
              {editableZones.map((zone) => {
                const zId = zone.def.id;
                const ov = overrides[zId];
                const isEdited = Boolean(
                  ov &&
                    (ov.widthCm !== undefined ||
                      ov.depthCm !== undefined ||
                      ov.heightCm !== undefined),
                );
                return (
                  <tr key={zId}>
                    <td>
                      <p className="font-bold">{zone.def.shortLabel}</p>
                      <p className="text-[11px] text-[var(--ink-muted)]">
                        {isEdited
                          ? "ユーザー調整値"
                          : zone.dimensions.isEstimatedDefault
                            ? "目安の初期値（公式スペックではない）"
                            : zone.dimensions.widthCm === null
                              ? "元データ不明（任意入力）"
                              : "車種データの目安値"}
                      </p>
                    </td>
                    <td>
                      <input
                        type="number"
                        min={1}
                        step={0.5}
                        aria-label={`${zone.def.shortLabel}の幅`}
                        placeholder="不明"
                        className="paper-input w-20 tabular-nums"
                        value={zone.dimensions.widthCm ?? ""}
                        onChange={(e) => onUpdateZoneDim(zId, "widthCm", parseValue(e.target.value))}
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        min={1}
                        step={0.5}
                        aria-label={`${zone.def.shortLabel}の奥行`}
                        placeholder="不明"
                        className="paper-input w-20 tabular-nums"
                        value={zone.dimensions.depthCm ?? ""}
                        onChange={(e) => onUpdateZoneDim(zId, "depthCm", parseValue(e.target.value))}
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        min={1}
                        step={0.5}
                        aria-label={`${zone.def.shortLabel}の高さ`}
                        placeholder="不明"
                        className="paper-input w-20 tabular-nums"
                        value={zone.dimensions.heightCm ?? ""}
                        onChange={(e) => onUpdateZoneDim(zId, "heightCm", parseValue(e.target.value))}
                      />
                    </td>
                    <td>
                      <button
                        type="button"
                        className="paper-btn px-2 py-1 text-[11px]"
                        disabled={!isEdited}
                        onClick={() => onResetZone(zId)}
                      >
                        リセット
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </details>
  );
}
