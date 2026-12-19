#!/usr/bin/env bash
# Gives the images CI published for a commit their version tag (D115), without
# building anything: the tag points to the very same digest.
#   release-images.sh <registry>/<owner> <commit> <version>
# Everything is checked on both images before the first tag is written. A
# version tag is never moved; a rerun finishes what a failed run left undone.
# Prints `reconciler=<digest>` and `status=<digest>`, for $GITHUB_OUTPUT.
set -euo pipefail

prefix="$1" commit="$2" version="$3"
fail() { echo "::error::$*" >&2; exit 1; }

[[ "$commit" =~ ^[0-9a-f]{40}$ ]] || fail "'$commit' is not a full commit hash"
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail "'$version' is not a version"

# Sets `digest` to what the registry serves for a tag, empty when the tag does
# not exist. Any other failure stops the script: a registry that does not
# answer must never read as "this tag is free".
errors="$(mktemp)"
trap 'rm -f "$errors"' EXIT
read_digest() {
  if digest="$(docker buildx imagetools inspect "$1" --format '{{json .Manifest.Digest}}' 2>"$errors" | tr -d '"')"; then
    [[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]] || fail "$1: unexpected digest '$digest'"
  elif grep -qF "$1: not found" "$errors"; then
    digest=""
  else
    cat "$errors" >&2
    fail "$1 could not be read"
  fi
}

parts=(reconciler status)
sources=()
for part in "${parts[@]}"; do
  image="$prefix/bivouac-$part"
  read_digest "$image:sha-${commit::7}"
  [ -n "$digest" ] || fail "$image:sha-${commit::7} does not exist: CI has not passed on this commit, or not yet"
  source="$digest"
  revision="$(docker buildx imagetools inspect "$image@$source" --format '{{json .Image}}' |
    jq -r '[.. | objects | .Labels? // empty | .["org.opencontainers.image.revision"]] | unique | map(tostring) | join(" ")')"
  [ "$revision" = "$commit" ] || fail "$image@$source was built from '$revision', not from $commit"
  read_digest "$image:v$version"
  [ -z "$digest" ] || [ "$digest" = "$source" ] || fail "$image:v$version already exists with another digest ($digest): a version never changes, release a new one"
  sources+=("$source")
done

for index in "${!parts[@]}"; do
  image="$prefix/bivouac-${parts[$index]}" source="${sources[$index]}"
  read_digest "$image:v$version"
  if [ -z "$digest" ]; then
    # --prefer-index=false: an exact copy of the source, whatever its kind.
    docker buildx imagetools create --prefer-index=false --tag "$image:v$version" "$image@$source" >&2
    read_digest "$image:v$version"
  fi
  [ "$digest" = "$source" ] || fail "$image:v$version is ${digest:-missing}, not $source"
  echo "${parts[$index]}=$source"
done
