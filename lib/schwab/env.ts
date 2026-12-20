import "server-only";

/**
 * Reads a Schwab setting from the server environment and removes the
 * accidental extras that pasting can add: spaces, line breaks and
 * surrounding quotes. Values are never sent to the browser.
 */
export function cleanSetting(value: string | undefined): string {
  let text = (value ?? "").replace(/[\u200B-\u200D\uFEFF]/g, "").trim();

  if (
    text.length >= 2 &&
    ((text.startsWith('"') && text.endsWith('"')) ||
      (text.startsWith("'") && text.endsWith("'")))
  ) {
    text = text.slice(1, -1).trim();
  }

  return text;
}

export function schwabEnv(
  name:
    | "SCHWAB_APP_KEY"
    | "SCHWAB_APP_SECRET"
    | "SCHWAB_CALLBACK_URL"
    | "SCHWAB_TOKEN_KEY"
    | "SCHWAB_ALLOWED_EMAILS"
    | "SCHWAB_API_BASE"
): string {
  return cleanSetting(process.env[name]);
}

/** True when the stored value had extras that cleanSetting removed. */
export function hadExtras(name: Parameters<typeof schwabEnv>[0]): boolean {
  const raw = process.env[name] ?? "";
  return raw.length > 0 && raw !== schwabEnv(name);
}
