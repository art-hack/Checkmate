import { useId, type FC } from 'react';

interface LogoProps {
  className?: string;
}

const Logo: FC<LogoProps> = ({ className = 'w-8 h-8' }) => {
  const uid = useId().replace(/:/g, '');
  const bgId = `cm-logo-bg-${uid}`;
  const crownId = `cm-logo-crown-${uid}`;
  const checkId = `cm-logo-check-${uid}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 512 512"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={bgId} x1="40" y1="24" x2="472" y2="488" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#6366f1" />
          <stop offset="55%" stopColor="#4338ca" />
          <stop offset="100%" stopColor="#1e1b4b" />
        </linearGradient>
        <linearGradient id={crownId} x1="128" y1="120" x2="384" y2="320" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#e0e7ff" />
        </linearGradient>
        <linearGradient id={checkId} x1="210" y1="250" x2="410" y2="390" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#34d399" />
          <stop offset="100%" stopColor="#059669" />
        </linearGradient>
      </defs>

      <rect x="24" y="24" width="464" height="464" rx="112" fill={`url(#${bgId})`} />
      <g opacity="0.09" fill="#ffffff">
        <rect x="64" y="64" width="64" height="64" rx="10" />
        <rect x="128" y="128" width="64" height="64" rx="10" />
        <rect x="384" y="64" width="64" height="64" rx="10" />
        <rect x="320" y="384" width="64" height="64" rx="10" />
        <rect x="384" y="320" width="64" height="64" rx="10" />
      </g>
      <rect x="28" y="28" width="456" height="456" rx="108" stroke="#ffffff" strokeOpacity="0.18" strokeWidth="4" />

      <path
        d="M116 304L100 178C99 170 108 165 114 170L182 224L248 134C252 128 260 128 264 134L330 224L398 170C404 165 413 170 412 178L396 304C394 316 384 324 372 324H140C128 324 118 316 116 304Z"
        fill={`url(#${crownId})`}
      />
      <circle cx="256" cy="112" r="16" fill="#fde047" />
      <circle cx="104" cy="158" r="13" fill="#c7d2fe" />
      <circle cx="408" cy="158" r="13" fill="#c7d2fe" />
      <rect x="136" y="344" width="240" height="32" rx="16" fill="#e0e7ff" />

      <circle cx="364" cy="356" r="76" fill={`url(#${checkId})`} stroke="#ffffff" strokeWidth="10" />
      <path
        d="M328 358L352 382L402 330"
        stroke="#ffffff"
        strokeWidth="20"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};

export default Logo;
