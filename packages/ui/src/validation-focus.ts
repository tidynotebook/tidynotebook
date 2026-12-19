import { useLayoutEffect, useState } from 'react';

/** Focus the first invalid control after the form renders its errors. */
export function useValidationFocus(): (scope: HTMLElement) => void {
  const [request, setRequest] = useState<{ scope: HTMLElement } | null>(null);
  useLayoutEffect(() => {
    if (!request?.scope.isConnected) return;
    const control = Array.from(
      request.scope.querySelectorAll<HTMLElement>(
        'input:invalid, select:invalid, textarea:invalid, [aria-invalid="true"], [data-invalid="true"]',
      ),
    ).find(
      (element) =>
        !element.matches(':disabled') &&
        element.closest('[inert]') === null &&
        element.getClientRects().length > 0 &&
        !['hidden', 'collapse'].includes(getComputedStyle(element).visibility),
    );
    control?.focus({ preventScroll: true });
    control?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [request]);
  return (scope) => setRequest({ scope });
}
