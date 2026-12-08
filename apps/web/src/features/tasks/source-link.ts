export function sourceAddress(url: string | null | undefined): URL | null {
  const address = url ? URL.parse(url.trim()) : null;
  return address &&
    (address.protocol === 'https:' || address.protocol === 'http:')
    ? address
    : null;
}

export function sourceHost(address: URL): string {
  return address.hostname.replace(/^www\./u, '');
}
