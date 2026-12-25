import type { KeyboardEvent } from "react";

/**
 * Whether a key is part of typing a word with an input method, as Japanese, Chinese, and Korean are typed: the
 * Enter that confirms the word, and the arrows and Escape that choose or drop it, aren't for the field's own keys.
 * Safari says the composing is over just before the Enter that ends it, but still gives it key code 229.
 */
export function isComposing(event: KeyboardEvent): boolean {
  return event.nativeEvent.isComposing || event.keyCode === 229;
}
