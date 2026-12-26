/** Resolves a `next` parameter, falling back to /chat for anything outside this origin. */
export function getSafeRedirectUrl(next: string | null, origin: string): URL {
  const fallback = new URL("/chat", origin);

  if (!next?.startsWith("/")) {
    return fallback;
  }

  // Resolving first catches "//host", "/\host" and embedded tab or newline tricks.
  const target = new URL(next, origin);

  return target.origin === fallback.origin ? target : fallback;
}
