'use client';

import { useEffect, useState } from 'react';

// Christmas decorations (snow and a string of lights) show from 1 to 25 December, Vietnam time,
// and switch themselves off on the 26th, even in a tab left open.
export function isChristmasSeason(date = new Date()) {
  const [, month, day] = date.toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).split('-').map(Number);
  return month === 12 && day <= 25;
}

const RECHECK_MS = 10 * 60 * 1000;
const FLAKES = 36;
const BULBS = 28;

// Fixed pseudo-random spread so every render places the flakes the same way.
const spread = (index: number, salt: number) => {
  const value = Math.sin(index * 12.9898 + salt * 78.233) * 43758.5453;
  return value - Math.floor(value);
};

const flakes = Array.from({ length: FLAKES }, (_, index) => ({
  left: spread(index, 1) * 100,
  size: 4 + spread(index, 2) * 6,
  duration: 9 + spread(index, 3) * 10,
  delay: -spread(index, 4) * 19,
  drift: (spread(index, 5) - 0.5) * 80,
  opacity: 0.45 + spread(index, 6) * 0.45,
}));

export default function ChristmasDecor() {
  // Off on the server and on first paint, so the markup always matches; the clock decides after mount.
  const [on, setOn] = useState(false);

  useEffect(() => {
    const check = () => {
      const season = isChristmasSeason();
      setOn(season);
      // Lets globals.css dress the sidebar for Christmas too.
      document.documentElement.classList.toggle('is-xmas', season);
    };
    check();
    const timer = window.setInterval(check, RECHECK_MS);
    return () => {
      window.clearInterval(timer);
      document.documentElement.classList.remove('is-xmas');
    };
  }, []);

  if (!on) return null;

  return (
    <div className="xmas" aria-hidden="true">
      <div className="xmas-lights">
        {Array.from({ length: BULBS }, (_, index) => <span key={index} className={`xmas-bulb is-${index % 4}`} />)}
      </div>
      <div className="xmas-snow">
        {flakes.map((flake, index) => (
          <span
            key={index}
            className="xmas-flake"
            style={{
              left: `${flake.left}%`,
              width: flake.size,
              height: flake.size,
              opacity: flake.opacity,
              animationDuration: `${flake.duration}s`,
              animationDelay: `${flake.delay}s`,
              '--xmas-drift': `${flake.drift}px`,
            } as React.CSSProperties}
          />
        ))}
      </div>
    </div>
  );
}
