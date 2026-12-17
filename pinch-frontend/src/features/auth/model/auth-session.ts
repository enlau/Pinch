const tokenKey = 'pinch:auth-token:v1'
const userKey = 'pinch:auth-user:v1'

export const authSession = {
  read(): string | null {
    try {
      return sessionStorage.getItem(tokenKey)
    } catch {
      return null
    }
  },
  write(token: string): void {
    try {
      sessionStorage.setItem(tokenKey, token)
    } catch {
      // The in-memory bearer remains usable until this browser tab closes.
    }
  },
  readUser(): string | null {
    try {
      return sessionStorage.getItem(userKey)
    } catch {
      return null
    }
  },
  writeUser(userId: string): void {
    try {
      sessionStorage.setItem(userKey, userId)
    } catch {
      /* The session remains in memory. */
    }
  },
  clear(): void {
    try {
      sessionStorage.removeItem(tokenKey)
      sessionStorage.removeItem(userKey)
    } catch {
      // An inaccessible browser store cannot retain a new token.
    }
  },
}
