"use client";

import { useMemo, useState } from "react";
import { ActiveZoneState, GearCategory, GearItem, ZoneId } from "@/lib/types";
import { GEAR_CATEGORY_LABELS } from "@/lib/placement";
import { resolveRakutenAffiliateLink } from "@/lib/rakuten-affiliate";

export interface CustomGearInput {
  name: string;
  category: GearCategory;
  widthCm: number | null;
  depthCm: number | null;
  heightCm: number | null;
  weightKg: number | null;
  zoneId: ZoneId;
}

interface GearPickerPanelProps {
  gear: GearItem[];
  activeZones: ActiveZoneState[];
  onAddGear: (gearId: string, zoneId: ZoneId) => void;
  onAddCustomGear: (input: CustomGearInput) => void;
  gearFilePresent: boolean;
  gearError: string | null;
}

type PickerTab = GearCategory | "all" | "custom";

function CategoryIcon({ category }: { category: GearCategory }) {
  switch (category) {
    case "tent":
      return (
        <svg viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
          <path d="M2.5 15.5 10 4l7.5 11.5H2.5Z" fill="#e5d7be" />
          <path d="M10 4v11.5M7.5 15.5 10 10.5l2.5 5" />
        </svg>
      );
    case "chair":
      return (
        <svg viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
          <path d="M5 4.5h10v5.5H5z" fill="#d7e1d6" />
          <path d="M5 10 3.5 16M15 10l1.5 6M5 12h10" />
        </svg>
      );
    case "table":
      return (
        <svg viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
          <path d="M3 8.5h14l-1.2 2H4.2L3 8.5Z" fill="#e5d7be" />
          <path d="M5.5 10.5 4.5 16M14.5 10.5l1 5.5" />
        </svg>
      );
    case "mat":
    case "sleeping_bag":
      return (
        <svg viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
          <rect x="3" y="6.5" width="14" height="7" rx="3.2" fill="#d7e1d6" />
          <ellipse cx="6" cy="10" rx="1.6" ry="3.2" />
        </svg>
      );
    case "cooler":
    case "container":
      return (
        <svg viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
          <rect x="3" y="6.5" width="14" height="9" rx="1" fill="#e8dfd0" />
          <path d="M3 9.5h14M7.5 6.5V5h5v1.5" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
          <path d="M10 3.2 16 6.7v6.6l-6 3.5-6-3.5V6.7l6-3.5Z" fill="#e8e3d6" />
          <path d="M4 6.7 10 10.2l6-3.5M10 10.2v6.6" />
        </svg>
      );
  }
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

const QUICK_CATEGORIES: GearCategory[] = [
  "tent",
  "chair",
  "tarp",
  "table",
  "mat",
  "sleeping_bag",
  "cooler",
  "container",
  "lantern",
  "firepit",
  "burner",
  "other",
];

function parseOptionalPositive(raw: string): number | null {
  const t = raw.trim();
  if (t === "") return null;
  const n = Number(t);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 10) / 10;
}

function parseOptionalNonNeg(raw: string): number | null {
  const t = raw.trim();
  if (t === "") return null;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100) / 100;
}

export default function GearPickerPanel({
  gear,
  activeZones,
  onAddGear,
  onAddCustomGear,
  gearFilePresent,
  gearError,
}: GearPickerPanelProps) {
  const [activeTab, setActiveTab] = useState<PickerTab>("all");
  const enabledZones = activeZones.filter((z) => z.enabled && !z.def.futureOnly);
  const [targetZoneId, setTargetZoneId] = useState<ZoneId>(
    enabledZones[0]?.def.id ?? "luggage",
  );

  // カスタムギアフォーム状態（空欄は null=「不明」として扱う）
  const [customName, setCustomName] = useState("");
  const [customCategory, setCustomCategory] = useState<GearCategory>("other");
  const [customW, setCustomW] = useState("");
  const [customD, setCustomD] = useState("");
  const [customH, setCustomH] = useState("");
  const [customKg, setCustomKg] = useState("");
  const [customError, setCustomError] = useState<string | null>(null);
  const [customAddedMsg, setCustomAddedMsg] = useState<string | null>(null);

  const effectiveTargetZone: ZoneId = enabledZones.some((z) => z.def.id === targetZoneId)
    ? targetZoneId
    : (enabledZones[0]?.def.id ?? "luggage");

  const filteredGear = useMemo(() => {
    if (activeTab === "custom") return [];
    if (activeTab === "all") return gear;
    return gear.filter((g) => g.category === activeTab);
  }, [gear, activeTab]);

  const formatSize = (dims: {
    widthCm: number | null;
    depthCm: number | null;
    heightCm: number | null;
  }) => {
    const w = dims.widthCm !== null ? `${dims.widthCm}` : "不明";
    const d = dims.depthCm !== null ? `${dims.depthCm}` : "不明";
    const h = dims.heightCm !== null ? `${dims.heightCm}` : "不明";
    return `${w}×${d}×${h}cm`;
  };

  const handleSubmitCustom = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = customName.trim();
    if (!trimmedName) {
      setCustomError("ギア名を入力してください。");
      setCustomAddedMsg(null);
      return;
    }
    setCustomError(null);
    onAddCustomGear({
      name: trimmedName,
      category: customCategory,
      widthCm: parseOptionalPositive(customW),
      depthCm: parseOptionalPositive(customD),
      heightCm: parseOptionalPositive(customH),
      weightKg: parseOptionalNonNeg(customKg),
      zoneId: effectiveTargetZone,
    });
    setCustomAddedMsg(
      `「${trimmedName}」を ${COMPACT_ZONE_SHORT[effectiveTargetZone]} に追加しました。`,
    );
    setCustomName("");
    setCustomW("");
    setCustomD("");
    setCustomH("");
    setCustomKg("");
  };

  return (
    <section className="space-y-2 border-b border-[var(--rule)] pb-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-xs font-bold text-[var(--ink)]">
          <span>② ギア追加（カテゴリ別）</span>
        </h2>
        <span className="text-[10px] text-[var(--ink-muted)] tabular-nums">
          登録 {gear.length}件
        </span>
      </div>

      {/* 追加先ゾーン選択（セレクト＋クイックボタン：足元左/右を常時確実に選択可） */}
      <div className="space-y-1 border border-[var(--rule)] bg-[var(--paper-bg)] p-1.5">
        <div className="flex items-center gap-1.5">
          <label
            className="shrink-0 text-[11px] font-semibold text-[var(--ink-muted)]"
            htmlFor="gear-target-zone"
          >
            追加先:
          </label>
          <select
            id="gear-target-zone"
            className="paper-select min-h-7 flex-1 py-0.5 text-[11px] font-semibold"
            value={effectiveTargetZone}
            onChange={(e) => setTargetZoneId(e.target.value as ZoneId)}
          >
            {enabledZones.map((z) => (
              <option key={z.def.id} value={z.def.id}>
                {COMPACT_ZONE_SHORT[z.def.id]}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap gap-1" role="group" aria-label="追加先ゾーン選択">
          {enabledZones.map((z) => {
            const active = z.def.id === effectiveTargetZone;
            return (
              <button
                key={z.def.id}
                type="button"
                aria-pressed={active}
                className={`paper-btn gap-1 px-1.5 py-0.5 text-[10px] ${
                  active ? "paper-btn-primary" : "paper-btn-subtle"
                }`}
                onClick={() => setTargetZoneId(z.def.id)}
              >
                <span
                  className="inline-block h-1.5 w-1.5 shrink-0 border border-[var(--rule-strong)]"
                  style={{ backgroundColor: z.def.colorHex }}
                />
                {COMPACT_ZONE_SHORT[z.def.id]}
              </button>
            );
          })}
        </div>
      </div>

      {/* カテゴリタブ（横スクロール＋手持ちギア追加タブ） */}
      <div
        className="craft-scroll flex items-center gap-0.5 overflow-x-auto border-b border-[var(--rule)] pb-0.5"
        role="tablist"
        aria-label="ギアカテゴリ"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "all"}
          className={`shrink-0 border-b-2 px-2 py-1 text-[11px] font-semibold cursor-pointer ${
            activeTab === "all"
              ? "border-[var(--accent)] text-[var(--ink)]"
              : "border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]"
          }`}
          onClick={() => setActiveTab("all")}
        >
          すべて
        </button>
        {QUICK_CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            role="tab"
            aria-selected={activeTab === cat}
            className={`shrink-0 border-b-2 px-2 py-1 text-[11px] font-semibold cursor-pointer ${
              activeTab === cat
                ? "border-[var(--accent)] text-[var(--ink)]"
                : "border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]"
            }`}
            onClick={() => setActiveTab(cat)}
          >
            {GEAR_CATEGORY_LABELS[cat].replace("ボックス", "")}
          </button>
        ))}
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "custom"}
          className={`ml-auto shrink-0 border border-b-0 px-2 py-1 text-[11px] font-bold cursor-pointer ${
            activeTab === "custom"
              ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[#2e4a32]"
              : "border-[var(--rule)] bg-[var(--tag-bg)] text-[var(--ink)] hover:bg-[#ddd1b8]"
          }`}
          onClick={() => {
            setActiveTab("custom");
            setCustomAddedMsg(null);
          }}
        >
          ＋手持ちギア
        </button>
      </div>

      {activeTab === "custom" ? (
        <form
          onSubmit={handleSubmitCustom}
          className="space-y-2 border border-[var(--rule)] bg-[var(--paper-bg)] p-2.5 text-[11px]"
        >
          <p className="font-bold text-[var(--ink)]">
            手持ちギアを追加（空欄の寸法・重量は「不明」として登録）
          </p>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
            <div className="sm:col-span-2 lg:col-span-1 xl:col-span-2">
              <label className="block text-[10px] text-[var(--ink-muted)]" htmlFor="cg-name">
                ギア名（必須）
              </label>
              <input
                id="cg-name"
                type="text"
                placeholder="例: 手持ちの折りたたみコンテナ"
                className="paper-input mt-0.5 w-full"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-[10px] text-[var(--ink-muted)]" htmlFor="cg-cat">
                カテゴリ
              </label>
              <select
                id="cg-cat"
                className="paper-select mt-0.5 w-full"
                value={customCategory}
                onChange={(e) => setCustomCategory(e.target.value as GearCategory)}
              >
                {(Object.keys(GEAR_CATEGORY_LABELS) as GearCategory[]).map((cat) => (
                  <option key={cat} value={cat}>
                    {GEAR_CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            <div>
              <label className="block text-[10px] text-[var(--ink-muted)]" htmlFor="cg-w">
                幅(cm)
              </label>
              <input
                id="cg-w"
                type="number"
                min={0.5}
                step={0.5}
                placeholder="不明"
                className="paper-input mt-0.5 w-full tabular-nums"
                value={customW}
                onChange={(e) => setCustomW(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-[10px] text-[var(--ink-muted)]" htmlFor="cg-d">
                奥行(cm)
              </label>
              <input
                id="cg-d"
                type="number"
                min={0.5}
                step={0.5}
                placeholder="不明"
                className="paper-input mt-0.5 w-full tabular-nums"
                value={customD}
                onChange={(e) => setCustomD(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-[10px] text-[var(--ink-muted)]" htmlFor="cg-h">
                高(cm)
              </label>
              <input
                id="cg-h"
                type="number"
                min={0.5}
                step={0.5}
                placeholder="不明"
                className="paper-input mt-0.5 w-full tabular-nums"
                value={customH}
                onChange={(e) => setCustomH(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-[10px] text-[var(--ink-muted)]" htmlFor="cg-kg">
                重量(kg)
              </label>
              <input
                id="cg-kg"
                type="number"
                min={0}
                step={0.1}
                placeholder="不明"
                className="paper-input mt-0.5 w-full tabular-nums"
                value={customKg}
                onChange={(e) => setCustomKg(e.target.value)}
              />
            </div>
          </div>

          {customError && (
            <p className="text-[11px] font-semibold text-[var(--danger-text)]">{customError}</p>
          )}
          {customAddedMsg && (
            <p className="text-[11px] font-semibold text-[#2e4a32]">{customAddedMsg}</p>
          )}

          <button type="submit" className="paper-btn paper-btn-primary w-full py-1.5 text-xs">
            「{COMPACT_ZONE_SHORT[effectiveTargetZone]}」に追加して配置
          </button>
        </form>
      ) : gear.length === 0 ? (
        <div className="paper-notice-warn p-2 text-[11px] leading-relaxed">
          <p className="font-bold">ギアデータ（data/gear.json）が未配置または空です</p>
          <p className="mt-0.5">
            {!gearFilePresent ? "data/gear.json を配置するか、「＋手持ちギア」から追加してください。" : null}
            {gearError ? ` 読込エラー: ${gearError}` : null}
          </p>
        </div>
      ) : filteredGear.length === 0 ? (
        <p className="py-3 text-center text-[11px] text-[var(--ink-muted)]">
          このカテゴリの登録ギアはありません。
        </p>
      ) : (
        <div className="craft-scroll max-h-[250px] overflow-y-auto pr-0.5">
          <div className="grid grid-cols-2 gap-1.5">
            {filteredGear.map((item) => {
              const rakuten = resolveRakutenAffiliateLink(item.rakutenUrl);
              return (
                <div
                  key={item.id}
                  className="flex flex-col justify-between border border-[var(--rule)] bg-[var(--paper-bg)] p-1.5 text-[10px]"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-start gap-1">
                      <span className="mt-0.5 shrink-0 text-[var(--ink)]">
                        <CategoryIcon category={item.category} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 text-[11px] font-bold leading-tight text-[var(--ink)]">
                          {item.name}
                        </p>
                        {item.brand && (
                          <p className="truncate text-[9px] text-[var(--ink-muted)]">
                            {item.brand}
                          </p>
                        )}
                      </div>
                    </div>
                    <p className="pt-0.5 text-[10px] text-[var(--ink-muted)] tabular-nums">
                      {formatSize(item.boxSizeCm)}
                    </p>
                    <p className="text-[10px] text-[var(--ink-muted)] tabular-nums">
                      {item.weightKg !== null ? `${item.weightKg}kg` : "重量不明"}
                      {item.imputedDimensions.isImputed ? " · ※補完" : ""}
                      {item.isEstimate ? " · 二次" : ""}
                    </p>
                    {rakuten.url && (
                      <div className="flex items-center gap-1">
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
                          楽天
                        </a>
                        {rakuten.isPr && (
                          <span className="border border-[var(--rule-strong)] bg-[var(--paper-surface)] px-0.5 text-[9px] font-bold">
                            PR
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    className="paper-btn mt-1.5 w-full py-0.5 text-[10px]"
                    onClick={() => onAddGear(item.id, effectiveTargetZone)}
                  >
                    ＋ 追加
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
