import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

export const GITHUB = "https://github.com/Im-2/noticer";

export const Wordmark = () => (
  <a className="wordmark" href="/" aria-label="Noticer home">
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <path d="M3 16C7 8.5 12 6 16 6s9 2.5 13 10c-4 7.5-9 10-13 10S7 23.5 3 16Z" fill="none" stroke="currentColor" strokeWidth="2.4" />
      <path d="M12 11h8c0 3-2.500 3.500-3 5 .5 1.500 3 2 3 5h-8c0-3 2.500-3.500 3-5-.5-1.500-3-2-3-5Z" fill="#e5bdac" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
    noticer
  </a>
);

export const Ext = ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => (
  <a href={href} target="_blank" rel="noreferrer" className={className}>{children}</a>
);

/** Fades and rises into place the first time it is scrolled into view. `order` staggers siblings. */
export function Reveal({ children, order = 0, as: Tag = "div", className = "" }:
  { children: ReactNode; order?: number; as?: "div" | "li" | "section"; className?: string }) {
  const ref = useRef<HTMLElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!ref.current || typeof IntersectionObserver === "undefined") return setShown(true);
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setShown(true);
        observer.disconnect();
      }
    }, { threshold: 0.08 });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return (
    <Tag ref={ref as never} className={`reveal ${shown ? "in" : ""} ${className}`} style={{ "--order": order } as CSSProperties}>
      {children}
    </Tag>
  );
}
