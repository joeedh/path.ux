// the on-screen keyboard (stage 5, D4): while a text field has focus, the screen keeps its height
// and the field is scrolled into the part of the window the keyboard leaves

import { isMobileUI } from "../config/const";

const TEXT_INPUTS = new Set([
  "text",
  "search",
  "email",
  "url",
  "tel",
  "password",
  "number",
  "date",
  "time",
  "datetime-local",
  "month",
  "week",
]);

/** The text field that has the focus, looked for through shadow roots, or undefined. */
export function focusedTextField(): HTMLElement | undefined {
  let active: Element | null = document.activeElement;
  while (active?.shadowRoot?.activeElement) {
    active = active.shadowRoot.activeElement;
  }
  if (!(active instanceof HTMLElement)) {
    return undefined;
  }
  if (active instanceof HTMLTextAreaElement || active.isContentEditable) {
    return active;
  }
  if (active instanceof HTMLInputElement && TEXT_INPUTS.has(active.type)) {
    return active;
  }
  return undefined;
}

// the nearest ancestor of `elem` that scrolls vertically, crossing shadow roots
function scrollParent(elem: Element): HTMLElement | undefined {
  let node: Node | null = elem.parentNode;
  while (node) {
    if (node instanceof HTMLElement) {
      const overflow = getComputedStyle(node).overflowY;
      if ((overflow === "auto" || overflow === "scroll") && node.scrollHeight > node.clientHeight) {
        return node;
      }
    }
    node = node instanceof ShadowRoot ? node.host : node.parentNode;
  }
  return undefined;
}

/**
 * Scrolls `field` inside its own scrolling area until it is above the keyboard, leaving the
 * screen where it is, so that pointer positions still map to the same places.
 */
export function scrollAboveKeyboard(field: HTMLElement) {
  const view = window.visualViewport;
  if (!view) {
    return;
  }
  const visibleBottom = view.offsetTop + view.height;
  const rect = field.getBoundingClientRect();
  const parent = scrollParent(field);
  if (parent && rect.bottom > visibleBottom) {
    parent.scrollTop += rect.bottom - visibleBottom + 8;
  }
}

/**
 * Decides the size a full-window screen lays out at. In a touch shell, a shorter height while a
 * text field has focus, which is what an on-screen keyboard makes, waits until the field loses
 * it. A change of width, which a rotation makes, is applied at once.
 */
export class KeyboardViewport {
  private applied: [number, number] | undefined;
  private stop: (() => void) | undefined;

  /**
   * The size to lay out at, given the window's. Only a touch shell defers, and only a shorter
   * height: a keyboard never makes the window taller, so a keyboard closed with the focus kept,
   * or after a rotation, gives the height back at once.
   */
  sizeFor(width: number, height: number): [number, number] {
    const applied = this.applied;
    const keyboard = isMobileUI() && applied?.[0] === width && height < applied[1];
    if (keyboard && focusedTextField()) {
      return [width, applied[1]];
    }
    this.applied = [width, height];
    return [width, height];
  }

  /**
   * Starts hearing the focus leave a field, which calls `relayout`, and the visual viewport
   * resizing, which scrolls the focused field above the keyboard.
   */
  listen(relayout: () => void) {
    if (this.stop) {
      return;
    }
    // the blur lands before the next field takes the focus, so the check waits a task
    const onFocusOut = () => setTimeout(relayout, 0);
    const onViewport = () => {
      const field = focusedTextField();
      if (field) {
        scrollAboveKeyboard(field);
      }
    };
    // path-controller's polyfill stands in a visualViewport that has no events
    const view = window.visualViewport;
    const viewEvents = typeof view?.addEventListener === "function" ? view : undefined;
    window.addEventListener("focusout", onFocusOut, true);
    viewEvents?.addEventListener("resize", onViewport);
    this.stop = () => {
      window.removeEventListener("focusout", onFocusOut, true);
      viewEvents?.removeEventListener("resize", onViewport);
    };
  }

  unlisten() {
    this.stop?.();
    this.stop = undefined;
  }
}
