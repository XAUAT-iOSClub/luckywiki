/**
 * Serializes data for an inline script. Titles and descriptions are written by
 * authors, and a literal `</script>` or `<!--` would end the element early and
 * run whatever follows, so `<` is emitted as its JSON escape instead.
 */
export function serializeJsonLd(data: unknown) {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
