export interface ResolvedRakutenLink {
  /** 表示に使うURL。リンク未設定または不正URL時は null（画面では非表示にする） */
  url: string | null;
  /** アフィリエイト変換済みURL（または既に楽天アフィリエイトURL）かどうか */
  isAffiliate: boolean;
  /** PR表記が必要かどうか（アフィリエイトリンクがある場合のみ true） */
  isPr: boolean;
}

const RAKUTEN_AFFILIATE_HOST = "hb.afl.rakuten.co.jp";
const SAFE_AFFILIATE_ID_RE = /^[a-zA-Z0-9._-]+$/;

/**
 * 環境変数 NEXT_PUBLIC_RAKUTEN_AFFILIATE_ID から楽天アフィリエイトIDを取得する。
 * 未設定・空文字・不正形式の場合は null を返す。
 */
export function getRakutenAffiliateId(override?: string | null): string | null {
  const raw =
    override !== undefined
      ? override
      : typeof process !== "undefined"
        ? process.env.NEXT_PUBLIC_RAKUTEN_AFFILIATE_ID
        : undefined;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || !SAFE_AFFILIATE_ID_RE.test(trimmed)) return null;
  return trimmed;
}

function isRakutenHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === "rakuten.co.jp" || lower.endsWith(".rakuten.co.jp");
}

/**
 * ギアの楽天商品URLを表示時にアフィリエイトID付きURLへ自動変換する。
 *
 * - rawUrl が null / 空文字 / 不正URL / 非楽天ドメイン の場合は url: null（UI非表示）
 * - アフィリエイトIDが環境変数に設定されている場合のみ hb.afl.rakuten.co.jp 形式へ変換し isPr: true
 * - 既に hb.afl.rakuten.co.jp のURLは二重変換せず isPr: true
 * - ID未設定時は通常の楽天商品URLをそのまま返し isPr: false（PR表記なし）
 */
export function resolveRakutenAffiliateLink(
  rawUrl: string | null | undefined,
  affiliateIdOverride?: string | null,
): ResolvedRakutenLink {
  if (!rawUrl || typeof rawUrl !== "string") {
    return { url: null, isAffiliate: false, isPr: false };
  }

  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { url: null, isAffiliate: false, isPr: false };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { url: null, isAffiliate: false, isPr: false };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { url: null, isAffiliate: false, isPr: false };
  }

  if (!isRakutenHostname(parsed.hostname)) {
    return { url: null, isAffiliate: false, isPr: false };
  }

  // 既に楽天アフィリエイトリンクの場合は二重変換しない
  if (parsed.hostname.toLowerCase() === RAKUTEN_AFFILIATE_HOST) {
    return {
      url: parsed.toString(),
      isAffiliate: true,
      isPr: true,
    };
  }

  const affiliateId = getRakutenAffiliateId(affiliateIdOverride);
  if (!affiliateId) {
    return {
      url: parsed.toString(),
      isAffiliate: false,
      isPr: false,
    };
  }

  const target = encodeURIComponent(parsed.toString());
  const converted = `https://${RAKUTEN_AFFILIATE_HOST}/ichiba/${encodeURIComponent(affiliateId)}/?pc=${target}`;

  return {
    url: converted,
    isAffiliate: true,
    isPr: true,
  };
}
