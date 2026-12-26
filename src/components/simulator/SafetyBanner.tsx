"use client";

export default function SafetyBanner() {
  return (
    <section
      className="paper-notice-warn px-3 py-2.5 text-xs leading-relaxed"
      aria-label="必須安全表記"
    >
      <p className="font-bold">積載時の安全確認（必読）</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-4">
        <li>寸法・容量は公開スペックに基づく目安です。実際の積載は現車で確認してください。</li>
        <li>ルーフ積載は車両・キャリア双方の耐荷重を必ず守ってください。</li>
        <li>パンク修理キット等を下ろす床下運用は、JAF等のロードサービス加入前提・自己責任です。</li>
        <li>運転席・助手席の視界およびエアバッグ展開を妨げる配置は行わないでください。</li>
      </ul>
    </section>
  );
}
