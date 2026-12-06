import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import ganache from 'ganache';
import { BrowserProvider, ContractFactory, ZeroHash, sha256, toUtf8Bytes } from 'ethers';
import { compile } from '../scripts/compile.mjs';

const digest = value => sha256(toUtf8Bytes(value));

describe('RepairEvidenceRegistry on an isolated local EVM', () => {
  let rpc, provider, writer, other, contract;
  const archive = digest('reform:archive:v1:test-archive');
  const fields = [digest('asset'), digest('source-bytes'), digest('candidate-bytes'), digest('exact-evidence-json')];

  before(async () => {
    rpc = ganache.provider({
      logging: { quiet: true }, wallet: { totalAccounts: 2 },
      chain: { hardfork: 'istanbul', chainId: 1337 },
    });
    provider = new BrowserProvider(rpc);
    provider.pollingInterval = 10;
    writer = await provider.getSigner(0);
    other = await provider.getSigner(1);
    const artifact = compile();
    contract = await new ContractFactory(artifact.abi, '0x' + artifact.evm.bytecode.object, writer).deploy();
    await contract.waitForDeployment();
  });

  after(async () => {
    provider?.destroy();
    await rpc?.disconnect();
  });

  it('returns an explicit empty record without fabricating evidence', async () => {
    const empty = await contract.getEvidence(digest('unknown'));
    assert.equal(empty.exists, false);
    assert.equal(empty.assetKey, ZeroHash);
    assert.equal(empty.recordedAt, 0n);
    assert.equal(empty.recordedBlock, 0n);
  });

  it('records the writer, all digests, actual block and timestamp, and a matching event', async () => {
    assert.equal(await contract.writer(), await writer.getAddress());
    assert.equal(await contract.recordEvidence.staticCall(archive, ...fields), true);
    const receipt = await (await contract.recordEvidence(archive, ...fields)).wait();
    const record = await contract.getEvidence(archive);
    assert.equal(record.exists, true);
    assert.deepEqual(Array.from(record).slice(1, 5), fields);
    assert.equal(record.recorder, await writer.getAddress());
    assert.equal(record.recordedBlock, BigInt(receipt.blockNumber));
    const block = await provider.getBlock(receipt.blockNumber);
    assert.equal(record.recordedAt, BigInt(block.timestamp));
    assert.equal(receipt.logs.length, 1);
    const event = contract.interface.parseLog(receipt.logs[0]);
    assert.equal(event.name, 'EvidenceRecorded');
    assert.equal(event.args.archiveKey, archive);
    assert.equal(event.args.assetKey, fields[0]);
    assert.equal(event.args.evidenceHash, fields[3]);
    assert.equal(event.args.recordedBlock, record.recordedBlock);
  });

  it('treats an identical retry as a no-op with no event or updated timestamps', async () => {
    const before = Array.from(await contract.getEvidence(archive));
    assert.equal(await contract.recordEvidence.staticCall(archive, ...fields), false);
    const receipt = await (await contract.recordEvidence(archive, ...fields)).wait();
    assert.equal(receipt.status, 1);
    assert.equal(receipt.logs.length, 0);
    assert.deepEqual(Array.from(await contract.getEvidence(archive)), before);
  });

  it('rejects each conflicting field and preserves the original commitment', async () => {
    const before = Array.from(await contract.getEvidence(archive));
    for (let index = 0; index < fields.length; index++) {
      const conflict = [...fields];
      conflict[index] = digest('conflict-' + index);
      await assert.rejects(contract.recordEvidence.staticCall(archive, ...conflict), /EVIDENCE_CONFLICT/);
    }
    assert.deepEqual(Array.from(await contract.getEvidence(archive)), before);
  });

  it('rejects unauthorized first writes and identical retries', async () => {
    const unauthorized = contract.connect(other);
    await assert.rejects(unauthorized.recordEvidence.staticCall(digest('other-archive'), ...fields), /WRITER_ONLY/);
    await assert.rejects(unauthorized.recordEvidence.staticCall(archive, ...fields), /WRITER_ONLY/);
    assert.equal((await contract.getEvidence(digest('other-archive'))).exists, false);
  });

  it('rejects zero for every required identifier and digest', async () => {
    for (let index = 0; index < 5; index++) {
      const args = [digest('zero-test-' + index), ...fields];
      args[index] = ZeroHash;
      await assert.rejects(contract.recordEvidence.staticCall(...args), /ZERO_FIELD/);
    }
  });

  it('keeps independent archives for the same asset without rewriting prior records', async () => {
    const next = digest('next-archive');
    await (await contract.recordEvidence(next, ...fields)).wait();
    assert.equal((await contract.getEvidence(next)).exists, true);
    assert.equal((await contract.getEvidence(next)).assetKey, (await contract.getEvidence(archive)).assetKey);
    assert.notEqual((await contract.getEvidence(next)).recordedBlock, (await contract.getEvidence(archive)).recordedBlock);
  });
});
