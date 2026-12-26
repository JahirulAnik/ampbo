import { toggleTheme, useTheme } from '../theme';
import { Icon } from './icons';

/** Light or dark, at the top of every page. It shows what a click gives: a moon while it is light, a sun while it is dark. */
export function ThemeButton() {
  const dark = useTheme() === 'dark';
  const label = dark ? 'Switch to light colours' : 'Switch to dark colours';
  return (
    <button className="icon" onClick={toggleTheme} title={label} aria-label={label}>
      <Icon name={dark ? 'sun' : 'moon'} size={20} />
    </button>
  );
}
