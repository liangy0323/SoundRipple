#!/usr/bin/env bash
# 仅供 Release 工作流使用。先核实标签和提交，再核验草稿中的每一个附件。
set -euo pipefail
: "${TAG:?}" "${GITHUB_REPOSITORY:?}" "${GH_TOKEN:?}" "${GITHUB_SHA:?}" "${GITHUB_REF_TYPE:?}"
repo="repos/$GITHUB_REPOSITORY"
commit=$(git rev-parse HEAD)
test "$commit" = "$(git rev-parse "$GITHUB_SHA^{commit}")"
test "$TAG" = "v$(jq -r .version package.json)"
jq -e --arg tag "$TAG" '.tag == $tag and (.assets | length == 6)' release-assets/latest.json >/dev/null
(cd release-assets && sha256sum --check --strict SHA256SUMS.txt)
files=(release-assets/*)
test "${#files[@]}" = 8

args=(--repo "$GITHUB_REPOSITORY" --title "SoundRipple $TAG" --target "$commit" --notes-file release-body.md --draft)
if [[ "$PRERELEASE" == true ]]; then args+=(--prerelease); fi
refs=$(gh api "$repo/git/matching-refs/tags/$TAG")
if jq -e --arg tag "refs/tags/$TAG" 'any(.[]; .ref == $tag)' <<<"$refs" >/dev/null; then
  test "$(gh api "$repo/commits/$TAG" --jq .sha)" = "$commit"
  args+=(--verify-tag)
elif [[ "$GITHUB_REF_TYPE" == tag ]]; then
  echo "::error::远端标签已删除，停止发布"
  exit 1
fi
if gh release view "$TAG" --repo "$GITHUB_REPOSITORY" >/dev/null 2>&1; then
  echo "::error::此版本已有 Release 或草稿，请先检查已有附件"
  exit 1
fi

gh release create "$TAG" "${files[@]}" "${args[@]}"
id=$(gh release view "$TAG" --repo "$GITHUB_REPOSITORY" --json databaseId --jq .databaseId)
release=$(gh api "$repo/releases/$id")
jq -e --arg tag "$TAG" '.draft and .tag_name == $tag and (.assets | length == 8)' <<<"$release" >/dev/null
for path in "${files[@]}"; do
  hash=$(sha256sum "$path" | cut -d' ' -f1)
  jq -e --arg name "${path##*/}" --arg digest "sha256:$hash" --argjson size "$(stat -c %s "$path")" \
    'any(.assets[]; .name == $name and .state == "uploaded" and .size == $size and .digest == $digest)' \
    <<<"$release" >/dev/null || { echo "::error::附件校验失败 $path"; exit 1; }
  echo "SHA256 OK $path"
done

if [[ "$DRAFT" != true ]]; then
  gh release edit "$TAG" --repo "$GITHUB_REPOSITORY" --draft=false
  test "$(gh api "$repo/commits/$TAG" --jq .sha)" = "$commit"
fi
gh api "$repo/releases/$id" | jq -e --argjson draft "$DRAFT" --argjson pre "$PRERELEASE" \
  'select(.draft == $draft and .prerelease == $pre and (.assets | length == 8)) | .html_url' | tee -a "$GITHUB_STEP_SUMMARY"
