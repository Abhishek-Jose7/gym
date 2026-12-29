interface LockinLogoProps {
  size?: number;
  className?: string;
}

/**
 * LOCKIN kinetic angular padlock mark.
 * Dark/light aware via `currentColor`.
 */
export function LockinLogo({ size = 32, className = "" }: LockinLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 512 512"
      fill="none"
      aria-label="LOCKIN"
      className={className}
    >
      <g transform="translate(266 256) skewX(-12.5) translate(-256 -256)">
        <path d="M138 408 L138 274 L374 226 L374 408 Z" fill="currentColor" />
        <path
          fillRule="evenodd"
          d="M174 244 L174 162 L222 104 L290 104 L338 162 L338 210 L298 218 L298 176 L273 144 L239 144 L214 176 L214 236 Z"
          fill="currentColor"
        />
      </g>
    </svg>
  );
}
