# Prints the newest copy that .github/workflows/packages.yml itself made on this branch: "<artifact id> <sha256>".
name=$1
gh api "repos/$GITHUB_REPOSITORY/actions/artifacts?name=$name&per_page=30" \
  --jq '.artifacts[] | select(.expired | not) | "\(.id) \(.workflow_run.id) \(.digest)"' > found.txt
while read -r id run digest; do
  if gh api "repos/$GITHUB_REPOSITORY/actions/runs/$run" --jq '[.path, .head_branch, .event, .conclusion, (.head_repository.id == .repository.id)] | join(" ")' \
    | tee -a runs.txt | grep -qxF ".github/workflows/packages.yml $GITHUB_REF_NAME push success true"; then
    echo "$id ${digest#sha256:}"; exit 0
  fi
  echo "refused $id from run $run: $(tail -1 runs.txt)" >&2
done < found.txt
