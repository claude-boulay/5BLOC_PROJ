import { BrowserProvider, Contract } from "ethers";

export const SEPOLIA_CHAIN_ID = 11155111;

// Tous les fichiers de deployments/ (sepolia.json, localhost.json s'il existe)
const files = import.meta.glob("../../deployments/*.json", { eager: true, import: "default" });
const deployments = Object.values(files);

export function deploymentFor(chainId) {
  return deployments.find((deployment) => deployment.chainId === Number(chainId));
}

export function hasWallet() {
  return Boolean(window.ethereum);
}

export async function connectWallet() {
  const provider = new BrowserProvider(window.ethereum);
  await provider.send("eth_requestAccounts", []);

  const signer = await provider.getSigner();
  const account = await signer.getAddress();
  const { chainId } = await provider.getNetwork();
  const deployment = deploymentFor(chainId);

  const contract = deployment ? new Contract(deployment.address, deployment.abi, signer) : null;
  return { provider, account, chainId: Number(chainId), deployment, contract };
}

export async function switchToSepolia() {
  await window.ethereum.request({
    method: "wallet_switchEthereumChain",
    params: [{ chainId: "0x" + SEPOLIA_CHAIN_ID.toString(16) }],
  });
}

// MetaMask ne recharge pas la page tout seul quand on change de compte ou de réseau
export function onWalletChange(callback) {
  window.ethereum?.on("accountsChanged", callback);
  window.ethereum?.on("chainChanged", callback);
}
