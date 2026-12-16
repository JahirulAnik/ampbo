import { useEffect, useState, type ReactNode } from 'react';

/**
 * A delete button that asks "Delete? Yes / Cancel" right where it is, instead of a browser pop-up
 * (pop-ups are blocked or hidden in some browsers and app windows, so the delete silently did nothing).
 */
export function ConfirmButton({
  label,
  children,
  confirmText = 'Delete?',
  yesText = 'Yes, delete',
  className = 'small-btn danger',
  onConfirm,
}: {
  label: string;
  children: ReactNode;
  confirmText?: string;
  yesText?: string;
  className?: string;
  onConfirm: () => void;
}) {
  const [asking, setAsking] = useState(false);
  // Forget the question after a while, so a stray click later cannot delete.
  useEffect(() => {
    if (!asking) return;
    const t = setTimeout(() => setAsking(false), 6000);
    return () => clearTimeout(t);
  }, [asking]);

  if (!asking)
    return (
      <button type="button" className={className} aria-label={label} title={label} onClick={() => setAsking(true)}>
        {children}
      </button>
    );
  return (
    <span className="confirm-inline" role="group" aria-label={label}>
      <span className="confirm-q">{confirmText}</span>
      <button
        type="button"
        className="small-btn confirm-yes"
        autoFocus
        onClick={() => {
          setAsking(false);
          onConfirm();
        }}
      >
        {yesText}
      </button>
      <button type="button" className="small-btn" onClick={() => setAsking(false)}>
        Cancel
      </button>
    </span>
  );
}
