import { RefObject, useEffect } from "react";

const DEFAULT_MULTILINE_MIN_PX = 104;
const DEFAULT_MAX_PX = 360;

function shouldSkipAutoGrow(el: HTMLTextAreaElement): boolean {
  if (!el || el.tagName !== "TEXTAREA") return true;
  if (el.getAttribute("data-no-autogrow") === "true") return true;
  if (el.getAttribute("data-autogrow") === "true") return false;
  // Preserve full-height flex editors (e.g. full-screen notes/code editors)
  if (
    el.classList.contains("h-full") ||
    el.classList.contains("flex-1") ||
    el.classList.contains("gm-no-autogrow")
  ) {
    return true;
  }
  return false;
}

function resolveBounds(
  el: HTMLTextAreaElement,
  computed: CSSStyleDeclaration
): { minHeight: number; maxHeight: number } {
  const explicitMin = Number(el.getAttribute("data-autogrow-min"));
  const explicitMax = Number(el.getAttribute("data-autogrow-max"));

  const cssMin = Number.parseFloat(computed.minHeight);
  const cssMax = Number.parseFloat(computed.maxHeight);

  const rowsAttr = Number(el.getAttribute("rows") || "0");
  const isSingleLine = rowsAttr === 1;

  let minHeight: number;
  if (Number.isFinite(explicitMin) && explicitMin > 0) {
    minHeight = explicitMin;
  } else if (isSingleLine) {
    minHeight = Number.isFinite(cssMin) && cssMin > 0 ? cssMin : 44;
  } else {
    minHeight =
      Number.isFinite(cssMin) && cssMin >= DEFAULT_MULTILINE_MIN_PX
        ? cssMin
        : DEFAULT_MULTILINE_MIN_PX;
  }

  let maxHeight: number;
  if (Number.isFinite(explicitMax) && explicitMax > 0) {
    maxHeight = explicitMax;
  } else if (Number.isFinite(cssMax) && cssMax > minHeight && cssMax < 1600) {
    maxHeight = cssMax;
  } else {
    maxHeight = DEFAULT_MAX_PX;
  }

  return { minHeight, maxHeight };
}

/**
 * Automatically adjusts a textarea's height to fit its content while keeping
 * a comfortable minimum height so users can see text distribution clearly.
 */
export function resizeTextareaElement(el: HTMLTextAreaElement | null): void {
  if (!el || typeof window === "undefined") return;
  if (shouldSkipAutoGrow(el)) return;
  // Skip detached / hidden elements (zero layout work)
  if (el.offsetParent === null && el.getBoundingClientRect().width === 0) return;

  const computed = window.getComputedStyle(el);
  const { minHeight, maxHeight } = resolveBounds(el, computed);
  const borderBoxExtra =
    computed.boxSizing === "border-box"
      ? (Number.parseFloat(computed.borderTopWidth) || 0) +
        (Number.parseFloat(computed.borderBottomWidth) || 0)
      : 0;

  if (el.style.resize !== "none") el.style.resize = "none";
  const minStr = `${minHeight}px`;
  const maxStr = `${maxHeight}px`;
  if (el.style.minHeight !== minStr) el.style.minHeight = minStr;
  if (el.style.maxHeight !== maxStr) el.style.maxHeight = maxStr;

  const prevHeight = el.style.height;
  el.style.height = "auto";
  const contentHeight = el.scrollHeight + borderBoxExtra;
  const clamped = Math.max(minHeight, Math.min(contentHeight, maxHeight));
  const nextHeight = `${Math.ceil(clamped)}px`;

  el.style.height = prevHeight !== nextHeight ? nextHeight : prevHeight;

  const nextOverflow = contentHeight > maxHeight + 2 ? "auto" : "hidden";
  if (el.style.overflowY !== nextOverflow) {
    el.style.overflowY = nextOverflow;
  }
}

/**
 * React hook for controlled textareas so programmatic value changes
 * (defaults, Drive picker links, resets) expand immediately.
 */
export function useAutoGrowTextarea(
  ref: RefObject<HTMLTextAreaElement | null>,
  value: string,
  deps: unknown[] = []
): void {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const raf = window.requestAnimationFrame(() => resizeTextareaElement(el));
    return () => window.cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref, value, ...deps]);
}

/**
 * Global auto-grow initializer mounted once in App.tsx so every textarea across
 * modals and forms grows smoothly with zero unnecessary whole-DOM scans.
 */
export function initGlobalAutoGrowTextareas(): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return () => {};
  }

  const pendingTargets = new Set<HTMLTextAreaElement>();
  let rafId = 0;
  let resizeTimer: number | null = null;

  const flushPending = () => {
    rafId = 0;
    if (pendingTargets.size === 0) return;
    pendingTargets.forEach((el) => {
      if (el.isConnected) resizeTextareaElement(el);
    });
    pendingTargets.clear();
  };

  const enqueueTextarea = (el: HTMLTextAreaElement) => {
    pendingTargets.add(el);
    if (!rafId) {
      rafId = window.requestAnimationFrame(flushPending);
    }
  };

  const scheduleResizeAll = () => {
    if (resizeTimer !== null) {
      window.clearTimeout(resizeTimer);
    }
    resizeTimer = window.setTimeout(() => {
      resizeTimer = null;
      document.querySelectorAll<HTMLTextAreaElement>("textarea").forEach(enqueueTextarea);
    }, 120);
  };

  const handleFieldEvent = (event: Event) => {
    const target = event.target;
    if (target instanceof HTMLTextAreaElement) {
      resizeTextareaElement(target);
    }
  };

  document.addEventListener("input", handleFieldEvent, true);
  document.addEventListener("change", handleFieldEvent, true);
  document.addEventListener("focus", handleFieldEvent, true);
  window.addEventListener("resize", scheduleResizeAll, { passive: true });

  const observer = new MutationObserver((mutations) => {
    for (let i = 0; i < mutations.length; i++) {
      const added = mutations[i].addedNodes;
      for (let j = 0; j < added.length; j++) {
        const node = added[j];
        if (node instanceof HTMLTextAreaElement) {
          enqueueTextarea(node);
        } else if (node instanceof HTMLElement && node.childElementCount > 0) {
          const nested = node.getElementsByTagName("textarea");
          for (let k = 0; k < nested.length; k++) {
            enqueueTextarea(nested[k]);
          }
        }
      }
    }
  });

  if (document.body) {
    observer.observe(document.body, { childList: true, subtree: true });
  }

  document.querySelectorAll<HTMLTextAreaElement>("textarea").forEach(enqueueTextarea);

  return () => {
    if (rafId) window.cancelAnimationFrame(rafId);
    if (resizeTimer !== null) window.clearTimeout(resizeTimer);
    pendingTargets.clear();
    document.removeEventListener("input", handleFieldEvent, true);
    document.removeEventListener("change", handleFieldEvent, true);
    document.removeEventListener("focus", handleFieldEvent, true);
    window.removeEventListener("resize", scheduleResizeAll);
    observer.disconnect();
  };
}
