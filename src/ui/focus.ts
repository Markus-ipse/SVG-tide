export const TEXT_FIELD_ID = "text-content";

/** Put the cursor in the selected text's content field, ready to type over. */
export function focusTextField() {
  requestAnimationFrame(() => {
    const field = document.getElementById(TEXT_FIELD_ID);
    if (field instanceof HTMLTextAreaElement) {
      field.focus();
      field.select();
    }
  });
}
