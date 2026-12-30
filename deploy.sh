#!/bin/sh
# Publish the site files (not the Python files or tests) to the gh-pages branch, which GitHub Pages serves.
# ./deploy.sh build DIR only writes the site to DIR.
set -e
cd "$(dirname "$0")"
remote=$(git remote get-url origin); name=$(git config user.name); email=$(git config user.email); from=$(git rev-parse --short HEAD)
if [ "$1" = build ]; then dir=$2; else dir=$(mktemp -d); trap 'rm -rf "$dir"' EXIT; fi
(cd webapp && cp index.html style.css app.js engine.js data.js paths.js walk.js sw.js manifest.webmanifest icon-96.png icon-180.png icon-512.png share.png share-2.png robots.txt sitemap.xml "$dir" && cp -R r terrapin-trail-garage free-parking-umd visitor-parking-umd faculty-staff-parking-umd football-parking-umd "$dir")
touch "$dir/.nojekyll"
echo terppark.com > "$dir/CNAME" # without this file GitHub drops the domain at the next publish
cd "$dir"
# Browsers reuse a script for up to 10 minutes without asking. A new address for each changed file makes updates show at once.
for f in style.css data.js engine.js paths.js walk.js app.js; do
  v=$(shasum "$f" | cut -c1-8)
  sed "s/\"$f\"/\"$f?v=$v\"/" index.html > index.new && mv index.new index.html
  grep -q "\"$f?v=$v\"" index.html
done
if [ "$1" = build ]; then exit; fi
git init -q -b gh-pages
git add .
git -c user.name="$name" -c user.email="$email" commit -q -m "Publish site from $from"
git -c credential.helper= -c credential.helper='!gh auth git-credential' push -q --force "$remote" gh-pages
