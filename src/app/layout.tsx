import type { Metadata, Viewport } from "next";
import { Analytics } from "@vercel/analytics/react";
import "./globals.css";

export const metadata: Metadata = {
  title: "軽キャンプ・ギアナビ｜3D積載シミュレーター",
  description:
    "軽自動車でファミリーキャンプをする人向けの3D積載シミュレーター。寸法・容量は目安で、不明な項目は不明のまま表示します。",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ja">
      <body>
        {children}
        <Analytics />
      </body>
    </html>
  );
}
