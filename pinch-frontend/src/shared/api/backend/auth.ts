export interface TokenAuth {
  getToken(): string | null
  setToken(token: string): void
  clear(): void
}

// An instance belongs to one provider session. Never put this in storage or devtools.
export function createTokenAuth(): TokenAuth {
  let token: string | null = null
  return {
    getToken: () => token,
    setToken(value) {
      const next = value.trim()
      if (!next || /[\r\n\s]/.test(next))
        throw new Error('Provide a non-empty bearer token without whitespace.')
      token = next
    },
    clear() {
      token = null
    },
  }
}
