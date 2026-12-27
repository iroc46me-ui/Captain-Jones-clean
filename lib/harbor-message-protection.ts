// Server-side screening for both the initial inquiry and every reply.
// Keep original message text for allowed messages; normalize only for detection.
const outsidePaymentPatterns = [
  /pay\s+me\s+(directly|outside)/i,
  /avoid\s+(the\s+)?(website|platform|harbor)\s+fees?/i,
  /send\s+(me\s+)?money\s+(through|via|on)\s+(venmo|paypal|cash\s?app|zelle)/i,
  /buy\s+(it\s+)?(from\s+me\s+)?outside\s+(the\s+)?(website|platform|harbor)/i,
  /\b(?:pay|send\s+(?:me\s+)?(?:the\s+)?(?:money|payment))\s+(?:(?:me|us)\s+)?(?:by|with|via|through|on|using)\s+(?:venmo|paypal|cash\s?app|zelle|apple\s+cash)\b/i,
  /\b(?:pay|buy|purchase|deal|settle)\s+(?:(?:me|us|it|this|the\s+item)\s+)?(?:off[\s-]?site|off[\s-]?platform|outside\s+(?:djjt|(?:the\s+)?harbor))\b/i,
  /\b(?:skip|bypass|avoid)\s+(?:the\s+)?(?:djjt|harbor|marketplace|platform|website)\s+(?:fee[s]?|checkout|payment(?:\s+system)?)\b/i,
];

const emailPattern = /[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/i;
const writtenEmailPattern = /\b[a-z0-9._%+-]+\s*(?:\[\s*at\s*\]|\(\s*at\s*\)|\s+at\s+)\s*[a-z0-9-]+(?:\s*(?:\[\s*dot\s*\]|\(\s*dot\s*\)|\s+dot\s+|\.)\s*[a-z0-9-]+)+\b/i;
// A US/Canada 10-digit phone number (optionally with country code).
// Boundaries exclude longer tracking numbers and alphanumeric part numbers.
const phonePattern = /(?<![a-zA-Z0-9])(?:\+?1[\s.-]*)?(?:\([2-9]\d{2}\)|[2-9]\d{2})[\s.-]*[2-9]\d{2}[\s.-]*\d{4}(?![a-zA-Z0-9])/u;
const paymentOrSocialLinkPattern = /(?:^|[^a-z0-9.\-])(?:https?:\/\/)?(?:[a-z0-9-]+\.)*(?:paypal\.me|paypal\.com|venmo\.com|cash\.app|zellepay\.com|stripe\.com|square\.link|square\.site|wa\.me|whatsapp\.com|t\.me|telegram\.me|telegram\.org|m\.me|messenger\.com|facebook\.com|fb\.com|instagram\.com|signal\.me|discord\.gg|discord\.com)(?=$|[\s\/?#.,!;:)])/iu;
const outsideContactPattern = /\b(?:contact|message|text|call|email|dm|reach|find|add)\s+(?:me|us)\s+(?:on|via|through|at|using)\s+(?:whatsapp|telegram|signal|facebook|instagram|messenger|discord|snapchat|(?:my\s+)?(?:personal\s+)?(?:email|phone|number))\b/i;

function screeningText(value: string): string {
  return value.normalize("NFKC").replace(/[\u200B-\u200D\u2060\uFEFF]/g, "").trim();
}

export function checkHarborMessage(message: string): boolean {
  const value = screeningText(message);
  return (
    emailPattern.test(value) ||
    writtenEmailPattern.test(value) ||
    phonePattern.test(value) ||
    paymentOrSocialLinkPattern.test(value) ||
    outsideContactPattern.test(value) ||
    outsidePaymentPatterns.some((pattern) => pattern.test(value))
  );
}

/** Do not turn an account email into a contact address in the conversation UI. */
export function harborBuyerDisplayName(name: unknown): string {
  if (typeof name !== "string") return "Harbor Buyer";
  const value = name.trim();
  if (!value || checkHarborMessage(value)) return "Harbor Buyer";
  return value;
}
