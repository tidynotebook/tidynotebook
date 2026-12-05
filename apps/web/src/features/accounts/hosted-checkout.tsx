import {
  openHostedCheckout,
  type OpenHostedCheckoutResponse,
} from '@notesapp/api-client';
import {
  Button,
  Card,
  Inline,
  LoadingState,
  Notice,
  SelectField,
  Stack,
  TextField,
} from '@notesapp/ui';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { priceUsd } from '../../lib/hosted-plan.ts';

type Offer = Extract<
  OpenHostedCheckoutResponse,
  { kind: 'options' }
>['choices'][number];

function offerLabel(offer: Offer): string {
  const name = offer.plan === 'pro' ? 'Pro' : 'Standard';
  const seat = offer.maximumQuantity > 1 ? ' per seat' : '';
  return `${name}, ${priceUsd(offer.unitAmountCents)} ${offer.currency} per ${offer.interval}${seat}`;
}

export function HostedCheckout({
  onClose,
  onPaid,
}: {
  readonly onClose: () => void;
  readonly onPaid: () => void;
}): ReactNode {
  const id = useId();
  const [options, setOptions] = useState<readonly Offer[]>();
  const [priceKey, setPriceKey] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const active = useRef<AbortController | null>(null);

  async function loadOptions(signal: AbortSignal): Promise<void> {
    const { data } = await openHostedCheckout({
      body: { kind: 'options' },
      signal,
    });
    if (signal.aborted) return;
    if (data?.kind !== 'options' || data.choices.length === 0) {
      setOptions([]);
      setMessage('Plans are unavailable. Try again.');
      return;
    }
    setOptions(data.choices);
    setPriceKey(data.choices[0]?.priceKey ?? '');
  }

  useEffect(() => {
    const controller = new AbortController();
    void loadOptions(controller.signal).catch(() => {
      if (!controller.signal.aborted) setOptions([]);
    });
    return () => {
      controller.abort();
      active.current?.abort();
    };
  }, [attempt]);

  const offer = options?.find((choice) => choice.priceKey === priceKey);
  const count = Number(quantity);
  const validQuantity =
    offer !== undefined &&
    Number.isInteger(count) &&
    count >= offer.minimumQuantity &&
    count <= offer.maximumQuantity;

  async function purchase(): Promise<void> {
    if (!validQuantity || active.current !== null) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setMessage('');
    try {
      const { data } = await openHostedCheckout({
        body: { kind: 'purchase', priceKey, quantity: count },
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (data?.kind === 'complete') {
        onPaid();
      } else if (data?.kind === 'ready') {
        const { openPaddleCheckout } = await import('./paddle-checkout.ts');
        const outcome = await openPaddleCheckout(data, controller.signal);
        if (controller.signal.aborted) return;
        if (outcome === 'paid') onPaid();
        if (outcome === 'unavailable')
          setMessage('Payment could not open. Try again.');
      } else {
        setMessage(
          data?.kind === 'busy'
            ? 'A checkout is already open. Select the same plan and number of seats to continue.'
            : 'Checkout is unavailable. Try again.',
        );
      }
    } catch {
      if (!controller.signal.aborted)
        setMessage('Checkout is unavailable. Try again.');
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return (
    <Card responsive>
      <Stack gap={3} padX={{ fine: 4, coarse: 4 }} padY={4}>
        {options === undefined ? <LoadingState label="Loading plans" /> : null}
        {options?.length === 0 ? (
          <Notice
            tone="problem"
            message={message || 'Plans are unavailable.'}
          />
        ) : options !== undefined ? (
          <fieldset disabled={busy}>
            <Stack gap={3}>
              <SelectField
                id={`${id}-plan`}
                label="Plan"
                value={priceKey}
                options={options.map((choice) => ({
                  value: choice.priceKey,
                  label: offerLabel(choice),
                }))}
                onChange={(value) => {
                  setPriceKey(value);
                  setQuantity(
                    String(
                      options.find((choice) => choice.priceKey === value)
                        ?.minimumQuantity ?? 1,
                    ),
                  );
                  setMessage('');
                }}
              />
              {offer !== undefined && offer.maximumQuantity > 1 ? (
                <TextField
                  id={`${id}-seats`}
                  label="Seats"
                  inputType="number"
                  value={quantity}
                  onChange={setQuantity}
                  hint={`${offer.minimumQuantity} to ${offer.maximumQuantity} seats`}
                />
              ) : null}
              <p className="text-secondary text-muted">
                Paddle shows the total with tax before you pay. The plan renews
                each {offer?.interval ?? 'month'} until you cancel.
              </p>
              {message === '' ? null : (
                <Notice tone="problem" message={message} />
              )}
              <Button
                disabled={!validQuantity || busy}
                onClick={() => void purchase()}
              >
                {busy ? 'Opening payment' : 'Continue to payment'}
              </Button>
            </Stack>
          </fieldset>
        ) : null}
        <Inline gap={2}>
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            Close
          </Button>
          {options?.length === 0 ? (
            <Button
              variant="secondary"
              onClick={() => {
                setOptions(undefined);
                setAttempt((value) => value + 1);
              }}
            >
              Try again
            </Button>
          ) : null}
        </Inline>
      </Stack>
    </Card>
  );
}
