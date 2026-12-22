export function validateSellerApplication(value: unknown) {
  if (!value || typeof value !== "object") throw new Error("Invalid application.");
  const body = value as Record<string, unknown>;
  function field(key: string, max: number, required = true) {
    const raw = body[key];
    if (raw == null && !required) return "";
    if (typeof raw !== "string") throw new Error("Invalid application field.");
    const text = raw.trim();
    if ((required && !text) || text.length > max) throw new Error("Please check the required fields and length limits.");
    return text;
  }
  return {
    sellerName: field("sellerName", 100),
    primaryItems: field("primaryItems", 200),
    website: field("website", 300, false),
    story: field("story", 2000),
  };
}
export function isHarborAdmin(userId: string | null | undefined, configuredIds: string | undefined) {
  return !!userId && (configuredIds ?? "").split(",").map(id => id.trim()).filter(Boolean).includes(userId);
}
