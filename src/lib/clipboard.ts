/** Copies text from a click handler. Falls back to a selected off-screen
 * textarea where the async clipboard API is missing or refused: embedded
 * browsers and webviews often deny `clipboard-write`, and the promise then
 * rejects without a word. Resolves to whether anything was copied. */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Refused: try the selection route below.
  }
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.left = "-9999px";
  textarea.style.top = "0";
  // Inside a modal, so a focus trap on the dialog keeps the selection.
  (document.activeElement?.closest("[role=dialog]") ?? document.body).appendChild(textarea);
  textarea.focus();
  textarea.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    textarea.remove();
  }
}
