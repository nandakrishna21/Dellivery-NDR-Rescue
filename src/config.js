export const DEFAULT_BRAND_CONFIG = {
  tone: "polite_helpful",
  allowedActions: ["reattempt", "address_update", "prepaid", "rto", "opt_out"],
  languages: ["en", "hinglish", "hi", "ta"],
  reminderEnabled: true,
  maxReminders: 1,
  voiceCallOnNoReply: true,
};

export const BRAND_CONFIGS = {
  "boAt": { tone: "friendly_concise", allowedActions: ["reattempt", "address_update", "prepaid", "rto", "opt_out"], languages: ["en", "hinglish", "hi", "ta"] },
  "Wakefit": { tone: "calm_reassuring", allowedActions: ["reattempt", "address_update", "prepaid", "rto", "opt_out"], languages: ["en", "hinglish", "hi", "ta"] },
  "Lenskart Lite": { tone: "clear_direct", allowedActions: ["reattempt", "address_update", "prepaid", "rto", "opt_out"], languages: ["en", "hinglish", "hi", "ta"] },
  "Mamaearth": { tone: "warm_caring", allowedActions: ["reattempt", "address_update", "prepaid", "rto", "opt_out"], languages: ["en", "hinglish", "hi", "ta"] },
};

export function getBrandConfig(brand) {
  return { ...DEFAULT_BRAND_CONFIG, ...(BRAND_CONFIGS[brand] || {}) };
}

export function actionAllowed(brand, action) {
  const cfg = getBrandConfig(brand);
  return cfg.allowedActions.includes(action);
}

