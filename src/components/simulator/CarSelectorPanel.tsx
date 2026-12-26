"use client";

import { CarPreset, RoofBagCapacityL, SimulatorConfig } from "@/lib/types";
import { REAR_FLAT_TYPE_LABEL } from "@/lib/zones";

interface CarSelectorPanelProps {
  cars: CarPreset[];
  selectedCar: CarPreset | null;
  onSelectCar: (carId: string) => void;
  config: SimulatorConfig;
  onChangeConfig: (patch: Partial<SimulatorConfig>) => void;
  carsFilePresent: boolean;
  carsError: string | null;
}

export default function CarSelectorPanel({
  cars,
  selectedCar,
  onSelectCar,
  config,
  onChangeConfig,
  carsFilePresent,
  carsError,
}: CarSelectorPanelProps) {
  const activeLuggageSpec = selectedCar
    ? config.rearSeatFolded
      ? selectedCar.luggageFolded
      : selectedCar.luggageNormal
    : null;

  return (
    <section className="space-y-2 border-b border-[var(--rule)] pb-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-xs font-bold text-[var(--ink)]">
          <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <path d="M2.2 10.5V7l1.8-3.3h8L13.8 7v3.5M1.8 10.5h12.4v2H1.8z" />
            <circle cx="4.5" cy="12.5" r="1.2" />
            <circle cx="11.5" cy="12.5" r="1.2" />
          </svg>
          <span>① 車種選択・積載設定</span>
        </h2>
        {selectedCar && (
          <span className="border border-[var(--rule)] bg-[var(--paper-bg)] px-1.5 py-0.5 text-[10px] text-[var(--ink-muted)]">
            {activeLuggageSpec?.isEstimate ? "二次情報・目安" : "公式参考値"}
          </span>
        )}
      </div>

      {cars.length === 0 ? (
        <div className="paper-notice-warn p-2 text-[11px] leading-relaxed">
          <p className="font-bold">車種データ（data/cars.json）が未配置または空です</p>
          <p className="mt-0.5">
            推測値は作成していません。
            {!carsFilePresent ? " data/cars.json を配置してください。" : null}
            {carsError ? ` 読込エラー: ${carsError}` : null}
          </p>
        </div>
      ) : (
        <div className="space-y-1.5">
          <select
            id="car-select"
            aria-label="車種プリセット"
            className="paper-select w-full font-semibold"
            value={selectedCar?.id ?? ""}
            onChange={(e) => onSelectCar(e.target.value)}
          >
            {cars.map((car) => (
              <option key={car.id} value={car.id}>
                {car.name}
                {car.maker ? `（${car.maker}）` : ""}
              </option>
            ))}
          </select>

          {selectedCar && (
            <div className="grid grid-cols-2 gap-x-2 gap-y-1 border border-[var(--rule)] bg-[var(--paper-bg)] px-2 py-1.5 text-[11px]">
              <div className="col-span-2 flex justify-between gap-2">
                <span className="text-[var(--ink-muted)]">後席フラット</span>
                <span className="text-right font-semibold">
                  {REAR_FLAT_TYPE_LABEL[selectedCar.rearFlatType]}
                </span>
              </div>
              <div className="flex justify-between gap-1">
                <span className="text-[var(--ink-muted)]">荷室容量</span>
                <span className="font-semibold tabular-nums">
                  {activeLuggageSpec?.volumeL !== null && activeLuggageSpec?.volumeL !== undefined
                    ? `約${activeLuggageSpec.volumeL}L`
                    : "不明"}
                </span>
              </div>
              <div className="flex justify-between gap-1">
                <span className="text-[var(--ink-muted)]">車両ルーフ耐荷重</span>
                <span className="font-semibold tabular-nums">
                  {selectedCar.roofMaxLoadKg !== null
                    ? `${selectedCar.roofMaxLoadKg}kg`
                    : "不明"}
                </span>
              </div>
              <div className="col-span-2 flex justify-between gap-2 border-t border-[var(--rule)] pt-1">
                <span className="text-[var(--ink-muted)]">床下収納</span>
                <span className="text-right tabular-nums">
                  {selectedCar.underfloor.dimensions.widthCm !== null &&
                  selectedCar.underfloor.dimensions.depthCm !== null &&
                  selectedCar.underfloor.dimensions.heightCm !== null
                    ? `${selectedCar.underfloor.dimensions.widthCm}×${selectedCar.underfloor.dimensions.depthCm}×${selectedCar.underfloor.dimensions.heightCm}cm`
                    : "寸法不明"}
                  {selectedCar.underfloor.volumeL !== null
                    ? `（約${selectedCar.underfloor.volumeL}L）`
                    : "（容量不明）"}
                </span>
              </div>
              {selectedCar.rearFlatNote && (
                <p className="col-span-2 border-t border-[var(--rule)] pt-1 text-[10px] text-[var(--ink-muted)]">
                  補足: {selectedCar.rearFlatNote}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {/* 条件切替チップ */}
      <div className="grid grid-cols-1 gap-1.5 text-[11px] sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
        <label className="flex cursor-pointer items-center gap-1.5 border border-[var(--rule)] bg-[var(--paper-bg)] px-2 py-1.5">
          <input
            type="checkbox"
            checked={config.rearSeatFolded}
            onChange={(e) => onChangeConfig({ rearSeatFolded: e.target.checked })}
          />
          <span className="font-semibold">後席フラット: 倒す</span>
        </label>

        <label className="flex cursor-pointer items-center gap-1.5 border border-[var(--rule)] bg-[var(--paper-bg)] px-2 py-1.5">
          <input
            type="checkbox"
            checked={config.underfloorKitRemoved}
            onChange={(e) => onChangeConfig({ underfloorKitRemoved: e.target.checked })}
          />
          <span className="font-semibold">床下キット下ろし</span>
        </label>

        <label className="flex cursor-pointer items-center gap-1.5 border border-[var(--rule)] bg-[var(--paper-bg)] px-2 py-1.5">
          <input
            type="checkbox"
            checked={config.childInRearFootwell}
            onChange={(e) => onChangeConfig({ childInRearFootwell: e.target.checked })}
          />
          <span>後席に子ども（足元配慮）</span>
        </label>

        <label
          className={`flex items-center gap-1.5 border border-[var(--rule)] bg-[var(--paper-bg)] px-2 py-1.5 ${
            config.rearSeatFolded ? "opacity-55" : "cursor-pointer"
          }`}
        >
          <input
            type="checkbox"
            checked={config.childSeatInRear}
            onChange={(e) => onChangeConfig({ childSeatInRear: e.target.checked })}
            disabled={config.rearSeatFolded}
          />
          <span>チャイルドシート使用</span>
        </label>
      </div>

      {/* ルーフバッグ設定 */}
      <div className="space-y-1.5 border border-[var(--rule)] bg-[var(--paper-bg)] px-2 py-1.5 text-[11px]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="flex cursor-pointer items-center gap-1.5 font-semibold">
            <input
              type="checkbox"
              checked={config.roofBagEnabled}
              onChange={(e) => onChangeConfig({ roofBagEnabled: e.target.checked })}
            />
            <span>ルーフバッグを使用（追加装備）</span>
          </label>
          {config.roofBagEnabled && (
            <select
              id="roof-cap"
              aria-label="ルーフバッグ容量（目安の初期値）"
              className="paper-select min-h-7 py-0.5 text-[11px]"
              value={config.roofBagCapacityL}
              onChange={(e) =>
                onChangeConfig({
                  roofBagCapacityL: Number(e.target.value) as RoofBagCapacityL,
                })
              }
            >
              <option value={300}>300L（目安）</option>
              <option value={420}>420L（目安）</option>
              <option value={500}>500L（目安）</option>
            </select>
          )}
        </div>

        <div className="flex items-center gap-2">
          <label className="shrink-0 text-[var(--ink-muted)]" htmlFor="roof-max-load">
            ルーフ耐荷重（任意入力）
          </label>
          <input
            id="roof-max-load"
            type="number"
            min={0}
            step={1}
            placeholder="未入力"
            className="paper-input min-h-7 w-20 py-0.5 text-[11px] tabular-nums"
            value={config.userRoofMaxLoadKg ?? ""}
            onChange={(e) => {
              const v = e.target.value.trim();
              onChangeConfig({
                userRoofMaxLoadKg: v === "" ? null : Math.max(0, Number(v)),
              });
            }}
          />
          <span className="text-[var(--ink-muted)]">kg</span>
        </div>
        <p className="text-[10px] leading-snug text-[var(--ink-muted)]">
          {config.userRoofMaxLoadKg === null
            ? "※車両・キャリア耐荷重とも未確認のため、未入力時は判定保留とします。"
            : `※入力上限 ${config.userRoofMaxLoadKg}kg で超過判定（低い方を遵守）。`}
          {config.underfloorKitRemoved
            ? " ／ 床下キット下ろしはロードサービス加入前提・自己責任。"
            : ""}
        </p>
      </div>
    </section>
  );
}
