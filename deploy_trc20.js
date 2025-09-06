/**
 * TRON TRC-20 deploy script (Windows-ready, Node 18/20/22 compatible)
 * - Compiles TRC-20 (Solidity 0.5.10 via solc.loadRemoteVersion)
 * - Deploys via TronWeb + TronGrid
 * - Mints initial supply to deployer
 *
 * Usage:
 *   1) npm install tronweb@5.3.0 @noble/secp256k1@1.7.1 google-protobuf@3 dotenv solc
 *   2) node deploy_trc20.js
 */

'use strict';

require('dotenv').config();

// --- Handle CJS/ESM export variations for tronweb on Node 22+ ---
let TronWeb = null;
try {
  const TW = require('tronweb');
  TronWeb = TW?.TronWeb || TW?.default || TW;
} catch (e) {
  console.error('Failed to require "tronweb". Did you run:');
  console.error('  npm install tronweb@5.3.0 @noble/secp256k1@1.7.1 google-protobuf@3 dotenv solc');
  process.exit(1);
}

// Proactively load noble secp256k1 so missing dep errors surface clearly
try {
  require('@noble/secp256k1');
} catch (e) {
  console.error('Missing "@noble/secp256k1". Install deps:');
  console.error('  npm install tronweb@5.3.0 @noble/secp256k1@1.7.1 google-protobuf@3 dotenv solc');
  process.exit(1);
}

const solc = require('solc');

// ---- ENV ----
const {
  NETWORK = 'nile',                           // 'nile' or 'mainnet'
  FULL_HOST = 'https://nile.trongrid.io',
  TRON_API_KEY,
  PRIVATE_KEY,
  TOKEN_NAME = 'MyToken',
  TOKEN_SYMBOL = 'MTK',
  TOKEN_DECIMALS = '6',
  INITIAL_SUPPLY = '1000000',                 // human units, e.g., "1000000" = 1,000,000 tokens
} = process.env;

// ---- Basic validation ----
if (!TRON_API_KEY || !PRIVATE_KEY) {
  console.error('Missing TRON_API_KEY or PRIVATE_KEY in .env');
  process.exit(1);
}

// prevent impersonation of well-known stablecoins
const badNames = new Set(['USDT', 'TETHER USD', 'TETHER', 'USDC', 'USD TETHER']);
if (badNames.has(String(TOKEN_SYMBOL).trim().toUpperCase()) ||
    badNames.has(String(TOKEN_NAME).trim().toUpperCase())) {
  console.error('Refusing to deploy with reserved/stablecoin-like name/symbol. Use your own brand (e.g., CypherX Dollar / CXD).');
  process.exit(1);
}

// ---- Solidity source (TRC-20) ----
const contractSource = `pragma solidity 0.5.10;

library SafeMath {
    function add(uint256 a, uint256 b) internal pure returns (uint256) { uint256 c = a + b; require(c >= a, "add overflow"); return c; }
    function sub(uint256 a, uint256 b) internal pure returns (uint256) { require(b <= a, "sub underflow"); return a - b; }
    function mul(uint256 a, uint256 b) internal pure returns (uint256) { if (a == 0) return 0; uint256 c = a * b; require(c / a == b, "mul overflow"); return c; }
    function div(uint256 a, uint256 b) internal pure returns (uint256) { require(b > 0, "div by zero"); return a / b; }
}

contract Ownable {
    address public owner;
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    constructor() public { owner = msg.sender; }
    modifier onlyOwner() { require(msg.sender == owner, "not owner"); _; }
    function transferOwnership(address newOwner) external onlyOwner {
        require(newOwner != address(0), "zero addr");
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }
}

contract TRC20 is Ownable {
    using SafeMath for uint256;

    string  public name;
    string  public symbol;
    uint8   public decimals;
    uint256 private _totalSupply;

    mapping(address => uint256)                      private _balances;
    mapping(address => mapping(address => uint256))  private _allowances;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    constructor(string memory _name, string memory _symbol, uint8 _decimals, uint256 initialSupply) public {
        name = _name;
        symbol = _symbol;
        decimals = _decimals;
        _mint(msg.sender, initialSupply);
    }

    function totalSupply() external view returns (uint256) { return _totalSupply; }
    function balanceOf(address account) external view returns (uint256) { return _balances[account]; }
    function allowance(address owner, address spender) external view returns (uint256) { return _allowances[owner][spender]; }

    function transfer(address recipient, uint256 amount) external returns (bool) { _transfer(msg.sender, recipient, amount); return true; }
    function approve(address spender, uint256 value) external returns (bool) { _approve(msg.sender, spender, value); return true; }
    function transferFrom(address sender, address recipient, uint256 amount) external returns (bool) {
        _transfer(sender, recipient, amount);
        _approve(sender, msg.sender, _allowances[sender][msg.sender].sub(amount));
        return true;
    }

    function _transfer(address sender, address recipient, uint256 amount) internal {
        require(sender != address(0) && recipient != address(0), "zero addr");
        _balances[sender] = _balances[sender].sub(amount);
        _balances[recipient] = _balances[recipient].add(amount);
        emit Transfer(sender, recipient, amount);
    }

    function _mint(address account, uint256 amount) internal {
        require(account != address(0), "zero addr");
        _totalSupply = _totalSupply.add(amount);
        _balances[account] = _balances[account].add(amount);
        emit Transfer(address(0), account, amount);
    }

    function _approve(address owner, address spender, uint256 value) internal {
        _allowances[owner][spender] = value;
        emit Approval(owner, spender, value);
    }

    function mint(address account, uint256 amount) external onlyOwner {
        _mint(account, amount);
    }

    function burn(uint256 amount) external {
        _balances[msg.sender] = _balances[msg.sender].sub(amount);
        _totalSupply = _totalSupply.sub(amount);
        emit Transfer(msg.sender, address(0), amount);
    }
}
`;

// ---- Compiler helpers ----
async function loadSolc510() {
  // pulls exact 0.5.10 build; needs internet access
  return new Promise((resolve, reject) => {
    solc.loadRemoteVersion('v0.5.10+commit.5a6ea5b1', (err, s) => {
      if (err) return reject(err);
      resolve(s);
    });
  });
}

function compile(compiler) {
  const input = {
    language: 'Solidity',
    sources: { 'TRC20.sol': { content: contractSource } },
    settings: { outputSelection: { '*': { '*': ['abi', 'evm.bytecode'] } } }
  };
  const output = JSON.parse(compiler.compile(JSON.stringify(input)));
  if (output.errors) {
    const errs = output.errors.filter(e => e.severity === 'error');
    if (errs.length) {
      console.error('Solc errors:\n' + errs.map(e => e.formattedMessage).join('\n'));
      process.exit(1);
    }
  }
  const c = output.contracts['TRC20.sol']['TRC20'];
  return { abi: c.abi, bytecode: '0x' + c.evm.bytecode.object };
}

function toUnits(human, decimals) {
  const d = BigInt(decimals);
  const tenPow = (d === 0n) ? 1n : BigInt(10) ** d;
  const parts = String(human).split('.');
  if (parts.length > 2) throw new Error('Invalid number');
  const whole = BigInt(parts[0] || '0');
  const frac = parts[1] ? parts[1] : '';
  if (frac.length > Number(d)) throw new Error('Too many decimal places');
  const fracPadded = BigInt((frac + '0'.repeat(Number(d) - frac.length)) || '0');
  return (whole * tenPow + fracPadded).toString();
}

// ---- Main ----
(async function main() {
  console.log(`[dotenv] loaded. Network: ${NETWORK}  Host: ${FULL_HOST}`);

  const name = String(TOKEN_NAME);
  const symbol = String(TOKEN_SYMBOL);
  const decimals = parseInt(String(TOKEN_DECIMALS), 10);
  if (!Number.isFinite(decimals) || decimals < 0 || decimals > 18) {
    console.error('TOKEN_DECIMALS must be an integer between 0 and 18.');
    process.exit(1);
  }

  const initial = toUnits(String(INITIAL_SUPPLY), String(decimals));
  console.log(`Token: ${name} (${symbol}), decimals=${decimals}, initialSupply=${INITIAL_SUPPLY} -> base=${initial}`);

  const tronWeb = new TronWeb({
    fullHost: FULL_HOST,
    headers: { 'TRON-PRO-API-KEY': TRON_API_KEY },
    privateKey: PRIVATE_KEY
  });

  // Compile
  let compiler;
  try {
    compiler = await loadSolc510();
  } catch (e) {
    console.error('Failed to load solc 0.5.10 remotely. Check your internet/firewall and try again.');
    console.error(String(e && e.message || e));
    process.exit(1);
  }

  const { abi, bytecode } = compile(compiler);

  // Account
  let account;
  try {
    account = tronWeb.address.fromPrivateKey(PRIVATE_KEY);
  } catch (e) {
    console.error('Invalid PRIVATE_KEY. Ensure it is a hex string WITHOUT 0x.');
    process.exit(1);
  }
  console.log('Deployer:', account);

  // Deploy
  console.log('Deploying contract (can take ~20–60s)...');
  try {
    const contract = await tronWeb.contract().new({
      abi,
      bytecode,
      feeLimit: 1_000_000_000, // 1000 TRX cap (you pay only what is used)
      parameters: [name, symbol, decimals, initial],
    });

    const hexAddr = contract.address;                  // 41xxxxxxxx...
    const base58Addr = tronWeb.address.fromHex(hexAddr); // Txxxxxxxx...

    const explorer = (NETWORK === 'mainnet')
      ? `https://tronscan.org/#/contract/${base58Addr}`
      : `https://nile.tronscan.org/#/contract/${base58Addr}`;

    console.log('------------------------------------------');
    console.log('TRC-20 deployed at (hex):   ', hexAddr);
    console.log('TRC-20 deployed at (base58):', base58Addr);
    console.log('Explorer:', explorer);
    console.log('Owner (deployer):           ', account);
    console.log('Add this Base58 contract (T...) in TronLink or your Add button.');
    console.log('------------------------------------------');
  } catch (e) {
    console.error('Deployment failed.');
    console.error(String(e && e.message || e));
    console.error('Common causes:');
    console.error('- Not enough Energy/Bandwidth/TRX on the deployer.');
    console.error('- Wrong TRON_API_KEY (TronGrid 403/429).');
    console.error('- FULL_HOST set to mainnet while wallet has only testnet TRX (or vice versa).');
    process.exit(1);
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
