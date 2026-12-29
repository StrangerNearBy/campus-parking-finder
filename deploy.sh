#!/bin/sh
# Publish the site files (not the Python files or tests) to the gh-pages branch, which GitHub Pages serves.
set -e
cd "$(dirname "$0")"
remote=$(git remote get-url origin); name=$(git config user.name); email=$(git config user.email); from=$(git rev-parse --short HEAD)
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
(cd webapp && cp index.html style.css app.js engine.js data.js paths.js walk.js sw.js manifest.webmanifest icon.svg icon-180.png icon-512.png "$dir")
touch "$dir/.nojekyll"
cd "$dir"
git init -q -b gh-pages
git add .
git -c user.name="$name" -c user.email="$email" commit -q -m "Publish site from $from"
git -c credential.helper= -c credential.helper='!gh auth git-credential' push -q --force "$remote" gh-pages
