#!/usr/bin/env bash
# Fails if a secret is in tracked/staged files or anywhere in git history. Never prints a secret.
set -uo pipefail
set +x
cd "$(git rev-parse --show-toplevel)"
fail=0
bad() { echo "SECRET CHECK FAILED: $1"; fail=1; }

tracked=$(git ls-files)
echo "$tracked" | grep -E '(^|/)\.env($|\.)' | grep -v '\.env\.example$' && bad "env file is tracked"
git log --all --name-only --pretty=format: | grep -E '(^|/)\.env($|\.)' | grep -v '\.env\.example$' && bad "env file in history"

# Everything that has been or is about to be published: staged content plus all history.
blob=$( { git grep --cached -I -h -e '' -- . ':!lib'; git log --all -p --no-color --format='%an %ae %B'; } 2>/dev/null )

# 1. Exact values of secrets held in local env files (matched with or without 0x, any case).
for f in .env .env.*; do
  [ -f "$f" ] && [ "$f" != ".env.example" ] || continue
  while IFS='=' read -r name value; do
    value=${value%$'\r'}
    case "$name" in *KEY*|*SECRET*|*TOKEN*|*MNEMONIC*|*PASSWORD*) ;; *) continue ;; esac
    value=${value#0x}
    [ ${#value} -ge 16 ] || continue
    grep -qiFf <(printf '%s\n' "$value") <<<"$blob" && bad "value of $name from $f"
  done < "$f"
done

# 2. Generic patterns.
grep -qE '(PRIVATE_KEY|SECRET|MNEMONIC)["'"'"']?[[:space:]]*[=:][[:space:]]*["'"'"']?(0x)?[0-9a-fA-F]{64}' <<<"$blob" && bad "private key assignment"
grep -qE '\-\-private-key[ =]+(0x)?[0-9a-fA-F]{64}' <<<"$blob" && bad "literal --private-key"
grep -qE 'gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,}|AKIA[0-9A-Z]{16}|BEGIN [A-Z ]*PRIVATE KEY-----' <<<"$blob" && bad "token or PEM key"

[ $fail -eq 0 ] && echo "secret check passed ($(echo "$tracked" | wc -l) tracked files, $(git rev-list --all --count 2>/dev/null || echo 0) commits)"
exit $fail
