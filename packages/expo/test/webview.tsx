// react-native-webview for tests, which run React Native's parts through react-native-web: a plain box, whose props
// a test can read, such as what it asks before going to a page.
import { createElement } from "react";

/** The props of the stand-in drawn last. */
export const shown: { props?: Record<string, unknown> } = {};

export function WebView(props: Record<string, unknown> & { source?: { uri?: string } }) {
  shown.props = props;
  return createElement("div", { "data-webview": props.source?.uri ?? "html" });
}

export default WebView;
