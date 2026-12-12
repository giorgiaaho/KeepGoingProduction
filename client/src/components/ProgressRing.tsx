import { useEffect, useState } from 'react';

interface ProgressRingProps {
  value: number;
  max: number;
  size?: number;
  strokeWidth?: number;
  color?: string;
  trackColor?: string;
  centerText: string;
  centerSubtext?: string;
  label: string;
  caption?: string;
}

export function ProgressRing({
  value,
  max,
  size = 112,
  strokeWidth = 10,
  color = '#87B94A',
  trackColor = '#E8E6DC',
  centerText,
  centerSubtext,
  label,
  caption,
}: ProgressRingProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const id = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(id);
  }, []);

  const safeMax = max > 0 ? max : 1;
  const ratio = Math.min(1, Math.max(0, value / safeMax));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const targetOffset = circumference * (1 - (mounted ? ratio : 0));

  return (
    <div className="ring-item">
      <div className="ring-visual" style={{ width: size, height: size }}>
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="ring-svg"
          role="img"
          aria-label={`${label}: ${centerText}${centerSubtext ? ` ${centerSubtext}` : ''}`}
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={trackColor}
            strokeWidth={strokeWidth}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={color}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={targetOffset}
            className="ring-progress"
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        </svg>
        <div className="ring-center">
          <span className="ring-value">{centerText}</span>
          {centerSubtext && <span className="ring-sub">{centerSubtext}</span>}
        </div>
      </div>
      <div className="ring-meta">
        <div className="ring-label">{label}</div>
        {caption && <div className="ring-caption">{caption}</div>}
      </div>
    </div>
  );
}
