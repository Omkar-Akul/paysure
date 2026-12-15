import crypto from 'node:crypto';
import { db } from './db.js';
import {
  computeBlockHash,
  computeMerkleRoot,
  computeTxHash,
  getAuthorityPublicKey,
  initAuthorityKeys,
  mineBlockHeader,
  signAuthority,
  signPayload,
  verifyAuthority,
  verifyPayloadSignature,
} from './crypto.js';

export async function logSecurityEvent(userId, eventType, detail, hashRef = null, executor = db) {
  await executor.run(
    `INSERT INTO security_events (id, user_id, event_type, detail, hash_ref, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    crypto.randomUUID(),
    userId || null,
    eventType,
    detail,
    hashRef,
    Date.now()
  );
}

async function getLatestBlock(executor = db) {
  return executor.get('SELECT * FROM blocks ORDER BY block_index DESC LIMIT 1');
}

export async function appendTransactionsBlock(txInputs, executor = db) {
  const latest = await getLatestBlock(executor);
  const blockIndex = latest ? latest.block_index + 1 : 0;
  const prevHash = latest ? latest.block_hash : '0'.repeat(64);
  const timestamp = Date.now();

  const preparedTxs = txInputs.map((input) => {
    const id = input.id || `tx_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const createdAt = input.createdAt || timestamp;
    const txPayload = {
      id,
      type: input.type,
      fromUserId: input.fromUserId,
      initiatedByUserId: input.initiatedByUserId,
      toUserId: input.toUserId,
      amountPaise: input.amountPaise,
      note: input.note || '',
      payerMessage: input.payerMessage || '',
      createdAt,
    };
    const txHash = computeTxHash(txPayload);
    const signature = signPayload(txHash, input.signerEncryptedPrivateKey);
    return {
      ...txPayload,
      txHash,
      signature,
      signerPublicKey: input.signerPublicKey,
    };
  });

  const merkleRoot = computeMerkleRoot(preparedTxs.map((t) => t.txHash));
  const { nonce, blockHash } = mineBlockHeader({
    blockIndex,
    timestamp,
    prevHash,
    merkleRoot,
  });
  const validatorSignature = signAuthority(blockHash);

  await executor.run(
    `INSERT INTO blocks (block_index, timestamp, prev_hash, merkle_root, nonce, block_hash, validator_signature, tx_count)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    blockIndex,
    timestamp,
    prevHash,
    merkleRoot,
    nonce,
    blockHash,
    validatorSignature,
    preparedTxs.length
  );

  for (const tx of preparedTxs) {
    await executor.run(
      `INSERT INTO transactions
       (id, tx_hash, type, from_user_id, initiated_by_user_id, to_user_id, amount_paise, note, payer_message, signature, signer_public_key, block_index, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      tx.id,
      tx.txHash,
      tx.type,
      tx.fromUserId,
      tx.initiatedByUserId,
      tx.toUserId,
      tx.amountPaise,
      tx.note,
      tx.payerMessage,
      tx.signature,
      tx.signerPublicKey,
      blockIndex,
      tx.createdAt
    );
  }

  return {
    block: {
      blockIndex,
      timestamp,
      prevHash,
      merkleRoot,
      nonce,
      blockHash,
      validatorSignature,
      txCount: preparedTxs.length,
    },
    transactions: preparedTxs,
  };
}

export async function verifyEntireChain() {
  const blocks = await db.all('SELECT * FROM blocks ORDER BY block_index ASC');

  if (blocks.length === 0) {
    return {
      valid: false,
      totalBlocks: 0,
      totalTransactions: 0,
      error: 'Blockchain has no blocks',
      checks: [],
    };
  }

  let totalTransactions = 0;
  const checks = [];
  let allValid = true;
  let brokenAtBlock = null;

  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    const txs = await db.all(
      'SELECT * FROM transactions WHERE block_index = ? ORDER BY rowid ASC',
      b.block_index
    );
    totalTransactions += txs.length;

    const expectedPrevHash = i === 0 ? '0'.repeat(64) : blocks[i - 1].block_hash;
    const prevHashOk = b.prev_hash === expectedPrevHash && b.block_index === i;

    const recomputedTxHashes = [];
    let allTxsValid = true;
    for (const tx of txs) {
      const recomputedHash = computeTxHash({
        id: tx.id,
        type: tx.type,
        fromUserId: tx.from_user_id,
        initiatedByUserId: tx.initiated_by_user_id,
        toUserId: tx.to_user_id,
        amountPaise: tx.amount_paise,
        note: tx.note,
        payerMessage: tx.payer_message,
        createdAt: tx.created_at,
      });
      const hashMatches = recomputedHash === tx.tx_hash;
      const sigMatches = verifyPayloadSignature(
        tx.tx_hash,
        tx.signature,
        tx.signer_public_key
      );
      if (!hashMatches || !sigMatches) {
        allTxsValid = false;
      }
      recomputedTxHashes.push(tx.tx_hash);
    }

    const recomputedMerkle = computeMerkleRoot(recomputedTxHashes);
    const merkleOk = recomputedMerkle === b.merkle_root;

    const recomputedBlockHash = computeBlockHash({
      blockIndex: b.block_index,
      timestamp: b.timestamp,
      prevHash: b.prev_hash,
      merkleRoot: b.merkle_root,
      nonce: b.nonce,
    });
    const blockHashOk =
      recomputedBlockHash === b.block_hash && b.block_hash.startsWith('00');
    const authorityOk = verifyAuthority(b.block_hash, b.validator_signature);

    const blockOk =
      prevHashOk && allTxsValid && merkleOk && blockHashOk && authorityOk;
    if (!blockOk && allValid) {
      allValid = false;
      brokenAtBlock = b.block_index;
    }

    checks.push({
      blockIndex: b.block_index,
      blockHash: b.block_hash,
      txCount: txs.length,
      prevHashOk,
      allTxsValid,
      merkleOk,
      blockHashOk,
      authorityOk,
      valid: blockOk,
    });
  }

  return {
    valid: allValid,
    totalBlocks: blocks.length,
    totalTransactions,
    headHash: blocks[blocks.length - 1].block_hash,
    authorityPublicKey: getAuthorityPublicKey(),
    brokenAtBlock,
    checks,
  };
}

export async function ensureGenesisBlock() {
  await initAuthorityKeys(db);
  const row = await db.get('SELECT COUNT(*) as c FROM blocks');
  if (row && Number(row.c) > 0) return;

  const genesisTimestamp = Date.now();
  const genesisMerkle = computeMerkleRoot([]);
  const genesisMined = mineBlockHeader({
    blockIndex: 0,
    timestamp: genesisTimestamp,
    prevHash: '0'.repeat(64),
    merkleRoot: genesisMerkle,
  });
  const genesisAuthSig = signAuthority(genesisMined.blockHash);
  await db.run(
    `INSERT INTO blocks (block_index, timestamp, prev_hash, merkle_root, nonce, block_hash, validator_signature, tx_count)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    0,
    genesisTimestamp,
    '0'.repeat(64),
    genesisMerkle,
    genesisMined.nonce,
    genesisMined.blockHash,
    genesisAuthSig,
    0
  );

  await logSecurityEvent(
    null,
    'GENESIS_ANCHOR',
    'PaySure Genesis Block #0 initialized with Authority Ed25519 signature',
    genesisMined.blockHash
  );
}
