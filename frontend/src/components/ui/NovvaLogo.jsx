import { useId } from "react";

/**
 * The Novva brand mark ("Edge Cut"): a tilted N whose stems run off the
 * tile's top and bottom edges. Source art: docs/icons/novva-icon-1-edge-cut.svg.
 *
 * `onDark` swaps the navy tile for the brand blue, so the mark still reads on
 * navy surfaces (the sidebar, the login hero panel).
 */
export default function NovvaLogo({ size = 36, onDark = false, className = "", title = "Novva" }) {
  const clipId = `novva-tile-${useId().replace(/:/g, "")}`;
  return (
    <svg
      viewBox="0 0 512 512"
      width={size}
      height={size}
      className={`flex-shrink-0 ${className}`}
      role="img"
      aria-label={title}
    >
      <defs>
        <clipPath id={clipId}>
          <rect width="512" height="512" rx="116" />
        </clipPath>
      </defs>
      <rect width="512" height="512" rx="116" fill={onDark ? "#2E75B6" : "#1F3864"} />
      <g clipPath={`url(#${clipId})`}>
        <g transform="translate(256 256) skewX(-14) translate(-256 -256)">
          <rect x="132" y="126" width="74" height="430" fill="#FFFFFF" />
          <rect x="306" y="-44" width="74" height="430" fill="#FFFFFF" />
          <polygon points="132,126 206,126 380,386 306,386" fill="#CADCFC" />
        </g>
      </g>
    </svg>
  );
}
