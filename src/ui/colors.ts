/** Pin state colours, shared by the 3D view, the flat view and the legend. */
export const PIN_COLORS = {
  selected: '#2563eb',
  error: '#dc2626',
  warning: '#f59e0b',
  used: '#16a34a',
  highlight: '#06b6d4',
  hover: '#93c5fd',
  /** Pin driven HIGH by the running sketch. */
  live: '#fb923c',
} as const;
