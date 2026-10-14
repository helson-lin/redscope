/**
 * 把条目按列分组，保持条目原顺序。
 * @param items 条目列表。
 * @param keys 列的 key（决定返回对象包含哪些列，没有条目的列为空数组）。
 * @param columnOf 返回条目所在列的 key；不在 keys 中的条目被丢弃。
 * @returns 以列 key 为键的条目数组。
 */
export function groupIntoColumns<T, K extends string>(items: T[], keys: readonly K[], columnOf: (item: T) => K): Record<K, T[]> {
  const groups = Object.fromEntries(keys.map((key) => [key, [] as T[]])) as Record<K, T[]>
  for (const item of items) groups[columnOf(item)]?.push(item)
  return groups
}
