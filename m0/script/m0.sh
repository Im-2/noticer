#!/usr/bin/env bash
# Milestone 0 runner. Reads PRIVATE_KEY from .env; never prints it.
# Usage: bash m0/script/m0.sh <check|deploy|fund|ping|status>
set -euo pipefail
set +x
cd "$(dirname "$0")/../.."
export PATH="$HOME/.foundry/bin:$PATH"
export FOUNDRY_PROFILE=m0
set -a; source .env; set +a
: "${PRIVATE_KEY:?PRIVATE_KEY missing in .env}"
STATE=m0/deployed.env
touch "$STATE"; source "$STATE"
ME=$(cast wallet address --private-key "$PRIVATE_KEY")
LASNA=$LASNA_RPC; BASE=$BASE_SEPOLIA_RPC

save() { echo "$1=$2" >> "$STATE"; export "$1=$2"; }
create() { # rpc contract args...
  local rpc=$1 c=$2; shift 2
  forge create --rpc-url "$rpc" --private-key "$PRIVATE_KEY" --broadcast "$c" ${1:+--constructor-args "$@"} 2>&1 \
    | grep -E "Deployed to|Transaction hash|Error|error" 
}

case "${1:-}" in
check)
  echo "wallet: $ME"
  echo "Base Sepolia ETH: $(cast balance "$ME" --rpc-url $BASE --ether)"
  echo "Lasna lREACT:     $(cast balance "$ME" --rpc-url $LASNA --ether)"
  ;;
deploy)
  [ -z "${ORIGIN:-}" ] && { out=$(create $BASE m0/src/M0Origin.sol:M0Origin); echo "$out"; save ORIGIN "$(echo "$out" | awk '/Deployed to/{print $3}')"; save ORIGIN_TX "$(echo "$out" | awk '/Transaction hash/{print $3}')"; }
  [ -z "${REACTIVE:-}" ] && { out=$(create $LASNA m0/src/M0Reactive.sol:M0Reactive $BASE_SEPOLIA_CHAIN_ID $ORIGIN 0); echo "$out"; save REACTIVE "$(echo "$out" | awk '/Deployed to/{print $3}')"; save REACTIVE_TX "$(echo "$out" | awk '/Transaction hash/{print $3}')"; }
  [ -z "${CALLBACK:-}" ] && { out=$(create $BASE m0/src/M0Callback.sol:M0Callback $BASE_SEPOLIA_CALLBACK_PROXY $REACTIVE); echo "$out"; save CALLBACK "$(echo "$out" | awk '/Deployed to/{print $3}')"; save CALLBACK_TX "$(echo "$out" | awk '/Transaction hash/{print $3}')"; }
  tx=$(cast send $REACTIVE "setCallback(uint256,address)" $BASE_SEPOLIA_CHAIN_ID $CALLBACK --rpc-url $LASNA --private-key "$PRIVATE_KEY" --json | node -pe 'JSON.parse(require("fs").readFileSync(0)).transactionHash')
  save SETCB_TX "$tx"; echo "setCallback tx: $tx"
  ;;
fund)
  R=${2:-2}; B=${3:-0.01}
  tx=$(cast send $SYSTEM_CONTRACT "depositTo(address)" $REACTIVE --value ${R}ether --rpc-url $LASNA --private-key "$PRIVATE_KEY" --json | node -pe 'JSON.parse(require("fs").readFileSync(0)).transactionHash')
  save FUND_REACTIVE_TX "$tx"; echo "depositTo reactive ($R lREACT): $tx"
  tx=$(cast send $BASE_SEPOLIA_CALLBACK_PROXY "depositTo(address)" $CALLBACK --value ${B}ether --rpc-url $BASE --private-key "$PRIVATE_KEY" --json | node -pe 'JSON.parse(require("fs").readFileSync(0)).transactionHash')
  save FUND_CALLBACK_TX "$tx"; echo "depositTo callback ($B ETH): $tx"
  ;;
ping)
  out=$(cast send $ORIGIN "ping()" --rpc-url $BASE --private-key "$PRIVATE_KEY" --json)
  tx=$(echo "$out" | node -pe 'JSON.parse(require("fs").readFileSync(0)).transactionHash')
  blk=$(echo "$out" | node -pe 'parseInt(JSON.parse(require("fs").readFileSync(0)).blockNumber)')
  save PING_TX "$tx"; save PING_BLOCK "$blk"; echo "ping tx: $tx (block $blk) at $(date -u +%H:%M:%SZ)"
  ;;
status)
  echo "reactive stage=$(cast call $REACTIVE 'stage()(uint8)' --rpc-url $LASNA) pendingN=$(cast call $REACTIVE 'pendingN()(uint256)' --rpc-url $LASNA) ticksWhileArmed=$(cast call $REACTIVE 'ticksWhileArmed()(uint256)' --rpc-url $LASNA) ticksAfterUnsub=$(cast call $REACTIVE 'ticksAfterUnsub()(uint256)' --rpc-url $LASNA)"
  echo "callback lastN=$(cast call $CALLBACK 'lastN()(uint256)' --rpc-url $BASE) lastReceivedAt=$(cast call $CALLBACK 'lastReceivedAt()(uint256)' --rpc-url $BASE)"
  echo "reserves: reactive=$(cast call $SYSTEM_CONTRACT 'reserves(address)(uint256)' $REACTIVE --rpc-url $LASNA) debt=$(cast call $SYSTEM_CONTRACT 'debt(address)(uint256)' $REACTIVE --rpc-url $LASNA)"
  echo "reserves: callback=$(cast call $BASE_SEPOLIA_CALLBACK_PROXY 'reserves(address)(uint256)' $CALLBACK --rpc-url $BASE) debt=$(cast call $BASE_SEPOLIA_CALLBACK_PROXY 'debt(address)(uint256)' $CALLBACK --rpc-url $BASE)"
  ;;
*) echo "usage: $0 <check|deploy|fund|ping|status>"; exit 1;;
esac
