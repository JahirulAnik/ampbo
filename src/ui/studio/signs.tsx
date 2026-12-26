// Small drawings beside a part that show what happens there: smoke, a flame, someone walking by.
// Each stands on the point 0, 0 and is about 14 high.
const SIGNS = {
  smoke: (
    <g fill="#8d9893" opacity={0.85}>
      <circle cx={0} cy={-3} r={3} />
      <circle cx={4.5} cy={-7.5} r={4} />
      <circle cx={0} cy={-12} r={3} />
    </g>
  ),
  flame: (
    <>
      <path d="M0 0c-5 0-6.5-5-3.5-8.5 0 2 1.5 2.5 2 .5.5-3 1-5 3-6.5-.5 4 4 5.5 4 9.5 0 3-2.5 5-5.5 5Z" fill="#f97316" />
      <path d="M0 0c-2 0-3-2.5-1-4.5.5 1.5 2.5 1 2.5 3C1.5-.5 1 0 0 0Z" fill="#fde047" />
    </>
  ),
  person: (
    <g stroke="#6f7d77" strokeWidth={1.7} strokeLinecap="round" fill="none">
      <circle cx={0} cy={-12} r={1.6} fill="#6f7d77" />
      <path d="M0-9v4.500M0-4.5-2.5 0M0-4.5 2.5 0M-3-6 0-8.5 3-6.5" />
    </g>
  ),
  magnet: (
    <g strokeWidth={3.4} fill="none">
      <path d="M-4-9v4a4 4 0 0 0 8 0v-4" stroke="#dc2626" />
      <path d="M-4-12v3M4-12v3" stroke="#b8c2bd" />
    </g>
  ),
  drop: <path d="M0-8c2 3 3 4.3 3 5.500a3 3 0 0 1-6 0C-3-3.7-2-5 0-8Z" fill="#60a5fa" />,
  sun: (
    <g stroke="#d99a1c" strokeWidth={1.3} strokeLinecap="round">
      <circle cx={0} cy={-6} r={2.2} fill="#d99a1c" />
      <path d="M0-12v1.500M0-1.500V0M-6-6h1.500M4.5-6H6M-4.2-10.200l1 1M3.2-2.800l1 1M4.2-10.200l-1 1M-3.2-2.800l-1 1" />
    </g>
  ),
};

export function Sign({ name, x, y, scale = 1, opacity }: { name: keyof typeof SIGNS; x: number; y: number; scale?: number; opacity?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`} opacity={opacity}>
      {SIGNS[name]}
    </g>
  );
}
