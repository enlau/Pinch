export interface RecoveryJournal {
  read(key: string): string | undefined
  write(key: string, snapshot: string): void
  remove(key: string): void
}

const prefix = 'pinch:workspace-recovery:v1:'

export function createLocalRecoveryJournal(): RecoveryJournal {
  return {
    read(key) {
      return localStorage.getItem(prefix + key) ?? undefined
    },
    write(key, snapshot) {
      localStorage.setItem(prefix + key, snapshot)
    },
    remove(key) {
      localStorage.removeItem(prefix + key)
    },
  }
}
