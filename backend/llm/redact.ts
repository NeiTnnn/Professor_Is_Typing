const keyPattern = /\bsk-[A-Za-z0-9_-]{12,}/g

export function redactText(value: string, secrets: string[]) {
  for (const secret of secrets) if (secret) value = value.replaceAll(secret, '[REDACTED]')
  return value.replace(keyPattern, '[REDACTED]')
}

export function stringifySafe(value: unknown, secrets: string[]) {
  return redactText(JSON.stringify(value, (_, item: unknown) => typeof item === 'string' ? redactText(item, secrets) : item), secrets)
}

export function sanitize<T>(value: T, secrets: string[]): T {
  return JSON.parse(stringifySafe(value, secrets)) as T
}

export function hasCredential(value: unknown, secrets: string[]) {
  return JSON.stringify(value) !== stringifySafe(value, secrets)
}

