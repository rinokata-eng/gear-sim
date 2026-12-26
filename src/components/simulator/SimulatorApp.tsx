"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  DimensionsCm,
  GearItem,
  LoadedCatalog,
  PlacedItem,
  PlacedItemOverride,
  RotateAxis,
  SimulatorConfig,
  ZoneId,
} from "@/lib/types";
import { buildActiveZones } from "@/lib/zones";
import {
  autoPlaceItems,
  evaluateZones,
  findInitialPosInZone,
  getEffectiveGear,
  resolveBoxOrientation,
  rotateBoxOrientation,
} from "@/lib/placement";
import { evaluateSafety } from "@/lib/safety";
import {
  buildShareUrl,
  decodeShareState,
  SHARE_QUERY_PARAM,
} from "@/lib/share-url";
import { buildLoadingListText } from "@/lib/export-text";
import { resolveRakutenAffiliateLink } from "@/lib/rakuten-affiliate";
import CarSelectorPanel from "./CarSelectorPanel";
import GearPickerPanel, { CustomGearInput } from "./GearPickerPanel";
import LoadScene3D from "./LoadScene3D";
import PlacedGearPanel from "./PlacedGearPanel";
import SafetyBanner from "./SafetyBanner";
import SafetyCheckPanel from "./SafetyCheckPanel";
import ShareExportPanel from "./ShareExportPanel";
import ZoneDimensionEditor from "./ZoneDimensionEditor";
import ZoneStatusTable from "./ZoneStatusTable";

interface SimulatorAppProps {
  initialCatalog: LoadedCatalog;
}

type AppTab = "sim" | "gear" | "safety" | "share";

const DEFAULT_CONFIG: SimulatorConfig = {
  rearSeatFolded: true,
  underfloorKitRemoved: false,
  childSeatInRear: false,
  childInRearFootwell: true,
  roofBagEnabled: false,
  roofBagCapacityL: 420,
  userRoofMaxLoadKg: null,
  zoneDimensionOverrides: {},
};

async function copyQuickText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export default function SimulatorApp({ initialCatalog }: SimulatorAppProps) {
  const { cars, gear, status } = initialCatalog;

  const [selectedCarId, setSelectedCarId] = useState<string>(cars[0]?.id ?? "");
  const [config, setConfig] = useState<SimulatorConfig>(DEFAULT_CONFIG);
  const [customGears, setCustomGears] = useState<GearItem[]>([]);
  const [placedItems, setPlacedItems] = useState<PlacedItem[]>([]);
  const [selectedInstanceId, setSelectedInstanceId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<AppTab>("sim");
  const [autoPlaceMessage, setAutoPlaceMessage] = useState<string | null>(null);
  const [quickStatus, setQuickStatus] = useState<string | null>(null);
  const [shareNotice, setShareNotice] = useState<{
    severity: "info" | "warn" | "error";
    title: string;
    details: string[];
  } | null>(null);
  const [seq, setSeq] = useState(1);
  const [customSeq, setCustomSeq] = useState(1);
  const restoredFromUrlRef = useRef(false);

  const selectedCar = useMemo(
    () => cars.find((c) => c.id === selectedCarId) ?? cars[0] ?? null,
    [cars, selectedCarId],
  );

  const catalogGearMap = useMemo(() => {
    const m = new Map<string, GearItem>();
    for (const g of gear) m.set(g.id, g);
    return m;
  }, [gear]);

  const allGear = useMemo(() => [...customGears, ...gear], [customGears, gear]);

  const gearMap = useMemo(() => {
    const m = new Map<string, GearItem>();
    for (const g of gear) m.set(g.id, g);
    for (const cg of customGears) m.set(cg.id, cg);
    return m;
  }, [gear, customGears]);

  const hasAnyAffiliateLink = useMemo(
    () => gear.some((g) => resolveRakutenAffiliateLink(g.rakutenUrl).isPr),
    [gear],
  );

  // 初回マウント時のみ URL の ?s= パラメータから配置状態を復元する（v1/v2互換）
  useEffect(() => {
    if (restoredFromUrlRef.current) return;
    restoredFromUrlRef.current = true;

    const params = new URLSearchParams(window.location.search);
    const encoded = params.get(SHARE_QUERY_PARAM);
    if (!encoded) return;

    const decoded = decodeShareState(encoded, cars, catalogGearMap, DEFAULT_CONFIG);
    if (!decoded.ok || !decoded.state) {
      setShareNotice({
        severity: "error",
        title: "共有URLから配置を復元できませんでした",
        details: decoded.error ? [decoded.error] : [],
      });
      return;
    }

    if (decoded.state.carId !== null) {
      setSelectedCarId(decoded.state.carId);
    }
    setConfig(decoded.state.config);
    setCustomGears(decoded.state.customGears);
    setPlacedItems(decoded.state.placedItems);
    setSeq(decoded.state.nextSeq);
    setCustomSeq(decoded.state.customGears.length + 1);
    setShareNotice({
      severity: decoded.warnings.length > 0 ? "warn" : "info",
      title: `共有URLから復元しました（ギア ${decoded.state.placedItems.length}点）`,
      details: decoded.warnings,
    });
  }, [cars, catalogGearMap]);

  const activeZones = useMemo(
    () => buildActiveZones(selectedCar, config),
    [selectedCar, config],
  );

  const evaluations = useMemo(
    () => evaluateZones(activeZones, placedItems, gearMap),
    [activeZones, placedItems, gearMap],
  );

  const safetySummary = useMemo(
    () => evaluateSafety(activeZones, placedItems, gearMap, config),
    [activeZones, placedItems, gearMap, config],
  );

  const totalWeightKg = useMemo(
    () =>
      Math.round(evaluations.reduce((acc, e) => acc + e.totalWeightKg, 0) * 100) / 100,
    [evaluations],
  );
  const totalUnknownWeight = useMemo(
    () => evaluations.reduce((acc, e) => acc + e.unknownWeightCount, 0),
    [evaluations],
  );
  const overflowZoneCount = useMemo(
    () => evaluations.filter((e) => e.overflowItems.length > 0).length,
    [evaluations],
  );
  const hasDangerFinding = useMemo(
    () => safetySummary.findings.some((f) => f.severity === "danger"),
    [safetySummary],
  );
  const hasWarnFinding = useMemo(
    () => safetySummary.findings.some((f) => f.severity === "warn"),
    [safetySummary],
  );

  const overallLabel =
    overflowZoneCount > 0 || hasDangerFinding
      ? { text: "要確認（はみ出し・超過あり）", tone: "danger" as const }
      : hasWarnFinding
        ? { text: "良好（一部注意）", tone: "warn" as const }
        : placedItems.length === 0
          ? { text: "未配置", tone: "neutral" as const }
          : { text: "収容OK（目安）", tone: "ok" as const };

  const luggageZone = activeZones.find((z) => z.def.id === "luggage");
  const luggageHeightCm = luggageZone?.dimensions.heightCm ?? null;
  const rearVisRatio =
    safetySummary.luggageMaxStackedHeightCm > 0 && luggageHeightCm !== null
      ? Math.round((safetySummary.luggageMaxStackedHeightCm / luggageHeightCm) * 100)
      : null;

  const handleChangeConfig = (patch: Partial<SimulatorConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
  };

  const handleUpdateZoneDim = (
    zoneId: ZoneId,
    field: keyof DimensionsCm,
    value: number | null,
  ) => {
    setConfig((prev) => {
      const current = { ...(prev.zoneDimensionOverrides[zoneId] ?? {}) };
      if (value === null) {
        delete current[field];
      } else {
        current[field] = value;
      }
      const nextOverrides = { ...prev.zoneDimensionOverrides };
      if (Object.keys(current).length === 0) {
        delete nextOverrides[zoneId];
      } else {
        nextOverrides[zoneId] = current;
      }
      return { ...prev, zoneDimensionOverrides: nextOverrides };
    });
  };

  const handleResetZone = (zoneId: ZoneId) => {
    setConfig((prev) => {
      const nextOverrides = { ...prev.zoneDimensionOverrides };
      delete nextOverrides[zoneId];
      return { ...prev, zoneDimensionOverrides: nextOverrides };
    });
  };

  const handleResetAllZones = () => {
    setConfig((prev) => ({ ...prev, zoneDimensionOverrides: {} }));
  };

  const handleAddGear = (gearId: string, zoneId: ZoneId) => {
    const instanceId = `item-${seq}`;
    setSeq((n) => n + 1);
    setAutoPlaceMessage(null);
    setQuickStatus(null);

    const targetZone = activeZones.find((z) => z.def.id === zoneId);
    const gearItem = gearMap.get(gearId);
    const existingInZone = placedItems.filter((p) => p.zoneId === zoneId);
    const initialPos = findInitialPosInZone(targetZone, gearItem, existingInZone, gearMap);

    setPlacedItems((prev) => [
      ...prev,
      {
        instanceId,
        gearId,
        zoneId,
        rotationQuarterY: 0,
        orientation: 0,
        localPosCm: initialPos,
      },
    ]);
    setSelectedInstanceId(instanceId);
  };

  const handleAddCustomGear = (input: CustomGearInput) => {
    const gearId = `custom-${customSeq}-${Date.now().toString(36).slice(-4)}`;
    const instanceId = `item-${seq}`;
    setCustomSeq((n) => n + 1);
    setSeq((n) => n + 1);
    setAutoPlaceMessage(null);
    setQuickStatus(null);

    const newGear: GearItem = {
      id: gearId,
      name: input.name,
      brand: null,
      category: input.category,
      packedSize: {
        widthCm: input.widthCm,
        depthCm: input.depthCm,
        heightCm: input.heightCm,
        rawText: null,
      },
      boxSizeCm: {
        widthCm: input.widthCm,
        depthCm: input.depthCm,
        heightCm: input.heightCm,
      },
      imputedDimensions: { isImputed: false, method: "none", fields: [], note: null },
      weightKg: input.weightKg,
      priceYen: null,
      isEstimate: false,
      sourceUrl: null,
      checkedDate: null,
      notes: "ユーザー追加の手持ちギア",
      softness: null,
      recommendedZones: null,
      rakutenUrl: null,
      isCustom: true,
    };

    const nextMap = new Map(gearMap);
    nextMap.set(gearId, newGear);

    const targetZone = activeZones.find((z) => z.def.id === input.zoneId);
    const existingInZone = placedItems.filter((p) => p.zoneId === input.zoneId);
    const initialPos = findInitialPosInZone(targetZone, newGear, existingInZone, nextMap);

    setCustomGears((prev) => [newGear, ...prev]);
    setPlacedItems((prev) => [
      ...prev,
      {
        instanceId,
        gearId,
        zoneId: input.zoneId,
        rotationQuarterY: 0,
        orientation: 0,
        localPosCm: initialPos,
      },
    ]);
    setSelectedInstanceId(instanceId);
  };

  const handleMoveItemZone = (instanceId: string, nextZoneId: ZoneId) => {
    setAutoPlaceMessage(null);
    const targetZone = activeZones.find((z) => z.def.id === nextZoneId);
    const movingItem = placedItems.find((p) => p.instanceId === instanceId);
    const rawGear = movingItem ? gearMap.get(movingItem.gearId) : undefined;
    const effectiveGear = rawGear ? getEffectiveGear(rawGear, movingItem) : undefined;
    const existingInZone = placedItems.filter(
      (p) => p.zoneId === nextZoneId && p.instanceId !== instanceId,
    );
    const nextPos = findInitialPosInZone(
      targetZone,
      effectiveGear,
      existingInZone,
      gearMap,
      movingItem?.rotationQuarterY ?? 0,
      movingItem?.orientation,
    );

    setPlacedItems((prev) =>
      prev.map((p) =>
        p.instanceId === instanceId
          ? { ...p, zoneId: nextZoneId, localPosCm: nextPos }
          : p,
      ),
    );
  };

  const handleMoveItemPos = (
    instanceId: string,
    localPosCm: { x: number; y: number; z: number },
  ) => {
    setAutoPlaceMessage(null);
    setPlacedItems((prev) =>
      prev.map((p) => (p.instanceId === instanceId ? { ...p, localPosCm } : p)),
    );
  };

  const handleAdjustItemY = (instanceId: string, deltaCm: number) => {
    setAutoPlaceMessage(null);
    setPlacedItems((prev) =>
      prev.map((p) =>
        p.instanceId === instanceId
          ? {
              ...p,
              localPosCm: {
                ...p.localPosCm,
                y: Math.max(0, Math.round((p.localPosCm.y + deltaCm) * 10) / 10),
              },
            }
          : p,
      ),
    );
  };

  const handleRotateItem = (instanceId: string, axis: RotateAxis = "cycle") => {
    setAutoPlaceMessage(null);
    setPlacedItems((prev) =>
      prev.map((p) => {
        if (p.instanceId !== instanceId) return p;
        const current = resolveBoxOrientation(p.rotationQuarterY, p.orientation);
        const next = rotateBoxOrientation(current, axis);
        return {
          ...p,
          orientation: next.orientation,
          rotationQuarterY: next.rotationQuarterY,
        };
      }),
    );
  };

  const handleUpdateItemOverride = (
    instanceId: string,
    patch: PlacedItemOverride,
  ) => {
    setAutoPlaceMessage(null);
    setPlacedItems((prev) =>
      prev.map((p) =>
        p.instanceId === instanceId
          ? { ...p, customOverride: { ...(p.customOverride ?? {}), ...patch } }
          : p,
      ),
    );
  };

  const handleResetItemOverride = (instanceId: string) => {
    setAutoPlaceMessage(null);
    setPlacedItems((prev) =>
      prev.map((p) =>
        p.instanceId === instanceId ? { ...p, customOverride: undefined } : p,
      ),
    );
  };

  const handleRemoveItem = (instanceId: string) => {
    setAutoPlaceMessage(null);
    setPlacedItems((prev) => prev.filter((p) => p.instanceId !== instanceId));
    if (selectedInstanceId === instanceId) {
      setSelectedInstanceId(null);
    }
  };

  const handleAutoPlace = () => {
    const result = autoPlaceItems(activeZones, placedItems, gearMap, config);
    setPlacedItems(result.items);
    if (result.unplacedCount > 0) {
      setAutoPlaceMessage(
        `自動配置完了（収まらないギア ${result.unplacedCount}点あり）。赤表示と安全チェックを確認してください。`,
      );
    } else {
      setAutoPlaceMessage("自動配置完了（重い物を低く・前寄り）。ドラッグで微調整できます。");
    }
  };

  const handleQuickShareUrl = async () => {
    const nextUrl = buildShareUrl(window.location.href, {
      carId: selectedCar?.id ?? "",
      config,
      placedItems,
      customGears,
    });
    try {
      const parsed = new URL(nextUrl);
      const param = parsed.searchParams.get(SHARE_QUERY_PARAM);
      if (param) {
        window.history.replaceState(null, "", `${parsed.pathname}${parsed.search}${parsed.hash}`);
      }
    } catch {
      // ignore
    }
    const ok = await copyQuickText(nextUrl);
    setQuickStatus(ok ? "共有URLをコピーしました。" : "共有URLを作成しました（「共有・出力」で確認可）。");
  };

  const handleQuickCopyText = async () => {
    const res = buildLoadingListText({
      car: selectedCar,
      config,
      activeZones,
      evaluations,
      placedItems,
      gearMap,
      safetySummary,
    });
    const ok = await copyQuickText(res.text);
    setQuickStatus(ok ? "積載リストをテキストコピーしました。" : "コピー失敗（「共有・出力」で確認可）。");
  };

  const isDataMissing = !status.carsFilePresent || !status.gearFilePresent;

  // 共通のコンパクト積載判定・安全チェック要約カード
  const compactSummaryCard = (
    <section
      className="paper-sheet shrink-0 p-2.5 text-[11px]"
      aria-label="積載判定・安全チェック要約"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--rule)] pb-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-xs font-bold">積載判定・安全チェック</h2>
          <span
            className={`border px-1.5 py-0.5 text-[10px] font-bold ${
              overallLabel.tone === "danger"
                ? "paper-notice-danger"
                : overallLabel.tone === "warn"
                  ? "paper-notice-warn"
                  : overallLabel.tone === "ok"
                    ? "paper-notice-ok"
                    : "border-[var(--rule)] bg-[var(--paper-bg)] text-[var(--ink-muted)]"
            }`}
          >
            {overallLabel.text}
          </span>
        </div>
        <span className="text-[10px] text-[var(--ink-muted)] tabular-nums">
          {safetySummary.centerOfGravityNote}
        </span>
      </div>

      <div className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-[minmax(0,1fr)_188px]">
        {/* 4つの判定指標 */}
        <div className="grid grid-cols-1 gap-x-4 gap-y-1.5 sm:grid-cols-2 tabular-nums">
          <div>
            <div className="flex justify-between gap-1">
              <span className="font-semibold">合計重量</span>
              <span>
                {totalWeightKg}kg
                {totalUnknownWeight > 0 ? `（他に不明${totalUnknownWeight}点）` : ""}
              </span>
            </div>
            <div className="mt-0.5 h-1.5 w-full bg-[#e6e0d2]">
              <div
                className="h-full"
                style={{
                  width: `${Math.min(100, placedItems.length === 0 ? 0 : Math.max(8, overflowZoneCount > 0 ? 100 : 58))}%`,
                  backgroundColor: overflowZoneCount > 0 ? "var(--danger-solid)" : "var(--accent)",
                }}
              />
            </div>
          </div>

          <div>
            <div className="flex justify-between gap-1">
              <span className="font-semibold">後方視界</span>
              <span
                className={
                  rearVisRatio !== null && rearVisRatio >= 90
                    ? "font-bold text-[var(--danger-text)]"
                    : rearVisRatio !== null && rearVisRatio >= 70
                      ? "font-semibold text-[var(--warn-text)]"
                      : ""
                }
              >
                {safetySummary.luggageMaxStackedHeightCm === 0
                  ? "未積載"
                  : rearVisRatio !== null
                    ? `${rearVisRatio}%（${Math.round(safetySummary.luggageMaxStackedHeightCm)}/${luggageHeightCm}cm）`
                    : `約${Math.round(safetySummary.luggageMaxStackedHeightCm)}cm（荷室高不明）`}
              </span>
            </div>
            <div className="mt-0.5 h-1.5 w-full bg-[#e6e0d2]">
              <div
                className="h-full"
                style={{
                  width: `${rearVisRatio !== null ? Math.min(100, rearVisRatio) : safetySummary.luggageMaxStackedHeightCm > 0 ? 50 : 0}%`,
                  backgroundColor:
                    rearVisRatio !== null && rearVisRatio >= 90
                      ? "var(--danger-solid)"
                      : rearVisRatio !== null && rearVisRatio >= 70
                        ? "var(--warn-border)"
                        : "var(--accent)",
                }}
              />
            </div>
          </div>

          <div>
            <div className="flex justify-between gap-1">
              <span className="font-semibold">ルーフ重量</span>
              <span
                className={
                  config.roofBagEnabled &&
                  config.userRoofMaxLoadKg !== null &&
                  safetySummary.roofWeightKg > config.userRoofMaxLoadKg
                    ? "font-bold text-[var(--danger-text)]"
                    : ""
                }
              >
                {!config.roofBagEnabled
                  ? "OFF"
                  : config.userRoofMaxLoadKg === null
                    ? `${safetySummary.roofWeightKg}kg（耐荷重未入力・保留）`
                    : `${safetySummary.roofWeightKg}kg / ${config.userRoofMaxLoadKg}kg`}
              </span>
            </div>
            <div className="mt-0.5 h-1.5 w-full bg-[#e6e0d2]">
              <div
                className="h-full"
                style={{
                  width: `${
                    !config.roofBagEnabled
                      ? 0
                      : config.userRoofMaxLoadKg && config.userRoofMaxLoadKg > 0
                        ? Math.min(100, Math.round((safetySummary.roofWeightKg / config.userRoofMaxLoadKg) * 100))
                        : safetySummary.roofWeightKg > 0
                          ? 40
                          : 0
                  }%`,
                  backgroundColor:
                    config.userRoofMaxLoadKg !== null &&
                    safetySummary.roofWeightKg > config.userRoofMaxLoadKg
                      ? "var(--danger-solid)"
                      : "var(--accent)",
                }}
              />
            </div>
          </div>

          <div>
            <div className="flex justify-between gap-1">
              <span className="font-semibold">床下収納</span>
              <span className="text-[var(--warn-text)]">
                {config.underfloorKitRemoved ? "注意（キット下ろしON）" : "通常（キット搭載）"}
              </span>
            </div>
            <div className="mt-0.5 h-1.5 w-full bg-[#e6e0d2]">
              <div
                className="h-full"
                style={{
                  width: config.underfloorKitRemoved ? "100%" : "0%",
                  backgroundColor: "var(--danger-solid)",
                }}
              />
            </div>
          </div>
        </div>

        {/* 右側クイック共有・出力ボタン */}
        <div className="flex flex-col justify-center gap-1 border-t border-[var(--rule)] pt-2 md:border-l md:border-t-0 md:pl-2.5 md:pt-0">
          <button
            type="button"
            className="paper-btn w-full py-1 text-[11px]"
            onClick={handleQuickShareUrl}
          >
            URL共有コピー
          </button>
          <button
            type="button"
            className="paper-btn w-full py-1 text-[11px]"
            onClick={handleQuickCopyText}
          >
            積載リストをテキスト出力
          </button>
          <button
            type="button"
            className="paper-btn paper-btn-subtle w-full py-1 text-[10px]"
            onClick={() => setActiveTab("safety")}
          >
            詳細チェック表・寸法調整
          </button>
        </div>
      </div>

      {quickStatus && (
        <p className="mt-1.5 text-[10px] font-semibold text-[#2e4a32]">{quickStatus}</p>
      )}
      <p className="mt-1 border-t border-dashed border-[var(--rule)] pt-1 text-[10px] text-[var(--ink-muted)]">
        ※寸法・容量は目安です（実車確認必須）。ルーフ耐荷重遵守／床下キット下ろしはロードサービス加入前提・自己責任／視界・エアバッグ妨げ厳禁。
        {hasAnyAffiliateLink ? " 一部リンクはPR（楽天アフィリエイト）。" : ""}
      </p>
    </section>
  );

  // 左ペイン（クリップボード風）中身
  const sidebarControls = (
    <>
      <CarSelectorPanel
        cars={cars}
        selectedCar={selectedCar}
        onSelectCar={setSelectedCarId}
        config={config}
        onChangeConfig={handleChangeConfig}
        carsFilePresent={status.carsFilePresent}
        carsError={status.carsError}
      />
      <GearPickerPanel
        gear={allGear}
        activeZones={activeZones}
        onAddGear={handleAddGear}
        onAddCustomGear={handleAddCustomGear}
        gearFilePresent={status.gearFilePresent}
        gearError={status.gearError}
      />
      <PlacedGearPanel
        activeZones={activeZones}
        placedItems={placedItems}
        gearMap={gearMap}
        selectedInstanceId={selectedInstanceId}
        onSelectInstance={setSelectedInstanceId}
        onMoveItemZone={handleMoveItemZone}
        onRotateItem={handleRotateItem}
        onAdjustItemY={handleAdjustItemY}
        onUpdateItemOverride={handleUpdateItemOverride}
        onResetItemOverride={handleResetItemOverride}
        onRemoveItem={handleRemoveItem}
        onAutoPlace={handleAutoPlace}
        autoPlaceMessage={autoPlaceMessage}
      />
    </>
  );

  const navTabs: Array<{ id: AppTab; label: string; short: string }> = [
    { id: "sim", label: "3Dシミュレーター", short: "シミュレーター" },
    { id: "gear", label: "ギア一覧・表", short: "ギア一覧" },
    { id: "safety", label: "安全チェック表", short: "安全チェック" },
    { id: "share", label: "保存・共有・出力", short: "共有・出力" },
  ];

  return (
    <div className="mx-auto max-w-[1440px] px-2.5 pb-16 pt-2 sm:px-3 lg:flex lg:h-screen lg:flex-col lg:overflow-hidden lg:pb-2.5">
      {/* ヘッダー（現代クラフト・フィールドノート風） */}
      <header className="shrink-0 border-b border-[var(--rule-strong)] pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            {/* フラットな簡易テントマーク */}
            <svg viewBox="0 0 32 24" className="h-7 w-9 shrink-0" fill="none" stroke="#2a2926" strokeWidth="1.6" aria-hidden="true">
              <path d="M2 21 15 3l13 18H2Z" fill="#e5d7be" />
              <path d="M15 3v18M11 21l4-8 4 8" />
              <path d="M23 13l4-4 3 12h-8" strokeOpacity="0.65" />
            </svg>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base font-bold tracking-tight sm:text-lg">
                  軽キャンプ・ギアナビ
                </h1>
                <span className="paper-stamp">紙の積載表［軽自動車専用］</span>
              </div>
              <p className="text-[11px] text-[var(--ink-muted)]">
                3D積載シミュレーター — 不明値は「不明」と表示
              </p>
            </div>
          </div>

          {/* PC用ナビタブ＋読込件数 */}
          <div className="hidden items-center gap-1.5 lg:flex">
            <nav className="flex items-center gap-1" aria-label="表示切替">
              {navTabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`paper-btn px-2.5 py-1 text-xs ${
                    activeTab === t.id
                      ? "bg-[var(--tag-bg)] border-[var(--rule-strong)]"
                      : "paper-btn-subtle"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </nav>
            <span className="border border-[var(--rule)] bg-[var(--paper-surface)] px-2 py-1 text-[10px] font-semibold tabular-nums text-[var(--ink-muted)]">
              車種{status.carsCount} ／ ギア{allGear.length}
            </span>
          </div>
        </div>
      </header>

      {/* 復元通知・データ未配置案内 */}
      {(shareNotice || isDataMissing) && (
        <div className="mt-2 shrink-0 space-y-1.5">
          {shareNotice && (
            <section
              className={`flex items-start justify-between gap-2 px-2.5 py-1.5 text-[11px] ${
                shareNotice.severity === "error"
                  ? "paper-notice-danger"
                  : shareNotice.severity === "warn"
                    ? "paper-notice-warn"
                    : "paper-sheet border-[var(--accent)]"
              }`}
              aria-label="共有URL復元結果"
            >
              <div>
                <span className="font-bold">{shareNotice.title}</span>
                {shareNotice.details.length > 0 && (
                  <span className="ml-2 text-[10px]">{shareNotice.details.join(" ／ ")}</span>
                )}
              </div>
              <button
                type="button"
                className="paper-btn shrink-0 px-1.5 py-0.5 text-[10px]"
                onClick={() => setShareNotice(null)}
              >
                閉じる
              </button>
            </section>
          )}
          {isDataMissing && (
            <section className="paper-notice-warn px-2.5 py-1.5 text-[11px]">
              実データ未配置：
              {!status.carsFilePresent ? " data/cars.json" : ""}
              {!status.gearFilePresent ? " data/gear.json" : ""}
              （推測データは作成していません。「＋手持ちギア」から任意入力可能です）
            </section>
          )}
        </div>
      )}

      {/* === 共通1ツリー（WebGL多重マウント回避）：PC=2カラム固定、スマホ=縦積み === */}
      <div className="mt-2.5 flex flex-col gap-2.5 lg:grid lg:min-h-0 lg:flex-1 lg:grid-cols-[380px_minmax(0,1fr)] lg:gap-3 xl:grid-cols-[410px_minmax(0,1fr)]">
        {/* 左ペイン：クラフト・クリップボード（PC独立スクロール／スマホはシミュレータータブ時に3D直下） */}
        <aside
          className={`clipboard-shell relative order-2 flex flex-col pt-3 lg:order-1 lg:min-h-0 ${
            activeTab === "safety" || activeTab === "share" ? "hidden lg:flex" : ""
          }`}
          aria-label="車種・ギア追加・配置済み管理"
        >
          {/* 簡易クリップ装飾 */}
          <div
            className="pointer-events-none mx-auto -mt-4 mb-1.5 h-3.5 w-24 rounded-sm border border-[#7c7464] bg-[#c9c3b8]"
            aria-hidden="true"
          />
          <div className="clipboard-inner craft-scroll flex flex-col gap-3 p-2.5 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
            <div className={activeTab === "gear" ? "hidden lg:block" : "order-1 lg:order-1"}>
              <CarSelectorPanel
                cars={cars}
                selectedCar={selectedCar}
                onSelectCar={setSelectedCarId}
                config={config}
                onChangeConfig={handleChangeConfig}
                carsFilePresent={status.carsFilePresent}
                carsError={status.carsError}
              />
            </div>
            <div className="order-3 lg:order-2">
              <GearPickerPanel
                gear={allGear}
                activeZones={activeZones}
                onAddGear={handleAddGear}
                onAddCustomGear={handleAddCustomGear}
                gearFilePresent={status.gearFilePresent}
                gearError={status.gearError}
              />
            </div>
            <div className="order-2 lg:order-3">
              <PlacedGearPanel
                activeZones={activeZones}
                placedItems={placedItems}
                gearMap={gearMap}
                selectedInstanceId={selectedInstanceId}
                onSelectInstance={setSelectedInstanceId}
                onMoveItemZone={handleMoveItemZone}
                onRotateItem={handleRotateItem}
                onAdjustItemY={handleAdjustItemY}
                onUpdateItemOverride={handleUpdateItemOverride}
                onResetItemOverride={handleResetItemOverride}
                onRemoveItem={handleRemoveItem}
                onAutoPlace={handleAutoPlace}
                autoPlaceMessage={autoPlaceMessage}
              />
            </div>
          </div>
        </aside>

        {/* 右ペイン：3Dビュー／積載判定要約（または詳細タブ内容） */}
        <main className="order-1 flex flex-col gap-2.5 lg:order-2 lg:min-h-0 lg:overflow-hidden">
          {activeTab === "sim" && (
            <>
              <LoadScene3D
                activeZones={activeZones}
                placedItems={placedItems}
                gearMap={gearMap}
                selectedInstanceId={selectedInstanceId}
                onSelectInstance={setSelectedInstanceId}
                onMoveItemPos={handleMoveItemPos}
                onRotateItem={handleRotateItem}
                onAdjustItemY={handleAdjustItemY}
                onAutoPlace={handleAutoPlace}
                rearSeatFolded={config.rearSeatFolded}
                className="lg:min-h-0 lg:flex-1"
                canvasClassName="h-[290px] sm:h-[340px] lg:h-full lg:min-h-[260px] lg:flex-1"
              />
              {compactSummaryCard}
            </>
          )}

          {activeTab === "gear" && (
            <div className="craft-scroll space-y-3 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:pr-1">
              <ZoneStatusTable
                activeZones={activeZones}
                evaluations={evaluations}
                placedItems={placedItems}
                gearMap={gearMap}
                selectedInstanceId={selectedInstanceId}
                onSelectInstance={setSelectedInstanceId}
                onMoveItemZone={handleMoveItemZone}
                onRotateItem={handleRotateItem}
                onAdjustItemY={handleAdjustItemY}
                onRemoveItem={handleRemoveItem}
                onAutoPlace={handleAutoPlace}
                autoPlaceMessage={autoPlaceMessage}
              />
              <ZoneDimensionEditor
                activeZones={activeZones}
                overrides={config.zoneDimensionOverrides}
                onUpdateZoneDim={handleUpdateZoneDim}
                onResetZone={handleResetZone}
                onResetAll={handleResetAllZones}
              />
            </div>
          )}

          {activeTab === "safety" && (
            <div className="craft-scroll space-y-3 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:pr-1">
              <SafetyBanner />
              <SafetyCheckPanel summary={safetySummary} />
              <ZoneStatusTable
                activeZones={activeZones}
                evaluations={evaluations}
                placedItems={placedItems}
                gearMap={gearMap}
                selectedInstanceId={selectedInstanceId}
                onSelectInstance={setSelectedInstanceId}
                onMoveItemZone={handleMoveItemZone}
                onRotateItem={handleRotateItem}
                onAdjustItemY={handleAdjustItemY}
                onRemoveItem={handleRemoveItem}
                onAutoPlace={handleAutoPlace}
                autoPlaceMessage={autoPlaceMessage}
              />
              <ZoneDimensionEditor
                activeZones={activeZones}
                overrides={config.zoneDimensionOverrides}
                onUpdateZoneDim={handleUpdateZoneDim}
                onResetZone={handleResetZone}
                onResetAll={handleResetAllZones}
              />
            </div>
          )}

          {activeTab === "share" && (
            <div className="craft-scroll space-y-3 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:pr-1">
              <ShareExportPanel
                car={selectedCar}
                config={config}
                activeZones={activeZones}
                evaluations={evaluations}
                placedItems={placedItems}
                customGears={customGears}
                gearMap={gearMap}
                safetySummary={safetySummary}
              />
            </div>
          )}
        </main>
      </div>

      {/* スマホ下部固定ナビゲーション */}
      <nav
        className="fixed bottom-0 left-0 right-0 z-30 grid grid-cols-4 border-t-2 border-[var(--rule-strong)] bg-[var(--paper-surface)] lg:hidden"
        aria-label="モバイルナビゲーション"
      >
        {navTabs.map((t) => {
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setActiveTab(t.id);
                window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
              }}
              className={`py-2 text-[11px] font-bold cursor-pointer ${
                active
                  ? "bg-[var(--tag-bg)] text-[var(--ink)]"
                  : "text-[var(--ink-muted)] hover:bg-[var(--paper-header)]"
              }`}
            >
              {t.short}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
