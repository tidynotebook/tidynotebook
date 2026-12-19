import { useId, useRef, useState } from 'react';
import {
  isRepeatRule,
  monthlyWeekdayOf,
  parseCalendarDate,
  type Weekday,
} from '@tidynotebook/core';
import type { TaskRepeat } from '@tidynotebook/api-client';
import {
  Button,
  RepeatIcon,
  ChoiceRow,
  Picker,
  Inline,
  SelectField,
  Stack,
  fieldClassName,
} from '@tidynotebook/ui';

import { repeatLabel } from './repeat-label.ts';
import { moveTaskChoiceFocus } from './task-choice-focus.ts';

const days = [
  [1, 'Monday'],
  [2, 'Tuesday'],
  [3, 'Wednesday'],
  [4, 'Thursday'],
  [5, 'Friday'],
  [6, 'Saturday'],
  [7, 'Sunday'],
] as const;
const ordinals = [
  [1, 'First'],
  [2, 'Second'],
  [3, 'Third'],
  [4, 'Fourth'],
  ['last', 'Last'],
] as const;

function repeatPreset(rule: TaskRepeat | null, date: string): string | null {
  if (!rule) return '';
  const anchor = parseCalendarDate(date);
  if (!anchor || rule.interval !== 1 || rule.until !== undefined) return null;
  const { pattern } = rule;
  const { weekday, ordinal } = monthlyWeekdayOf(anchor);
  switch (pattern.frequency) {
    case 'weekly':
      return pattern.weekdays.length === 1 && pattern.weekdays[0] === weekday
        ? 'weekly'
        : null;
    case 'monthly':
      return 'ordinal' in pattern.on
        ? pattern.on.ordinal === ordinal && pattern.on.weekday === weekday
          ? 'monthlyWeekday'
          : null
        : pattern.on.day === anchor.day
          ? 'monthly'
          : null;
    case 'yearly':
      return pattern.month === anchor.month && pattern.day === anchor.day
        ? 'yearly'
        : null;
    default:
      return pattern.frequency;
  }
}

export function RepeatFields({
  rule,
  date,
  change,
  choose = change,
  custom,
  setCustom,
}: {
  rule: TaskRepeat | null;
  date: string;
  change: (rule: TaskRepeat | null) => void;
  choose?: (rule: TaskRepeat | null) => void;
  custom: boolean;
  setCustom: (custom: boolean) => void;
}) {
  const id = useId();
  const anchor = parseCalendarDate(date);
  if (!anchor) return null;
  const monthlyWeekday = monthlyWeekdayOf(anchor);
  const weekday = monthlyWeekday.weekday,
    month = anchor.month,
    day = anchor.day;
  const pattern = rule?.pattern;
  const frequency =
    pattern?.frequency === 'monthly' && 'ordinal' in pattern.on
      ? 'monthlyWeekday'
      : (pattern?.frequency ?? '');
  const preset = repeatPreset(rule, date);
  function patternOf(value: string): TaskRepeat['pattern'] {
    switch (value) {
      case 'daily':
        return { frequency: 'daily' };
      case 'weekdays':
        return { frequency: 'weekdays' };
      case 'weekly':
        return { frequency: 'weekly', weekdays: [weekday] };
      case 'monthlyWeekday':
        return { frequency: 'monthly', on: monthlyWeekday };
      case 'monthly':
        return { frequency: 'monthly', on: { day } };
      default:
        return { frequency: 'yearly', month, day };
    }
  }
  function toggleDay(value: Weekday) {
    if (!rule || pattern?.frequency !== 'weekly') return;
    const selected = pattern.weekdays;
    const weekdays = selected.includes(value)
      ? selected.filter((n) => n !== value)
      : [...selected, value].sort((a, b) => a - b);
    if (weekdays.length)
      change({ ...rule, pattern: { frequency: 'weekly', weekdays } });
  }
  return (
    <Stack gap={2}>
      <Stack
        role="menu"
        aria-label="Repeat options"
        gap={0}
        onKeyDown={(event) => moveTaskChoiceFocus(event, event.currentTarget)}
      >
        {[
          { value: '', label: 'None' },
          { value: 'daily', label: 'Daily' },
          { value: 'weekdays', label: 'Weekdays' },
          { value: 'weekly', label: 'Weekly' },
          { value: 'monthly', label: 'Monthly on day ' + day },
          {
            value: 'monthlyWeekday',
            label: `Monthly on the ${ordinals.find(([n]) => n === monthlyWeekday.ordinal)?.[1].toLowerCase()} ${days.find(([n]) => n === weekday)?.[1]}`,
          },
          { value: 'yearly', label: 'Yearly' },
        ].map(({ value, label }) => (
          <ChoiceRow
            key={value}
            item={{
              id: value,
              label,
              selected: !custom && preset === value,
              onSelect: () => {
                setCustom(false);
                choose(
                  value
                    ? { anchor: date, interval: 1, pattern: patternOf(value) }
                    : null,
                );
              },
            }}
          />
        ))}
        <ChoiceRow
          item={{
            id: 'custom',
            label: 'Custom',
            selected: custom || preset === null,
            onSelect: () => {
              if (!rule)
                change({
                  anchor: date,
                  interval: 1,
                  pattern: patternOf('daily'),
                });
              setCustom(true);
            },
          }}
        />
      </Stack>
      {custom && rule && (
        <>
          <SelectField
            id={id + '-period'}
            label="Repeat each"
            value={frequency}
            options={[
              { value: 'daily', label: 'Days' },
              { value: 'weekdays', label: 'Weekdays' },
              { value: 'weekly', label: 'Weeks' },
              { value: 'monthly', label: 'Months, by date' },
              { value: 'monthlyWeekday', label: 'Months, by weekday' },
              { value: 'yearly', label: 'Years' },
            ]}
            onChange={(value) => change({ ...rule, pattern: patternOf(value) })}
          />
          <label>
            Interval
            <input
              type="number"
              min={1}
              max={365}
              className={fieldClassName()}
              value={rule.interval || ''}
              onChange={(e) =>
                change({ ...rule, interval: Number(e.currentTarget.value) })
              }
            />
          </label>
          {pattern?.frequency === 'weekly' && (
            <Inline wrap gap={1}>
              {days.map(([n, label]) => (
                <Button
                  key={n}
                  size="compact"
                  variant={pattern.weekdays.includes(n) ? 'secondary' : 'ghost'}
                  ariaPressed={pattern.weekdays.includes(n)}
                  label={label}
                  onClick={() => toggleDay(n)}
                >
                  {label.slice(0, 3)}
                </Button>
              ))}
            </Inline>
          )}
          {pattern?.frequency === 'monthly' && 'ordinal' in pattern.on && (
            <>
              <SelectField
                id={id + '-ordinal'}
                label="Week of the month"
                value={String(pattern.on.ordinal)}
                options={ordinals.map(([n, label]) => ({
                  value: String(n),
                  label,
                }))}
                onChange={(value) => {
                  const ordinal = ordinals.find(
                    ([n]) => String(n) === value,
                  )?.[0];
                  if (ordinal && 'ordinal' in pattern.on)
                    change({
                      ...rule,
                      pattern: {
                        frequency: 'monthly',
                        on: { ...pattern.on, ordinal },
                      },
                    });
                }}
              />
              <SelectField
                id={id + '-weekday'}
                label="Day of the week"
                value={String(pattern.on.weekday)}
                options={days.map(([n, label]) => ({
                  value: String(n),
                  label,
                }))}
                onChange={(value) => {
                  const chosen = days.find(([n]) => String(n) === value)?.[0];
                  if (chosen && 'ordinal' in pattern.on)
                    change({
                      ...rule,
                      pattern: {
                        frequency: 'monthly',
                        on: { ...pattern.on, weekday: chosen },
                      },
                    });
                }}
              />
            </>
          )}
          {pattern?.frequency === 'monthly' && 'day' in pattern.on && (
            <SelectField
              id={id + '-day'}
              label="Day of the month"
              value={String(pattern.on.day)}
              options={[
                ...Array.from({ length: 31 }, (_, i) => ({
                  value: String(i + 1),
                  label: String(i + 1),
                })),
                { value: 'last', label: 'Last day' },
              ]}
              onChange={(value) =>
                change({
                  ...rule,
                  pattern: {
                    frequency: 'monthly',
                    on: { day: value === 'last' ? 'last' : Number(value) },
                  },
                })
              }
            />
          )}
          <label>
            End date
            <input
              aria-label="End date"
              type="date"
              min={date}
              value={rule.until ?? ''}
              className={fieldClassName()}
              onChange={(e) => {
                const until = e.currentTarget.value;
                change({
                  anchor: rule.anchor,
                  interval: rule.interval,
                  pattern: rule.pattern,
                  ...(until ? { until } : {}),
                });
              }}
            />
          </label>
        </>
      )}
    </Stack>
  );
}

export function TaskRepeatChoice({
  date,
  repeat,
  disabled = false,
  inLine = false,
  change,
}: {
  date: string;
  repeat: TaskRepeat | null;
  disabled?: boolean;
  inLine?: boolean;
  change: (date: string, repeat: TaskRepeat | null) => void;
}) {
  const id = useId(),
    anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState(date);
  const [rule, setRule] = useState(repeat);
  const [custom, setCustom] = useState(false);
  function close() {
    setOpen(false);
    anchor.current?.focus();
  }
  return (
    <>
      <Button
        className={inLine && !repeat ? 'text-muted!' : undefined}
        ref={anchor}
        label={'Repeat, ' + (repeat ? repeatLabel(repeat, inLine) : 'None')}
        ariaControls={id}
        ariaExpanded={open}
        ariaHasPopup="dialog"
        disabled={disabled}
        icon={<RepeatIcon />}
        size={inLine ? 'property' : 'field'}
        variant="ghost"
        onClick={() => {
          setStart(date);
          setRule(repeat);
          setCustom(repeatPreset(repeat, date) === null);
          setOpen(!open);
        }}
      >
        {repeat ? repeatLabel(repeat, inLine) : inLine ? 'Repeat' : 'None'}
      </Button>
      {open && (
        <Picker
          id={id}
          label="Repeat"
          anchor={anchor}
          onClose={close}
          actions={
            custom && (
              <Button
                disabled={
                  !rule || !parseCalendarDate(start) || !isRepeatRule(rule)
                }
                onClick={() => {
                  change(start, rule);
                  close();
                }}
              >
                Done
              </Button>
            )
          }
        >
          <Stack gap={2}>
            {!date && (
              <label>
                First deadline
                <input
                  className={fieldClassName()}
                  type="date"
                  value={start}
                  onChange={(event) => {
                    const day = event.currentTarget.value;
                    setStart(day);
                    if (rule) setRule({ ...rule, anchor: day });
                  }}
                />
              </label>
            )}
            <RepeatFields
              date={start}
              rule={rule}
              change={setRule}
              custom={custom}
              setCustom={setCustom}
              choose={(value) => {
                change(value ? start : date, value);
                close();
              }}
            />
          </Stack>
        </Picker>
      )}
    </>
  );
}
