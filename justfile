#!/usr/bin/env just --justfile

build:
    npm run build

# git switch to the HEAD of a PR number. Creates branch if needed
switch_to_pr pr_num:
    #!/usr/bin/env bash
    set -euo pipefail
    git config --add remote.origin.fetch '+refs/pull/*/head:refs/remotes/origin/pr/*'
    git fetch origin
    git switch pr/{{pr_num}} 2>/dev/null || git switch -c pr/{{pr_num}} origin/pr/{{pr_num}};
    git reset --hard origin/pr/{{pr_num}}

# Write a release version into the four version files. Commits, pushes and publishes nothing.
prep_release version:
    #!/usr/bin/env bash
    set -euo pipefail
    version={{quote(version)}}
    if ! [[ "$version" =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]]; then
        echo "prep_release: '$version' is not x.y.z. An rc version is never committed, see .repo-docs/ci-cd.md." >&2
        exit 1
    fi
    current="$(node -p 'require("./package.json").version')"
    highest="$(printf '%s\n%s\n' "$current" "$version" | sort -V | tail -n 1)"
    if [[ "$version" == "$current" || "$highest" != "$version" ]]; then
        echo "prep_release: $version is not higher than the current version, $current." >&2
        exit 1
    fi
    npm version "$version" --no-git-tag-version --ignore-scripts=false
    node scripts/check-versions.mjs
    echo "Left to do: promote '## Unreleased' in CHANGELOG.md, commit, then the release steps in .repo-docs/ci-cd.md."
    echo "Nothing was committed, pushed or published."
