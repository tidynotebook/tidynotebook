import { useLayoutEffect, useState } from 'react';

/** Focus the first invalid control after the form renders its errors. */
export function useValidationFocus(): (scope: HTMLElement) => void {
  const [request, setRequest] = useState<{ scope: HTMLElement } | null>(null);
  useLayoutEffect(() => {
    if (request?.scope.isConnected)
      request.scope
        .querySelector<HTMLElement>(':invalid, [aria-invalid="true"]')
        ?.focus();
  }, [request]);
  return (scope) => setRequest({ scope });
}
