const key = 'barista.voice.retryAt';
const day = 86_400_000;
let retryAt = 0;

export function rememberVoiceCooldown(ms: number = 900_000) {
  const delay = Number.isFinite(ms) && ms > 0 ? Math.min(day, ms) : 900_000;
  retryAt = Math.max(retryAt, Date.now() + delay);
  try { window.localStorage.setItem(key, String(retryAt)); } catch {}
}

export function voiceCoolingDown() {
  const now = Date.now();
  try {
    const stored = Number(window.localStorage.getItem(key));
    if (stored > now && stored <= now + day) retryAt = Math.max(retryAt, stored);
  } catch {}
  return retryAt > now && retryAt <= now + day;
}
