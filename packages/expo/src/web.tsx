import { type ComponentProps, useRef } from "react";
import { type GestureResponderEvent, Platform, type StyleProp, View, type ViewStyle } from "react-native";
import { WebView } from "react-native-webview";
import { FRAME_ORIGINS, frameRequest, isFramedAddress, isTap, type TouchPoint, wasTapped } from "./frames.js";
import { useNativeSite } from "./site.js";

/** An HTML attribute's value, escaped. */
function attribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

type LoadRequest = Parameters<NonNullable<ComponentProps<typeof WebView>["onShouldStartLoadWithRequest"]>>[0];

/** Where a touch is on the screen. */
const pointOf = (event: GestureResponderEvent): TouchPoint => ({
  x: event.nativeEvent.pageX,
  y: event.nativeEvent.pageY,
});

/**
 * Another site's page in a frame of the app's own, such as a video player or a
 * Google form, as tall as `height` or as wide as `aspect` says. It stays on
 * that site: links elsewhere open in the phone's browser when they're tapped.
 */
export function WebFrame({
  uri,
  title,
  aspect,
  height,
  style,
}: {
  uri: string;
  title: string;
  /** Width over height, such as 16 / 9; or `height`. */
  aspect?: number;
  height?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const site = useNativeSite();
  // Where the frame's touch started, and when the person's last tap in it ended, so only a page they tapped through
  // to opens in the browser, once for each tap.
  const touchStart = useRef<TouchPoint | undefined>(undefined);
  const tappedAt = useRef<number | undefined>(undefined);
  const stay = (request: LoadRequest) => {
    const go = frameRequest(uri, request, wasTapped(request, tappedAt.current, Platform.OS === "android"));
    if (go === "open") {
      tappedAt.current = undefined;
      site.open(request.url);
    }
    return go === "stay";
  };
  return (
    <View
      accessibilityLabel={title}
      onTouchStart={(event) => {
        touchStart.current = pointOf(event);
      }}
      onTouchEnd={(event) => {
        if (isTap(touchStart.current, pointOf(event))) tappedAt.current = Date.now();
        touchStart.current = undefined;
      }}
      onTouchCancel={() => {
        touchStart.current = undefined;
      }}
      style={[
        {
          width: "100%",
          overflow: "hidden",
          borderRadius: site.theme.radius,
          backgroundColor: site.theme.colors.muted,
        },
        height ? { height } : { aspectRatio: aspect ?? 16 / 9 },
        style,
      ]}
    >
      {isFramedAddress(uri) && (
        <WebView
          source={{ uri }}
          originWhitelist={FRAME_ORIGINS}
          allowsFullscreenVideo
          allowsInlineMediaPlayback
          mediaPlaybackRequiresUserAction
          setSupportMultipleWindows={false}
          onShouldStartLoadWithRequest={stay}
          style={{ flex: 1, backgroundColor: "transparent" }}
        />
      )}
    </View>
  );
}

/**
 * An uploaded video or sound file, with the phone's own player, from the
 * site's address: apps keep pictures, but leave larger files to the site.
 */
export function MediaPlayer({
  src,
  kind,
  title,
  poster,
  captions,
  language,
  loop,
  autoplay,
  muted,
  aspect,
  style,
}: {
  src: string;
  kind: "video" | "audio";
  title?: string;
  poster?: string;
  /** A WebVTT file of the video's captions. */
  captions?: string;
  language?: string;
  loop?: boolean;
  autoplay?: boolean;
  muted?: boolean;
  /** Width over height for a video; a sound file's player is one line tall. */
  aspect?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const site = useNativeSite();
  const address = site.address(src);
  const flags = [
    "controls",
    loop && "loop",
    autoplay && "autoplay",
    (muted || autoplay) && "muted",
    kind === "video" && "playsinline",
  ]
    .filter(Boolean)
    .join(" ");
  const track = captions
    ? `<track kind="captions" default src="${attribute(site.address(captions))}" srclang="${attribute(language ?? "en")}">`
    : "";
  const media =
    kind === "video"
      ? `<video ${flags} preload="metadata" src="${attribute(address)}"${poster ? ` poster="${attribute(site.media(poster))}"` : ""}${title ? ` aria-label="${attribute(title)}"` : ""}>${track}</video>`
      : `<audio ${flags} preload="metadata" src="${attribute(address)}"${title ? ` aria-label="${attribute(title)}"` : ""}></audio>`;
  const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;height:100%;background:transparent}video,audio{display:block;width:100%;height:100%}</style></head><body>${media}</body></html>`;
  return (
    <View
      style={[
        { width: "100%", overflow: "hidden", borderRadius: kind === "video" ? site.theme.radius : 0 },
        kind === "video" ? { aspectRatio: aspect ?? 16 / 9, backgroundColor: "#000" } : { height: 56 },
        style,
      ]}
    >
      <WebView
        source={{ html, baseUrl: site.address("/") }}
        javaScriptEnabled={false}
        originWhitelist={["https://*", "http://*"]}
        allowsFullscreenVideo
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={!autoplay}
        setSupportMultipleWindows={false}
        onShouldStartLoadWithRequest={(request) =>
          request.url === "about:blank" || request.url.startsWith(site.address("/"))
        }
        style={{ flex: 1, backgroundColor: "transparent" }}
      />
    </View>
  );
}
