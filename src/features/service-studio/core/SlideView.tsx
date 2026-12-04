/**
 * SlideView — draws one slide of one piece of content in one theme.
 *
 * Used unchanged by the projector, the stream overlay, the member page and
 * the operator's previews, so what the operator previews IS what the screen
 * draws. All text is rendered as text nodes (never HTML), and every style
 * value comes from the validated theme allowlist.
 *
 * Sizing is relative to the stage's own height, measured once per resize —
 * not viewport units — so a small preview and a 4K projector lay out the
 * same way. Text starts at the theme's largest size and steps down until it
 * fits, but never below the theme's minimum: long passages are paged by the
 * server instead of being shrunk into illegibility.
 *
 * CORE: imports only React.
 */
import { memo, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import type { LiveContent, ThemeDef, ThemeFont } from './contracts';

const FONT_STACKS: Record<ThemeFont, string> = {
  sans: 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  serif: 'Georgia, "Times New Roman", "Noto Serif", serif',
  rounded: 'ui-rounded, "Nunito", "Varela Round", "Segoe UI", system-ui, sans-serif',
  condensed: '"Roboto Condensed", "Arial Narrow", "Helvetica Neue", Arial, sans-serif',
};

function rgba(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

function backgroundStyle(theme: ThemeDef, assetOrigin: string): CSSProperties {
  const bg = theme.background;
  switch (bg.kind) {
    case 'solid':
      return { backgroundColor: bg.color };
    case 'gradient':
      return { backgroundImage: `linear-gradient(${bg.angle}deg, ${bg.color}, ${bg.color2})` };
    case 'image':
      return {
        backgroundImage: `linear-gradient(${rgba('#000000', bg.dim)}, ${rgba('#000000', bg.dim)}), url("${assetOrigin}${bg.imageUrl}")`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      };
    default:
      return { backgroundColor: 'transparent' };
  }
}

export interface SlideViewProps {
  content: LiveContent | null;
  theme: ThemeDef;
  /** Origin that serves /uploads/… (the API server). */
  assetOrigin: string;
  /** Show a slide other than the live one (operator slide strip). */
  slideIndex?: number;
  /** Called after the slide has been laid out and painted. */
  onRendered?: () => void;
  className?: string;
}

function SlideViewInner({ content, theme, assetOrigin, slideIndex, onRendered, className }: SlideViewProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const [unit, setUnit] = useState(0); // 1% of the stage height, in px
  const [fontVh, setFontVh] = useState(theme.maxFontVh);

  const index = slideIndex ?? content?.slideIndex ?? 0;
  const slide = content?.slides[index] ?? null;
  const total = content?.slides.length ?? 0;
  const lower = theme.layout === 'lower-third';

  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const measure = () => setUnit(stage.clientHeight / 100);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  // Fit: largest size that fits the box, bounded below by the theme minimum.
  const slideKey = `${content?.publishedAtMs ?? 0}:${index}:${theme.id}:${theme.maxFontVh}:${theme.minFontVh}:${theme.paddingPct}:${theme.fontFamily}`;
  useLayoutEffect(() => {
    const box = boxRef.current;
    const text = textRef.current;
    if (!box || !text || unit === 0) return;
    let size = theme.maxFontVh;
    text.style.fontSize = `${size * unit}px`;
    let guard = 0;
    while (size > theme.minFontVh && box.scrollHeight > box.clientHeight + 1 && guard++ < 40) {
      size = Math.max(theme.minFontVh, size - 0.25);
      text.style.fontSize = `${size * unit}px`;
    }
    setFontVh(size);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slideKey, unit]);

  useLayoutEffect(() => {
    if (!onRendered || unit === 0) return;
    // Two frames: one for layout, one for paint.
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(onRendered);
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slideKey, unit, content === null]);

  const pad = theme.paddingPct * unit;
  const justify = theme.verticalAlign === 'top' ? 'flex-start' : theme.verticalAlign === 'bottom' ? 'flex-end' : 'center';
  const isScripture = content?.type === 'scripture';
  const reference = content && (isScripture || content.type === 'devotional')
    ? [isScripture ? content.title : slide?.label ?? content.title, content.subtitle].filter(Boolean).join('  ·  ')
    : content?.type === 'song' && index === 0
      ? [content.title, content.subtitle].filter(Boolean).join('  ·  ')
      : '';

  const referenceEl = reference ? (
    <div
      style={{
        color: theme.referenceColor,
        fontSize: `${Math.max(2.2, fontVh * 0.5) * unit}px`,
        fontWeight: 600,
        letterSpacing: '0.01em',
        display: 'flex',
        justifyContent: theme.align === 'center' ? 'center' : theme.align === 'right' ? 'flex-end' : 'flex-start',
        gap: `${1.5 * unit}px`,
      }}
    >
      <span>{reference}</span>
      {total > 1 && <span style={{ opacity: 0.75 }}>{index + 1}/{total}</span>}
    </div>
  ) : total > 1 && content?.type !== 'song' ? (
    <div style={{ color: theme.referenceColor, fontSize: `${2.2 * unit}px`, textAlign: theme.align, opacity: 0.75 }}>
      {index + 1}/{total}
    </div>
  ) : null;

  const showBody = Boolean(slide) && unit > 0;
  const boxStyle: CSSProperties = {
    backgroundColor: theme.box.opacity > 0 ? rgba(theme.box.color, theme.box.opacity) : 'transparent',
    borderRadius: theme.box.opacity > 0 ? `${1.2 * unit}px` : 0,
    padding: theme.box.opacity > 0 ? `${2.2 * unit}px ${3 * unit}px` : 0,
    display: 'flex',
    flexDirection: 'column',
    gap: `${1.2 * unit}px`,
    overflow: 'hidden',
    width: '100%',
    maxHeight: lower ? `${38 * unit}px` : '100%',
    boxSizing: 'border-box',
  };

  return (
    <div
      ref={stageRef}
      className={className}
      data-studio-stage
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        fontFamily: FONT_STACKS[theme.fontFamily],
        color: theme.textColor,
        ...backgroundStyle(theme, assetOrigin),
      }}
    >
      {theme.logoUrl && unit > 0 && (
        <img
          src={`${assetOrigin}${theme.logoUrl}`}
          alt=""
          style={{ position: 'absolute', top: pad * 0.6, right: pad * 0.6, height: 9 * unit, maxWidth: '20%', objectFit: 'contain' }}
        />
      )}
      {showBody && slide && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            padding: pad,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: lower ? 'flex-end' : justify,
            boxSizing: 'border-box',
          }}
        >
          {slide.imageUrl ? (
            <img
              src={`${assetOrigin}${slide.imageUrl}`}
              alt={slide.label ?? content?.title ?? ''}
              style={{ width: '100%', height: '100%', objectFit: 'contain' }}
            />
          ) : (
            <div ref={boxRef} style={boxStyle}>
              {theme.referencePosition === 'top' && referenceEl}
              <div
                ref={textRef}
                style={{
                  textAlign: theme.align,
                  lineHeight: 1.28,
                  fontWeight: isScripture ? 500 : 600,
                  whiteSpace: 'pre-line',
                  textTransform: theme.uppercase ? 'uppercase' : 'none',
                  textShadow: theme.textShadow ? '0 2px 12px rgba(0,0,0,0.55)' : 'none',
                  overflowWrap: 'break-word',
                }}
              >
                {slide.verses
                  ? slide.verses.map((v) => (
                      <span key={v.n}>
                        <sup style={{ color: theme.referenceColor, fontSize: '0.5em', fontWeight: 700, marginRight: '0.25em' }}>{v.n}</sup>
                        {v.text}{' '}
                      </span>
                    ))
                  : slide.text}
              </div>
              {theme.referencePosition === 'bottom' && referenceEl}
              {content?.attribution && !lower && (
                <div style={{ fontSize: `${1.6 * unit}px`, opacity: 0.55, textAlign: theme.align }}>{content.attribution}</div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Redraws only when what is on screen changes — a new slide, new content or
 * a new theme. Listening status and audio levels never reach this component.
 */
export const SlideView = memo(SlideViewInner, (a, b) =>
  a.theme === b.theme &&
  a.assetOrigin === b.assetOrigin &&
  a.slideIndex === b.slideIndex &&
  a.className === b.className &&
  a.onRendered === b.onRendered &&
  a.content?.publishedAtMs === b.content?.publishedAtMs &&
  a.content?.slideIndex === b.content?.slideIndex &&
  a.content?.title === b.content?.title &&
  (a.content === null) === (b.content === null)
);
