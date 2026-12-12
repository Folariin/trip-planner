/**
 * Display names: what friends see.
 *
 * The app and the database apply the same rules:
 * - Whitespace at either end is removed. That includes tabs, newlines, Unicode spaces and
 *   zero-width spaces (NAME_TRIM_CHARS). The database trims with the same set in a trigger
 *   (migration 20261212020000), whichever way a name arrives.
 * - What's left must be 1 to 50 characters. Characters are counted as code points, the way
 *   Postgres counts them, so an emoji counts once.
 */
export const DISPLAY_NAME_MAX = 50;

/**
 * Removed from both ends of a name. JavaScript's whitespace (what String.prototype.trim removes)
 * plus U+0085 (next line), U+200B (zero-width space) and U+2060 (word joiner). The database
 * migration lists exactly these; an integration test checks each one against the database.
 */
export const NAME_TRIM_CHARS =
  "\u0009\u000A\u000B\u000C\u000D \u0085  " +
  "           ​" +
  "    ⁠　﻿";

/**
 * The longest a name field accepts as typed, in UTF-16 units (what `maxLength` counts). Generous
 * on purpose: 50 code points can take 100 units, plus whitespace that gets trimmed. The real
 * limit is checked by checkDisplayName.
 */
export const DISPLAY_NAME_INPUT_MAX = 200;

const escaped = [...NAME_TRIM_CHARS].map((c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`).join("");
const ENDS = new RegExp(`^[${escaped}]+|[${escaped}]+$`, "g");

export function trimName(raw: string): string {
  return raw.replace(ENDS, "");
}

export type DisplayNameCheck = { ok: true; name: string } | { ok: false; message: string };

export function checkDisplayName(raw: string): DisplayNameCheck {
  const name = trimName(raw);
  if (name.length === 0) return { ok: false, message: "Tell everyone what to call you" };
  if ([...name].length > DISPLAY_NAME_MAX) return { ok: false, message: `Keep it under ${DISPLAY_NAME_MAX} characters` };
  return { ok: true, name };
}
