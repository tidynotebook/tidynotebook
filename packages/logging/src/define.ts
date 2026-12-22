/**
 * The one form of the records of a service: a context schema, an event
 * catalog, and the logger that joins them.
 *
 * A service states its own context fields and events as data. The checks of
 * the values, the order of a record and the redaction step are the same for
 * every service.
 */
import { redactValue } from './redact.ts';

/** Levels that a sink can route to its transport. */
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

type Values = Readonly<Record<string, unknown>>;

type ContextSchema = Readonly<
  Record<
    string,
    {
      /** The name of the field in an export, such as `request.id`. */
      readonly attribute: string;
      /** Returns `undefined` for a value that does not fit. */
      readonly parse: (value: unknown) => string | undefined;
    }
  >
>;

/** The context that a record carries. Every field is optional. */
export type ContextOf<Schema extends ContextSchema> = {
  readonly [Field in keyof Schema]?: Exclude<
    ReturnType<Schema[Field]['parse']>,
    undefined
  >;
};

/** The checks and the export names of one context schema. */
export type ContextRules<Schema extends ContextSchema> = {
  /** The context fields in schema order. */
  readonly fields: readonly (keyof Schema & string)[];
  /**
   * Keeps each field whose value fits its parser and drops the rest.
   *
   * Every context that reaches a record passes here, also a context that a
   * caller built by hand, so a wrong value never reaches the log.
   */
  readonly parse: (input: Values) => ContextOf<Schema>;
  /**
   * The export attributes of the context fields of one record.
   *
   * A sink that sends a record to a log platform names each field by its
   * attribute, so a search by account uses one stable name.
   */
  readonly attributes: (record: Values) => Readonly<Record<string, string>>;
};

/** Accepts a string that matches the expression. */
export function pattern(
  expression: RegExp,
): (value: unknown) => string | undefined {
  return (value) =>
    typeof value === 'string' && expression.test(value) ? value : undefined;
}

/** Accepts one value of a closed set. */
export function oneOf<const Entries extends readonly string[]>(
  entries: Entries,
): (value: unknown) => Entries[number] | undefined {
  return (value) => entries.find((entry) => entry === value);
}

/** Builds the rules of one context schema. */
export function defineContext<Schema extends ContextSchema>(
  schema: Schema,
): ContextRules<Schema>;
export function defineContext(
  schema: ContextSchema,
): ContextRules<ContextSchema> {
  const entries = Object.entries(schema);
  function collect(
    input: Values,
    nameOf: (field: string, attribute: string) => string,
  ): Record<string, string> {
    const values: Record<string, string> = {};
    for (const [field, { attribute, parse }] of entries) {
      const value = parse(input[field]);
      if (value !== undefined) values[nameOf(field, attribute)] = value;
    }
    return values;
  }
  return {
    fields: Object.keys(schema),
    parse: (input) => collect(input, (field) => field),
    attributes: (record) => collect(record, (_field, attribute) => attribute),
  };
}

/** One complete record. Event fields sit beside the shared fields. */
export type RecordOf<Event> = Values & {
  readonly event: Event;
  readonly level: LogLevel;
  readonly time: string;
};

/** A runtime adapter that writes one complete record. */
export type SinkOf<Event> = {
  readonly write: (record: RecordOf<Event>) => void;
};

/** The only API that application code uses to write a log record. */
export type LoggerOf<Context, Fields> = {
  /** A logger whose records carry these context fields too. */
  bind(context: Context): LoggerOf<Context, Fields>;
  emit<Event extends keyof Fields>(event: Event, fields: Fields[Event]): void;
};

/** Options of one logger. */
export type OptionsOf<Context> = {
  /** The time of a record. Tests fix it. */
  readonly now?: () => string;
  /**
   * The context of the work that runs now, read at each record. A server
   * reads it from the request or the job, so no call site binds it.
   */
  readonly ambient?: () => Context;
};

/** The fixed level and the allowed field names of each event. */
export type CatalogOf<Fields> = {
  readonly [Event in keyof Fields]: {
    readonly level: LogLevel;
    readonly fields: readonly (keyof Fields[Event] & string)[];
  };
};

/**
 * Builds the function that makes a logger over a sink.
 *
 * Each record holds the event, its level, its time, the context fields and
 * the catalogued fields of its event, in that order. A bound context wins
 * over the ambient one. Every context passes the schema and every string
 * field passes the redaction step, so no call site can skip either.
 */
export function defineLogger<
  Fields extends { readonly [Event in keyof Fields]: object },
  Schema extends ContextSchema,
>(
  catalog: CatalogOf<Fields>,
  rules: ContextRules<Schema>,
): (
  sink: SinkOf<keyof Fields>,
  options?: OptionsOf<ContextOf<Schema>>,
) => LoggerOf<ContextOf<Schema>, Fields> {
  type Context = ContextOf<Schema>;
  return (sink, options = {}) => {
    const now = options.now ?? (() => new Date().toISOString());
    function over(context: Values): LoggerOf<Context, Fields> {
      return {
        bind: (bound) => over({ ...context, ...rules.parse(bound) }),
        emit(event, fields): void {
          const definition = catalog[event];
          const supplied: Values = Object.fromEntries(Object.entries(fields));
          const merged: Values = {
            ...rules.parse(options.ambient?.() ?? {}),
            ...context,
          };
          const values: Record<string, unknown> = {};
          for (const field of rules.fields)
            if (merged[field] !== undefined) values[field] = merged[field];
          for (const name of definition.fields)
            if (supplied[name] !== undefined)
              values[name] = redactValue(supplied[name]);
          sink.write({
            event,
            level: definition.level,
            time: now(),
            ...values,
          });
        },
      };
    }
    return over({});
  };
}

/** Builds an in-memory sink for tests and returns its live record list. */
export function memorySink<Event>(): {
  readonly sink: SinkOf<Event>;
  readonly records: readonly RecordOf<Event>[];
} {
  const records: RecordOf<Event>[] = [];
  return {
    records,
    sink: {
      write(record): void {
        records.push(record);
      },
    },
  };
}
