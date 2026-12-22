#!/usr/bin/env bash
# Builds the GitHub Pages site into the given folder:
#   /                      the game from main
#   /preview/              a list of the open pull requests, with play links
#   /preview/pr-<number>/  the game from that pull request
# Run from a checkout of main, with GITHUB_REPOSITORY and GH_TOKEN set.
set -euo pipefail

out=${1:?usage: build-site.sh <output folder>}
max_previews=15   # each copy is about 26 MB, and a Pages site can be at most 1 GB

# Copy one commit's files, without .github and without symlinks.
export_commit() {
  mkdir -p "$2"
  git archive "$1" | tar -x -C "$2"
  rm -rf "$2/.github"
  find "$2" -type l -delete
}

rm -rf "$out"
export_commit HEAD "$out"
rm -rf "$out/preview"
mkdir -p "$out/preview"

prs=$(gh api "repos/$GITHUB_REPOSITORY/pulls?state=open&sort=updated&direction=desc&per_page=100" |
  jq -c --arg repo "$GITHUB_REPOSITORY" --argjson max "$max_previews" \
    '[.[] | select(.head.repo.full_name == $repo) | {number, title, draft, sha: .head.sha}] | .[:$max]')

while read -r number sha; do
  [ -n "$number" ] || continue
  dir="$out/preview/pr-$number"
  git fetch --quiet --depth=1 origin "$sha"
  export_commit "$sha" "$dir"
  # Pages lets browsers keep files for 10 minutes, so tie the scripts to the commit.
  if [ -f "$dir/index.html" ]; then
    sed -i -E "s/(<script[^>]* src=\"[^\":?]+\.js)\"/\1?v=${sha:0:7}\"/" "$dir/index.html"
  fi
  echo "Built preview/pr-$number from ${sha:0:7}"
done < <(jq -r '.[] | "\(.number) \(.sha)"' <<<"$prs")

{
  cat <<'HTML'
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Moto Hunter previews</title>
<style>
  body { margin: 0 auto; max-width: 40rem; padding: 1.5rem 1rem; background: #17120f; color: #f3e9dc; font: 1.05rem/1.5 system-ui, sans-serif; }
  h1 { font-size: 1.5rem; }
  ul { list-style: none; padding: 0; }
  a.play { display: block; margin: 0 0 .75rem; padding: 1rem; border-radius: .5rem; background: #2c211a; color: #ffb366; text-decoration: none; font-weight: 600; }
  a.play:hover, a.play:focus { background: #3b2c22; }
  small { display: block; color: #bfae9c; font-weight: 400; }
</style>
</head>
<body>
<h1>Moto Hunter previews</h1>
<p>Versions still being worked on. Tap one to play it.</p>
<ul>
HTML
  jq -r '.[] | "<li><a class=\"play\" href=\"pr-\(.number)/?v=\(.sha[:7])\">\(.title | @html)<small>PR \(.number)\(if .draft then ", draft" else "" end), \(.sha[:7])</small></a></li>"' <<<"$prs"
  [ "$prs" != "[]" ] || echo '<li>Nothing is waiting right now.</li>'
  cat <<'HTML'
</ul>
<p><a class="play" href="../">Play the live version</a></p>
</body>
</html>
HTML
} > "$out/preview/index.html"

du -sh "$out"
