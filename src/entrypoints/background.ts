import { browser } from 'wxt/browser';
import { toNetscapeHtml } from '../core/netscape';
import { deviceLabel } from '../platform/browser-info';
import { connect, disconnect, redirectUrl } from '../platform/identity';
import {
  backupIfDue,
  createBackup,
  currentRecords,
  deleteBackup,
  listBackups,
  restoreBackup,
} from '../services/backup-service';
import {
  importFromBrowser,
  importHtml,
  listBrowsers,
  publishSnapshot,
  removeBrowser,
} from '../services/import-service';
import { updateBadge } from '../services/badge';
import { removeDuplicates, scanDuplicates } from '../services/dedupe-service';
import { fixAllLinks, fixLink, markInterruptedScan, startLinkScan, stopLinkScan } from '../services/links-service';
import { applyBulk, cancelBulk, discardBulk, resumeBulk, startBulk } from '../services/bulk-service';
import { applyTidyProposals, cancelTidy, discardTidy, estimateTidy, resumeTidy, startTidy } from '../services/tidy-service';
import { applyNaming, cancelNaming, discardNaming, editNaming, estimateNaming, resumeNaming, startNaming, type NamingOptions } from '../services/naming-service';
import {
  applyOrganize,
  cancelOrganize,
  discardOrganize,
  editOrganizeFolder,
  editOrganizeItem,
  estimateOrganize,
  resumeOrganize,
  startOrganize,
  type OrganizeOptions,
} from '../services/organize-service';
import { compareBackup, restoreFromBackup, searchBackups } from '../services/history-service';
import { allTags, setTags, tagsByLocalId } from '../services/tags-service';
import { actOnDigest, getDigest } from '../services/digest-service';
import { connectWebDav, storageInfo, useDrive } from '../services/webdav-service';
import { createShare, invite, joinShare, leaveShare, listShares, parseEmails, resolveShare, sharePeople, syncShares } from '../services/share-service';
import { assistantStatus, checkAssistantProposals } from '../services/assistant-service';
import { buildIndex, deleteIndex, resumeIndex, searchByMeaning, semanticReady, semanticStatus, stopIndex } from '../services/semantic-service';
// Also installs the encryption codec for every Drive client (see drive-store.ts).
import {
  disableEncryption,
  enableEncryption,
  encryptionStatus,
  lockEncryption,
  resetEncryption,
  unlockEncryption,
} from '../services/encryption-service';
import {
  clearSortLog,
  listFolderChoices,
  listModels,
  refreshUsage,
  onBookmarkChanged,
  onBookmarkCreated,
  onBookmarkMoved,
  onBookmarkRemoved,
  sortInboxNow,
  testOpenRouter,
  listAnthropicModels,
  listEndpointModels,
  builtinStatus,
  undoSortEntry,
} from '../services/sorter-service';
import { isApplying, keepLocalBookmarks, resyncFromDrive, runSync, syncIfRemoteChanged } from '../services/sync-service';
import type { Envelope, Request } from '../shared/messages';
import { initI18n, t } from '../shared/i18n';
import { getSettings, patchStatus, settingsItem, statusItem } from '../shared/state';

const SYNC_ALARM = 'markunify-sync';
const BACKUP_ALARM = 'markunify-backup';
/** Short wait after a bookmark change, so the star dialog's follow-up edits go in one upload. */
const EVENT_DEBOUNCE_MS = 1000;
/** After switching to this browser: check now, and again in case the other browser is still uploading. */
const FOCUS_CHECKS_MS = [0, 5_000, 15_000];

/** Naming options from a page, checked (folder IDs are strings, at most 200). */
function namingOptions(o: unknown): NamingOptions {
  const x = (o ?? {}) as Partial<Record<keyof NamingOptions, unknown>>;
  const ids = Array.isArray(x.folderIds) ? x.folderIds.filter((id): id is string => typeof id === 'string' && id.length <= 100).slice(0, 200) : [];
  return { folderIds: ids, subfolders: x.subfolders === true, research: x.research === true, uiLanguage: x.uiLanguage !== false };
}
/** "Organize bookmarks" options from a page, checked. */
function organizeOptions(o: unknown): OrganizeOptions {
  const x = (o ?? {}) as Partial<Record<keyof OrganizeOptions, unknown>>;
  return { scopeId: typeof x.scopeId === 'string' && x.scopeId.length <= 100 ? x.scopeId : '', retitle: x.retitle !== false };
}
export default defineBackground(() => {
  let debounce: ReturnType<typeof setTimeout> | undefined;
  let browserImporting = false;

  let lastFocusCheck = 0;

  // A link check that was running when the worker stopped can be continued from the links page.
  void markInterruptedScan().catch(() => undefined);

  /**
   * Syncs (if sync is on) and shares this browser's tree with the others
   * (whenever an account is connected, even with sync off).
   * `check` only syncs if another browser changed Drive (one small request).
   */
  async function syncAndPublish(mode: 'full' | 'check' = 'full') {
    const [settings, status] = await Promise.all([getSettings(), statusItem.getValue()]);
    if (!status.connected) return;
    if (settings.syncEnabled) {
      try {
        await (mode === 'check' ? syncIfRemoteChanged() : runSync());
      } catch (err) {
        console.warn('[markunify] sync failed', err);
        return;
      }
    }
    await publishSnapshot().catch((err) => console.warn('[markunify] snapshot upload failed', err));
  }

  /** The user came to this browser: pull what they just added in another one. */
  function checkSoon() {
    if (Date.now() - lastFocusCheck < 3000) return;
    lastFocusCheck = Date.now();
    for (const delay of FOCUS_CHECKS_MS) setTimeout(() => void syncAndPublish('check'), delay);
  }

  function onBookmarkEvent() {
    if (isApplying() || browserImporting) return;
    clearTimeout(debounce);
    debounce = setTimeout(() => void syncAndPublish(), EVENT_DEBOUNCE_MS);
  }

  async function scheduleAlarms() {
    const s = await getSettings();
    await browser.alarms.clear(SYNC_ALARM);
    await browser.alarms.clear(BACKUP_ALARM);
    browser.alarms.create(SYNC_ALARM, { periodInMinutes: Math.max(1, s.syncIntervalMin) });
    if (s.autoBackup) browser.alarms.create(BACKUP_ALARM, { periodInMinutes: 60 });
  }

  browser.runtime.onInstalled.addListener((details) => {
    void scheduleAlarms();
    // First install only (not updates): open Settings with a short welcome
    // and the Connect button, instead of leaving the user to find the icon.
    if (details.reason === 'install') {
      void browser.tabs.create({ url: browser.runtime.getURL('/options.html#welcome') });
    }
  });

  /** Keeps the toolbar icon's badge and tooltip in step with the sync status. */
  async function refreshBadge() {
    const [status, settings] = await Promise.all([statusItem.getValue(), getSettings()]);
    await updateBadge(status, settings).catch((err) => console.warn('[markunify] badge update failed', err));
  }
  statusItem.watch(() => void refreshBadge());
  settingsItem.watch(() => void refreshBadge());
  // The language picked in Settings: texts the background writes (badge tooltip,
  // folder names, notifications) follow it once it is loaded.
  void initI18n(() => void refreshBadge()).then(() => refreshBadge());
  // Every start of the service worker: a bulk sorting run that was cut off carries on.
  void resumeBulk().catch((err) => console.warn('[markunify] bulk sorting could not resume', err));
  void resumeTidy().catch((err) => console.warn('[markunify] tidy-up could not resume', err));
  void resumeNaming().catch((err) => console.warn('[markunify] naming could not resume', err));
  void resumeOrganize().catch((err) => console.warn('[markunify] organizing could not resume', err));
  void resumeIndex().catch((err) => console.warn('[markunify] indexing could not resume', err));
  browser.runtime.onStartup.addListener(() => {
    void scheduleAlarms();
    void syncAndPublish();
  });

  browser.alarms.onAlarm.addListener(async (alarm) => {
    if (alarm.name === SYNC_ALARM) await syncAndPublish('check');
    if (alarm.name === BACKUP_ALARM) {
      const status = await statusItem.getValue();
      if (!status.connected) return;
      await backupIfDue(status.lastBackupAt).catch((err) => console.warn('[markunify] backup failed', err));
    }
  });

  browser.windows.onFocusChanged.addListener((windowId) => {
    if (windowId !== browser.windows.WINDOW_ID_NONE) checkSoon();
  });

  browser.bookmarks.onCreated.addListener(onBookmarkEvent);
  browser.bookmarks.onRemoved.addListener(onBookmarkEvent);
  browser.bookmarks.onChanged.addListener(onBookmarkEvent);
  browser.bookmarks.onMoved.addListener(onBookmarkEvent);

  // AI sorting reacts only to changes made in this browser, never to what
  // sync or an import writes (see services/sorter-service.ts).
  const local = () => !isApplying() && !browserImporting;
  browser.bookmarks.onCreated.addListener((id, node) => {
    if (local()) void onBookmarkCreated(id, node).catch((err) => console.warn('[markunify] AI sorting', err));
  });
  browser.bookmarks.onMoved.addListener((id, info) => {
    if (local()) void onBookmarkMoved(id, info).catch((err) => console.warn('[markunify] AI sorting', err));
  });
  browser.bookmarks.onChanged.addListener((id) => onBookmarkChanged(id));
  browser.bookmarks.onRemoved.addListener((id) => onBookmarkRemoved(id));
  // Chromium only: the browser's own "Import bookmarks" dialog.
  browser.bookmarks.onChildrenReordered?.addListener(onBookmarkEvent);
  browser.bookmarks.onImportBegan?.addListener(() => (browserImporting = true));
  browser.bookmarks.onImportEnded?.addListener(() => {
    browserImporting = false;
    onBookmarkEvent();
  });

  async function afterImport<T>(result: T): Promise<T> {
    void syncAndPublish();
    return result;
  }

  async function handle(req: Request): Promise<unknown> {
    switch (req.type) {
      case 'connect': {
        const email = await connect();
        // A Google sign-in means Drive, even if WebDAV was used before.
        await useDrive();
        await scheduleAlarms();
        void syncAndPublish();
        return email;
      }
      case 'disconnect':
        await disconnect();
        await useDrive();
        return;
      case 'connectWebdav': {
        if (typeof req.url !== 'string' || typeof req.username !== 'string' || typeof req.password !== 'string') throw new Error(t('webdavMissingLogin'));
        const label = await connectWebDav({ url: req.url, username: req.username, password: req.password });
        await scheduleAlarms();
        void syncAndPublish();
        return label;
      }
      case 'storageInfo':
        return storageInfo();
      case 'shareList':
        return listShares();
      case 'shareCreate':
        if (typeof req.folderId !== 'string' || typeof req.emails !== 'string') throw new Error(t('shareChooseFolder'));
        return createShare(req.folderId, parseEmails(req.emails), req.role === 'reader' ? 'reader' : 'writer');
      case 'shareInvite':
        if (typeof req.fileId !== 'string' || typeof req.emails !== 'string') throw new Error(t('shareUnknown'));
        return invite(req.fileId, parseEmails(req.emails), req.role === 'reader' ? 'reader' : 'writer');
      case 'shareJoin':
        return joinShare(typeof req.code === 'string' ? req.code : '');
      case 'shareLeave':
        if (typeof req.fileId !== 'string') throw new Error(t('shareUnknown'));
        return leaveShare(req.fileId);
      case 'sharePeople':
        if (typeof req.fileId !== 'string') throw new Error(t('shareUnknown'));
        return sharePeople(req.fileId);
      case 'shareSyncNow':
        return syncShares();
      case 'shareResolve':
        if (typeof req.fileId !== 'string' || (req.action !== 'apply' && req.action !== 'keep')) throw new Error(t('shareUnknown'));
        return resolveShare(req.fileId, req.action);
      case 'syncNow':
        if (!(await getSettings()).syncEnabled) throw new Error(t('syncOffHint'));
        await runSync(req.allowMassDelete ? { allowMassDelete: true } : {});
        void publishSnapshot().catch(() => undefined);
        return;
      case 'checkNow':
        checkSoon();
        return;
      case 'resyncFromDrive':
        await resyncFromDrive();
        return;
      case 'keepLocal':
        await keepLocalBookmarks();
        void publishSnapshot().catch(() => undefined);
        return;
      case 'backupNow':
        return createBackup('manual');
      case 'listBackups':
        return listBackups();
      case 'restoreBackup':
        return restoreBackup(req.id);
      case 'deleteBackup':
        return deleteBackup(req.id);
      case 'historyCompare':
        if (typeof req.id !== 'string' || !req.id) throw new Error(t('errNotBackup'));
        return compareBackup(req.id);
      case 'historyRestore':
        if (typeof req.id !== 'string' || !Array.isArray(req.ids) || req.ids.length > 10_000 || !req.ids.every((x) => typeof x === 'string')) {
          throw new Error(t('errNotBackup'));
        }
        return restoreFromBackup(req.id, req.ids);
      case 'historySearch':
        return searchBackups(typeof req.query === 'string' ? req.query : '');
      case 'listBrowsers':
        await publishSnapshot().catch(() => undefined);
        return listBrowsers();
      case 'removeBrowser':
        return removeBrowser(req.fileId);
      case 'importFromBrowser':
        return afterImport(await importFromBrowser(req.fileId, req.mode));
      case 'importHtml':
        return afterImport(await importHtml(req.html, req.mode, req.label));
      case 'exportHtml':
        return toNetscapeHtml(await currentRecords());
      case 'getRedirectUrl':
        return redirectUrl();
      case 'settingsChanged':
        return scheduleAlarms();
      case 'aiListFolders':
        return listFolderChoices();
      case 'aiTestKey':
        return testOpenRouter();
      case 'aiEndpointModels':
        return listEndpointModels();
      case 'aiAnthropicModels':
        return listAnthropicModels();
      case 'aiBuiltinStatus':
        return builtinStatus();
      case 'semStatus':
        return semanticStatus();
      case 'semBuild':
        return buildIndex();
      case 'semStop':
        return stopIndex();
      case 'semDelete':
        return deleteIndex();
      case 'semSearch':
        return searchByMeaning(typeof req.query === 'string' ? req.query : '');
      case 'semReady':
        return semanticReady();
      case 'digestGet':
        return getDigest();
      case 'digestAct':
        if (typeof req.id !== 'string' || !['open', 'keep', 'archive', 'delete'].includes(req.action)) throw new Error(t('errInvalidRequest'));
        return actOnDigest(req.id, req.action);
      case 'tagsGet':
        return { byId: await tagsByLocalId(), all: await allTags() };
      case 'tagsSet':
        if (typeof req.id !== 'string' || !req.id || !Array.isArray(req.tags)) throw new Error(t('errInvalidRequest'));
        return setTags(req.id, req.tags.filter((x): x is string => typeof x === 'string'));
      case 'aiListModels':
        return listModels(req.refresh === true);
      case 'aiUsage':
        return refreshUsage();
      case 'aiBulkStart':
        if (typeof req.folderId !== 'string' || !req.folderId) throw new Error(t('aiBulkEmpty'));
        return startBulk(req.folderId, req.research === true);
      case 'aiBulkCancel':
        return cancelBulk();
      case 'aiBulkApply':
        if (!Array.isArray(req.bookmarkIds) || !req.bookmarkIds.every((id) => typeof id === 'string')) return { moved: 0, failed: 0 };
        return applyBulk(req.bookmarkIds.slice(0, 1000));
      case 'aiNamingEstimate':
        return estimateNaming(namingOptions(req.options));
      case 'aiNamingStart':
        return startNaming(namingOptions(req.options));
      case 'aiNamingCancel':
        return cancelNaming();
      case 'aiNamingEdit':
        if (typeof req.id !== 'string' || typeof req.title !== 'string') throw new Error(t('namingInvalid'));
        return editNaming(req.id, req.title);
      case 'aiNamingApply':
        if (!Array.isArray(req.ids) || req.ids.length > 5000 || !req.ids.every((x) => typeof x === 'string')) throw new Error(t('tidyNothingChosen'));
        return applyNaming(req.ids);
      case 'aiNamingDiscard':
        return discardNaming();
      case 'aiAssistantCheck':
        return checkAssistantProposals();
      case 'aiAssistantStatus':
        return assistantStatus();
      case 'aiOrganizeEstimate':
        return estimateOrganize(organizeOptions(req.options));
      case 'aiOrganizeStart':
        return startOrganize(organizeOptions(req.options));
      case 'aiOrganizeCancel':
        return cancelOrganize();
      case 'aiOrganizeEditFolder':
        if (typeof req.ref !== 'string' || typeof req.name !== 'string') throw new Error(t('organizeInvalidName'));
        return editOrganizeFolder(req.ref, req.name);
      case 'aiOrganizeEditItem':
        if (typeof req.id !== 'string') throw new Error(t('aiBulkNotReady'));
        return editOrganizeItem(req.id, {
          ...(req.folderRef === null || typeof req.folderRef === 'string' ? { folderRef: req.folderRef } : {}),
          ...(typeof req.title === 'string' ? { title: req.title } : {}),
        });
      case 'aiOrganizeApply': {
        const strings = (v: unknown): v is string[] => Array.isArray(v) && v.length <= 5000 && v.every((x) => typeof x === 'string');
        if (!strings(req.itemIds) || !strings(req.folderRefs)) throw new Error(t('tidyNothingChosen'));
        return applyOrganize({ itemIds: req.itemIds, folderRefs: req.folderRefs, removeEmpty: req.removeEmpty === true });
      }
      case 'aiOrganizeDiscard':
        return discardOrganize();
      case 'aiTidyEstimate':
        return estimateTidy(typeof req.scopeId === 'string' ? req.scopeId : '');
      case 'aiTidyStart':
        return startTidy(typeof req.scopeId === 'string' ? req.scopeId : '');
      case 'aiTidyCancel':
        return cancelTidy();
      case 'aiTidyApply':
        if (!Array.isArray(req.ids) || req.ids.length > 5000 || !req.ids.every((x) => typeof x === 'string')) throw new Error(t('tidyNothingChosen'));
        return applyTidyProposals(req.ids);
      case 'aiTidyDiscard':
        return discardTidy();
      case 'aiBulkDiscard':
        return discardBulk();
      case 'encStatus':
        return encryptionStatus();
      case 'encEnable': {
        const status = await enableEncryption(String(req.passphrase ?? ''), await deviceLabel());
        void syncAndPublish();
        return status;
      }
      case 'encUnlock': {
        const status = await unlockEncryption(String(req.passphrase ?? ''));
        void syncAndPublish();
        return status;
      }
      case 'encLock':
        return lockEncryption();
      case 'encDisable': {
        const status = await disableEncryption();
        void syncAndPublish();
        return status;
      }
      case 'encReset': {
        const result = await resetEncryption();
        void syncAndPublish();
        return result;
      }
      case 'aiSortNow':
        return sortInboxNow();
      case 'aiUndo':
        return undoSortEntry(req.id);
      case 'aiClearLog':
        return clearSortLog();
      case 'dupScan':
        return scanDuplicates();
      case 'dupRemove':
        return removeDuplicates(req.expected);
      case 'linkScan':
        return startLinkScan({ resume: req.resume });
      case 'linkStop':
        return stopLinkScan();
      case 'linkFix':
        return fixLink(req.id, req.action);
      case 'linkFixAll':
        return fixAllLinks(req.kind);
    }
  }

  // sendResponse + `return true` works the same in Chrome and Firefox.
  const pageOrigin = browser.runtime.getURL('');
  const knownTypes = new Set<Request['type']>([
    'connect', 'disconnect', 'connectWebdav', 'storageInfo',
    'shareList', 'shareCreate', 'shareInvite', 'shareJoin', 'shareLeave', 'sharePeople', 'shareSyncNow', 'shareResolve', 'syncNow', 'checkNow', 'resyncFromDrive', 'keepLocal', 'backupNow', 'listBackups',
    'restoreBackup', 'deleteBackup', 'historyCompare', 'historyRestore', 'historySearch', 'listBrowsers', 'removeBrowser', 'importFromBrowser', 'importHtml',
    'exportHtml', 'getRedirectUrl', 'settingsChanged', 'aiListFolders', 'aiTestKey', 'aiSortNow', 'aiUndo',
    'aiClearLog', 'aiListModels', 'aiUsage', 'aiEndpointModels', 'aiAnthropicModels', 'aiBuiltinStatus', 'tagsGet', 'tagsSet', 'digestGet', 'digestAct', 'semStatus', 'semBuild', 'semStop', 'semDelete', 'semSearch', 'semReady', 'aiBulkStart', 'aiBulkCancel', 'aiBulkApply', 'aiBulkDiscard',
    'aiTidyEstimate', 'aiTidyStart', 'aiTidyCancel', 'aiTidyApply', 'aiTidyDiscard',
    'aiNamingEstimate', 'aiNamingStart', 'aiNamingCancel', 'aiNamingEdit', 'aiNamingApply', 'aiNamingDiscard', 'aiAssistantCheck', 'aiAssistantStatus',
    'aiOrganizeEstimate', 'aiOrganizeStart', 'aiOrganizeCancel', 'aiOrganizeEditFolder', 'aiOrganizeEditItem', 'aiOrganizeApply', 'aiOrganizeDiscard',
    'dupScan', 'dupRemove', 'linkScan', 'linkStop', 'linkFix', 'linkFixAll',
    'encStatus', 'encEnable', 'encUnlock', 'encLock', 'encDisable', 'encReset',
  ]);

  browser.runtime.onMessage.addListener((req: Request, sender, sendResponse) => {
    // Only this extension's own pages may send requests. The manifest exposes
    // no external messaging today; this keeps it safe if that ever changes.
    if (sender.id !== browser.runtime.id || (sender.url !== undefined && !sender.url.startsWith(pageOrigin))) {
      return false;
    }
    if (typeof req !== 'object' || req === null || !knownTypes.has(req.type)) {
      sendResponse({ ok: false, error: t('errUnknownRequest') } satisfies Envelope<unknown>);
      return false;
    }
    handle(req)
      .then((data) => sendResponse({ ok: true, data } satisfies Envelope<unknown>))
      .catch((err: unknown) => {
        const error = err instanceof Error ? err.message : String(err);
        sendResponse({ ok: false, error } satisfies Envelope<unknown>);
      });
    return true;
  });

  // A sync left "running" by a killed service worker should not block the UI.
  void patchStatus({ syncing: false }).then(refreshBadge);
});
