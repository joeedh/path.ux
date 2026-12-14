/** The members of a button that the click guard reads. */
interface DisableableButton extends HTMLElement {
  readonly disabled: boolean;
}

/**
 * Makes `button` drop every click while it is disabled. Call it from the constructor: the capture
 * listener then runs before `onclick` and every other click listener on the button.
 */
export function dropClicksWhileDisabled(button: DisableableButton): void {
  button.addEventListener(
    "click",
    (e) => {
      if (button.disabled) {
        e.stopImmediatePropagation();
        e.preventDefault();
      }
    },
    { capture: true }
  );
}
