"use client";

import { useMemo, useState } from "react";
import {
  ActiveZoneState,
  CarPreset,
  GearItem,
  PlacedItem,
  SimulatorConfig,
  ZoneEvaluation,
} from "@/lib/types";
import { SafetySummary } from "@/lib/safety";
import {
  buildShareUrl,
  LONG_URL_WARN_LENGTH,
  SHARE_QUERY_PARAM,
} from "@/lib/share-url";
import { buildLoadingListText } from "@/lib/export-text";

interface ShareExportPanelProps {
  car: CarPreset | null;
  config: SimulatorConfig;
  activeZones: ActiveZoneState[];
  evaluations: ZoneEvaluation[];
  placedItems: PlacedItem[];
  customGears: GearItem[];
  gearMap: Map<string, GearItem>;
  safetySummary: SafetySummary;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // フォールバックへ
  }

  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.left = "-9999px";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export default function ShareExportPanel({
  car,
  config,
  activeZones,
  evaluations,
  placedItems,
  customGears,
  gearMap,
  safetySummary,
}: ShareExportPanelProps) {
  const [showUrl, setShowUrl] = useState<boolean>(false);
  const [urlStatus, setUrlStatus] = useState<string | null>(null);
  const [includeUrlInText, setIncludeUrlInText] = useState<boolean>(false);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);

  const liveShareUrl = useMemo(() => {
    if ((!showUrl && !includeUrlInText) || typeof window === "undefined") {
      return "";
    }
    return buildShareUrl(window.location.href, {
      carId: car?.id ?? "",
      config,
      placedItems,
      customGears,
    });
  }, [showUrl, includeUrlInText, car, config, placedItems, customGears]);

  const exportResult = useMemo(
    () =>
      buildLoadingListText({
        car,
        config,
        activeZones,
        evaluations,
        placedItems,
        gearMap,
        safetySummary,
        shareUrl: includeUrlInText && liveShareUrl ? liveShareUrl : null,
      }),
    [
      car,
      config,
      activeZones,
      evaluations,
      placedItems,
      gearMap,
      safetySummary,
      includeUrlInText,
      liveShareUrl,
    ],
  );

  const syncBrowserUrl = (nextUrl: string) => {
    try {
      const parsed = new URL(nextUrl);
      const param = parsed.searchParams.get(SHARE_QUERY_PARAM);
      if (param) {
        window.history.replaceState(null, "", `${parsed.pathname}${parsed.search}${parsed.hash}`);
      }
    } catch {
      // アドレスバー更新失敗は無視し、生成URL自体はそのまま利用可能にする
    }
  };

  const handleGenerateAndCopyUrl = async () => {
    setCopyStatus(null);
    const nextUrl = buildShareUrl(window.location.href, {
      carId: car?.id ?? "",
      config,
      placedItems,
      customGears,
    });
    setShowUrl(true);
    syncBrowserUrl(nextUrl);
    const ok = await copyTextToClipboard(nextUrl);
    if (ok) {
      setUrlStatus("共有URLを作成してコピーしました。");
    } else {
      setUrlStatus("共有URLを作成しました。自動コピーできなかったため下の欄から手動コピーしてください。");
    }
  };

  const handleClearUrlParam = () => {
    setShowUrl(false);
    setIncludeUrlInText(false);
    setUrlStatus("アドレスバーの共有パラメータを解除しました。");
    try {
      const parsed = new URL(window.location.href);
      parsed.searchParams.delete(SHARE_QUERY_PARAM);
      window.history.replaceState(null, "", `${parsed.pathname}${parsed.search}${parsed.hash}`);
    } catch {
      // 無視
    }
  };

  const handleToggleIncludeUrl = (checked: boolean) => {
    setIncludeUrlInText(checked);
    if (checked) {
      const nextUrl = buildShareUrl(window.location.href, {
        carId: car?.id ?? "",
        config,
        placedItems,
        customGears,
      });
      syncBrowserUrl(nextUrl);
    }
  };

  const handleCopyListText = async () => {
    setUrlStatus(null);
    const ok = await copyTextToClipboard(exportResult.text);
    if (ok) {
      setCopyStatus("積載リストのテキストをコピーしました。");
    } else {
      setCopyStatus("自動コピーに失敗しました。下のテキスト欄を選択してコピーしてください。");
    }
  };

  return (
    <section className="paper-sheet p-3" aria-label="共有・テキスト出力">
      <div className="border-b border-[var(--rule)] pb-1.5">
        <h2 className="text-sm font-bold">4. 結果共有・積載リスト出力</h2>
        <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
          配置状態はURLだけで共有できます（サーバー保存なし）。出力テキストには「不明」「補完寸法」「目安」の注記を含みます。
        </p>
      </div>

      {/* URL共有 */}
      <div className="mt-2.5 space-y-2 border-b border-[var(--rule)] pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="paper-btn paper-btn-primary text-xs"
            onClick={handleGenerateAndCopyUrl}
          >
            共有URLを作成・コピー
          </button>
          {showUrl && (
            <button
              type="button"
              className="paper-btn text-xs"
              onClick={handleClearUrlParam}
            >
              URLパラメータをクリア
            </button>
          )}
        </div>

        {showUrl && liveShareUrl && (
          <div className="space-y-1">
            <label className="block text-[11px] text-[var(--ink-muted)]" htmlFor="share-url-output">
              共有URL（{liveShareUrl.length.toLocaleString("ja-JP")} 文字）
            </label>
            <input
              id="share-url-output"
              type="text"
              readOnly
              className="paper-input w-full text-xs tabular-nums"
              value={liveShareUrl}
              onFocus={(e) => e.currentTarget.select()}
            />
            {liveShareUrl.length > LONG_URL_WARN_LENGTH && (
              <p className="text-[11px] text-[var(--warn-text)]">
                ※ URLが長いため（{LONG_URL_WARN_LENGTH}文字超）、一部アプリでは末尾が切れる場合があります。テキスト出力と併用してください。
              </p>
            )}
          </div>
        )}

        {urlStatus && <p className="text-xs text-[var(--accent)]">{urlStatus}</p>}
      </div>

      {/* テキスト出力 */}
      <div className="mt-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="text-xs font-bold">積載リスト（テキスト形式）</h3>
            <label className="flex cursor-pointer items-center gap-1.5 text-xs">
              <input
                type="checkbox"
                checked={includeUrlInText}
                onChange={(e) => handleToggleIncludeUrl(e.target.checked)}
              />
              <span>共有URLを含める</span>
            </label>
          </div>
          <button
            type="button"
            className="paper-btn text-xs"
            onClick={handleCopyListText}
          >
            テキストをコピー
          </button>
        </div>

        {copyStatus && <p className="text-xs text-[var(--accent)]">{copyStatus}</p>}

        <textarea
          aria-label="積載リストのテキスト出力"
          readOnly
          rows={12}
          className="paper-input w-full resize-y font-mono text-[11px] leading-relaxed"
          value={exportResult.text}
          onFocus={(e) => e.currentTarget.select()}
        />

        {exportResult.hasAffiliateLinks && (
          <p className="text-[11px] text-[var(--ink-muted)]">
            ※ 出力テキストに含まれる商品リンクの一部はアフィリエイト広告（PR）です。
          </p>
        )}
      </div>
    </section>
  );
}
