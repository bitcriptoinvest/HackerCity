// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {ERC20} from "@openzeppelin/contracts@5.0.2/token/ERC20/ERC20.sol";

interface IAxelarTestITS {
    function registeredTokenAddress(bytes32 tokenId) external view returns (address);
    function tokenManagerAddress(bytes32 tokenId) external view returns (address);
}

/// @notice Test-only USDI on BNB Smart Chain Testnet, initially zero supply.
/// Not redeemable for dollars; not the production USDI.
contract USDITestnet is ERC20 {
    address public constant ITS = 0xB5FB4BE02232B1bBA4dC8F81dc24C26980dE9e3C;
    address public immutable deployer;
    address public tokenManager;
    bytes32 public interchainTokenId;
    event ManagerBound(bytes32 indexed tokenId, address indexed manager);

    constructor() ERC20("USDI Testnet", "USDI") {
        require(block.chainid == 97, "BSC Testnet only");
        deployer = msg.sender;
    }

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    // Only after Axelar has linked this exact token to the intended test token ID.
    function bindManager(bytes32 tokenId) external {
        require(msg.sender == deployer, "Deployer only");
        require(tokenManager == address(0), "Already bound");
        require(tokenId != bytes32(0), "Invalid ID");
        IAxelarTestITS its = IAxelarTestITS(ITS);
        require(its.registeredTokenAddress(tokenId) == address(this), "Wrong token");
        address manager = its.tokenManagerAddress(tokenId);
        require(manager.code.length != 0, "Manager absent");
        tokenManager = manager;
        interchainTokenId = tokenId;
        emit ManagerBound(tokenId, manager);
    }

    function mint(address to, uint256 amount) external {
        require(msg.sender == tokenManager, "ITS manager only");
        _mint(to, amount);
    }

    function burn(address from, uint256 amount) external {
        require(msg.sender == tokenManager, "ITS manager only");
        _burn(from, amount);
    }
}
