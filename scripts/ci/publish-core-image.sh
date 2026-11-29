#!/usr/bin/env bash
set -euo pipefail

image=${1:?Image repository required}
version=${2:?Image version required}
artifacts=${3:?Artifact directory required}
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]]

if [[ "$image" == 127.0.0.1:*/* ]]; then
  registry_options=(--dest-tls-verify=false)
else
  registry_options=(--dest-authfile "${DOCKER_CONFIG:-$HOME/.docker}/config.json")
fi

refs=()
for arch in amd64 arm64; do
  artifact="$artifacts/core-image-$arch"
  digest=$(cat "$artifact/digest")
  [[ "$digest" =~ ^sha256:[a-f0-9]{64}$ ]]
  ref="$image@$digest"
  skopeo copy --preserve-digests "${registry_options[@]}" \
    "oci-archive:$artifact/image.tar" "docker://$ref"
  refs+=("$ref")
done

version_ref="$image:$version"
docker buildx imagetools create --tag "$version_ref" "${refs[@]}"
docker buildx imagetools inspect --raw "$version_ref" | jq -e \
  --arg amd64 "${refs[0]##*@}" --arg arm64 "${refs[1]##*@}" '
    [.manifests[]
      | select(.annotations["vnd.docker.reference.type"] != "attestation-manifest")
      | {platform: "\(.platform.os)/\(.platform.architecture)", digest}]
    | sort_by(.platform) == [
        {platform: "linux/amd64", digest: $amd64},
        {platform: "linux/arm64", digest: $arm64}
      ]'

if [[ "$version" != *-* ]]; then
  docker buildx imagetools create --tag "$image:${version%.*}" --tag "$image:latest" "$version_ref"
fi
