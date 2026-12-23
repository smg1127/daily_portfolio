#!/usr/bin/env bash
# docs/data/<시장>.json 을 커밋·푸시한다
set -e
f="docs/data/$1.json"
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git add "$f"
git diff --cached --quiet && { echo "변경 없음"; exit 0; }
git commit -m "data: $1"
for i in 1 2 3; do
  git pull --rebase -X theirs && git push && exit 0
  sleep 5
done
exit 1
