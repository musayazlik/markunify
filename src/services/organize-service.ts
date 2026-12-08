import { cleanFolderName, findTreeNode, folderPath, type ChatMessage, type SortTreeNode } from '../core/ai-sort';
import { cleanName } from '../core/naming';
import {
  assignSchema,
  buildAssignPrompt,
  buildPlanPrompt,
  fallbackPlan,
  organizeBookmarks,
  ORGANIZE_BATCH,
  ORGANIZE_SAMPLES,
  parseAssignReply,
  parsePlanReply,
  planPaths,
  planSchema,
  spread,
  type OrganizeBookmark,
  type OrganizeSource,
} from '../core/organize';
import { isOpenable } from '../core/search';
import { chunk, estimateCost, tidyFolders, tokensOf, type TidyProposal } from '../core/tidy';
import { t } from '../shared/i18n';
import {
  aiModelsItem,
  aiOrganizeItem,
  getSettings,
  sharesItem,
  statusItem,
  syncStateItem,
  type OrganizeFolder,
  type OrganizeItem,
  type OrganizeJob,
} from '../shared/state';
import { detectSpecialRoots } from '../sync/local-tree';
import { applyTidy } from '../sync/tidy';
import { aiRunner, assertPermission, type AiRunner } from './ai-client';
import { createBackup } from './backup-service';
import { addLog, overBudget, recordSpend, usageSoon } from './sorter-service';
import { exclusive, localBookmarks, runSync } from './sync-service';

/**
 * "Organize bookmarks" (core/organize.ts): one request designs the target
 * folder structure, then batches of bookmarks are filed into it and named.
 * The plan waits in `local:aiOrganize`; the user edits folder names, targets
 * and titles, ticks what to apply, and applies it after a backup. Every change
 * goes to the sorting log with Undo, like tidy-up.
 */

const FATAL = new Set(['auth', 'credits', 'permission', 'unavailable']);
const PLAN_ANSWER_TOKENS = 3000;
/** Room for the answers: a whole tree, or a batch of filings and titles. Cut-off answers are what broke large plans. */
const PLAN_MAX_TOKENS = 12000;
const ASSIGN_MAX_TOKENS = 8000;
/** The plan is asked again (in a smaller form) when an answer cannot be used. */
const PLAN_ATTEMPTS = 3;
const ASSIGN_ATTEMPTS = 2;
const ANSWER_TOKENS_PER_ITEM = 30;
const ANSWER_TOKENS_PER_TITLE = 25;

const queue: { run: Promise<unknown> } = { run: Promise.resolve() };
/** Read-modify-write of the job, one at a time. */
function updateJob(change: (job: OrganizeJob) => OrganizeJob | void): Promise<OrganizeJob | null> {
  const run = queue.run
    .catch(() => undefined)
    .then(async () => {
      const job = await aiOrganizeItem.getValue();
      if (!job) return null;
      const next = change(job) ?? job;
      await aiOrganizeItem.setValue(next);
      return next;
    });
  queue.run = run;
  return run;
}

export interface OrganizeOptions {
  /** Folder to organise; '' = every top-level folder. */
  scopeId: string;
  /** Propose clearer titles too. */
  retitle: boolean;
}

interface Scan {
  tree: SortTreeNode[];
  folders: OrganizeSource[];
  roots: OrganizeJob['roots'];
  bookmarks: { id: string; title: string; url: string; parentId: string; folderPath: string }[];
  /** Never renamed, moved or removed. */
  fixed: Set<string>;
  scopePath: string;
}

/** The folders and bookmarks in scope; the inbox, the shared folders and Opera's extras are left out. */
async function scan(scopeId: string): Promise<Scan> {
  const api = localBookmarks();
  const [tree, special, s, sync, shares] = await Promise.all([api.getTree(), detectSpecialRoots(api), getSettings(), syncStateItem.getValue(), sharesItem.getValue()]);
  if (scopeId && !findTreeNode(tree, scopeId)) throw new Error(t('tidyScopeGone'));
  const tops = (tree[0]?.children ?? []).filter((c) => c.url === undefined).map((c) => c.id);
  const fixed = new Set([...tops, ...(sync.menuFolderId ? [sync.menuFolderId] : []), ...(scopeId ? [scopeId] : [])]);
  // The inbox fills by itself and the shared folders belong to others too: neither is organised.
  const exclude = [...special.exclude, ...(s.aiInboxFolderId ? [s.aiInboxFolderId] : []), ...(shares.containerId ? [shares.containerId] : [])];
  const listed = tidyFolders(tree, { exclude, ...(scopeId ? { scopeId } : {}) });
  const prefix = scopeId ? (folderPath(tree, findTreeNode(tree, scopeId)?.parentId ?? '') ?? '') : '';
  const full = (path: string) => (prefix ? `${prefix} / ${path}` : path);
  const folders: OrganizeSource[] = listed.map((f) => ({ ...f, path: full(f.path), fixed: fixed.has(f.localId) }));
  const roots = folders.filter((f) => f.fixed).map((f) => ({ ref: f.ref, localId: f.localId, path: f.path }));
  const bookmarks: Scan['bookmarks'] = [];
  const skip = new Set(exclude);
  const walk = (node: SortTreeNode, path: string) => {
    for (const c of node.children ?? []) {
      if (skip.has(c.id) || c.unmodifiable) continue;
      if (c.url !== undefined) {
        if (isOpenable(c.url)) bookmarks.push({ id: c.id, title: c.title, url: c.url, parentId: node.id, folderPath: path });
      } else walk(c, path ? `${path} / ${c.title}` : c.title);
    }
  };
  if (scopeId) walk(findTreeNode(tree, scopeId)!.node, folderPath(tree, scopeId) ?? '');
  else for (const top of tree[0]?.children ?? []) if (top.url === undefined && !skip.has(top.id)) walk(top, top.title);
  return { tree, folders, roots, bookmarks, fixed, scopePath: scopeId ? (folderPath(tree, scopeId) ?? '') : '' };
}

function planMessages(sc: Scan, runner: AiRunner, compact = false): ChatMessage[] {
  return buildPlanPrompt({
    folders: sc.folders,
    samples: spread(sc.bookmarks, compact ? Math.round(ORGANIZE_SAMPLES / 2) : ORGANIZE_SAMPLES).map((b) => organizeBookmarks([{ ...b }])[0]!),
    ...(compact ? { compact } : {}),
    total: sc.bookmarks.length,
    language: runner.language,
    ...(runner.nameLanguage ? { nameLanguage: runner.nameLanguage } : {}),
  });
}

export interface OrganizeEstimate {
  folders: number;
  bookmarks: number;
  requests: number;
  usd?: number;
  provider: AiRunner['provider'];
  model: string;
  /** The bookmark language the names will be in; undefined = each keeps its own. */
  nameLanguage?: string;
}

/** The on-device model's context is far too small to plan a whole library. */
async function organizeRunner(): Promise<{ runner: AiRunner; s: Awaited<ReturnType<typeof getSettings>> }> {
  const s = await getSettings();
  if (s.aiProvider === 'builtin') throw new Error(t('organizeNoBuiltin'));
  return { runner: await aiRunner(s), s };
}

export async function estimateOrganize(opts: OrganizeOptions): Promise<OrganizeEstimate> {
  const { runner } = await organizeRunner();
  const sc = await scan(opts.scopeId);
  const items = organizeBookmarks(sc.bookmarks);
  const batches = chunk(items, ORGANIZE_BATCH);
  // The folder list of a filing request is about as long as the plan's answer.
  const folderTokens = PLAN_ANSWER_TOKENS / 2;
  const requests = [
    { promptTokens: tokensOf(planMessages(sc, runner)), completionTokens: PLAN_ANSWER_TOKENS },
    ...batches.map((part) => ({
      promptTokens: folderTokens + tokensOf(buildAssignPrompt({ items: part, folders: [], retitle: opts.retitle, ...(runner.nameLanguage ? { nameLanguage: runner.nameLanguage } : {}) })),
      completionTokens: part.length * (ANSWER_TOKENS_PER_ITEM + (opts.retitle ? ANSWER_TOKENS_PER_TITLE : 0)),
    })),
  ];
  const model = runner.budgeted ? (await aiModelsItem.getValue())?.models.find((m) => m.id === runner.model) : undefined;
  return {
    folders: sc.folders.length,
    bookmarks: items.length,
    requests: requests.length,
    ...(runner.budgeted ? { usd: estimateCost(requests, model) } : { usd: 0 }),
    provider: runner.provider,
    model: runner.model,
    ...(runner.nameLanguage ? { nameLanguage: runner.nameLanguage } : {}),
  };
}

export async function startOrganize(opts: OrganizeOptions): Promise<OrganizeJob> {
  const current = await aiOrganizeItem.getValue();
  if (current && (current.state === 'planning' || current.state === 'applying')) throw new Error(t('aiBulkBusy'));
  const { runner, s } = await organizeRunner();
  await assertPermission(runner, s);
  if (runner.budgeted && (await overBudget({ budget: s.aiMonthlyBudget }))) throw new Error(t('aiErrBudget'));
  const sc = await scan(opts.scopeId);
  if (!sc.bookmarks.length) throw new Error(t('organizeEmpty'));
  if (!sc.roots.length) throw new Error(t('organizeEmpty'));
  const items = organizeBookmarks(sc.bookmarks);
  const job: OrganizeJob = {
    id: crypto.randomUUID(),
    scopeId: opts.scopeId,
    scopePath: sc.scopePath,
    ...(runner.nameLanguage ? { nameLanguage: runner.nameLanguage } : {}),
    retitle: opts.retitle,
    model: runner.model,
    provider: runner.provider,
    state: 'planning',
    step: 0,
    steps: 1 + Math.ceil(items.length / ORGANIZE_BATCH),
    roots: sc.roots,
    current: sc.folders.map((f) => ({
      ref: f.ref,
      localId: f.localId,
      title: f.title,
      path: f.path,
      ...(f.parentLocalId ? { parentLocalId: f.parentLocalId } : {}),
      bookmarks: f.bookmarks,
      fixed: f.fixed,
    })),
    folders: [],
    items: [],
    scanned: items.length,
    startedAt: Date.now(),
    cost: 0,
  };
  await aiOrganizeItem.setValue(job);
  void plan(job.id, runner, sc, items, { retitle: opts.retitle, budget: s.aiMonthlyBudget });
  return job;
}

async function plan(jobId: string, runner: AiRunner, sc: Scan, items: OrganizeBookmark[], opts: { retitle: boolean; budget: number }): Promise<void> {
  const still = async () => {
    const job = await aiOrganizeItem.getValue();
    return job?.id === jobId && job.state === 'planning';
  };
  const stop = (fields: Partial<OrganizeJob>) =>
    updateJob((j) => {
      if (j.id === jobId && j.state === 'planning') Object.assign(j, { state: 'ready', ...fields });
    });
  /** One request; the reply text, or undefined when it failed (`fatal`: the run stops). */
  const ask = async (messages: ChatMessage[], schema: Record<string, unknown>, maxTokens: number): Promise<{ text?: string; fatal?: boolean }> => {
    if (!(await still())) return { fatal: true };
    if (runner.budgeted && (await overBudget({ budget: opts.budget }))) {
      await stop({ stopped: 'budget', stopMessage: t('aiErrBudget') });
      return { fatal: true };
    }
    try {
      const reply = await runner.complete(messages, { research: false, schema, maxTokens });
      if (runner.budgeted) await recordSpend(reply.cost);
      await updateJob((j) => {
        if (j.id === jobId) j.cost = Math.round((j.cost + (reply.cost ?? 0)) * 1e8) / 1e8;
      });
      return { text: reply.text };
    } catch (err) {
      const code = (err as { code?: unknown }).code;
      const fatal = typeof code === 'string' && FATAL.has(code);
      await updateJob((j) => {
        if (j.id !== jobId) return;
        j.failures = (j.failures ?? 0) + 1;
        if (fatal) Object.assign(j, { state: 'ready', stopped: 'error', stopMessage: err instanceof Error ? err.message : String(err) });
      });
      return { fatal };
    }
  };

  try {
    // 1. The target structure: asked again, smaller, when an answer cannot be used.
    let folders: OrganizeFolder[] = [];
    for (let attempt = 0; attempt < PLAN_ATTEMPTS && !folders.length; attempt++) {
      const planned = await ask(planMessages(sc, runner, attempt > 0), planSchema(sc.folders), PLAN_MAX_TOKENS);
      if (planned.fatal) return;
      if (!planned.text) continue;
      try {
        folders = parsePlanReply(planned.text, sc.folders);
      } catch {
        folders = [];
      }
      if (!folders.length) {
        await updateJob((j) => {
          if (j.id === jobId) j.failures = (j.failures ?? 0) + 1;
        });
      }
    }
    // Still nothing: the folders as they are, so the bookmarks are filed and named all the same.
    const fallback = !folders.length;
    if (fallback) folders = fallbackPlan(sc.folders);
    if (!folders.length) {
      await stop({ stopped: 'error', stopMessage: t('organizeNoPlan') });
      return;
    }
    await updateJob((j) => {
      if (j.id !== jobId) return;
      j.folders = folders;
      if (fallback) j.fallback = true;
      j.step++;
    });

    // 2. Filing and naming, a batch at a time.
    const paths = planPaths(folders, sc.folders);
    const targets = folders.map((f) => ({ ref: f.ref, path: paths.get(f.ref) ?? f.name }));
    const byPlan = new Map(folders.map((f) => [f.ref, f]));
    const byId = new Map(sc.bookmarks.map((b) => [b.id, b]));
    const batches = chunk(items, ORGANIZE_BATCH);
    let next = 0;
    let halted = false;
    const worker = async () => {
      while (!halted && next < batches.length) {
        const part = batches[next++]!;
        const messages = buildAssignPrompt({ items: part, folders: targets, retitle: opts.retitle, ...(runner.nameLanguage ? { nameLanguage: runner.nameLanguage } : {}) });
        let found: OrganizeItem[] = [];
        let failed = true;
        for (let attempt = 0; attempt < ASSIGN_ATTEMPTS && failed; attempt++) {
          const reply = await ask(messages, assignSchema(part, targets, opts.retitle), ASSIGN_MAX_TOKENS);
          if (reply.fatal) {
            halted = true;
            return;
          }
          if (!reply.text) continue;
          try {
            failed = false;
            found = parseAssignReply(reply.text, part, byPlan.keys(), opts.retitle).flatMap(({ item, folderRef, title }) => {
              const b = byId.get(item.id);
              if (!b) return [];
              // Already in the folder it would go to: no move.
              const target = folderRef ? byPlan.get(folderRef) : undefined;
              const moves = !!target && target.reuse?.localId !== b.parentId;
              const newTitle = title && title !== b.title ? title : undefined;
              if (!moves && !newTitle) return [];
              return [
                {
                  id: crypto.randomUUID(),
                  bookmarkId: b.id,
                  title: b.title,
                  url: b.url,
                  fromId: b.parentId,
                  fromPath: b.folderPath,
                  ...(moves ? { folderRef: target!.ref } : {}),
                  ...(newTitle ? { newTitle } : {}),
                },
              ];
            });
          } catch {
            failed = true;
          }
        }
        await updateJob((j) => {
          if (j.id !== jobId) return;
          j.items.push(...found);
          j.step++;
          if (failed) j.failures = (j.failures ?? 0) + 1;
        });
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, runner.parallel) }, worker));
    await stop({});
    if (runner.budgeted) usageSoon();
  } catch (err) {
    await stop({ stopped: 'error', stopMessage: err instanceof Error ? err.message : String(err) });
  }
}

// ---------- the user's edits ----------

/** Renames a proposed folder; returns the name kept. */
export async function editOrganizeFolder(ref: string, name: string): Promise<string> {
  const clean = cleanFolderName(name);
  if (!clean) throw new Error(t('organizeInvalidName'));
  let saved = '';
  let clash = false;
  await updateJob((j) => {
    const f = j.folders.find((x) => x.ref === ref);
    if (!f || j.state === 'applying' || j.state === 'done' || f.localId) {
      saved = f?.name ?? '';
      return;
    }
    clash = j.folders.some((x) => x !== f && x.parentRef === f.parentRef && x.name.toLocaleLowerCase() === clean.toLocaleLowerCase());
    if (clash) {
      saved = f.name;
      return;
    }
    f.name = clean;
    saved = clean;
  });
  if (clash) throw new Error(t('organizeNameTaken', clean));
  if (!saved) throw new Error(t('organizeInvalidName'));
  return saved;
}

/** Changes where a bookmark goes (`folderRef` null: it stays) and its new title ('' or the old title: unchanged). */
export async function editOrganizeItem(id: string, change: { folderRef?: string | null; title?: string }): Promise<void> {
  let error = '';
  await updateJob((j) => {
    const item = j.items.find((x) => x.id === id);
    if (!item || item.appliedAt || j.state === 'applying' || j.state === 'done') {
      error = t('aiBulkNotReady');
      return;
    }
    if (change.folderRef !== undefined) {
      if (change.folderRef === null) delete item.folderRef;
      else if (j.folders.some((f) => f.ref === change.folderRef)) item.folderRef = change.folderRef;
      else error = t('aiBulkNotReady');
    }
    if (change.title !== undefined) {
      const title = cleanName(change.title);
      if (!change.title.trim() || title === item.title) delete item.newTitle;
      else if (title) item.newTitle = title;
      else error = t('namingInvalid');
    }
  });
  if (error) throw new Error(error);
}

export async function cancelOrganize(): Promise<void> {
  await updateJob((j) => {
    if (j.state === 'planning') Object.assign(j, { state: 'ready', stopped: 'cancelled' });
  });
}

export async function discardOrganize(): Promise<void> {
  const job = await aiOrganizeItem.getValue();
  if (job?.state === 'applying') throw new Error(t('aiBulkBusy'));
  if (job?.state === 'planning') await cancelOrganize();
  await queue.run.catch(() => undefined);
  await aiOrganizeItem.removeValue();
}

// ---------- applying ----------

export type OrganizeApplyResult = NonNullable<OrganizeJob['applied']>;

/**
 * Carries out the ticked bookmarks and folders: after a backup, folders are
 * made or renamed and moved as needed (a new folder only when something goes
 * into it), then the bookmarks are moved and renamed, and with `removeEmpty`
 * the folders this left empty are removed. Each change is logged with Undo.
 */
export async function applyOrganize(input: { itemIds: string[]; folderRefs: string[]; removeEmpty: boolean }): Promise<OrganizeApplyResult> {
  const job = await aiOrganizeItem.getValue();
  if (!job || job.state !== 'ready') throw new Error(t('aiBulkNotReady'));
  const wantedItems = new Set(input.itemIds);
  const enabled = new Set(input.folderRefs);
  const chosen = job.items.filter((x) => wantedItems.has(x.id) && !x.appliedAt);
  const renames = job.folders.filter((f) => enabled.has(f.ref) && f.reuse && !f.localId);
  if (!chosen.length && !renames.length) throw new Error(t('tidyNothingChosen'));
  await updateJob((j) => void (j.state = 'applying'));
  const result: OrganizeApplyResult = { created: 0, renamed: 0, moved: 0, retitled: 0, removed: 0, failed: 0, backedUp: false };
  const api = localBookmarks();
  const byRef = new Map(job.folders.map((f) => [f.ref, f]));
  const roots = new Map(job.roots.map((r) => [r.ref, r]));
  const log = (outcome: Parameters<typeof addLog>[0]) => addLog({ ...outcome, provider: job.provider });
  const folderErrors = new Map<string, string>();
  const folderIds = new Map<string, string>();
  const itemResults = new Map<string, { appliedAt?: number; applyError?: string }>();
  const emptied = new Set<string>();

  /** Runs one tidy change and logs it; true when it was carried out. */
  const tidy = async (p: TidyProposal): Promise<boolean> => {
    let outcome;
    try {
      outcome = await applyTidy(api, p, job.model);
    } catch (err) {
      outcome = { status: 'error' as const, error: err instanceof Error ? err.message : String(err) };
    }
    if (outcome.status !== 'tidied') throw new Error(outcome.error ?? t('aiStatusError'));
    await log(outcome as Parameters<typeof addLog>[0]);
    return true;
  };

  /** A ticked reused folder gets its new name and, when the plan puts it elsewhere, its new parent. */
  const changeReused = async (f: OrganizeFolder & { reuse: NonNullable<OrganizeFolder['reuse']> }, hit: { node: SortTreeNode; parentId?: string }, depth: number) => {
    const parentId = await ensure(f.parentRef, depth + 1);
    if (hit.node.title !== f.name) {
      await tidy({ id: '', kind: 'rename', folderId: f.reuse.localId, title: hit.node.title, folderPath: f.reuse.path, name: f.name, ...(f.reason ? { reason: f.reason } : {}) });
      result.renamed++;
    }
    if (hit.parentId !== parentId) {
      const fresh = await api.getTree();
      await tidy({
        id: '',
        kind: 'move',
        bookmarkId: f.reuse.localId,
        title: f.name,
        fromId: hit.parentId ?? '',
        folderPath: folderPath(fresh, hit.parentId ?? '') ?? '',
        intoId: parentId,
        intoPath: folderPath(fresh, parentId) ?? '',
      });
      if (hit.parentId) emptied.add(hit.parentId);
    }
  };

  /** The local folder for a plan folder: reused (renamed and moved if ticked) or created; parents first. */
  const ensure = async (ref: string, depth = 0): Promise<string> => {
    const root = roots.get(ref);
    if (root) return root.localId;
    const known = folderIds.get(ref);
    if (known) return known;
    const known2 = folderErrors.get(ref);
    if (known2) throw new Error(known2);
    const f = byRef.get(ref);
    if (!f || depth > 10) throw new Error(t('organizeFolderMissing'));
    try {
      if (f.localId) {
        folderIds.set(ref, f.localId);
        return f.localId;
      }
      const tree = await api.getTree();
      if (f.reuse) {
        const hit = findTreeNode(tree, f.reuse.localId);
        if (!hit || hit.node.url !== undefined) throw new Error(t('organizeFolderMissing'));
        // It exists whatever happens next: bookmarks can go into it even if renaming or moving it fails.
        folderIds.set(ref, f.reuse.localId);
        if (enabled.has(ref)) {
          try {
            await changeReused({ ...f, reuse: f.reuse }, hit, depth);
          } catch (err) {
            result.failed++;
            folderErrors.set(ref, err instanceof Error ? err.message : String(err));
          }
        }
        return f.reuse.localId;
      }
      if (!enabled.has(ref)) throw new Error(t('organizeFolderOff', f.name));
      const parentId = await ensure(f.parentRef, depth + 1);
      // A folder of that name already there is used instead of a second one.
      const same = (await api.getChildren(parentId)).find((c) => c.url === undefined && c.title.toLocaleLowerCase() === f.name.toLocaleLowerCase());
      if (same) {
        folderIds.set(ref, same.id);
        return same.id;
      }
      const made = await api.create({ parentId, title: f.name });
      result.created++;
      await log({
        bookmarkId: made.id,
        title: f.name,
        status: 'tidied',
        toId: parentId,
        toPath: folderPath(await api.getTree(), made.id) ?? f.name,
        tidy: { action: 'create', before: f.name, after: f.name },
        ...(f.reason ? { reason: f.reason } : {}),
        model: job.model,
      });
      folderIds.set(ref, made.id);
      return made.id;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      folderErrors.set(ref, message);
      throw err;
    }
  };

  try {
    if ((await statusItem.getValue()).connected) {
      await createBackup('before-cleanup');
      result.backedUp = true;
    }
    await exclusive(async () => {
      // Ticked folders first (a rename counts even when no bookmark moves into it).
      for (const f of renames) await ensure(f.ref).catch(() => void result.failed++);
      for (const item of chosen) {
        try {
          if (item.newTitle) {
            await tidy({ id: '', kind: 'retitle', bookmarkId: item.bookmarkId, title: item.title, newTitle: item.newTitle, url: item.url, folderPath: item.fromPath });
            result.retitled++;
          }
          if (item.folderRef) {
            const intoId = await ensure(item.folderRef);
            const tree = await api.getTree();
            const hit = findTreeNode(tree, item.bookmarkId);
            if (!hit) throw new Error(t('organizeBookmarkGone'));
            if (hit.parentId !== intoId) {
              await tidy({
                id: '',
                kind: 'move',
                bookmarkId: item.bookmarkId,
                title: item.newTitle ?? item.title,
                url: item.url,
                fromId: hit.parentId ?? item.fromId,
                folderPath: folderPath(tree, hit.parentId ?? '') ?? item.fromPath,
                intoId,
                intoPath: folderPath(tree, intoId) ?? '',
              });
              result.moved++;
              if (hit.parentId) emptied.add(hit.parentId);
            }
          }
          itemResults.set(item.id, { appliedAt: Date.now() });
        } catch (err) {
          result.failed++;
          itemResults.set(item.id, { applyError: err instanceof Error ? err.message : String(err) });
        }
      }

      // Folders the moves left empty (and their emptied parents), but never a root, the scope or a plan folder.
      if (input.removeEmpty) {
        const keep = new Set([...job.roots.map((r) => r.localId), ...folderIds.values(), ...(job.scopeId ? [job.scopeId] : [])]);
        const tree = await api.getTree();
        const tops = new Set((tree[0]?.children ?? []).map((c) => c.id));
        const empty = (n: SortTreeNode): boolean => (n.children ?? []).every((c) => c.url === undefined && c.type !== 'separator' && empty(c));
        const candidates = new Set<string>();
        for (const id of emptied) {
          let current: string | undefined = id;
          for (let guard = 0; current && guard < 50; guard++) {
            if (keep.has(current) || tops.has(current)) break;
            const hit = findTreeNode(tree, current);
            if (!hit || !empty(hit.node)) break;
            candidates.add(current);
            current = hit.parentId;
          }
        }
        // Only the topmost of an empty chain is removed (with what is inside).
        for (const id of candidates) {
          const parent = findTreeNode(tree, id)?.parentId;
          if (parent && candidates.has(parent)) continue;
          const hit = findTreeNode(tree, id);
          if (!hit) continue;
          try {
            await tidy({ id: '', kind: 'remove', folderId: id, title: hit.node.title, folderPath: folderPath(tree, id) ?? hit.node.title });
            result.removed++;
          } catch {
            // Something was added meanwhile: it stays.
          }
        }
      }
    });
  } finally {
    await updateJob((j) => {
      for (const f of j.folders) {
        const id = folderIds.get(f.ref);
        if (id) {
          f.localId = id;
          delete f.applyError;
        } else if (folderErrors.has(f.ref)) f.applyError = folderErrors.get(f.ref);
      }
      for (const item of j.items) {
        const r = itemResults.get(item.id);
        if (r) Object.assign(item, r);
      }
      j.state = 'done';
      j.applied = result;
    });
  }
  if (result.moved || result.retitled || result.created || result.renamed || result.removed) void runSync().catch(() => undefined);
  return result;
}

/** After a service worker restart: a run that was asking the model cannot go on; keep what it found. */
export async function resumeOrganize(): Promise<void> {
  const job = await aiOrganizeItem.getValue();
  if (job?.state === 'planning') await updateJob((j) => void Object.assign(j, { state: 'ready', stopped: 'interrupted' }));
  if (job?.state === 'applying') await updateJob((j) => void (j.state = 'ready'));
}
