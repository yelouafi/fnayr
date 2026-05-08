import { useEffect, useRef, useState } from "react";
import { AssetBrowser as EditorAssetBrowser } from "@fnayr/editor-react";

const ASSET_BROWSER_HEIGHT_STORAGE_KEY = "editor-asset-browser-height-v2";
const ASSET_BROWSER_MIN_HEIGHT = 96;
const ASSET_BROWSER_DEFAULT_HEIGHT = 144;
const ASSET_BROWSER_STORED_MAX_HEIGHT = 720;
const ASSET_BROWSER_MAX_RATIO = 0.68;
const ASSET_BROWSER_RESIZE_STEP = 16;
const ASSET_BROWSER_RESIZE_LARGE_STEP = 48;

type AssetBrowserResizeDrag = {
  pointerId: number;
  startY: number;
  startHeight: number;
};

type ResizeBodyStyles = {
  cursor: string;
  userSelect: string;
};

function getInitialAssetBrowserHeight(): number {
  if (typeof window === "undefined") {
    return ASSET_BROWSER_DEFAULT_HEIGHT;
  }
  const stored = window.localStorage.getItem(ASSET_BROWSER_HEIGHT_STORAGE_KEY);
  const parsed = stored ? Number(stored) : NaN;
  return Number.isFinite(parsed)
    ? Math.min(
        Math.max(Math.round(parsed), ASSET_BROWSER_MIN_HEIGHT),
        ASSET_BROWSER_STORED_MAX_HEIGHT
      )
    : ASSET_BROWSER_DEFAULT_HEIGHT;
}

function getAssetBrowserMaxHeight(containerHeight: number): number {
  return Math.max(
    ASSET_BROWSER_MIN_HEIGHT,
    Math.floor(containerHeight * ASSET_BROWSER_MAX_RATIO)
  );
}

function clampAssetBrowserHeight(
  height: number,
  containerHeight: number
): number {
  return Math.min(
    Math.max(Math.round(height), ASSET_BROWSER_MIN_HEIGHT),
    getAssetBrowserMaxHeight(containerHeight)
  );
}

export function AssetBrowser() {
  const [collapsed, setCollapsed] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const [assetBrowserHeight, setAssetBrowserHeight] = useState(
    getInitialAssetBrowserHeight
  );
  const [assetBrowserMaxHeight, setAssetBrowserMaxHeight] = useState(
    ASSET_BROWSER_DEFAULT_HEIGHT
  );
  const assetBrowserHeightRef = useRef(assetBrowserHeight);
  const resizeDragRef = useRef<AssetBrowserResizeDrag | null>(null);
  const resizeBodyStylesRef = useRef<ResizeBodyStyles | null>(null);
  const [resizing, setResizing] = useState(false);

  const getPanelContainerHeight = () =>
    panelRef.current?.parentElement?.clientHeight ??
    (typeof window === "undefined"
      ? ASSET_BROWSER_DEFAULT_HEIGHT / ASSET_BROWSER_MAX_RATIO
      : window.innerHeight);

  const updateAssetBrowserHeight = (height: number) => {
    const next = clampAssetBrowserHeight(height, getPanelContainerHeight());
    assetBrowserHeightRef.current = next;
    setAssetBrowserHeight(next);
    return next;
  };

  const saveAssetBrowserHeight = () => {
    window.localStorage.setItem(
      ASSET_BROWSER_HEIGHT_STORAGE_KEY,
      String(assetBrowserHeightRef.current)
    );
  };

  const restoreResizeBodyStyles = () => {
    const previous = resizeBodyStylesRef.current;
    if (!previous) {
      return;
    }
    document.body.style.cursor = previous.cursor;
    document.body.style.userSelect = previous.userSelect;
    resizeBodyStylesRef.current = null;
  };

  useEffect(() => {
    const syncBounds = () => {
      const containerHeight = getPanelContainerHeight();
      setAssetBrowserMaxHeight(getAssetBrowserMaxHeight(containerHeight));
      setAssetBrowserHeight((height) => {
        const next = clampAssetBrowserHeight(height, containerHeight);
        assetBrowserHeightRef.current = next;
        return next;
      });
    };

    syncBounds();

    const parent = panelRef.current?.parentElement;
    if (!parent || typeof ResizeObserver === "undefined") {
      return;
    }

    const resizeObserver = new ResizeObserver(syncBounds);
    resizeObserver.observe(parent);
    return () => resizeObserver.disconnect();
  }, []);

  useEffect(() => {
    return () => {
      restoreResizeBodyStyles();
    };
  }, []);

  const handleResizePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) {
      return;
    }
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    resizeDragRef.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      startHeight: assetBrowserHeightRef.current,
    };
    resizeBodyStylesRef.current = {
      cursor: document.body.style.cursor,
      userSelect: document.body.style.userSelect,
    };
    document.body.style.cursor = "row-resize";
    document.body.style.userSelect = "none";
    setResizing(true);
  };

  const handleResizePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = resizeDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) {
      return;
    }
    e.preventDefault();
    updateAssetBrowserHeight(drag.startHeight + drag.startY - e.clientY);
  };

  const finishResize = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = resizeDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) {
      return;
    }
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    resizeDragRef.current = null;
    restoreResizeBodyStyles();
    saveAssetBrowserHeight();
    setResizing(false);
  };

  const handleResizeKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey
      ? ASSET_BROWSER_RESIZE_LARGE_STEP
      : ASSET_BROWSER_RESIZE_STEP;
    let nextHeight: number | null = null;

    if (e.key === "ArrowUp") {
      nextHeight = assetBrowserHeightRef.current + step;
    } else if (e.key === "ArrowDown") {
      nextHeight = assetBrowserHeightRef.current - step;
    } else if (e.key === "PageUp") {
      nextHeight =
        assetBrowserHeightRef.current + ASSET_BROWSER_RESIZE_LARGE_STEP;
    } else if (e.key === "PageDown") {
      nextHeight =
        assetBrowserHeightRef.current - ASSET_BROWSER_RESIZE_LARGE_STEP;
    } else if (e.key === "Home") {
      nextHeight = ASSET_BROWSER_MIN_HEIGHT;
    } else if (e.key === "End") {
      nextHeight = assetBrowserMaxHeight;
    }

    if (nextHeight == null) {
      return;
    }

    e.preventDefault();
    updateAssetBrowserHeight(nextHeight);
    saveAssetBrowserHeight();
  };

  return (
    <div
      ref={panelRef}
      data-testid="asset-browser"
      className="border-t border-subtle min-h-[96px] shrink-0 flex flex-col overflow-hidden"
      style={collapsed ? undefined : { height: assetBrowserHeight }}
    >
      <div
        data-testid="asset-browser-resize-handle"
        role="separator"
        aria-label="Resize assets panel"
        aria-orientation="horizontal"
        aria-valuemin={ASSET_BROWSER_MIN_HEIGHT}
        aria-valuemax={assetBrowserMaxHeight}
        aria-valuenow={assetBrowserHeight}
        tabIndex={0}
        title="Resize assets panel"
        onPointerDown={handleResizePointerDown}
        onPointerMove={handleResizePointerMove}
        onPointerUp={finishResize}
        onPointerCancel={finishResize}
        onKeyDown={handleResizeKeyDown}
        className={`group relative h-1.5 shrink-0 cursor-row-resize touch-none ${
          resizing ? "bg-accent/15" : "hover:bg-accent/10"
        }`}
      >
        <div
          className={`absolute left-1/2 top-1/2 h-px w-12 -translate-x-1/2 -translate-y-1/2 rounded-full ${
            resizing ? "bg-accent" : "bg-border group-hover:bg-accent/70"
          }`}
        />
      </div>
      <EditorAssetBrowser
        collapsed={collapsed}
        onCollapsedChange={setCollapsed}
      />
    </div>
  );
}
