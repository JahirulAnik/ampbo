import { toggleTheme, useTheme } from '../theme';

/** Light or dark, at the top of every page. It shows what a click gives: a moon while it is light, a sun while it is dark. */
export function ThemeButton() {
  const dark = useTheme() === 'dark';
  const label = dark ? 'Switch to light colours' : 'Switch to dark colours';
  return (
    <button className="icon theme-btn" onClick={toggleTheme} title={label} aria-label={label}>
      <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        {dark ? (
          <>
            <circle cx="12" cy="12" r="4.2" />
            <path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M18.5 5.5l-1.7 1.7M7.2 16.8l-1.7 1.7" />
          </>
        ) : (
          <path d="M20.2 14.4A8.4 8.4 0 0 1 9.6 3.8a8.4 8.4 0 1 0 10.6 10.6z" />
        )}
      </svg>
    </button>
  );
}
