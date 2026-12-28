import { useCallback, useEffect, useRef } from 'react';

/**
 * Imperatively synchronizes the HTML `inert` property and attribute on a DOM node.
 * React 18 does not reliably serialize boolean `inert` JSX props across all browsers
 * and WebViews, so updating the DOM node imperatively ensures consistent exclusion
 * from tab order and the accessibility tree.
 */
export function applyInert(node: HTMLElement | null, inert: boolean): void {
  if (!node) return;
  if ('inert' in node) {
    node.inert = inert;
  }
  if (inert) {
    node.setAttribute('inert', '');
  } else {
    node.removeAttribute('inert');
  }
}

/**
 * React 18-compatible hook for managing the `inert` state of a DOM element.
 * Accepts an optional `onBeforeInert` callback that runs immediately before
 * the node transitions to `inert = true` (useful for handing off focus when
 * `document.activeElement` is inside the subtree becoming inert).
 */
export function useInert<T extends HTMLElement = HTMLElement>(
  inert: boolean,
  onBeforeInert?: (node: T) => void
) {
  const nodeRef = useRef<T | null>(null);
  const inertRef = useRef(inert);
  inertRef.current = inert;
  const onBeforeInertRef = useRef(onBeforeInert);
  onBeforeInertRef.current = onBeforeInert;

  useEffect(() => {
    const node = nodeRef.current;
    if (!node) return;
    if (inert) {
      onBeforeInertRef.current?.(node);
    }
    applyInert(node, inert);
  }, [inert]);

  const ref = useCallback((node: T | null) => {
    nodeRef.current = node;
    applyInert(node, inertRef.current);
  }, []);

  return { ref, nodeRef };
}
