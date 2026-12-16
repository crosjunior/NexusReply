/**
 * Detecção automática de origem de leads recebidos via WhatsApp
 * (Click-to-WhatsApp Ads do Instagram/Meta, referrals ou links wa.me com texto pré-preenchido).
 */

export interface WaReferralInfo {
  sourceUrl?: string | null;
  sourceType?: string | null;
  sourceId?: string | null;
  sourceApp?: string | null;
  headline?: string | null;
  body?: string | null;
  ctwaClid?: string | null;
}

export interface WhatsAppLeadAttribution {
  leadSource: string;
  isAd: boolean;
  tags: string[];
  adReferral?: Record<string, string>;
}

const INSTAGRAM_URL_RE = /(?:instagram\.com|ig\.me|instagr\.am)/i;
const INSTAGRAM_TEXT_RE =
  /(?:\b(?:vi|vim|cheguei)\s+(?:pelo|no|do|da|pela)\s+(?:an[uú]ncio\s+(?:no|do|da)\s+)?instagram\b|\ban[uú]ncio\s+(?:no|do|da)\s+instagram\b|utm_source=instagram|\bvia\s+instagram\b)/i;
const GENERIC_AD_TEXT_RE =
  /(?:\b(?:vi|vim|cheguei)\s+(?:pelo|no|do)\s+an[uú]ncio\b|\bvim\s+da\s+campanha\b|utm_medium=(?:cpc|paid|ads))/i;

function compactReferralMeta(ref?: WaReferralInfo | null): Record<string, string> | undefined {
  if (!ref) return undefined;
  const out: Record<string, string> = {};
  if (ref.sourceType?.trim()) out.source_type = ref.sourceType.trim();
  if (ref.sourceApp?.trim()) out.source_app = ref.sourceApp.trim();
  if (ref.sourceUrl?.trim()) out.source_url = ref.sourceUrl.trim().slice(0, 500);
  if (ref.sourceId?.trim()) out.source_id = ref.sourceId.trim().slice(0, 120);
  if (ref.headline?.trim()) out.headline = ref.headline.trim().slice(0, 240);
  if (ref.body?.trim()) out.body = ref.body.trim().slice(0, 300);
  if (ref.ctwaClid?.trim()) out.ctwa_clid = ref.ctwaClid.trim().slice(0, 240);
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Classifica a origem do lead que chegou no WhatsApp com base no objeto `referral`
 * (Meta Cloud API / Evolution CTWA) e, em fallback, no texto inicial do link `wa.me`.
 */
export function detectWhatsAppLeadAttribution(input: {
  referral?: WaReferralInfo | null;
  text?: string | null;
}): WhatsAppLeadAttribution {
  const ref = input.referral ?? null;
  const text = (input.text ?? "").trim();
  const adMeta = compactReferralMeta(ref);

  if (ref) {
    const isIgUrl = Boolean(ref.sourceUrl && INSTAGRAM_URL_RE.test(ref.sourceUrl));
    const isIgApp = Boolean(ref.sourceApp && /instagram/i.test(ref.sourceApp));
    const isAdRef = Boolean(
      ref.ctwaClid ||
        (ref.sourceType && /ad/i.test(ref.sourceType)) ||
        ref.sourceId ||
        ref.headline,
    );

    if (isIgUrl || isIgApp) {
      return {
        leadSource: "Anúncio Instagram (Meta Ads)",
        isAd: true,
        tags: ["instagram-ads"],
        ...(adMeta ? { adReferral: adMeta } : {}),
      };
    }

    if (isAdRef) {
      return {
        leadSource: "Anúncio (Meta Ads)",
        isAd: true,
        tags: ["meta-ads"],
        ...(adMeta ? { adReferral: adMeta } : {}),
      };
    }
  }

  if (text && INSTAGRAM_TEXT_RE.test(text)) {
    return {
      leadSource: "Anúncio Instagram (Meta Ads)",
      isAd: true,
      tags: ["instagram-ads"],
    };
  }

  if (text && GENERIC_AD_TEXT_RE.test(text)) {
    return {
      leadSource: "Anúncio (Meta Ads)",
      isAd: true,
      tags: ["meta-ads"],
    };
  }

  return {
    leadSource: "WhatsApp",
    isAd: false,
    tags: [],
  };
}
