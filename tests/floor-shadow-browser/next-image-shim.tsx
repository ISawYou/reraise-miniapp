import type { CSSProperties } from "react";

type BrowserImageProps = {
  src: string;
  alt: string;
  width?: number;
  height?: number;
  className?: string;
  style?: CSSProperties;
};

/**
 * Vite-only adapter for the mocked component browser QA. The authenticated
 * Next.js E2E continues to exercise the real next/image implementation.
 */
/* eslint-disable @next/next/no-img-element */
export default function BrowserQaImage({
  src,
  alt,
  width,
  height,
  className,
  style,
}: BrowserImageProps) {
  return <img src={src} alt={alt} width={width} height={height} className={className} style={style} />;
}
