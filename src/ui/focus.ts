import { flushSync } from "react-dom";

export const TEXT_FIELD_ID = "text-content";

/** Put the cursor in the selected text's content field, ready to type over. */
export function focusTextField() {
  const focus = () => {
    const field = document.getElementById(TEXT_FIELD_ID);
    if (!(field instanceof HTMLTextAreaElement)) return;
    field.focus();
    field.select();
  };
  // an iPhone only opens its keyboard while it is handling the touch; what the
  // browser does after a click can take the focus away again
  flushSync(() => {});
  focus();
  requestAnimationFrame(focus);
}
