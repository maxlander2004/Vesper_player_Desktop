export function shouldAutoRetry(attempts: number, maxAttempts: number): boolean {
  return attempts < maxAttempts;
}

// Exponential backoff for download retries: 1s, 2s, 4s, 8s, 15s, 15s...
export function retryDelay(attempt: number): number {
  const base = 1000;
  const max = 15000;
  return Math.min(max, base * Math.pow(2, Math.max(0, attempt - 1)));
}
