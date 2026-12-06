import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { id } from 'ethers';
import solc from 'solc';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const sourceName = 'RepairEvidenceRegistry.sol';
export const source = readFileSync(resolve(root, sourceName), 'utf8');
export const settings = {
  optimizer: { enabled: true, runs: 200 },
  // No post-Byzantium opcodes or PUSH0; suitable for the deployed FISCO 2.x EVM.
  evmVersion: 'byzantium',
  outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object', 'metadata'] } },
};

export function compile() {
  if (!solc.version().startsWith('0.6.10+commit.00c0fcaf')) throw new Error('Solidity 0.6.10 compiler required');
  const output = JSON.parse(solc.compile(JSON.stringify({
    language: 'Solidity', sources: { [sourceName]: { content: source } }, settings,
  })));
  const failures = (output.errors ?? []).filter(error => error.severity === 'error');
  if (failures.length) throw new Error(failures.map(error => error.formattedMessage).join('\n'));
  return output.contracts[sourceName].RepairEvidenceRegistry;
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const compiled = compile();
  const artifacts = resolve(root, 'artifacts');
  mkdirSync(artifacts, { recursive: true });
  const abi = JSON.stringify(compiled.abi, null, 2) + '\n';
  const bytecode = compiled.evm.bytecode.object + '\n';
  const runtime = compiled.evm.deployedBytecode.object + '\n';
  writeFileSync(resolve(artifacts, 'RepairEvidenceRegistry.abi.json'), abi);
  writeFileSync(resolve(artifacts, 'RepairEvidenceRegistry.bin'), bytecode);
  writeFileSync(resolve(artifacts, 'RepairEvidenceRegistry.runtime.bin'), runtime);
  writeFileSync(resolve(artifacts, 'RepairEvidenceRegistry.metadata.json'), JSON.stringify({
    contractName: 'RepairEvidenceRegistry',
    compiler: solc.version(),
    settings,
    sourceSha256: sha256(source),
    abiSha256: sha256(abi),
    bytecodeFileSha256: sha256(bytecode),
    runtimeFileSha256: sha256(runtime),
    evidenceRecordedTopic0: id('EvidenceRecorded(bytes32,bytes32,bytes32,bytes32,bytes32,address,uint256,uint256)'),
    solidityMetadata: JSON.parse(compiled.metadata),
  }, null, 2) + '\n');
  const resource = resolve(root, '../../services/api/src/main/resources/blockchain');
  mkdirSync(resource, { recursive: true });
  writeFileSync(resolve(resource, 'RepairEvidenceRegistry.abi.json'), abi);
  console.log(JSON.stringify({
    compiler: solc.version(), evmVersion: settings.evmVersion,
    optimizer: settings.optimizer, sourceSha256: sha256(source),
    creationBytecodeBytes: compiled.evm.bytecode.object.length / 2,
    runtimeBytecodeBytes: compiled.evm.deployedBytecode.object.length / 2,
  }, null, 2));
}
