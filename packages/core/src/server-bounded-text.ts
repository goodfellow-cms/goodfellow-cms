/**
 * An answer's or a request's text, read no further than `limit` bytes:
 * `undefined` for a larger one, which is given up on there, so an address
 * someone else chose, or someone sending to a server, can't keep it reading.
 * One that says it's larger is given up on before it's read. Its stream is let
 * go without waiting for that to finish, since a request someone kept a clone
 * of lets go only once the clone is read or let go too.
 */
export async function boundedText(response: Response | Request, limit: number): Promise<string | undefined> {
  if (Number(response.headers.get("content-length")) > limit) {
    letGo(response.body?.cancel());
    return undefined;
  }
  const reader = response.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let read = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    read += value.byteLength;
    if (read > limit) {
      letGo(reader.cancel());
      return undefined;
    }
    text += decoder.decode(value, { stream: true });
  }
}

/** Lets a stream's cancelling finish, or fail, on its own. */
function letGo(cancelling: Promise<void> | undefined): void {
  cancelling?.catch(() => {});
}
