import { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  ArrowUpRight,
  Box,
  Check,
  ChevronRight,
  Clipboard,
  CornerDownLeft,
  Fingerprint,
  Link2,
  RefreshCw,
  Search,
  ShieldCheck,
  ShieldQuestion,
  TriangleAlert,
  X,
} from 'lucide-react';
import { CopyIdButton } from '../../components/CopyIdButton';
import { evidencePresentation } from '../../domain/archiveEvidence';
import { displayName } from '../../domain/displayName';
import { ApiClientError } from '../../shared/api/client';
import { ModelThumbnail } from '../assets/AssetPreview';
import { apiMessage, liveApi } from '../production/api';
import type { ArchiveEvidenceVerification } from '../production/types';
import { evidenceCenterApi, type EvidenceOverview, type EvidenceTransaction } from './evidenceCenterApi';
import {
  chainStatusPresentation,
  formatEvidenceTime,
  normalizeTxHashInput,
  readInitialEvidenceTx,
  TX_HASH_PATTERN,
} from './evidenceCenterHelpers';
import './EvidenceCenter.css';

const short = (value: string) => (value.length > 18 ? `${value.slice(0, 10)}…${value.slice(-6)}` : value);
const metric = (value?: number | string | null) =>
  value == null ? '—' : typeof value === 'number' ? value.toLocaleString('zh-CN') : value;

export function EvidenceCenterPage({
  onArchive,
}: {
  onArchive: (projectId: string, archiveId: string, transactionHash?: string) => void;
}) {
  const reducedMotion = useReducedMotion();
  const initialTx = useRef(
    typeof window !== 'undefined' ? readInitialEvidenceTx(window.location.search, window.history.state) : '',
  );
  const [overview, setOverview] = useState<EvidenceOverview | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [overviewError, setOverviewError] = useState('');
  const [reload, setReload] = useState(0);
  const [input, setInput] = useState(initialTx.current);
  const [query, setQuery] = useState<{ hash: string; seq: number } | null>(
    initialTx.current ? { hash: initialTx.current, seq: 0 } : null,
  );
  const [result, setResult] = useState<EvidenceTransaction | null>(null);
  const [queryLoading, setQueryLoading] = useState(Boolean(initialTx.current));
  const [queryError, setQueryError] = useState('');
  const [formError, setFormError] = useState('');
  const [pasted, setPasted] = useState(false);
  const [recentOpen, setRecentOpen] = useState(true);
  const manual = useRef(Boolean(initialTx.current));
  const search = useRef<HTMLInputElement>(null);
  const pasteTimer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (pasteTimer.current) window.clearTimeout(pasteTimer.current);
    };
  }, []);

  // Global '/' shortcut to focus transaction hash input when not editing another input.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
      const active = document.activeElement;
      if (
        active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement ||
        (active instanceof HTMLElement && active.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      search.current?.focus();
      search.current?.select();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setOverviewLoading(true);
    setOverviewError('');
    evidenceCenterApi
      .overview(controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setOverview(data);
        setOverviewLoading(false);
        const first = data.recent.find((item) => item.transactionHash);
        if (!manual.current && first) {
          setInput(first.transactionHash);
          setQuery({ hash: first.transactionHash, seq: 0 });
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setOverviewLoading(false);
          setOverviewError(apiMessage(error));
        }
      });
    return () => controller.abort();
  }, [reload]);

  useEffect(() => {
    if (!query) {
      setQueryLoading(false);
      return;
    }
    const controller = new AbortController();
    setQueryLoading(true);
    setResult(null);
    setQueryError('');
    evidenceCenterApi
      .find(query.hash, controller.signal)
      .then((record) => {
        if (controller.signal.aborted) return;
        setResult(record);
        setQueryLoading(false);
        if (typeof window !== 'undefined') {
          const prev = window.history.state && typeof window.history.state === 'object' ? window.history.state : {};
          window.history.replaceState({ ...prev, evidenceTx: record.record.transactionHash }, '');
        }
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setQueryLoading(false);
        setQueryError(
          error instanceof ApiClientError && error.status === 404
            ? '未找到可查看的存证记录'
            : apiMessage(error),
        );
      });
    return () => controller.abort();
  }, [query]);

  function find(value: string) {
    manual.current = true;
    const hash = normalizeTxHashInput(value);
    if (!TX_HASH_PATTERN.test(hash)) {
      setFormError('请输入完整的交易哈希，包括 0x 和 64 位十六进制字符。');
      search.current?.focus();
      return;
    }
    setFormError('');
    setInput(hash);
    setResult(null);
    setQueryError('');
    setQuery((previous) => ({ hash, seq: (previous?.seq ?? 0) + 1 }));
  }

  function refreshAll() {
    setReload((v) => v + 1);
    if (query) {
      setQuery((previous) => (previous ? { hash: previous.hash, seq: previous.seq + 1 } : null));
    }
  }

  async function paste() {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        manual.current = true;
        const normalized = normalizeTxHashInput(text);
        setInput(normalized);
        setFormError('');
        setPasted(true);
        if (pasteTimer.current) window.clearTimeout(pasteTimer.current);
        pasteTimer.current = window.setTimeout(() => setPasted(false), 1300);
        if (TX_HASH_PATTERN.test(normalized)) {
          setResult(null);
          setQueryError('');
          setQuery((previous) => ({ hash: normalized, seq: (previous?.seq ?? 0) + 1 }));
          return;
        }
      }
    } catch {
      setFormError('请在输入框中粘贴交易哈希。');
    }
    search.current?.focus();
  }

  function clearInput() {
    manual.current = true;
    setInput('');
    setFormError('');
    search.current?.focus();
  }

  const stats = overview?.stats;
  const chainBadge = chainStatusPresentation(overview?.chain);
  const trimmedInput = normalizeTxHashInput(input);
  const showCharCounter = trimmedInput.length > 0 && !TX_HASH_PATTERN.test(trimmedInput);
  const items = [
    ['confirmed', '已上链归档', metric(stats?.confirmed)],
    ['today', '今日新增', metric(stats?.todayConfirmed)],
    ['pending', '待确认', metric(stats?.pending)],
    ['block', '最新区块', overview?.chain.height == null ? '—' : `#${overview.chain.height}`],
  ] as const;

  return (
    <section className="evidence-center" aria-labelledby="evidence-heading">
      <div className="ec-shell">
        <header className="ec-heading">
          <div className="ec-heading-main">
            <h1 id="evidence-heading">存证中心</h1>
            <span className="ec-chain-tag">FISCO BCOS</span>
            <span className={`ec-chain-pill ${chainBadge.tone}`}>
              <i aria-hidden="true" />
              {chainBadge.label}
            </span>
            {!!stats?.failed && (
              <span className="ec-chain-pill is-warn" title="可读项目范围内存在提交失败待重试的存证记录">
                待处理异常 {stats.failed}
              </span>
            )}
          </div>
          <div className="ec-heading-actions">
            <span className="ec-scope-hint">仅检索当前账号有归档读取权限的记录</span>
            <button
              type="button"
              className="ec-refresh-btn"
              onClick={refreshAll}
              disabled={overviewLoading && !overview}
              aria-label="刷新存证中心数据"
              title="刷新区块高度与存证统计"
            >
              <RefreshCw size={15} className={overviewLoading ? 'live-spin' : ''} />
              <span>刷新</span>
            </button>
          </div>
        </header>

        <div className="ec-metrics" aria-label="存证统计与最新区块">
          {items.map(([key, name, value]) => (
            <div className={`ec-metric ec-${key}`} key={key}>
              <div className="ec-stat-art">
                <img alt="" src={`/evidence/${key}.png`} />
              </div>
              <div className="ec-stat-copy">
                <span>{name}</span>
                {overviewLoading && !overview ? (
                  <span className="kin-skeleton ec-stat-skeleton" aria-hidden="true" />
                ) : (
                  <motion.strong
                    key={`${key}-${value}`}
                    initial={reducedMotion ? false : { opacity: 0.45, y: 3 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.2 }}
                  >
                    {value}
                  </motion.strong>
                )}
              </div>
            </div>
          ))}
        </div>

        {overviewError && (
          <div role="alert" className="ec-notice is-error">
            <TriangleAlert size={16} aria-hidden="true" />
            <span>{overviewError}</span>
            <button type="button" onClick={() => setReload((v) => v + 1)}>
              重新读取
            </button>
          </div>
        )}

        <form
          className={`ec-search${formError ? ' is-invalid' : ''}`}
          onSubmit={(e) => {
            e.preventDefault();
            find(input);
          }}
        >
          <label htmlFor="ec-search">
            <Search aria-hidden="true" />
            <span>交易哈希</span>
          </label>
          <div className="ec-input-wrap">
            <input
              id="ec-search"
              ref={search}
              value={input}
              onChange={(e) => {
                manual.current = true;
                setInput(e.target.value);
                setFormError('');
              }}
              placeholder="输入 0x 开头的 64 位交易哈希（按 / 快速聚焦）"
              spellCheck={false}
              autoComplete="off"
              aria-invalid={formError ? true : undefined}
              aria-describedby={formError ? 'ec-input-error' : undefined}
            />
            {showCharCounter && (
              <span className="ec-char-count" aria-hidden="true">
                {trimmedInput.length}/66
              </span>
            )}
            {input.length > 0 && (
              <button
                type="button"
                className="ec-clear"
                onClick={clearInput}
                aria-label="清空交易哈希输入"
                title="清空输入"
              >
                <X size={15} />
              </button>
            )}
          </div>
          <button className={`ec-paste${pasted ? ' is-pasted' : ''}`} type="button" onClick={() => void paste()}>
            {pasted ? <Check size={15} /> : <Clipboard size={15} />}
            <span>{pasted ? '已粘贴' : '粘贴'}</span>
          </button>
          <button className="ec-submit" type="submit">
            <span>{queryLoading ? '查询中' : '查询'}</span>
            <CornerDownLeft size={16} />
          </button>
        </form>

        {formError && (
          <p role="alert" id="ec-input-error" className="ec-notice is-error">
            <TriangleAlert size={15} aria-hidden="true" />
            <span>{formError}</span>
          </p>
        )}

        {result ? (
          <ReceiptCard
            key={result.record.transactionHash}
            data={result}
            reducedMotion={Boolean(reducedMotion)}
            onArchive={onArchive}
          />
        ) : queryLoading || (overviewLoading && !overview && !overviewError) ? (
          <ReceiptCardSkeleton
            label={query ? '正在读取存证记录…' : '正在读取存证概览…'}
          />
        ) : (
          <div className="ec-state" role="status">
            <Box size={30} />
            <p>
              {queryError ||
                (overview ? '暂无可查看的已上链记录' : overviewError ? '存证记录暂未载入' : '正在读取存证概览…')}
            </p>
            {query && queryError && (
              <button type="button" className="ec-retry-btn" onClick={() => find(query.hash)}>
                重新查询
              </button>
            )}
          </div>
        )}

        {!!overview?.recent.length && (
          <details
            className="ec-recent"
            open={recentOpen}
            onToggle={(e) => setRecentOpen((e.currentTarget as HTMLDetailsElement).open)}
          >
            <summary>
              <ChevronRight size={14} />
              <strong>最近存证</strong>
              <span className="ec-recent-count">{overview.recent.length}</span>
              <span className="ec-recent-hint">点击切换核验记录</span>
            </summary>
            <div className="ec-recent-grid">
              {overview.recent.map((item) => {
                const isActive =
                  Boolean(item.transactionHash) &&
                  (result?.record.transactionHash ?? query?.hash ?? '').toLowerCase() ===
                    item.transactionHash.toLowerCase();
                return (
                  <button
                    type="button"
                    key={item.archiveId}
                    className={isActive ? 'is-active' : ''}
                    aria-current={isActive ? 'true' : undefined}
                    disabled={!item.transactionHash}
                    onClick={() => find(item.transactionHash)}
                  >
                    <div className="ec-recent-top">
                      <strong>{displayName(item.assetName)}</strong>
                      {item.blockNumber != null && <span className="ec-recent-block">#{item.blockNumber}</span>}
                    </div>
                    <code>{item.transactionHash ? short(item.transactionHash) : '等待交易回执'}</code>
                  </button>
                );
              })}
            </div>
          </details>
        )}
      </div>
    </section>
  );
}

function ReceiptCardSkeleton({ label }: { label: string }) {
  return (
    <div className="ec-card ec-card--skeleton" role="status" aria-live="polite" aria-busy="true">
      <span className="kin-sr-only">{label}</span>
      <div className="ec-model ec-model--skeleton" aria-hidden="true">
        <span className="kin-skeleton ec-skel-orb" />
        <span className="ec-skel-caption">{label}</span>
      </div>
      <div className="ec-detail" aria-hidden="true">
        <span className="kin-skeleton" style={{ width: '36%', height: 15, borderRadius: 6 }} />
        <span className="kin-skeleton" style={{ width: '58%', height: 30, borderRadius: 8, marginTop: 12 }} />
        <span className="kin-skeleton" style={{ width: '32%', height: 14, borderRadius: 6, marginTop: 10 }} />
        <div className="ec-skel-facts">
          <span className="kin-skeleton" style={{ height: 42, borderRadius: 8 }} />
          <span className="kin-skeleton" style={{ height: 42, borderRadius: 8 }} />
          <span className="kin-skeleton" style={{ height: 42, borderRadius: 8 }} />
        </div>
        <span className="kin-skeleton" style={{ width: '100%', height: 36, borderRadius: 8, marginTop: 14 }} />
        <span className="kin-skeleton" style={{ width: '100%', height: 36, borderRadius: 8, marginTop: 8 }} />
        <span className="kin-skeleton" style={{ width: '100%', height: 40, borderRadius: 10, marginTop: 16 }} />
      </div>
    </div>
  );
}

function ReceiptCard({
  data,
  reducedMotion,
  onArchive,
}: {
  data: EvidenceTransaction;
  reducedMotion: boolean;
  onArchive: (project: string, archive: string, transactionHash?: string) => void;
}) {
  const { record, evidence } = data;
  const [coverFailed, setCoverFailed] = useState(false);
  const [verification, setVerification] = useState<ArchiveEvidenceVerification | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [linkCopied, setLinkCopied] = useState(false);
  const request = useRef<AbortController | null>(null);
  const linkTimer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      request.current?.abort();
      if (linkTimer.current) window.clearTimeout(linkTimer.current);
    };
  }, []);

  async function verify() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setVerification(null);
    setError('');
    try {
      const value = await liveApi.verifyArchiveEvidence(record.archiveId, controller.signal);
      if (!controller.signal.aborted) setVerification(value);
    } catch (e) {
      if (!controller.signal.aborted) setError(apiMessage(e));
    } finally {
      if (!controller.signal.aborted) {
        setBusy(false);
        request.current = null;
      }
    }
  }

  function copyShareLink() {
    if (typeof window === 'undefined' || !record.transactionHash) return;
    const url = `${window.location.origin}/?page=evidence&tx=${encodeURIComponent(record.transactionHash)}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setLinkCopied(true);
    if (linkTimer.current) window.clearTimeout(linkTimer.current);
    linkTimer.current = window.setTimeout(() => setLinkCopied(false), 1500);
  }

  const status = record.status === 'CONFIRMED' ? '已上链' : evidencePresentation(record.status).label;
  const receiptHint = {
    AVAILABLE: '',
    DISABLED: '区块链服务未启用，当前仅显示本地归档存证元数据。',
    UNAVAILABLE: '链回执暂不可用，稍后可刷新重试。',
    MISMATCH: '链回执与本地归档记录不匹配，请执行一致性核验。',
  }[data.receiptStatus];

  const primaryTime = record.confirmedAt || evidence.recordedAt || record.createdAt;
  const primaryTimeLabel = record.confirmedAt || evidence.recordedAt ? '上链时间' : '归档时间';
  const formattedTime = formatEvidenceTime(primaryTime);
  const formattedVerifyTime = formatEvidenceTime(verification?.checkedAt);

  const primaryHashes = [
    ['交易哈希', record.transactionHash],
    ['合约地址', evidence.contractAddress],
    ...(evidence.evidenceHash ? [['存证摘要', evidence.evidenceHash] as const] : []),
  ] as const;

  const extraDigests = [
    ['原始模型摘要', evidence.sourceHash],
    ['修复模型摘要', evidence.resultHash],
    ['存证签名账户', evidence.recorder],
  ].filter((entry): entry is [string, string] => Boolean(entry[1]));

  const receiptJson = data.receipt ? JSON.stringify(data.receipt, null, 2) : '';

  return (
    <motion.article
      className="ec-card"
      initial={reducedMotion ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
    >
      <button
        type="button"
        className="ec-model"
        onClick={() => onArchive(record.projectId, record.archiveId, record.transactionHash)}
        aria-label={`查看归档模型：${displayName(record.assetName)}`}
      >
        {record.coverUrl && !coverFailed ? (
          <img
            className="ec-cover"
            src={record.coverUrl}
            alt={displayName(record.assetName)}
            onError={() => setCoverFailed(true)}
          />
        ) : record.previewFileId ? (
          <ModelThumbnail
            allowed
            compact={false}
            name={record.assetName}
            file={{
              id: record.previewFileId,
              contentUrl: `/api/v1/files/${encodeURIComponent(record.previewFileId)}/content`,
            }}
          />
        ) : (
          <span className="ec-no-model">
            <Box size={22} />
            <span>暂无可查看的模型预览</span>
          </span>
        )}
        <span className="ec-model-vignette" aria-hidden="true" />
        <span className="ec-model-link">
          <span>查看归档模型</span>
          <ArrowUpRight size={16} />
        </span>
      </button>

      <div className="ec-detail">
        <div className="ec-ident-bar">
          <div className="ec-ident">
            <span className="ec-archive-id">
              <code title={record.archiveId}>{short(record.archiveId)}</code>
              <CopyIdButton value={record.archiveId} label="复制归档编号" />
            </span>
            <span className={`ec-chain-status ${record.status === 'CONFIRMED' ? 'is-confirmed' : ''}`}>
              {status}
            </span>
          </div>
          {record.transactionHash && (
            <button
              type="button"
              className={`ec-share-btn${linkCopied ? ' is-copied' : ''}`}
              onClick={copyShareLink}
              title="复制此笔交易的存证核验直达链接"
            >
              {linkCopied ? <Check size={13} /> : <Link2 size={13} />}
              <span>{linkCopied ? '已复制链接' : '核验链接'}</span>
            </button>
          )}
        </div>

        <h2>{displayName(record.assetName)}</h2>
        <p className="ec-project">{displayName(record.projectName)}</p>

        {receiptHint && (
          <div
            role="status"
            className={`ec-notice ${data.receiptStatus === 'MISMATCH' ? 'is-error' : 'is-warn'}`}
          >
            <TriangleAlert size={15} aria-hidden="true" />
            <span>{receiptHint}</span>
          </div>
        )}

        <dl className="ec-facts">
          <div>
            <dt>区块高度</dt>
            <dd>{record.blockNumber == null ? '—' : `#${record.blockNumber}`}</dd>
          </div>
          <div>
            <dt>链与群组</dt>
            <dd>
              {evidence.chainId ?? '—'} / {evidence.groupId ?? '—'}
            </dd>
          </div>
          <div>
            <dt>{primaryTimeLabel}</dt>
            <dd title={formattedTime.full || undefined}>{formattedTime.short}</dd>
          </div>
        </dl>

        <dl className="ec-hashes">
          {primaryHashes.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd title={value}>{value || '—'}</dd>
              {value && <CopyIdButton value={value} label={`复制${label}`} />}
            </div>
          ))}
        </dl>

        <div className="ec-verification">
          <div className="ec-verify-flags">
            <VerifyFlag name="链上记录" status={verification?.chainStatus} />
            <VerifyFlag
              name="归档文件"
              status={verification?.filesStatus}
              detail={verification?.checkedFiles != null ? `${verification.checkedFiles} 个` : undefined}
            />
            {verification && formattedVerifyTime.short !== '—' && (
              <span className="ec-verify-time" title={verification.message || undefined}>
                核验于 {formattedVerifyTime.short.slice(11) || formattedVerifyTime.short}
              </span>
            )}
          </div>
          <button type="button" className="ec-verify-btn" disabled={busy} onClick={() => void verify()}>
            <ShieldCheck size={15} aria-hidden="true" />
            <span>{busy ? '核验中' : verification ? '重新核验' : '核验记录'}</span>
            <RefreshCw className={busy ? 'live-spin' : ''} size={14} />
          </button>
        </div>

        {verification?.message &&
          (verification.chainStatus !== 'MATCH' || verification.filesStatus !== 'MATCH') && (
            <p role="status" className="ec-notice is-warn">
              <TriangleAlert size={15} aria-hidden="true" />
              <span>{verification.message}</span>
            </p>
          )}

        {error && (
          <p role="alert" className="ec-notice is-error">
            <TriangleAlert size={15} aria-hidden="true" />
            <span>{error}</span>
          </p>
        )}

        <div className="ec-drawers">
          {extraDigests.length > 0 && (
            <details className="ec-digests">
              <summary>
                <ChevronRight size={16} />
                <Fingerprint size={15} aria-hidden="true" />
                <span>模型与签名摘要明细</span>
                <small>{extraDigests.length} 项</small>
              </summary>
              <dl className="ec-hashes ec-hashes--nested">
                {extraDigests.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd title={value}>{value}</dd>
                    <CopyIdButton value={value} label={`复制${label}`} />
                  </div>
                ))}
              </dl>
            </details>
          )}

          <details className="ec-receipt">
            <summary>
              <ChevronRight size={16} />
              <span>原始回执 JSON</span>
              {data.receipt && <small>WeBASE-Front</small>}
            </summary>
            {data.receipt ? (
              <div className="ec-receipt-body">
                <div className="ec-receipt-toolbar">
                  <span>已过滤为公开可验证回执字段</span>
                  <CopyIdButton value={receiptJson} label="复制原始回执 JSON" />
                </div>
                <pre>{receiptJson}</pre>
              </div>
            ) : (
              <p>{receiptHint || '暂无链回执'}</p>
            )}
          </details>
        </div>
      </div>
    </motion.article>
  );
}

function VerifyFlag({
  name,
  status,
  detail,
}: {
  name: string;
  status?: string;
  detail?: string;
}) {
  const match = status === 'MATCH';
  const Icon = match ? Check : !status ? ShieldQuestion : TriangleAlert;
  const text =
    status === 'MATCH'
      ? '匹配'
      : status === 'MISMATCH'
        ? '不匹配'
        : status === 'NOT_FOUND'
          ? '未找到'
          : status === 'FORBIDDEN'
            ? '无读取权限'
            : status === 'UNAVAILABLE'
              ? '暂不可核验'
              : '待核验';
  return (
    <span className={`ec-verify-flag ${match ? 'is-match' : status ? 'is-warning' : ''}`}>
      <Icon size={17} />
      <span>
        {name}
        <em> · </em>
        {text}
        {detail ? ` (${detail})` : ''}
      </span>
    </span>
  );
}
