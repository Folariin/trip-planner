/**
 * Display names: what friends see. The database enforces the same rules
 * (profiles.display_name: 1 to 50 characters, not blank).
 */
export const DISPLAY_NAME_MAX = 50;

export type DisplayNameCheck = { ok: true; name: string } | { ok: false; message: string };

export function checkDisplayName(raw: string): DisplayNameCheck {
  const name = raw.trim();
  if (name.length === 0) return { ok: false, message: "Tell everyone what to call you" };
  // Count characters the way Postgres does (code points), not UTF-16 units.
  if ([...name].length > DISPLAY_NAME_MAX) return { ok: false, message: `Keep it under ${DISPLAY_NAME_MAX} characters` };
  return { ok: true, name };
}
