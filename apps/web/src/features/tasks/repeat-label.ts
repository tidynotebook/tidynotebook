import type { RepeatRule } from '@tidynotebook/core';

const weekdayNames = [
  '',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

export function repeatLabel(rule: RepeatRule, compact = false) {
  const { pattern, interval } = rule;
  const period = interval === 1 ? '' : ' every ' + interval + ' ';
  switch (pattern.frequency) {
    case 'daily':
      return interval === 1 ? 'Daily' : 'Every ' + interval + ' days';
    case 'weekdays':
      return interval === 1 ? 'Weekdays' : 'Weekdays' + period + 'weeks';
    case 'weekly':
      return (
        pattern.weekdays.map((d) => weekdayNames[d]).join(', ') +
        (interval === 1 ? '' : period + 'weeks')
      );
    case 'monthly': {
      const on = pattern.on;
      if (compact && interval === 1 && 'ordinal' in on)
        return (
          (on.ordinal === 'last'
            ? 'Last'
            : ['', '1st', '2nd', '3rd', '4th'][on.ordinal]) +
          ' ' +
          weekdayNames[on.weekday]
        );
      const day =
        'day' in on
          ? on.day === 'last'
            ? 'Last day'
            : 'Day ' + on.day
          : (on.ordinal === 'last'
              ? 'Last'
              : ['', 'First', 'Second', 'Third', 'Fourth'][on.ordinal]) +
            ' ' +
            weekdayNames[on.weekday];
      return day + (interval === 1 ? ' of each month' : period + 'months');
    }
    case 'yearly':
      return interval === 1 ? 'Yearly' : 'Every ' + interval + ' years';
  }
}
