export function TaskDescription({
  text,
  editable = false,
}: {
  text: string;
  editable?: boolean;
}) {
  const parts = text.split(/(https?:\/\/[^\s<>"']+)/giu);
  return (
    <p
      className={`whitespace-pre-wrap wrap-anywhere text-secondary text-muted ${editable ? 'pointer-events-none relative' : ''}`}
    >
      {parts.map((part, index) => {
        const address = part.replace(/[.,;:!?]+$/u, '');
        const url = URL.parse(address);
        return url &&
          (url.protocol === 'https:' || url.protocol === 'http:') ? (
          <span key={index}>
            <a
              className="pointer-events-auto text-accent underline"
              href={url.href}
              target="_blank"
              rel="noreferrer"
            >
              {address}
            </a>
            {part.slice(address.length)}
          </span>
        ) : (
          part
        );
      })}
    </p>
  );
}
