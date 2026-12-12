import type { SortableTaskList, TaskListSort } from '@tidynotebook/core';
import { Menu, SortIcon, type MenuItem } from '@tidynotebook/ui';

const options = [
  {
    label: 'Deadline',
    first: { sort: 'deadline-asc', label: 'Earliest first' },
    reverse: { sort: 'deadline-desc', label: 'Latest first' },
  },
  {
    label: 'Priority',
    first: { sort: 'priority-asc', label: 'Highest first' },
    reverse: { sort: 'priority-desc', label: 'Lowest first' },
  },
  {
    label: 'Date added',
    first: { sort: 'added-desc', label: 'Newest first' },
    reverse: { sort: 'added-asc', label: 'Oldest first' },
  },
  {
    label: 'Title',
    first: { sort: 'title-asc', label: 'A to Z' },
    reverse: { sort: 'title-desc', label: 'Z to A' },
  },
] as const;

export function TaskSortMenu({
  list,
  sort,
  setSort,
  busy,
}: {
  list: SortableTaskList;
  sort: TaskListSort;
  setSort: (sort: TaskListSort) => void;
  busy: boolean;
}) {
  const available = options.filter(
    (option) => list !== 'inbox' || option.first.sort !== 'deadline-asc',
  );
  const active = available.find(
    ({ first, reverse }) => sort === first.sort || sort === reverse.sort,
  );
  const items: MenuItem[] = [
    {
      id: 'default',
      label: 'Default',
      selected: active === undefined,
      disabled: busy,
      onSelect: () => setSort('default'),
    },
    ...available.map((option) => ({
      id: option.first.sort,
      label: option.label,
      selected: option === active,
      hint:
        option === active
          ? (sort === option.first.sort ? option.first : option.reverse).label
          : undefined,
      disabled: busy,
      onSelect: () => setSort(option === active ? sort : option.first.sort),
    })),
  ];
  if (active) {
    const next = sort === active.first.sort ? active.reverse : active.first;
    items.push({
      id: 'reverse',
      label: 'Reverse order',
      group: 'direction',
      disabled: busy,
      onSelect: () => setSort(next.sort),
    });
  }
  return (
    <Menu
      label="Sort tasks"
      icon={<SortIcon />}
      trigger="toolbar"
      triggerClassName="size-control"
      tooltip="Sort tasks"
      items={items}
    />
  );
}
