export function cn(...inputs: Array<string | false | null | undefined>) {
  return inputs.filter(Boolean).join(" ");
}

/** Logs the error's message and code only; error objects can carry row data or URLs. */
export function logError(context: string, error: unknown, details?: Record<string, unknown>) {
  const candidate = (error ?? {}) as { message?: unknown; code?: unknown };

  console.error(`[${context}]`, {
    message: typeof candidate.message === "string" ? candidate.message : "Unknown error",
    ...(typeof candidate.code === "string" ? { code: candidate.code } : {}),
    ...details,
  });
}
