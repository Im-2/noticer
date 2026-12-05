import { parseAbi } from "viem";

export const timelockAbi = parseAbi([
  "event CallScheduled(bytes32 indexed id, uint256 indexed index, address target, uint256 value, bytes data, bytes32 predecessor, uint256 delay)",
  "event Cancelled(bytes32 indexed id)",
  "event CallExecuted(bytes32 indexed id, uint256 indexed index, address target, uint256 value, bytes data)",
  "function schedule(address target, uint256 value, bytes data, bytes32 predecessor, bytes32 salt, uint256 delay)",
  "function cancel(bytes32 id)",
  "function getOperationState(bytes32 id) view returns (uint8)",
  "function getTimestamp(bytes32 id) view returns (uint256)",
  "function hasRole(bytes32 role, address account) view returns (bool)",
]);

export const vaultAbi = parseAbi([
  "event Deposited(uint256 assets, uint256 shares)",
  "event Withdrawn(uint256 assets, uint256 sharesLeft)",
  "event Exited(bytes32 indexed opId, uint256 assets, uint256 sharesLeft)",
  "event DrillRequested(uint256 indexed nonce)",
  "event DrillPassed(uint256 indexed nonce)",
  "event DrillLate(uint256 indexed nonce)",
  "function owner() view returns (address)",
  "function deposit(uint256 assets)",
  "function withdraw()",
  "function drill()",
  "function drillNonce() view returns (uint256)",
  "function drillStatus(uint256 nonce) view returns (uint8)",
  "function lastDrillPassedAt() view returns (uint256)",
]);

export const reactiveAbi = parseAbi([
  "event Classified(bytes32 indexed id, uint256 index, address target, bytes4 selector, bool dangerous)",
  "event Armed(bytes32 indexed id, uint256 exitAt)",
  "event ExitSent(bytes32 indexed id, uint256 attempt)",
  "event StoodDown(bytes32 indexed id)",
  "event ExecutedBeforeExit(bytes32 indexed id)",
  "event FundsOut(bytes32 indexed id)",
  "event CronChanged(uint256 topic)",
  "function margin() view returns (uint256)",
  "function timedOps() view returns (bytes32[])",
  "function overflowOps() view returns (bytes32[])",
  "function nearWindow() view returns (uint256)",
  "function fundsOut() view returns (bool)",
  "function emergency() view returns (bool)",
  "function cronTopic() view returns (uint256)",
  "function ops(bytes32 id) view returns (uint8 state, bool overflow, uint256 eta, uint256 exitAt, uint256 slot)",
  "function allowed(bytes32 key) view returns (bool listed, bool hasCeiling, uint256 ceiling)",
  "function ruleKey(address target, bytes4 selector) pure returns (bytes32)",
  "function isDangerous(address target, uint256 value, bytes data) view returns (bool)",
]);

export const tokenAbi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
]);

export const protocolAbi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function convertToAssets(uint256 shares) view returns (uint256)",
  "function maxRedeem(address) view returns (uint256)",
  "function setFee(uint256 feeBps)",
  "function setOracle(address oracle)",
]);

export const serviceAbi = parseAbi([
  "function reserves(address) view returns (uint256)",
  "function debt(address) view returns (uint256)",
]);

export const proxyAbi = parseAbi(["event CallbackFailure(address indexed target, bytes payload)"]);
