// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

// REVIEW CANDIDATE. Do not deploy before fork tests, a real ETH->Solana
// delivery, fee calibration, a funded relayer, and independent security review.
interface IRouterToken {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function allowance(address owner, address spender) external view returns (uint256);
    function balanceOf(address owner) external view returns (uint256);
    function permit(address owner,address spender,uint256 value,uint256 deadline,uint8 v,bytes32 r,bytes32 s) external;
}
interface IRouterITS {
    function registeredTokenAddress(bytes32 id) external view returns (address);
    function interchainTransfer(bytes32 id,string calldata chain,bytes calldata recipient,uint256 amount,bytes calldata metadata,uint256 gasValue) external payable;
}
abstract contract RouteLock {
    uint256 private locked = 1;
    modifier nonReentrant() { require(locked == 1, "reentrant"); locked = 2; _; locked = 1; }
    bytes32 internal constant USDI_ID = 0xd3b8208b37a3ff60f70e51083ba4b3f4f0ad1cc17fc49f2b5ac7cacebfd65af4;
    uint256 internal constant SCALE = 1e12;
    function validAmount(uint256 amount) internal pure returns (bool) {
        return amount > 0 && amount % SCALE == 0 && amount / SCALE <= type(uint64).max;
    }
}

/// @notice BSC origin: receives all native gas payment in BNB.
/// BNB for the second leg is paid to a treasury that maintains the ETH reserve.
/// No claim that Axelar itself automatically converts or forwards the second fee.
contract UsdiBscSponsorRouter is RouteLock {
    IRouterITS public immutable its;
    IRouterToken public immutable token;
    address public immutable ethRouter;
    address public immutable quoteSigner;
    address payable public immutable treasury;
    mapping(address => mapping(uint256 => bool)) public usedNonce;

    struct Quote {
        address owner;
        bytes32 solRecipient;
        uint256 amount;
        uint256 bnbFirst;
        uint256 bnbSecond;
        uint256 ethGasCap;
        uint256 nonce;
        uint256 deadline;
    }
    event RouteStarted(bytes32 indexed orderId, address indexed owner, bytes32 indexed solRecipient, uint256 amount, uint256 bnbFirst, uint256 bnbSecond, uint256 ethGasCap);

    constructor(address its_, address token_, address ethRouter_, address signer_, address payable treasury_) {
        require(block.chainid == 56 && its_.code.length != 0 && token_.code.length != 0, "wrong origin");
        require(ethRouter_ != address(0) && signer_ != address(0) && treasury_ != address(0), "zero config");
        its = IRouterITS(its_); token = IRouterToken(token_);
        ethRouter = ethRouter_; quoteSigner = signer_; treasury = treasury_;
        require(its.registeredTokenAddress(USDI_ID) == token_, "wrong USDI");
    }
    function quoteDigest(Quote calldata q) public view returns (bytes32) {
        bytes32 raw = keccak256(abi.encode("CYBERCITY_USDI_SPONSOR_V1", block.chainid, address(this), ethRouter, q));
        return keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", raw));
    }
    function verifyQuote(Quote calldata q,uint8 v,bytes32 r,bytes32 s) public view returns (bool) {
        if (v != 27 && v != 28) return false;
        if (uint256(s) > 0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0) return false;
        return ecrecover(quoteDigest(q),v,r,s) == quoteSigner;
    }
    function bridge(Quote calldata q,uint8 v,bytes32 r,bytes32 s) external payable nonReentrant returns(bytes32) {
        return _bridge(q,v,r,s);
    }
    // Permit is for the exact amount, and bound to the BSC user and this spender.
    // If a valid permit was already consumed, exact allowance is checked instead.
    function bridgeWithPermit(
        Quote calldata q,uint8 v,bytes32 r,bytes32 s,
        uint256 permitDeadline,uint8 pv,bytes32 pr,bytes32 ps
    ) external payable nonReentrant returns(bytes32) {
        require(msg.sender == q.owner && permitDeadline <= q.deadline, "permit scope");
        try token.permit(msg.sender,address(this),q.amount,permitDeadline,pv,pr,ps) {} catch {}
        require(token.allowance(msg.sender,address(this)) == q.amount, "exact allowance required");
        return _bridge(q,v,r,s);
    }
    function _bridge(Quote calldata q,uint8 v,bytes32 r,bytes32 s) internal returns(bytes32 id) {
        require(msg.sender == q.owner && q.owner != address(0) && q.solRecipient != bytes32(0), "bad recipient");
        require(validAmount(q.amount) && block.timestamp <= q.deadline && !usedNonce[q.owner][q.nonce], "invalid or expired quote");
        require(q.bnbFirst > 0 && q.bnbSecond > 0 && q.ethGasCap > 0 && msg.value == q.bnbFirst + q.bnbSecond, "wrong fee");
        require(verifyQuote(q,v,r,s), "invalid fee signature");
        require(its.registeredTokenAddress(USDI_ID) == address(token), "registration changed");
        usedNonce[q.owner][q.nonce] = true;
        id = keccak256(abi.encode(block.chainid,address(this),q.owner,q.nonce));
        uint256 beforeBalance = token.balanceOf(address(this));
        require(token.transferFrom(q.owner,address(this),q.amount), "transfer failed");
        require(token.balanceOf(address(this)) == beforeBalance + q.amount, "amount mismatch");
        bytes memory payload = abi.encode(id,q.owner,q.solRecipient,q.ethGasCap);
        its.interchainTransfer{value:q.bnbFirst}(USDI_ID,"Ethereum",abi.encodePacked(ethRouter),q.amount,bytes.concat(bytes4(0),payload),q.bnbFirst);
        require(token.balanceOf(address(this)) == beforeBalance, "unexpected residual USDI");
        (bool ok,) = treasury.call{value:q.bnbSecond}("");
        require(ok,"treasury payment failed");
        emit RouteStarted(id,q.owner,q.solRecipient,q.amount,q.bnbFirst,q.bnbSecond,q.ethGasCap);
    }
}

/// @notice Ethereum hop: records authenticated receipts and forwards using
/// prefunded ETH. Only the configured relay may forward after checking current
/// fees; it cannot change the recipient or seize escrow.
contract UsdiEthSponsorRouter is RouteLock {
    IRouterITS public immutable its;
    IRouterToken public immutable token;
    address public immutable setupAdmin;
    address public immutable relayer;
    address public sourceRouter;
    uint256 public escrowed;
    uint256 public constant RECOVERY_DELAY = 2 days;
    bytes32 public constant EXECUTE_SUCCESS = keccak256("its-execute-success");
    enum Status { None, Received, Forwarded, Recovered }
    struct Order {
        address owner;
        bytes32 recipient;
        uint256 amount;
        uint256 ethGasCap;
        uint256 receivedAt;
        Status status;
    }
    mapping(bytes32 => Order) public orders;
    mapping(bytes32 => bool) public usedCommand;
    event SourceBound(address indexed source);
    event RouteReceived(bytes32 indexed id,address indexed owner,bytes32 indexed recipient,uint256 amount,uint256 ethGasCap);
    event RouteForwarded(bytes32 indexed id,uint256 ethGasPaid);
    event RouteRecovered(bytes32 indexed id,address indexed owner,uint256 amount);

    constructor(address its_,address token_,address admin_,address relayer_) {
        require(block.chainid == 1 && its_.code.length != 0 && token_.code.length != 0 && admin_ != address(0) && relayer_ != address(0),"wrong destination");
        its = IRouterITS(its_); token = IRouterToken(token_); setupAdmin = admin_; relayer = relayer_;
        require(its.registeredTokenAddress(USDI_ID) == token_, "wrong USDI");
    }
    receive() external payable {}
    // One-time binding permits sequential deployment without circular addresses.
    function bindSource(address source) external {
        require(msg.sender == setupAdmin && sourceRouter == address(0) && source != address(0),"source binding denied");
        sourceRouter = source; emit SourceBound(source);
    }
    function executeWithInterchainToken(
        bytes32 commandId,string calldata sourceChain,bytes calldata sourceAddress,bytes calldata data,
        bytes32 tokenId,address tokenAddress,uint256 amount
    ) external nonReentrant returns(bytes32) {
        require(msg.sender == address(its) && sourceRouter != address(0),"not ITS or unconfigured");
        require(keccak256(bytes(sourceChain)) == keccak256("binance") &&
                keccak256(sourceAddress) == keccak256(abi.encodePacked(sourceRouter)),"untrusted origin");
        require(tokenId == USDI_ID && tokenAddress == address(token) && validAmount(amount),"invalid token or amount");
        require(data.length == 128 && !usedCommand[commandId],"bad payload or replay");
        (bytes32 id,address owner,bytes32 recipient,uint256 cap) = abi.decode(data,(bytes32,address,bytes32,uint256));
        require(id != bytes32(0) && owner != address(0) && recipient != bytes32(0) && cap > 0 && orders[id].status == Status.None,"invalid order");
        require(token.balanceOf(address(this)) >= escrowed + amount,"escrow balance");
        usedCommand[commandId] = true; escrowed += amount;
        orders[id] = Order(owner,recipient,amount,cap,block.timestamp,Status.Received);
        emit RouteReceived(id,owner,recipient,amount,cap);
        return EXECUTE_SUCCESS;
    }
    // Use the signed ETH cap as the payment. The worker must check a fresh
    // estimate and reserve balance before execution. If gas exceeds the cap,
    // a sponsor may top up by supplying the additional ETH with this call.
    function forward(bytes32 id) external payable nonReentrant {
        require(msg.sender == relayer,"not configured relayer");
        Order storage o = orders[id];
        require(o.status == Status.Received,"not pending");
        require(block.timestamp < o.receivedAt + RECOVERY_DELAY,"recovery available");
        require(its.registeredTokenAddress(USDI_ID) == address(token),"registration changed");
        uint256 fee = o.ethGasCap + msg.value;
        require(address(this).balance >= fee,"insufficient sponsor reserve");
        uint256 beforeBalance = token.balanceOf(address(this));
        o.status = Status.Forwarded; escrowed -= o.amount;
        its.interchainTransfer{value:fee}(USDI_ID,"solana",abi.encodePacked(o.recipient),o.amount,"",fee);
        require(token.balanceOf(address(this)) == beforeBalance - o.amount,"unexpected token movement");
        emit RouteForwarded(id,fee);
    }
    // Recovery is only available before forwarding, and always to the original
    // EVM user. A relayer can call it so the user need not have Ethereum gas.
    function recover(bytes32 id) external nonReentrant {
        Order storage o = orders[id];
        require(o.status == Status.Received && block.timestamp >= o.receivedAt + RECOVERY_DELAY,"not recoverable");
        o.status = Status.Recovered; escrowed -= o.amount;
        require(token.transfer(o.owner,o.amount),"recovery failed");
        emit RouteRecovered(id,o.owner,o.amount);
    }
}
