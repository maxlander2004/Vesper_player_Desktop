export function shouldAutoRetry(attempts: number, maxAttempts: number): boolean {
  return attempts < maxAttempts;
}