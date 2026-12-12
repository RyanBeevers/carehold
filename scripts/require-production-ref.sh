#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
branch="${1:-main}"
case "$branch" in main|production|prod/personal|prod/macos) ;; *) exit 1;; esac
head="$(git rev-parse HEAD)"
[[ -z "$(git status --porcelain --untracked-files=normal)" ]] || { echo "Refusing dirty production checkout" >&2; exit 1; }
if [[ "${GITHUB_ACTIONS:-}" == true ]]; then
  [[ "${GITHUB_REF:-}" == "refs/heads/$branch" && "${GITHUB_SHA:-}" == "$head" ]] || { echo "Production must run from designated branch" >&2; exit 1; }
  remote="$(gh api "repos/$GITHUB_REPOSITORY/git/ref/heads/$branch" --jq .object.sha)"
else
  remote="$(git ls-remote --exit-code origin "refs/heads/$branch" | awk '{print $1}')"
fi
[[ "$remote" == "$head" ]] || { echo "HEAD is not current origin/$branch" >&2; exit 1; }
printf 'Verified production source: %s %s\n' "$branch" "$head"
