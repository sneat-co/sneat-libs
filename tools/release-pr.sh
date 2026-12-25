#!/usr/bin/env bash
# Opens the release pull request, and proves beforehand that it can.
#
# Three releases generated and pushed a correct release branch and then failed,
# because the token could push but not open a pull request (backstage lesson
# release-preparation-must-verify-pr-permission).
#
#   release-pr.sh preflight                  fail unless GH_TOKEN may open one
#   release-pr.sh open <branch> <version>    open it for a branch already pushed
set -euo pipefail

: "${GITHUB_REPOSITORY:?}" "${GH_TOKEN:?}"

preflight() {
  # A request that can never create anything: head and base are both main.
  # A token without "pull-requests: write" is refused with 403; one that has it
  # is told that there is nothing to compare. Any other answer stops the run.
  #
  # Not proven: whether GitHub also applies "Allow GitHub Actions to create and
  # approve pull requests" to this request. If that setting is off and this
  # passes, `open` fails after the push and prints how to finish the release.
  local answer
  if answer="$(gh api "repos/${GITHUB_REPOSITORY}/pulls" -f title=preflight -f head=main -f base=main 2>&1)"; then
    echo "::error title=Release preflight::GitHub accepted a pull request from main to main: ${answer}" >&2
    return 1
  fi
  case "${answer}" in
    *'No commits between main and main'*)
      echo 'The token has permission to write pull requests.' ;;
    *)
      printf '%s\n' "${answer}" >&2
      echo '::error title=Release preflight::Could not confirm that this token can open the release pull request, so nothing was generated or pushed. GitHub'"'"'s answer is above. If it is a refusal, check "pull-requests: write" in this workflow, and "Allow GitHub Actions to create and approve pull requests" at enterprise, organisation and repository level. Otherwise run this workflow again.' >&2
      return 1 ;;
  esac
}

open_pr() {
  local branch="$1" version="$2"
  gh pr create \
    --base main \
    --head "${branch}" \
    --title "chore(release): prepare ${version}" \
    --body "Versions the fixed Sneat libraries release on a protected branch. Merging publishes and tags the exact CI-checked main revision; the publish job never mutates main." && return 0
  # Not HEAD: a person finishes the release from a clone of main.
  local commit
  commit="$(git ls-remote origin "refs/heads/${branch}" | cut -f1)" || commit=""
  cat >&2 <<EOF
::error title=Release branch pushed without a pull request::${branch} is pushed at ${commit:-an unknown commit}. Do not prepare another release; finish this one with the commands below.
From a clone of main, with gh logged in as a person who may open pull requests here (not SNEAT_CI_READWRITE_TOKEN, which may not):
  export GITHUB_REPOSITORY=${GITHUB_REPOSITORY} GH_TOKEN="\$(gh auth token)"
  tools/release-pr.sh open ${branch} ${version}
  gh workflow run ci.yml --repo ${GITHUB_REPOSITORY} --ref ${branch}
EOF
  return 1
}

case "${1:-}" in
  preflight) preflight ;;
  open) open_pr "${2:?branch}" "${3:?version}" ;;
  *) echo 'usage: release-pr.sh preflight | open <branch> <version>' >&2; exit 2 ;;
esac
