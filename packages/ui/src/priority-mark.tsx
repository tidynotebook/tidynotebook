const priorityStyles = {
  1: 'bg-danger',
  2: 'bg-priority-two',
  3: 'bg-priority-three',
  4: 'border border-current text-edge',
};

export function PriorityMark({
  priority,
}: {
  priority: keyof typeof priorityStyles;
}) {
  return (
    <span
      aria-hidden="true"
      className={
        'inline-block h-3 w-1 shrink-0 rounded-full ' + priorityStyles[priority]
      }
    />
  );
}
