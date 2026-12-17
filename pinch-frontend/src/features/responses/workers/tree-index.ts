import { TREE_PAGE_SIZE, type JsonRow, type TreeCommand } from '../model/json-protocol'
export const escapePointer = (key: string) => key.replace(/~/g, '~0').replace(/\//g, '~1')
const childPath = (parent: string, key: string) => `${parent}/${escapePointer(key)}`
const isContainer = (value: unknown): value is Record<string, unknown> | unknown[] =>
  value !== null && typeof value === 'object'
interface Branch {
  value: Record<string, unknown> | unknown[]
  keys: string[] | null
  count: number
  span: number
  depth: number
  children: Map<number, Branch>
}
const keyAt = (branch: Branch, index: number) => branch.keys?.[index] ?? String(index)
const valueAt = (branch: Branch, index: number): unknown =>
  branch.value[keyAt(branch, index) as keyof typeof branch.value]
// Only expanded containers have an index. Arrays use arithmetic indices, not allocated key lists.
export class TreeIndex {
  private branches = new Map<string, Branch>()
  private keyCount = 0
  notice: string | null = null
  private readonly root: unknown
  constructor(root: unknown) {
    this.root = root
    this.expand('', root, 0)
  }
  private expand(pointer: string, value: unknown, depth: number) {
    if (!isContainer(value) || this.branches.has(pointer)) return
    if (depth >= 64 || this.branches.size >= 128) {
      this.notice =
        'Expansion limit reached (64 levels / 128 containers). Collapse a branch or use the raw body.'
      return
    }
    const keys = Array.isArray(value) ? null : Object.keys(value)
    if (this.keyCount + (keys?.length ?? 0) > 250_000) {
      this.notice =
        'Object-key index budget reached (250,000 keys). Use the raw body for this branch.'
      return
    }
    const branch: Branch = {
      value,
      keys,
      count: keys?.length ?? (value as unknown[]).length,
      span: 1,
      depth,
      children: new Map(),
    }
    this.keyCount += keys?.length ?? 0
    this.branches.set(pointer, branch)
    this.recalculate()
  }
  private recalculate() {
    for (const branch of this.branches.values()) {
      branch.children.clear()
      branch.span = 1 + branch.count
    }
    for (const [pointer, branch] of this.branches) {
      if (!pointer) continue
      const split = pointer.lastIndexOf('/')
      const parent = this.branches.get(pointer.slice(0, split))
      const key = pointer
        .slice(split + 1)
        .replace(/~1/g, '/')
        .replace(/~0/g, '~')
      if (parent) parent.children.set(parent.keys ? parent.keys.indexOf(key) : Number(key), branch)
    }
    for (const branch of [...this.branches.values()].sort((a, b) => b.depth - a.depth))
      for (const child of branch.children.values()) branch.span += child.span - 1
  }
  private collapse(pointer: string) {
    for (const [path, branch] of this.branches)
      if (path === pointer || path.startsWith(`${pointer}/`)) {
        this.keyCount -= branch.keys?.length ?? 0
        this.branches.delete(path)
      }
    this.notice = null
    this.recalculate()
  }
  get total() {
    return this.branches.get('')?.span ?? 1
  }
  page(start: number, count = TREE_PAGE_SIZE): JsonRow[] {
    const rows: JsonRow[] = []
    const end = Math.min(this.total, start + Math.min(count, TREE_PAGE_SIZE))
    const visit = (
      value: unknown,
      pointer: string,
      parent: string | null,
      key: string,
      depth: number,
      position: number,
      setSize: number,
      index: number,
    ) => {
      const branch = this.branches.get(pointer)
      if (index + (branch?.span ?? 1) <= start || index >= end) return
      if (index >= start) {
        if (pointer.length > 4096) throw new Error('JSON Pointer exceeds 4096 characters')
        const kind = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value
        let expandable = false
        if (Array.isArray(value)) expandable = value.length > 0
        else if (isContainer(value)) {
          for (const own in value) {
            if (Object.hasOwn(value, own)) {
              expandable = true
              break
            }
          }
        }
        const preview =
          kind === 'array'
            ? `[${(value as unknown[]).length} items]`
            : kind === 'object'
              ? branch
                ? `{${branch.count} keys}`
                : expandable
                  ? '{…}'
                  : '{}'
              : typeof value === 'string'
                ? JSON.stringify(value.slice(0, 160)) + (value.length > 160 ? '…' : '')
                : String(value)
        rows.push({
          index,
          pointer,
          parent,
          key: key.length > 160 ? `${key.slice(0, 160)}…` : key,
          kind,
          preview,
          depth,
          position,
          setSize,
          expandable,
          expanded: Boolean(branch),
        })
      }
      if (!branch) return
      let childIndex = index + 1
      const expandedIndices = [...branch.children.keys()].sort((a, b) => a - b)
      let expandedCursor = 0
      for (let i = 0; i < branch.count && childIndex < end; i++) {
        while ((expandedIndices[expandedCursor] ?? Infinity) < i) expandedCursor++
        if (childIndex < start && !branch.children.has(i)) {
          const skip = Math.min(
            start - childIndex,
            (expandedIndices[expandedCursor] ?? branch.count) - i,
          )
          if (skip > 0) {
            i += skip
            childIndex += skip
            if (i >= branch.count || childIndex >= end) break
          }
        }
        const childKey = keyAt(branch, i)
        visit(
          valueAt(branch, i),
          childPath(pointer, childKey),
          pointer,
          childKey,
          depth + 1,
          i + 1,
          branch.count,
          childIndex,
        )
        childIndex += branch.children.get(i)?.span ?? 1
      }
    }
    visit(this.root, '', null, '$', 0, 1, 1, 0)
    return rows
  }
  private value(pointer: string): unknown {
    let value: unknown = this.root
    if (!pointer) return value
    for (const part of pointer.slice(1).split('/')) {
      const key = part.replace(/~1/g, '/').replace(/~0/g, '~')
      if (!isContainer(value) || !Object.hasOwn(value, key)) return undefined
      value = value[key as keyof typeof value]
    }
    return value
  }
  private indexOf(pointer: string): number {
    if (!pointer) return 0
    let parent = '',
      index = 0
    for (const part of pointer.slice(1).split('/')) {
      const branch = this.branches.get(parent)
      if (!branch) return index
      const key = part.replace(/~1/g, '/').replace(/~0/g, '~')
      const child = branch.keys ? branch.keys.indexOf(key) : Number(key)
      index += 1 + child
      for (const [i, expanded] of branch.children) if (i < child) index += expanded.span - 1
      parent += `/${part}`
    }
    return index
  }
  command(command: TreeCommand): { start: number; focus: number | null } {
    if (command.type === 'page')
      return {
        start: Math.max(0, Math.min(Math.floor(command.start), this.total - 1)),
        focus: null,
      }
    const row =
      command.type === 'toggle'
        ? this.page(this.indexOf(command.pointer), 1)[0]
        : this.page(command.index, 1)[0]
    if (!row) return { start: 0, focus: 0 }
    let focus = row.index
    const toggle = () =>
      row.expanded
        ? this.collapse(row.pointer)
        : this.expand(row.pointer, this.value(row.pointer), row.depth)
    if (command.type === 'toggle') toggle()
    else
      switch (command.key) {
        case 'ArrowDown':
          focus++
          break
        case 'ArrowUp':
          focus--
          break
        case 'Home':
          focus = 0
          break
        case 'End':
          focus = this.total - 1
          break
        case 'PageDown':
          focus += 12
          break
        case 'PageUp':
          focus -= 12
          break
        case 'ArrowRight':
          if (row.expandable) {
            if (row.expanded) focus++
            else toggle()
          }
          break
        case 'ArrowLeft':
          if (row.expanded) toggle()
          else if (row.parent !== null) focus = this.indexOf(row.parent)
          break
        case 'Enter':
        case ' ':
          if (row.expandable) toggle()
          break
        default:
          if (command.key.length === 1) {
            // Bound type-ahead work; a raw fallback remains available for unrestricted search.
            for (let offset = 1; offset <= Math.min(this.total, 1000); offset++) {
              const candidate = this.page((row.index + offset) % this.total, 1)[0]
              if (candidate?.key.toLocaleLowerCase().startsWith(command.key.toLocaleLowerCase())) {
                focus = candidate.index
                break
              }
            }
          }
      }
    focus = Math.max(0, Math.min(focus, this.total - 1))
    return { start: Math.max(0, focus - 6), focus }
  }
}
