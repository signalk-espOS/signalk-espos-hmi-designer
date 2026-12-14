/** One SignalK path of this vessel, as the self tree showed it when the
 *  designer loaded it. Description, display name, units and whether it
 *  takes a PUT come from the leaf's meta; all of it, the value too, is a
 *  snapshot, not live. */
export interface PathInfo {
  path: string
  description?: string
  displayName?: string
  units?: string
  value?: unknown
  /** A plugin takes PUTs on it (`meta.supportsPut`), so a toggle,
   *  button or slider can switch it. */
  writable?: boolean
  /** Only announced by a PUT handler, with no value in the tree yet.
   *  Offered in the picker, but not a known leaf for bind resolution:
   *  a branch like this must not turn a typed path below it into an
   *  object-field bind. */
  announced?: boolean
}

/** Walks GET /signalk/v1/api/vessels/self into one entry per leaf, sorted
 *  by path. A leaf is an object with `value` (or `values`) and
 *  `timestamp`; its internals are not paths. */
export function collectPathInfo(tree: unknown): PathInfo[] {
  const out: PathInfo[] = []
  const walk = (prefix: string, node: unknown): void => {
    if (typeof node !== 'object' || node === null) return
    const obj = node as Record<string, unknown>
    const meta =
      typeof obj.meta === 'object' && obj.meta !== null
        ? (obj.meta as Record<string, unknown>)
        : undefined
    const isLeaf = ('value' in obj || 'values' in obj) && 'timestamp' in obj
    // A PUT handler announces its path before anything publishes a
    // value there, and a switch with no value yet is still switchable.
    if (prefix && (isLeaf || meta?.supportsPut === true)) {
      const info: PathInfo = { path: prefix }
      if (meta) {
        if (typeof meta.description === 'string' && meta.description)
          info.description = meta.description
        if (typeof meta.displayName === 'string' && meta.displayName)
          info.displayName = meta.displayName
        if (typeof meta.units === 'string' && meta.units)
          info.units = meta.units
        if (meta.supportsPut === true) info.writable = true
      }
      if ('value' in obj) info.value = obj.value
      if (!isLeaf) info.announced = true
      out.push(info)
    }
    if (isLeaf) return
    for (const [k, v] of Object.entries(obj)) {
      if (k === 'meta') continue
      walk(prefix ? `${prefix}.${k}` : k, v)
    }
  }
  walk('', tree)
  out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  return out
}

/** The first path segment, which SignalK uses as the subject area
 *  (electrical, tanks, navigation, ...). */
export function pathGroup(path: string): string {
  const dot = path.indexOf('.')
  return dot < 0 ? path : path.slice(0, dot)
}

/** Subject areas present in `infos`, most populated first. */
export function pathGroups(infos: readonly PathInfo[]): string[] {
  const counts = new Map<string, number>()
  for (const i of infos) {
    const g = pathGroup(i.path)
    counts.set(g, (counts.get(g) ?? 0) + 1)
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .map(([g]) => g)
}

/** The picker's filter for paths that take a PUT, beside the subject
 *  areas; no Signal K path starts with a space. */
export const WRITABLE_GROUP = ' writable'

/** Entries matching every whitespace-separated word of `query` in their
 *  path, name or description, case-insensitive, optionally limited to
 *  one subject area or to writable paths. A path that starts with the
 *  query ranks first; with `writableFirst`, writable paths rank before
 *  the rest within that. */
export function searchPaths(
  infos: readonly PathInfo[],
  query: string,
  group?: string,
  writableFirst = false
): PathInfo[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const q = query.trim().toLowerCase()
  const hits = infos.filter((i) => {
    if (group === WRITABLE_GROUP) {
      if (!i.writable) return false
    } else if (group && pathGroup(i.path) !== group) return false
    if (words.length === 0) return true
    const hay =
      `${i.path} ${i.displayName ?? ''} ${i.description ?? ''}`.toLowerCase()
    return words.every((w) => hay.includes(w))
  })
  const rank = (i: PathInfo): number =>
    (q && i.path.toLowerCase().startsWith(q) ? 0 : 2) +
    (writableFirst && i.writable ? 0 : 1)
  // Array.prototype.sort is stable, so the path order stays within a rank.
  return hits
    .map((i) => ({ i, r: rank(i) }))
    .sort((a, b) => a.r - b.r)
    .map(({ i }) => i)
}

/** A short reading of a raw SignalK value for the picker: numbers keep
 *  at most three decimals, objects and long strings are elided. */
export function formatPathValue(value: unknown, units?: string): string {
  if (value === undefined) return ''
  if (value === null) return '–'
  const unit = units ? ` ${units}` : ''
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return String(value)
    const rounded = Math.round(value * 1000) / 1000
    return `${rounded}${unit}`
  }
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (typeof value === 'string') {
    return value.length > 24 ? `${value.slice(0, 23)}…` : value
  }
  return '{…}'
}
