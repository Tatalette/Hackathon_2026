/** Petites icônes SVG de la timeline (traits, héritent de `currentColor`). */
interface IconProps {
  name:
    | 'play'
    | 'pause'
    | 'prev'
    | 'next'
    | 'prevDay'
    | 'nextDay'
    | 'calendar'
    | 'collapse'
    | 'expand'
    | 'dock'
    | 'today'
    | 'moon';
}

const PATHS: Record<IconProps['name'], string> = {
  play: 'M8 5.5v13l10.5-6.5z',
  pause: 'M8 5h3v14H8zM13 5h3v14h-3z',
  prev: 'M14.5 6l-6 6 6 6',
  next: 'M9.5 6l6 6-6 6',
  prevDay: 'M12 6l-6 6 6 6M18 6l-6 6 6 6',
  nextDay: 'M12 6l6 6-6 6M6 6l6 6-6 6',
  calendar: 'M5 7h14v12H5zM5 11h14M9 4v4M15 4v4',
  collapse: 'M6 9.5l6 6 6-6',
  expand: 'M6 14.5l6-6 6 6',
  dock: 'M12 4v10M7.5 9.5L12 14l4.5-4.5M5 19h14',
  moon: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z',
  today: 'M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6',
};

export function Icon({ name }: IconProps) {
  const filled = name === 'play' || name === 'pause';
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      aria-hidden="true"
      fill={filled ? 'currentColor' : 'none'}
      stroke={filled ? 'none' : 'currentColor'}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
