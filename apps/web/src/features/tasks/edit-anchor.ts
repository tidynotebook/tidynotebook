/** Where a row was when its edit started. */
export type EditAnchor<R> = {
  readonly key: string;
  readonly group: string;
  readonly groupIndex: number;
  readonly index: number;
  readonly row: R;
};

type Groups<R> = readonly (readonly [string, readonly R[]])[];

/** The place of the row with `key` in the groups, or `null`. */
export function editAnchor<R>(
  groups: Groups<R>,
  key: string,
  keyOf: (row: R) => string,
): EditAnchor<R> | null {
  for (const [groupIndex, [group, rows]] of groups.entries()) {
    const index = rows.findIndex((row) => keyOf(row) === key);
    const row = rows[index];
    if (row !== undefined) return { key, group, groupIndex, index, row };
  }
  return null;
}

/**
 * The groups with the edited row kept where its edit started. A sync change
 * can move the task to another group or out of the list; the editor stays in
 * place, with the newest copy of the task when the list still has it, until
 * the person saves or cancels.
 */
export function keepEditedRow<R>(
  groups: Groups<R>,
  anchor: EditAnchor<R> | null,
  keyOf: (row: R) => string,
): Groups<R> {
  if (!anchor) return groups;
  const found = editAnchor(groups, anchor.key, keyOf);
  if (
    found &&
    found.group === anchor.group &&
    found.groupIndex === anchor.groupIndex &&
    found.index === anchor.index
  )
    return groups;
  const row = found?.row ?? anchor.row;
  const rest = groups
    .map(
      ([group, rows]) =>
        [group, rows.filter((item) => keyOf(item) !== anchor.key)] as const,
    )
    .filter(([group, rows]) => rows.length > 0 || group === anchor.group);
  const at = rest.findIndex(([group]) => group === anchor.group);
  if (at < 0) {
    const place = Math.min(anchor.groupIndex, rest.length);
    return [
      ...rest.slice(0, place),
      [anchor.group, [row]],
      ...rest.slice(place),
    ];
  }
  return rest.map(([group, rows]) =>
    group === anchor.group
      ? ([
          group,
          [...rows.slice(0, anchor.index), row, ...rows.slice(anchor.index)],
        ] as const)
      : ([group, rows] as const),
  );
}
