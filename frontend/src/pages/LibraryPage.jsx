import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import FolderFinderModal from '../components/FolderFinderModal.jsx';
import ImportStatusPanel from '../components/ImportStatusPanel.jsx';
import ItemGrid from '../components/ItemGrid.jsx';
import LibraryToolbar from '../components/LibraryToolbar.jsx';
import { useLibraryItemsContext } from '../hooks/LibraryItemsProvider.jsx';
import { responseErrorMessage, safeJson } from '../utils/api.js';
import {
  buildImportErrorsPath,
  clearImportErrorReport,
  saveImportErrorReport,
} from '../utils/importErrors.js';
import { summarizeImportResult } from '../utils/importers.js';

const IMPORT_POLL_MS = 1000;

const IMPORT_PREPARING_LABELS = [
  'Preparing import...',
  'Preparing import... This can take a minute for larger libraries.',
  'Preparing import... Contacting Plex.',
  'Preparing import... Please be patient while KAM gathers library items.',
  'Preparing import... Checking asset folders before import starts.',
];

const PRIMARY_IMPORT_OPTIONS = [
  { key: 'poster', label: 'Posters' },
  { key: 'background', label: 'Backgrounds' },
];

const TV_IMPORT_OPTIONS = [
  { key: 'seriesPoster', label: 'Series poster' },
  { key: 'seasonPosters', label: 'Season posters' },
  { key: 'seriesBackground', label: 'Series background' },
  { key: 'seasonBackgrounds', label: 'Season backgrounds' },
];

function isTelevisionLibraryName(library) {
  const lower = String(library || '').trim().toLowerCase();
  return lower.includes('tv') || lower.includes('show') || lower.includes('series');
}

function importModeForLibrary(library) {
  const lower = String(library || '').trim().toLowerCase();
  if (lower === 'collections') return 'collection';
  return isTelevisionLibraryName(library) ? 'tv' : 'movie';
}

function defaultImportOptionsForLibrary(library) {
  if (importModeForLibrary(library) === 'tv') {
    return {
      seriesPoster: true,
      seasonPosters: true,
      seriesBackground: true,
      seasonBackgrounds: true,
    };
  }
  return {
    poster: true,
    background: true,
  };
}

function normalizeImportOptionsForLibrary(library, options = {}) {
  const defaults = defaultImportOptionsForLibrary(library);
  return Object.fromEntries(
    Object.keys(defaults).map((key) => [key, options[key] ?? defaults[key]])
  );
}

function hasImportSelection(options) {
  return Object.values(options || {}).some(Boolean);
}

function importChoicesForLibrary(library) {
  return importModeForLibrary(library) === 'tv' ? TV_IMPORT_OPTIONS : PRIMARY_IMPORT_OPTIONS;
}

function ImportOptionsDialog({ isOpen, library, options, disabled, onChange, onClose, onSubmit }) {
  if (!isOpen) return null;

  const normalizedOptions = normalizeImportOptionsForLibrary(library, options);
  const choices = importChoicesForLibrary(library);
  const nothingSelected = !hasImportSelection(normalizedOptions);

  const handleSubmit = (event) => {
    event.preventDefault();
    if (nothingSelected || disabled) return;
    onSubmit(normalizedOptions);
  };

  return (
    <div
      className="dialog-backdrop import-options-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <form
        className="dialog-panel import-options-dlg"
        role="dialog"
        aria-modal="true"
        aria-labelledby="importOptionsTitle"
        onSubmit={handleSubmit}
      >
        <div className="dialog-body">
          <div className="dialog-heading">
            <h2 id="importOptionsTitle">Import Assets</h2>
            <button
              type="button"
              className="dialog-close"
              onClick={onClose}
              aria-label="Close import options"
            >
              x
            </button>
          </div>
          <p className="import-options-summary">
            Existing selected assets in mapped Kometa folders will be overwritten.
          </p>
          <div className="import-options-list">
            {choices.map((choice) => (
              <label className="import-option-row" key={choice.key}>
                <input
                  type="checkbox"
                  checked={Boolean(normalizedOptions[choice.key])}
                  onChange={() =>
                    onChange({
                      ...normalizedOptions,
                      [choice.key]: !normalizedOptions[choice.key],
                    })
                  }
                />
                <span>{choice.label}</span>
              </label>
            ))}
          </div>
          <div className="import-options-actions">
            <button type="button" className="toolbar-secondary-action" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="toolbar-primary-action" disabled={nothingSelected || disabled}>
              Go
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

function LibraryPage({ collectionsOnly = false }) {
  const navigate = useNavigate();
  const { library: routeLibraryParam = '' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const routeLibrary = String(routeLibraryParam || '').trim();
  const queryLibrary = searchParams.get('lib') || '';
  const urlLibrary = routeLibrary || queryLibrary;
  const lastUrlLibraryRef = useRef('');
  const pendingUrlLibraryRef = useRef('');
  const {
    library,
    setLibrary,
    page,
    setPage,
    totalPages,
    totalCount,
    notReadyCount,
    notReadyCountLoading,
    items,
    query,
    setQuery,
    sortMode,
    setSortMode,
    notReadyOnly,
    loading,
    error,
    reload,
    refreshNotReadyCount,
    updateItem,
  } = useLibraryItemsContext();


  const [searchInput, setSearchInput] = useState(query || '');
  const searchTimerRef = useRef();
  const refreshedLibraryRef = useRef('');

  useEffect(() => setSearchInput(query || ''), [query]);

  useEffect(() => {
    const lib = (library || '').trim();
    if (!lib) return;
    if (refreshedLibraryRef.current === lib) return;
    refreshedLibraryRef.current = lib;
    refreshNotReadyCount?.(lib);
  }, [library, refreshNotReadyCount]);

  useEffect(() => {
    if (!urlLibrary) return;
    if (lastUrlLibraryRef.current === urlLibrary) return;

    lastUrlLibraryRef.current = urlLibrary;

    if (urlLibrary !== library) {
      pendingUrlLibraryRef.current = urlLibrary;
      setLibrary(urlLibrary);
    }
  }, [urlLibrary, library, setLibrary]);

  useEffect(() => {
    if (!library) return;
    if (pendingUrlLibraryRef.current) {
      if (pendingUrlLibraryRef.current !== library) return;
      pendingUrlLibraryRef.current = '';
    }
    const nextSearchParams = new URLSearchParams(searchParams);
    if (routeLibrary) {
      nextSearchParams.delete('lib');
    } else {
      nextSearchParams.set('lib', library);
    }
    if (nextSearchParams.toString() !== searchParams.toString()) {
      setSearchParams(nextSearchParams, { replace: true });
    }
  }, [library, routeLibrary, searchParams, setSearchParams]);

  useEffect(() => () => clearTimeout(searchTimerRef.current), []);

  const handleSearchChange = useCallback(
    (value) => {
      setSearchInput(value);
      clearTimeout(searchTimerRef.current);
      searchTimerRef.current = setTimeout(() => {
        const trimmed = value.trim();
        setQuery(trimmed);
      }, 300);
    },
    [setQuery]
  );

  const handleFirst = useCallback(() => setPage(1), [setPage]);
  const handlePrev = useCallback(() => setPage(Math.max(1, page - 1)), [setPage, page]);
  const handleNext = useCallback(() => setPage(Math.min(totalPages || 1, page + 1)), [setPage, page, totalPages]);
  const handleLast = useCallback(() => setPage(totalPages || 1), [setPage, totalPages]);

  const [importState, setImportState] = useState({
    active: false,
    percent: 0,
    label: '',
    errors: [],
    receipt: null,
  });
  const hideTimerRef = useRef();
  const [isImporting, setIsImporting] = useState(false);
  const [importOptionsOpen, setImportOptionsOpen] = useState(false);
  const [importOptions, setImportOptions] = useState(() => defaultImportOptionsForLibrary(library));
  const unresolvedCount = Number(notReadyCount) || 0;

  useEffect(() => {
    if (!importOptionsOpen) {
      setImportOptions(defaultImportOptionsForLibrary(collectionsOnly ? 'Collections' : library));
    }
  }, [collectionsOnly, importOptionsOpen, library]);

  const showStatus = useCallback(({ percent = 0, label = '', errors = [], receipt = null, active = true }) => {
    clearTimeout(hideTimerRef.current);
    setImportState({ active, percent, label, errors, receipt });
  }, []);

  const hideStatus = useCallback((delay = 0) => {
    clearTimeout(hideTimerRef.current);
    hideTimerRef.current = setTimeout(() => {
      setImportState({ active: false, percent: 0, label: '', errors: [], receipt: null });
    }, delay);
  }, []);

  useEffect(
    () => () => {
      clearTimeout(hideTimerRef.current);
    },
    []
  );

  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [folderModalItem, setFolderModalItem] = useState(null);

  const handleRequestFolder = useCallback((item) => {
    setFolderModalItem(item);
    setFolderModalOpen(true);
  }, []);

  const handleCloseFolderModal = useCallback(() => {
    setFolderModalItem(null);
    setFolderModalOpen(false);
  }, []);

  const handleFolderAssigned = useCallback(
    async ({ folderName }) => {
      if (!folderModalItem) return;
      const ratingKey = folderModalItem?.ratingKey ?? folderModalItem?.key ?? folderModalItem?.id;
      if (ratingKey != null) {
        updateItem(String(ratingKey), { assetReady: true, folderName, folder: folderName });
      }
      handleCloseFolderModal();
      if (!isImporting) {
        showStatus({ active: true, percent: 0, label: `Folder assigned: ${folderName}`, errors: [] });
        hideStatus(2000);
      }
      await reload();
    },
    [folderModalItem, updateItem, handleCloseFolderModal, isImporting, showStatus, hideStatus, reload]
  );

  const pollTimerRef = useRef();
  const activeJobIdRef = useRef(null);

  const stopPolling = useCallback(() => {
    clearTimeout(pollTimerRef.current);
    pollTimerRef.current = null;
    activeJobIdRef.current = null;
  }, []);

  useEffect(() => () => clearTimeout(pollTimerRef.current), []);

  // Shows a server-side import job, and once it ends, its final summary.
  const renderImportJob = useCallback(
    async (job) => {
      const lib = job.library;
      const failures = Array.isArray(job.failures) ? job.failures : [];
      const receipt = job.receipt ? { ...job.receipt } : null;

      if (job.status === 'running') {
        if (job.phase === 'preparing') {
          const elapsed = Math.max(0, Date.now() / 1000 - (job.startedAt || 0));
          const index = Math.floor(elapsed / 3.5) % IMPORT_PREPARING_LABELS.length;
          showStatus({ active: true, percent: 0, label: IMPORT_PREPARING_LABELS[index], errors: [] });
          return;
        }
        const total = Number(job.total) || 0;
        const processed = Number(job.processed) || 0;
        const skippedCount = Number(job.skipped) || 0;
        const skipSuffix = skippedCount
          ? ` (skipping ${skippedCount} item${skippedCount === 1 ? '' : 's'} needing attention)`
          : '';
        showStatus({
          active: true,
          percent: total ? (processed / total) * 100 : 100,
          label: `Importing assets from Plex… ${processed}/${total}${skipSuffix}`,
          errors: failures.slice(),
          receipt,
        });
        return;
      }

      setIsImporting(false);

      if (job.status === 'failed') {
        saveImportErrorReport(lib, failures, receipt);
        showStatus({
          active: true,
          percent: 0,
          label: `Import failed: ${job.error || 'unknown error'}`,
          errors: failures.slice(),
          receipt,
        });
        return;
      }

      if (job.status === 'done' && !job.total) {
        if (failures.length) {
          const count = failures.length;
          saveImportErrorReport(lib, failures, receipt);
          showStatus({
            active: true,
            percent: 0,
            label: `Import skipped. ${count} item${count === 1 ? '' : 's'} need attention before bulk import.`,
            errors: failures.slice(),
            receipt,
          });
        } else {
          showStatus({ active: true, percent: 0, label: 'Nothing to import.', errors: [] });
          hideStatus(2000);
        }
        return;
      }

      await reload();
      const percent = job.total ? ((Number(job.processed) || 0) / job.total) * 100 : 100;
      let label = summarizeImportResult(failures);
      if (job.status === 'cancelled') {
        label = `Import stopped after ${Number(job.processed) || 0} of ${Number(job.total) || 0} items.`;
      }
      if (failures.length) {
        saveImportErrorReport(lib, failures, receipt);
      } else {
        clearImportErrorReport(lib);
      }
      showStatus({ active: true, percent, label, errors: failures.slice(), receipt });
    },
    [hideStatus, reload, showStatus]
  );

  const pollImportJob = useCallback(
    async (jobId) => {
      if (activeJobIdRef.current !== jobId) return;
      let job = null;
      try {
        const response = await fetch('/api/import/jobs/current');
        const data = await safeJson(response);
        if (!response.ok) throw new Error(responseErrorMessage(response, data));
        job = data?.job || null;
      } catch (err) {
        // A dropped connection shouldn't end the import view; try again shortly.
        console.warn('Failed to read import progress', err);
      }
      if (activeJobIdRef.current !== jobId) return;
      if (job && job.id !== jobId) {
        stopPolling();
        setIsImporting(false);
        return;
      }
      if (job) {
        await renderImportJob(job);
        if (job.status !== 'running') {
          stopPolling();
          return;
        }
      }
      pollTimerRef.current = setTimeout(() => {
        void pollImportJob(jobId);
      }, IMPORT_POLL_MS);
    },
    [renderImportJob, stopPolling]
  );

  const followImportJob = useCallback(
    (job) => {
      stopPolling();
      activeJobIdRef.current = job.id;
      setIsImporting(true);
      void renderImportJob(job).then(() => {
        if (job.status === 'running') {
          pollTimerRef.current = setTimeout(() => {
            void pollImportJob(job.id);
          }, IMPORT_POLL_MS);
        } else {
          activeJobIdRef.current = null;
        }
      });
    },
    [pollImportJob, renderImportJob, stopPolling]
  );

  // An import keeps running on the server when this page is closed; pick it
  // up again when the library it belongs to is opened.
  useEffect(() => {
    const lib = (library || '').trim();
    if (!lib) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch('/api/import/jobs/current');
        if (!response.ok) return;
        const data = await safeJson(response);
        const job = data?.job;
        if (cancelled || !job || job.status !== 'running') return;
        if ((job.library || '').toLowerCase() !== lib.toLowerCase()) return;
        followImportJob(job);
      } catch (err) {
        console.warn('Failed to check for a running import', err);
      }
    })();
    return () => {
      cancelled = true;
      stopPolling();
    };
  }, [library, followImportJob, stopPolling]);

  const runImportAll = useCallback(async (requestedOptions = null) => {
    if (!library) return;
    const lib = library.trim();
    if (!lib) return;
    if (unresolvedCount > 0) {
      showStatus({
        active: true,
        percent: 0,
        label: `Import blocked. Resolve or exclude ${unresolvedCount} not-ready item${unresolvedCount === 1 ? '' : 's'} first.`,
        errors: [],
      });
      return;
    }
    const selectedOptions = normalizeImportOptionsForLibrary(
      collectionsOnly ? 'Collections' : lib,
      requestedOptions || {}
    );
    if (!hasImportSelection(selectedOptions)) {
      showStatus({ active: true, percent: 0, label: 'No asset types selected.', errors: [] });
      hideStatus(2000);
      return;
    }
    setIsImporting(true);
    showStatus({ active: true, percent: 0, label: IMPORT_PREPARING_LABELS[0], errors: [] });
    try {
      const response = await fetch('/api/import/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          library: lib,
          query: query || null,
          notReadyOnly: Boolean(notReadyOnly),
          collectionsOnly: Boolean(collectionsOnly),
          options: selectedOptions,
        }),
      });
      const data = await safeJson(response);
      if (!response.ok) {
        throw new Error(responseErrorMessage(response, data));
      }
      followImportJob(data);
    } catch (err) {
      setIsImporting(false);
      showStatus({ active: true, percent: 0, label: `Import failed: ${err?.message || err}`, errors: [] });
    }
  }, [collectionsOnly, library, query, notReadyOnly, showStatus, hideStatus, unresolvedCount, followImportJob]);

  const handleCancelImport = useCallback(async () => {
    try {
      await fetch('/api/import/jobs/current/cancel', { method: 'POST' });
    } catch (err) {
      console.warn('Failed to stop the import', err);
    }
  }, []);

  const handleImportAll = useCallback(() => {
    if (!library) return;
    const lib = library.trim();
    if (!lib) return;
    if (unresolvedCount > 0) {
      showStatus({
        active: true,
        percent: 0,
        label: `Import blocked. Resolve or exclude ${unresolvedCount} not-ready item${unresolvedCount === 1 ? '' : 's'} first.`,
        errors: [],
      });
      return;
    }
    setImportOptions(defaultImportOptionsForLibrary(collectionsOnly ? 'Collections' : lib));
    setImportOptionsOpen(true);
  }, [collectionsOnly, library, showStatus, unresolvedCount]);

  const handleImportOptionsChange = useCallback((nextOptions) => {
    setImportOptions(nextOptions);
  }, []);

  const handleCloseImportOptions = useCallback(() => {
    setImportOptionsOpen(false);
  }, []);

  const handleStartSelectedImport = useCallback(
    (selectedOptions) => {
      const lib = (library || '').trim();
      const normalizedOptions = normalizeImportOptionsForLibrary(
        collectionsOnly ? 'Collections' : lib,
        selectedOptions
      );
      if (!hasImportSelection(normalizedOptions)) {
        showStatus({ active: true, percent: 0, label: 'No asset types selected.', errors: [] });
        hideStatus(2000);
        return;
      }
      setImportOptionsOpen(false);
      void runImportAll(normalizedOptions);
    },
    [collectionsOnly, hideStatus, library, runImportAll, showStatus]
  );

  const handleViewImportErrors = useCallback(() => {
    const lib = (library || '').trim();
    if (!lib || !Array.isArray(importState.errors) || !importState.errors.length) return;
    saveImportErrorReport(lib, importState.errors, importState.receipt);
    navigate(buildImportErrorsPath(lib));
  }, [importState.errors, importState.receipt, library, navigate]);

  const handleScanMapping = useCallback(() => {
    if (!library) return;
    const lib = library.trim();
    if (!lib) return;
    navigate(`/libraries/${encodeURIComponent(lib)}/mapping`);
  }, [library, navigate]);

  const countLabel = useMemo(() => {
    const count = Number(totalCount) || 0;
    return `${count.toLocaleString()} item${count === 1 ? '' : 's'}`;
  }, [totalCount]);

  const normalizedLibrary = (library || '').trim();
  const importTooltip = !normalizedLibrary
    ? 'Choose a library first.'
    : notReadyCountLoading
      ? 'Checking not-ready items before import is available.'
    : unresolvedCount > 0
      ? `Resolve or exclude ${unresolvedCount} not-ready item${unresolvedCount === 1 ? '' : 's'} before importing.`
      : collectionsOnly || normalizedLibrary.toLowerCase() === 'collections'
        ? 'Choose collection posters/backgrounds to import from Plex into Kometa asset folders.'
        : 'Choose which posters/backgrounds and TV season artwork to import from Plex into Kometa asset folders.';

  const scanDisabled = !library || loading;
  const scanTitle = library
    ? 'Scan the mapped asset folders and Plex library to find missing matches.'
    : 'Choose a library first.';

  return (
    <div>
      <header className="library-header">
        <div className="page-title-block">
          <span className="page-eyebrow">{collectionsOnly ? 'Collections' : 'Media Library'}</span>
          <h1>{collectionsOnly && library ? `${library} Collections` : library || 'Library'}</h1>
          <p>{countLabel} <span aria-hidden="true">•</span> Kometa assets</p>
        </div>
        <div className="library-header-controls">
          <LibraryToolbar
            searchValue={searchInput}
            onSearchChange={handleSearchChange}
            sortValue={sortMode}
            onSortChange={setSortMode}
            onImportAll={handleImportAll}
            importDisabled={!library || isImporting || loading || notReadyCountLoading || unresolvedCount > 0}
            importTitle={importTooltip}
            onScanMapping={handleScanMapping}
            scanDisabled={scanDisabled}
            scanTitle={scanTitle}
          >
            <ImportStatusPanel
              active={importState.active}
              percent={importState.percent}
              label={importState.label}
              errors={importState.errors}
              receipt={importState.receipt}
              onViewErrors={handleViewImportErrors}
              onCancel={isImporting ? handleCancelImport : null}
            />
          </LibraryToolbar>
        </div>
      </header>
      <main className="library-main">
        <ItemGrid
          items={items}
          library={library}
          onRequestFolder={handleRequestFolder}
          loading={loading}
          error={error}
        />
        <nav className="library-pagination-footer" aria-label="Library pages">
          <div className="pager" id="pager">
            <button
              type="button"
              onClick={handleFirst}
              disabled={(page || 1) <= 1}
              aria-label="First page"
              title="First page"
            >
              «
            </button>
            <button
              type="button"
              onClick={handlePrev}
              disabled={(page || 1) <= 1}
              aria-label="Previous page"
              title="Previous page"
            >
              ‹
            </button>
            <span aria-live="polite" id="pageInfo">
              Page {page || 1} / {totalPages || 1}
            </span>
            <button
              type="button"
              onClick={handleNext}
              disabled={(page || 1) >= (totalPages || 1)}
              aria-label="Next page"
              title="Next page"
            >
              ›
            </button>
            <button
              type="button"
              onClick={handleLast}
              disabled={(page || 1) >= (totalPages || 1)}
              aria-label="Last page"
              title="Last page"
            >
              »
            </button>
          </div>
        </nav>
      </main>
      <FolderFinderModal
        isOpen={folderModalOpen}
        item={folderModalItem}
        library={library}
        onClose={handleCloseFolderModal}
        onFolderAssigned={handleFolderAssigned}
      />
      <ImportOptionsDialog
        isOpen={importOptionsOpen}
        library={library}
        options={importOptions}
        disabled={isImporting}
        onChange={handleImportOptionsChange}
        onClose={handleCloseImportOptions}
        onSubmit={handleStartSelectedImport}
      />
    </div>
  );
}

export default LibraryPage;
