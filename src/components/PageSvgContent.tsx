import React from 'react';
import {
  BubbleItem,
  CanvasItem,
  FreeTextItem,
  ImageItem,
  ManpuItem,
  PAGE_HEIGHT,
  PAGE_WIDTH,
  Page,
  Panel,
  ProjectSettings,
  SfxItem,
  UNITS_PER_MM,
} from '../types';
import { panelToSvgPath } from '../utils/geometry';
import { getBubbleGeometry, wrapTextLines } from '../utils/bubbles';
import { getManpuPreset } from '../utils/manpu';
import { layoutSfxGlyphs } from '../utils/sfx';

export interface PageSvgContentProps {
  page: Page;
  pageIndex: number;
  settings: ProjectSettings;
  interactive?: boolean;
  allowLockedSelect?: boolean;
  selectedItemId?: string | null;
  selectedPanelId?: string | null;
  selectedSfxCharIndex?: number | null;
  onPanelPointerDown?: (e: React.PointerEvent, panel: Panel) => void;
  onItemPointerDown?: (e: React.PointerEvent, item: CanvasItem) => void;
  onItemDoubleClick?: (e: React.MouseEvent, item: CanvasItem) => void;
  onSelectSfxChar?: (e: React.PointerEvent, item: SfxItem, charIndex: number) => void;
}

function getItemTransform(item: CanvasItem): string {
  const sx = item.flipX ? -1 : 1;
  const sy = item.flipY ? -1 : 1;
  const parts = [`translate(${item.x.toFixed(1)}, ${item.y.toFixed(1)})`];
  if (item.rotation) parts.push(`rotate(${item.rotation.toFixed(2)})`);
  if (sx !== 1 || sy !== 1) parts.push(`scale(${sx}, ${sy})`);
  return parts.join(' ');
}

function renderImageItem(item: ImageItem) {
  return (
    <image
      href={item.assetUrl}
      x={-item.width / 2}
      y={-item.height / 2}
      width={item.width}
      height={item.height}
      preserveAspectRatio="none"
    />
  );
}

function renderBubbleItem(item: BubbleItem) {
  const geom = getBubbleGeometry(item);
  const sw = item.strokeWidth;
  // Generous usable interior width so text fills the bubble naturally; user controls exact breathing room via item.padding
  const shapeFactor =
    item.style === 'narration' || item.style === 'double-box'
      ? 0.96
      : item.style === 'scream' || item.style === 'burst'
      ? 0.72
      : item.style === 'thought'
      ? 0.84
      : 0.9;
  const maxTextW = Math.max(60, item.width * shapeFactor - item.padding * 2);
  const lines = wrapTextLines(
    item.text,
    maxTextW,
    item.fontSize,
    item.fontFamily,
    item.fontWeight,
    item.fontStyle
  );
  const lineStep = item.fontSize * item.lineHeight;
  const totalTextH = lines.length * lineStep;
  const startY = -totalTextH / 2 + item.fontSize * 0.82;
  const anchor = item.textAlign === 'left' ? 'start' : item.textAlign === 'right' ? 'end' : 'middle';
  const textX =
    item.textAlign === 'left'
      ? -maxTextW / 2
      : item.textAlign === 'right'
      ? maxTextW / 2
      : 0;

  return (
    <g>
      {/* Pass 1: Outer stroke for body + tail (creates seamless tail join) */}
      <g
        fill="none"
        stroke={item.strokeColor}
        strokeWidth={sw * 2}
        strokeLinejoin="round"
        strokeDasharray={geom.strokeDasharray}
      >
        {geom.tailPath && <path d={geom.tailPath} />}
        <path d={geom.bodyPath} />
      </g>

      {/* Pass 2: Clean interior fill for body + tail */}
      <g fill={item.fillColor} stroke="none">
        {geom.tailPath && <path d={geom.tailPath} />}
        <path d={geom.bodyPath} />
      </g>

      {/* Double-box inner frame */}
      {geom.innerPath && (
        <path
          d={geom.innerPath}
          fill="none"
          stroke={item.strokeColor}
          strokeWidth={Math.max(2, sw * 0.7)}
        />
      )}

      {/* Thought bubble trailing dots */}
      {geom.thoughtDots &&
        geom.thoughtDots.map((dot, idx) => (
          <circle
            key={idx}
            cx={dot.cx}
            cy={dot.cy}
            r={dot.r}
            fill={item.fillColor}
            stroke={item.strokeColor}
            strokeWidth={sw}
          />
        ))}

      {/* English text lines */}
      <text
        x={textX}
        y={startY}
        textAnchor={anchor}
        fill={item.textColor}
        fontFamily={`"${item.fontFamily}", sans-serif`}
        fontSize={item.fontSize}
        fontWeight={item.fontWeight}
        fontStyle={item.fontStyle}
        style={{ userSelect: 'none' }}
      >
        {lines.map((line, i) => (
          <tspan key={i} x={textX} dy={i === 0 ? 0 : lineStep}>
            {line || ' '}
          </tspan>
        ))}
      </text>
    </g>
  );
}

function renderManpuItem(item: ManpuItem, interactive: boolean) {
  if (item.presetId === 'custom' && item.customUrl) {
    return (
      <g>
        {interactive && (
          <rect
            x={-item.width / 2}
            y={-item.height / 2}
            width={item.width}
            height={item.height}
            fill="transparent"
          />
        )}
        <image
          href={item.customUrl}
          x={-item.width / 2}
          y={-item.height / 2}
          width={item.width}
          height={item.height}
          preserveAspectRatio="xMidYMid meet"
        />
      </g>
    );
  }
  const preset = getManpuPreset(item.presetId);
  if (!preset) return null;
  const innerSvg = preset.renderPaths(item.color, item.secondaryColor, item.strokeWidth);
  return (
    <g>
      {interactive && (
        <rect
          x={-item.width / 2}
          y={-item.height / 2}
          width={item.width}
          height={item.height}
          fill="transparent"
        />
      )}
      <svg
        x={-item.width / 2}
        y={-item.height / 2}
        width={item.width}
        height={item.height}
        viewBox="0 0 100 100"
        overflow="visible"
        dangerouslySetInnerHTML={{ __html: innerSvg }}
      />
    </g>
  );
}

function renderFreeTextItem(item: FreeTextItem, interactive: boolean) {
  const lines = wrapTextLines(
    item.text,
    item.width,
    item.fontSize,
    item.fontFamily,
    item.fontWeight,
    item.fontStyle
  );
  const lineStep = item.fontSize * item.lineHeight;
  const totalH = lines.length * lineStep;
  const startY = -totalH / 2 + item.fontSize * 0.82;
  const anchor = item.textAlign === 'left' ? 'start' : item.textAlign === 'right' ? 'end' : 'middle';
  const textX =
    item.textAlign === 'left'
      ? -item.width / 2
      : item.textAlign === 'right'
      ? item.width / 2
      : 0;

  return (
    <g>
      {interactive && (
        <rect
          x={-item.width / 2}
          y={-item.height / 2}
          width={item.width}
          height={item.height}
          fill="transparent"
        />
      )}
      <text
        x={textX}
        y={startY}
        textAnchor={anchor}
        fill={item.textColor}
        stroke={item.strokeWidth > 0 ? item.strokeColor : 'none'}
        strokeWidth={item.strokeWidth}
        strokeLinejoin="round"
        paintOrder="stroke fill"
        fontFamily={`"${item.fontFamily}", sans-serif`}
        fontSize={item.fontSize}
        fontWeight={item.fontWeight}
        fontStyle={item.fontStyle}
        letterSpacing={item.letterSpacing}
        style={{ userSelect: 'none' }}
      >
        {lines.map((line, i) => (
          <tspan key={i} x={textX} dy={i === 0 ? 0 : lineStep}>
            {line || ' '}
          </tspan>
        ))}
      </text>
    </g>
  );
}

function renderSfxItem(
  item: SfxItem,
  interactive: boolean,
  isSelected: boolean,
  selectedCharIndex: number | null,
  onSelectSfxChar?: (e: React.PointerEvent, item: SfxItem, charIndex: number) => void
) {
  const glyphs = layoutSfxGlyphs(item);
  const renderPass = (mode: 'outer' | 'inner' | 'fill') =>
    glyphs.map((g) => {
      if (g.char === ' ') return null;
      const transform = `translate(${g.x.toFixed(1)}, ${g.y.toFixed(1)}) rotate(${g.angleDeg.toFixed(1)})${
        item.skewX ? ` skewX(${item.skewX})` : ''
      }`;
      const common = {
        transform,
        textAnchor: 'middle' as const,
        dominantBaseline: 'central' as const,
        fontFamily: `"${item.fontFamily}", sans-serif`,
        fontSize: g.fontSize,
        fontWeight: 'bold' as const,
        strokeLinejoin: 'round' as const,
        style: { userSelect: 'none' as const },
      };

      if (mode === 'outer') {
        if (item.outerStrokeWidth <= 0) return null;
        return (
          <text
            key={`o-${g.index}`}
            {...common}
            fill="none"
            stroke={item.outerStrokeColor}
            strokeWidth={item.outerStrokeWidth}
          >
            {g.char}
          </text>
        );
      }
      if (mode === 'inner') {
        if (item.strokeWidth <= 0) return null;
        return (
          <text
            key={`i-${g.index}`}
            {...common}
            fill="none"
            stroke={item.strokeColor}
            strokeWidth={item.strokeWidth}
          >
            {g.char}
          </text>
        );
      }
      const isCharSelected = interactive && isSelected && selectedCharIndex === g.index;
      return (
        <text
          key={`f-${g.index}`}
          {...common}
          fill={item.fillColor}
          stroke={isCharSelected ? '#3b82f6' : 'none'}
          strokeWidth={isCharSelected ? 4 : 0}
          style={{
            userSelect: 'none',
            cursor: interactive ? 'move' : undefined,
          }}
          onClick={
            interactive && isSelected && onSelectSfxChar
              ? (e) => {
                  e.stopPropagation();
                  onSelectSfxChar(e as unknown as React.PointerEvent, item, g.index);
                }
              : undefined
          }
        >
          {g.char}
        </text>
      );
    });

  return (
    <g>
      {item.outerStrokeWidth > 0 && <g pointerEvents="none">{renderPass('outer')}</g>}
      {item.strokeWidth > 0 && <g pointerEvents="none">{renderPass('inner')}</g>}
      <g>{renderPass('fill')}</g>
    </g>
  );
}

export const PageSvgContent: React.FC<PageSvgContentProps> = ({
  page,
  pageIndex,
  settings,
  interactive = false,
  allowLockedSelect = false,
  selectedItemId = null,
  selectedSfxCharIndex = null,
  onPanelPointerDown,
  onItemPointerDown,
  onItemDoubleClick,
  onSelectSfxChar,
}) => {
  const margin = settings.marginMm * UNITS_PER_MM;
  const pageNumber = settings.startPageNumber + pageIndex;
  const showFooter = !page.hidePageNumber && settings.pageNumberMode !== 'hidden';

  let footerX = PAGE_WIDTH / 2;
  let footerAnchor: 'start' | 'middle' | 'end' = 'middle';
  if (settings.pageNumberMode === 'outer-ltr') {
    // LTR book: odd pages (1,3,5...) are right-hand recto pages -> outer corner is bottom-right
    const isOdd = pageNumber % 2 !== 0;
    footerX = isOdd ? PAGE_WIDTH - margin : margin;
    footerAnchor = isOdd ? 'end' : 'start';
  } else if (settings.pageNumberMode === 'outer-rtl') {
    // RTL manga: odd pages are left-hand pages -> outer corner is bottom-left
    const isOdd = pageNumber % 2 !== 0;
    footerX = isOdd ? margin : PAGE_WIDTH - margin;
    footerAnchor = isOdd ? 'start' : 'end';
  }
  const footerY = PAGE_HEIGHT - margin * 0.42;

  const renderSingleItem = (item: CanvasItem) => {
    if (!item.visible) return null;
    const isSelected = interactive && selectedItemId === item.id;
    const clickThrough = interactive && item.locked && !allowLockedSelect;
    return (
      <g
        key={item.id}
        transform={getItemTransform(item)}
        opacity={item.opacity}
        pointerEvents={clickThrough ? 'none' : undefined}
        style={
          interactive && !clickThrough
            ? { cursor: item.locked ? 'pointer' : 'move' }
            : undefined
        }
        onPointerDown={
          interactive && !clickThrough && onItemPointerDown
            ? (e) => {
                if (e.button === 1) return; // let middle-mouse pan bubble up
                e.stopPropagation();
                onItemPointerDown(e, item);
              }
            : undefined
        }
        onDoubleClick={
          interactive && !clickThrough && onItemDoubleClick
            ? (e) => {
                e.stopPropagation();
                onItemDoubleClick(e, item);
              }
            : undefined
        }
      >
        {item.type === 'image' && renderImageItem(item)}
        {item.type === 'bubble' && renderBubbleItem(item)}
        {item.type === 'manpu' && renderManpuItem(item, interactive)}
        {item.type === 'text' && renderFreeTextItem(item, interactive)}
        {item.type === 'sfx' &&
          renderSfxItem(item, interactive, isSelected, selectedSfxCharIndex, onSelectSfxChar)}
      </g>
    );
  };

  const validPanelIds = new Set(page.panels.map((p) => p.id));
  const unclippedItems = page.items.filter(
    (item) => !item.clipToPanel || !item.panelId || !validPanelIds.has(item.panelId)
  );

  return (
    <>
      <defs>
        {page.panels.map((panel) => (
          <clipPath key={`clip-${panel.id}`} id={`clip-panel-${panel.id}`}>
            <path d={panelToSvgPath(panel)} />
          </clipPath>
        ))}
      </defs>

      {/* A4 Page Paper */}
      <rect x={0} y={0} width={PAGE_WIDTH} height={PAGE_HEIGHT} fill={page.backgroundColor || '#ffffff'} />

      {/* Panels + Clipped Contents */}
      {page.panels.map((panel) => {
        const d = panelToSvgPath(panel);
        const clippedItems = page.items.filter(
          (item) => item.clipToPanel && item.panelId === panel.id
        );
        return (
          <g key={panel.id}>
            {/* Panel Fill */}
            <path
              d={d}
              fill={panel.fill}
              stroke="none"
              onPointerDown={
                interactive && onPanelPointerDown
                  ? (e) => {
                      if (e.button === 1) return; // let middle-mouse pan bubble up
                      e.stopPropagation();
                      onPanelPointerDown(e, panel);
                    }
                  : undefined
              }
            />
            {/* Clipped Items inside this Panel */}
            <g clipPath={`url(#clip-panel-${panel.id})`}>
              {clippedItems.map((item) => renderSingleItem(item))}
            </g>
            {/* Panel Border drawn on top of clipped items */}
            {panel.showBorder && panel.strokeWidth > 0 && (
              <path
                d={d}
                fill="none"
                stroke={panel.stroke}
                strokeWidth={panel.strokeWidth}
                strokeLinejoin="miter"
                pointerEvents="none"
              />
            )}
          </g>
        );
      })}

      {/* Unclipped / Pop-out Items (Speech Bubbles, Manpu, SFX, Titles, Overflowing Art) */}
      <g>{unclippedItems.map((item) => renderSingleItem(item))}</g>

      {/* Footer Page Number */}
      {showFooter && (
        <text
          x={footerX}
          y={footerY}
          textAnchor={footerAnchor}
          fill="#222222"
          fontFamily={`"${settings.footerFontFamily}", sans-serif`}
          fontSize={settings.footerFontSize}
          style={{ userSelect: 'none' }}
          pointerEvents="none"
        >
          {pageNumber}
        </text>
      )}
    </>
  );
};
