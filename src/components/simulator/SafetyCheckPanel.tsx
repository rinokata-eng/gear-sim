"use client";

import { SafetySummary } from "@/lib/safety";

interface SafetyCheckPanelProps {
  summary: SafetySummary;
}

export default function SafetyCheckPanel({ summary }: SafetyCheckPanelProps) {
  return (
    <section className="paper-sheet p-3" aria-label="詳細安全チェック">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--rule)] pb-1.5">
        <h2 className="text-sm font-bold">安全チェック結果（耐荷重・後方視界・重心偏り）</h2>
        <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
          {summary.centerOfGravityNote}
        </span>
      </div>

      <div className="mt-2 grid grid-cols-2 gap-2 text-xs tabular-nums sm:grid-cols-4">
        <div className="border border-[var(--rule)] bg-[var(--paper-bg)] p-1.5">
          <span className="block text-[10px] text-[var(--ink-muted)]">低位置の重量</span>
          <strong className="text-sm">{summary.weightByVertical.lowKg} kg</strong>
        </div>
        <div className="border border-[var(--rule)] bg-[var(--paper-bg)] p-1.5">
          <span className="block text-[10px] text-[var(--ink-muted)]">上段・シート・ルーフ</span>
          <strong className="text-sm">{summary.weightByVertical.highKg} kg</strong>
        </div>
        <div className="border border-[var(--rule)] bg-[var(--paper-bg)] p-1.5">
          <span className="block text-[10px] text-[var(--ink-muted)]">前・中央寄り</span>
          <strong className="text-sm">{summary.weightByFrontRear.frontKg} kg</strong>
        </div>
        <div className="border border-[var(--rule)] bg-[var(--paper-bg)] p-1.5">
          <span className="block text-[10px] text-[var(--ink-muted)]">後方寄り</span>
          <strong className="text-sm">{summary.weightByFrontRear.rearKg} kg</strong>
        </div>
      </div>

      {summary.findings.length === 0 ? (
        <p className="mt-2 text-xs text-[var(--accent)]">
          現在の配置で検出された追加警告はありません（実車での最終確認は必須です）。
        </p>
      ) : (
        <ul className="mt-2 space-y-1.5 text-xs">
          {summary.findings.map((f) => {
            const cls =
              f.severity === "danger"
                ? "paper-notice-danger"
                : f.severity === "warn"
                  ? "paper-notice-warn"
                  : "border border-[var(--rule)] bg-[var(--paper-bg)] text-[var(--ink)]";
            const badge =
              f.severity === "danger" ? "警告" : f.severity === "warn" ? "注意" : "案内";
            return (
              <li key={f.id} className={`${cls} p-2 leading-relaxed`}>
                <p className="font-bold">
                  [{badge}] {f.title}
                </p>
                <p className="mt-0.5 text-[11px]">{f.detail}</p>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
