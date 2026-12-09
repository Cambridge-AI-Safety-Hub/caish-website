#!/bin/bash
# Copies the assistant's documentation into the store it answers from.
# The assistant never reads the sources themselves: it answers from the copies made by this
# script, so an edit reaches visitors only when someone runs this.
#
#   bash tools/faq-bot/publish-faq.sh mentor            # local copy, for testing with dev.sh
#   bash tools/faq-bot/publish-faq.sh fellow --live     # the real site (needs `npx wrangler login`)
#   MARS_BACKGROUND_FILE=/path/to/bot-background.md bash tools/faq-bot/publish-faq.sh background --live
#
# mentor and fellow are Google Docs, which must be shared as "anyone with the link can view".
# background (MARS history and mentor lists) is a text file kept outside this public
# repository: give its path in MARS_BACKGROUND_FILE.
set -euo pipefail
cd "$(dirname "$0")/../.."

case "${1:-}" in
  mentor) DOC=1so_108f-2HRcIbY-iEiITR0koxE9zaq3-CzxCqIuEnc ;;
  fellow) DOC=19ZW3ALcGFjZrfmykU8fB7CMqwUctMRIKayUCD5-f4oY ;;
  background) DOC="" ;;
  *) echo "Usage: publish-faq.sh mentor|fellow|background [--live]" >&2; exit 2 ;;
esac
WHERE=--local; [ "${2:-}" = "--live" ] && WHERE=--remote

TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
if [ "$1" = background ]; then
  [ -n "${MARS_BACKGROUND_FILE:-}" ] || { echo "ERROR: set MARS_BACKGROUND_FILE to the path of the background file." >&2; exit 2; }
  [ -f "$MARS_BACKGROUND_FILE" ] || { echo "ERROR: no file at $MARS_BACKGROUND_FILE" >&2; exit 1; }
  cp "$MARS_BACKGROUND_FILE" "$TMP/faq.txt"
else
  curl -sS -L --fail "https://docs.google.com/document/d/$DOC/export?format=txt" -o "$TMP/faq.txt" \
    || { echo "ERROR: could not download the $1 FAQ. Is the Doc still shared by link?" >&2; exit 1; }
fi

SIZE=$(wc -c < "$TMP/faq.txt" | tr -d ' ')
if grep -qi '<html' "$TMP/faq.txt"; then
  echo "ERROR: Google returned a web page, not the document text. The Doc is probably no longer shared by link." >&2; exit 1
fi
if [ "$SIZE" -lt 1500 ]; then
  echo "ERROR: the $1 text came back with only $SIZE characters. Refusing to publish something that short." >&2; exit 1
fi
if [ "$SIZE" -gt 150000 ]; then
  echo "ERROR: the $1 text is $SIZE characters. That is far larger than expected (about 10 to 40 thousand): check the Doc." >&2; exit 1
fi

UNFINISHED=$(grep -ciE 'TODO|\[later\]|\[unfinished\]|WIP|NEEDS UPDATING' "$TMP/faq.txt" || true)
echo "$1: $SIZE characters, $UNFINISHED lines marked unfinished (the assistant says 'not written yet' for those)."
npx wrangler kv key put $WHERE --binding FAQ "$1" --path "$TMP/faq.txt" | tail -1
echo "Published to the $([ $WHERE = --remote ] && echo LIVE site || echo local test copy)."
