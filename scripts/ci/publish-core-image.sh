#!/usr/bin/env bash
set -euo pipefail

image=${1:?Image repository required}
version=${2:?Image version required}
artifacts=${3:?Artifact directory required}
stable_pattern='(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)'
[[ "$version" =~ ^$stable_pattern(-[0-9A-Za-z.-]+)?$ ]]

if [[ "$image" == 127.0.0.1:*/* ]]; then
  copy_options=(--dest-tls-verify=false)
  read_options=(--tls-verify=false)
else
  authfile="${DOCKER_CONFIG:-$HOME/.docker}/config.json"
  copy_options=(--dest-authfile "$authfile")
  read_options=(--authfile "$authfile")
fi

temp=$(mktemp -d)
trap 'rm -rf -- "$temp"' EXIT

tag_digest() {
  if skopeo inspect --raw "${read_options[@]}" "docker://$image:$1" > "$temp/manifest.json" 2> "$temp/inspect-error"; then
    skopeo manifest-digest "$temp/manifest.json"
  # Neuere skopeo-Versionen schreiben den Fehler als `level=fatal msg="…: manifest unknown"` (mit schließendem Anführungszeichen).
  elif ! grep -Eq ': (manifest unknown|name unknown)(:.*)?"?$' "$temp/inspect-error"; then
    cat "$temp/inspect-error" >&2
    return 1
  fi
}

version_for_digest() {
  local digest="$1" published_version published_digest
  # Resolve aliases through the full version tags, newest first in case several versions share an index.
  while IFS= read -r published_version; do
    [[ -n "$published_version" ]] || continue
    published_digest=$(tag_digest "$published_version") || return
    if [[ "$published_digest" == "$digest" ]]; then
      printf '%s\n' "$published_version"
      return
    fi
  done <<< "$published_versions"
  printf 'No stable version tag points to index %s\n' "$digest" >&2
  return 1
}

refs=()
for arch in amd64 arm64; do
  artifact="$artifacts/core-image-$arch"
  digest=$(cat "$artifact/digest")
  [[ "$digest" =~ ^sha256:[a-f0-9]{64}$ ]]
  ref="$image@$digest"
  skopeo copy --preserve-digests "${copy_options[@]}" \
    "oci-archive:$artifact/image.tar" "docker://$ref"
  refs+=("$ref")
done

version_ref="$image:$version"
index=$(docker buildx imagetools create --dry-run "${refs[@]}")
# Buildx prints a trailing newline in dry-run mode. Hash the bytes of the index itself.
printf '%s' "$index" > "$temp/index.json"
index_digest=$(skopeo manifest-digest "$temp/index.json")
jq -e \
  --arg amd64 "${refs[0]##*@}" --arg arm64 "${refs[1]##*@}" '
    [.manifests[]
      | {platform: "\(.platform.os)/\(.platform.architecture)", digest}]
    | sort_by(.platform) == [
        {platform: "linux/amd64", digest: $amd64},
        {platform: "linux/arm64", digest: $arm64}
      ]' "$temp/index.json"

existing_digest=$(tag_digest "$version")
if [[ -n "$existing_digest" && "$existing_digest" != "$index_digest" ]]; then
  printf 'Refusing to overwrite %s: registry index %s differs from build index %s\n' \
    "$version_ref" "$existing_digest" "$index_digest" >&2
  exit 1
fi

moving_tags=()
if [[ "$version" != *-* ]]; then
  published_versions=""
  for tag in "${version%.*}" latest; do
    moving_digest=$(tag_digest "$tag")
    if [[ "$moving_digest" == "$index_digest" ]]; then
      continue
    fi
    if [[ -n "$moving_digest" ]]; then
      if [[ -z "$published_versions" ]]; then
        published_versions=$(skopeo list-tags "${read_options[@]}" "docker://$image" | \
          jq -r --arg pattern "^$stable_pattern$" '.Tags[]? | select(test($pattern))' | LC_ALL=C sort -Vr)
      fi
      current_version=$(version_for_digest "$moving_digest")
      newest=$(printf '%s\n' "$version" "$current_version" | LC_ALL=C sort -Vr | head -n 1)
      if [[ "$newest" != "$version" ]]; then
        printf 'Keeping %s:%s on newer version %s\n' "$image" "$tag" "$current_version"
        continue
      fi
    fi
    moving_tags+=(--tag "$image:$tag")
  done
fi

if [[ -z "$existing_digest" ]]; then
  docker buildx imagetools create --tag "$version_ref" "${refs[@]}"
  published_digest=$(tag_digest "$version")
  if [[ "$published_digest" != "$index_digest" ]]; then
    printf 'Published index for %s differs from build index %s\n' "$version_ref" "$index_digest" >&2
    exit 1
  fi
fi
if (( ${#moving_tags[@]} > 0 )); then
  docker buildx imagetools create "${moving_tags[@]}" "$image@$index_digest"
fi

# Attestations are attached by the release job to this verified index, outside the image manifests.
if [[ -n "${GITHUB_OUTPUT:-}" ]]; then
  printf 'digest=%s\n' "$index_digest" >> "$GITHUB_OUTPUT"
fi
