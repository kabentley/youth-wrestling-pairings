export const ACTING_AS_HINT_COOKIE = "icwl_acting_as";

export function hasActingAsHintCookie(cookieString: string): boolean {
  if (!cookieString) return false;
  const target = `${ACTING_AS_HINT_COOKIE}=1`;
  return cookieString.split(";").some((part) => part.trim() === target);
}

export function setActingAsHintCookieInBrowser(): void {
  if (typeof document === "undefined") return;
  const secure = typeof window !== "undefined" && window.location.protocol === "https:" ? "; secure" : "";
  document.cookie = `${ACTING_AS_HINT_COOKIE}=1; path=/; samesite=lax${secure}`;
}

export function clearActingAsHintCookieInBrowser(): void {
  if (typeof document === "undefined") return;
  const secure = typeof window !== "undefined" && window.location.protocol === "https:" ? "; secure" : "";
  document.cookie = `${ACTING_AS_HINT_COOKIE}=; path=/; max-age=0; samesite=lax${secure}`;
}
