const priorityStyles = {
  1: 'bg-danger',
  2: 'bg-priority-two',
  3: 'bg-info',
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
        'inline-block h-priority-mark w-priority-mark shrink-0 rounded-full ' +
        priorityStyles[priority]
      }
    />
  );
}
