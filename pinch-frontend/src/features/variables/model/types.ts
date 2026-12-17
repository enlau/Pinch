export interface Variable {
  readonly id?: string | undefined
  readonly name: string
  readonly value: string
  readonly enabled?: boolean | undefined
  readonly secret?: boolean | undefined
}
export interface EnvironmentSummary {
  readonly id: string
  readonly name: string
  readonly variables: readonly Variable[]
}
