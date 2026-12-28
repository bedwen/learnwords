import React, { useRef, useState, useEffect } from 'react';
import {
  Upload,
  Download,
  FileSpreadsheet,
  Database,
  AlertTriangle,
  FileJson,
  RefreshCw,
  Wifi,
  Copy,
  KeyRound,
  Eye,
  EyeOff,
  RotateCcw,
  ShieldAlert,
  ChevronRight,
  X,
} from 'lucide-react';
import Papa from 'papaparse';
import {
  exportData,
  importData,
  importWordsCsv,
  exportWordsCsv as apiExportWordsCsv,
  exportSyncBundle as apiExportSyncBundle,
  importSyncBundle as apiImportSyncBundle,
  syncWithLanPeer,
  rotateLanSyncToken,
  ExportData,
  CsvImportResult,
} from '../api/data';
import { getFolders } from '../api/folders';
import { Folder } from '../types';
import { isMobileApp } from '../platform';
import {
  getLastSuccessfulSyncTime,
  getStoredPeerUrl,
  getStoredPeerToken,
  setStoredPeerToken,
  normalizePeerUrl,
  verifyPeerConnection,
  LAST_SUCCESSFUL_SYNC_KEY,
  PEER_URL_KEY,
} from '../sync/autoSync';
import { Button } from '../components/ui/Button';

import { Input } from '../components/ui/Input';
import { Select } from '../components/ui/Select';
import { Modal } from '../components/ui/Modal';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../components/ui/Card';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../components/ui/Tabs';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../components/ui/Table';
import { Badge } from '../components/ui/Badge';
import { useToast } from '../context/ToastContext';
import { downloadFile } from '../utils/fileDownload';

export function DataManagement() {
  const mobile = isMobileApp();
  const [csvError, setCsvError] = useState<string | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const toast = useToast();

  // Sync Bundle state
  const syncFileInputRef = useRef<HTMLInputElement>(null);

  // LAN Peer Sync state
  const [peerUrl, setPeerUrl] = useState(() => getStoredPeerUrl() || '');
  const [peerToken, setPeerToken] = useState(() => getStoredPeerToken() || '');
  const [showPeerToken, setShowPeerToken] = useState(false);
  const [isLanSyncing, setIsLanSyncing] = useState(false);
  const [isTestingPeer, setIsTestingPeer] = useState(false);
  const [desktopPeerUrl, setDesktopPeerUrl] = useState<string | null>(null);
  const [desktopPairingToken, setDesktopPairingToken] = useState<string | null>(null);
  const [showDesktopToken, setShowDesktopToken] = useState(false);
  const [isRotatingToken, setIsRotatingToken] = useState(false);
  const [lastSyncTime, setLastSyncTime] = useState<string | null>(() => getLastSuccessfulSyncTime());

  const handlePeerUrlChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setPeerUrl(val);
    if (typeof localStorage !== 'undefined') {
      const normalized = normalizePeerUrl(val);
      localStorage.setItem(PEER_URL_KEY, normalized || val.trim());
    }
  };

  const handlePeerTokenChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setPeerToken(val);
    setStoredPeerToken(val);
  };

  const handleRotatePairingToken = async () => {
    setIsRotatingToken(true);
    try {
      const nextToken = await rotateLanSyncToken();
      setDesktopPairingToken(nextToken);
      setShowDesktopToken(true);
      toast.success('Pairing code updated. Previously paired devices must enter the new code to sync.');
    } catch (err: any) {
      toast.error(err.message || 'Failed to update pairing code.');
    } finally {
      setIsRotatingToken(false);
    }
  };

  const handleTestPeerConnection = async () => {
    const normalized = normalizePeerUrl(peerUrl);
    if (!normalized) {
      toast.error("Please enter your other device's Wi-Fi address (e.g. 192.168.1.100:3001).");
      return;
    }
    setPeerUrl(normalized);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PEER_URL_KEY, normalized);
    }
    setStoredPeerToken(peerToken);

    setIsTestingPeer(true);
    try {
      const check = await verifyPeerConnection(normalized, peerToken, 3000);
      if (check.reachable && check.authenticated) {
        toast.success(`Connected to ${normalized} and pairing code verified!`);
      } else if (check.reachable && !check.authenticated) {
        toast.error(`Reached ${normalized}, but the pairing code is missing or invalid. Copy the Pairing Code from your desktop app.`);
      } else {
        toast.error(`Could not reach ${normalized}. Make sure your desktop app is accepting Wi-Fi connections and both devices are on the same Wi-Fi network.`);
      }
    } finally {
      setIsTestingPeer(false);
    }
  };

  const handleLanSync = async () => {
    const normalized = normalizePeerUrl(peerUrl);
    if (normalized) {
      setPeerUrl(normalized);
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(PEER_URL_KEY, normalized);
      }
    }
    setStoredPeerToken(peerToken);

    setIsLanSyncing(true);
    try {
      const res = await syncWithLanPeer(normalized || peerUrl, peerToken);
      if (res.success) {
        toast.success(`Synced: ${res.summary}`);

        const nowIso = new Date().toISOString();
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(LAST_SUCCESSFUL_SYNC_KEY, nowIso);
        }
        setLastSyncTime(nowIso);

        // Refresh folders
        getFolders()
          .then((folderRes) => {
            setFolders(folderRes.folders);
            setUngroupedCount(folderRes.ungroupedCount);
          })
          .catch(() => {});
      }
    } catch (err: any) {
      toast.error(err.message || 'Wi-Fi sync failed. Check the device address, pairing code, and Wi-Fi connection.');
    } finally {
      setIsLanSyncing(false);
    }
  };

  // JSON Backup Restore state
  const [importFileData, setImportFileData] = useState<ExportData | null>(null);
  const [confirmReplaceText, setConfirmReplaceText] = useState('');
  const jsonFileInputRef = useRef<HTMLInputElement>(null);

  // CSV Import state
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [csvPreview, setCsvPreview] = useState<{ total: number; sample: any[] } | null>(null);
  const [csvResult, setCsvResult] = useState<CsvImportResult | null>(null);
  const csvFileInputRef = useRef<HTMLInputElement>(null);

  // CSV Export state
  const [folders, setFolders] = useState<Folder[]>([]);
  const [ungroupedCount, setUngroupedCount] = useState(0);
  const [selectedFolderId, setSelectedFolderId] = useState<string>('');
  const [isExportingCsv, setIsExportingCsv] = useState(false);

  useEffect(() => {
    getFolders()
      .then((res) => {
        setFolders(res.folders);
        setUngroupedCount(res.ungroupedCount);
      })
      .catch(() => {});

    if (!isMobileApp()) {
      fetch('/api/sync/info')
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.peerUrl) {
            setDesktopPeerUrl(data.peerUrl);
          }
          if (data?.pairingToken) {
            setDesktopPairingToken(data.pairingToken);
          }
        })
        .catch(() => {});
    }
  }, []);

  // --- Export Sync Bundle ---
  const handleExportSyncBundle = async () => {
    try {
      setIsProcessing(true);
      const { blob, filename } = await apiExportSyncBundle();
      const result = await downloadFile({
        content: blob,
        filename,
        mimeType: 'application/json',
      });
      if (result.cancelled) {
        toast.info('Export cancelled.');
        return;
      }
      toast.success(`Sync file exported successfully as ${filename}.`);
    } catch (err: any) {
      toast.error(err.message || 'Failed to export sync file.');
    } finally {
      setIsProcessing(false);
    }
  };

  // --- Merge Sync Bundle ---
  const handleSyncFileSelect = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setIsProcessing(true);

    try {
      const result = await apiImportSyncBundle(file);
      if (result.success) {
        const parts: string[] = [];
        if (result.wordsAdded > 0) parts.push(`+${result.wordsAdded} words`);
        if (result.wordsUpdated > 0) parts.push(`${result.wordsUpdated} updated`);
        if (result.wordsDeleted > 0) parts.push(`${result.wordsDeleted} deleted`);
        if (result.foldersAdded > 0) parts.push(`+${result.foldersAdded} folders`);
        if (result.reviewsMerged > 0) parts.push(`+${result.reviewsMerged} reviews merged`);

        const summary = parts.length > 0 ? parts.join(', ') : 'No changes to apply';
        toast.success(`Synced: ${summary}`);

        // Refresh folders
        getFolders()
          .then((res) => {
            setFolders(res.folders);
            setUngroupedCount(res.ungroupedCount);
          })
          .catch(() => {});
      } else {
        toast.error('Sync merge failed.');
      }
    } catch (err: any) {
      toast.error(err.message || 'Failed to merge sync file.');
    } finally {
      setIsProcessing(false);
      if (syncFileInputRef.current) {
        syncFileInputRef.current.value = '';
      }
    }
  };

  // --- Export JSON ---
  const handleExport = async () => {
    if (isProcessing) return;
    try {
      setIsProcessing(true);
      const data = await exportData();

      const filename = `learnwords-backup-${new Date().toISOString().split('T')[0]}.json`;
      const result = await downloadFile({
        content: JSON.stringify(data, null, 2),
        filename,
        mimeType: 'application/json',
      });
      if (result.cancelled) {
        toast.info('Backup export cancelled.');
        return;
      }
      toast.success('Database backup exported successfully.');
    } catch (err: any) {
      toast.error(err.message || 'An error occurred during export.');
    } finally {
      setIsProcessing(false);
    }
  };

  // --- Import JSON Backup ---
  const handleJsonSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setBackupError(null);
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const content = e.target?.result as string;
        const data = JSON.parse(content) as ExportData;
        setImportFileData(data);
        setConfirmReplaceText('');
      } catch (err) {
        setBackupError('Invalid JSON backup file format.');
      }
    };
    reader.onerror = () => {
      setBackupError('Failed to read backup file.');
    };
    reader.readAsText(file);

    if (jsonFileInputRef.current) {
      jsonFileInputRef.current.value = '';
    }
  };

  const confirmJsonImport = async () => {
    if (!importFileData || confirmReplaceText !== 'REPLACE') return;

    setIsProcessing(true);
    setBackupError(null);
    try {
      await importData(importFileData);
      toast.success('Data imported successfully. Reloading application...');
      setImportFileData(null);
      setTimeout(() => {
        window.location.reload();
      }, 1500);
    } catch (err: any) {
      setBackupError(err.message || 'An error occurred during import.');
    } finally {
      setIsProcessing(false);
    }
  };

  // --- Import CSV Words ---
  const handleCsvSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setCsvFile(file);
    setCsvResult(null);
    setCsvError(null);

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const content = e.target?.result as string;
        const parsed = Papa.parse(content, { header: true, skipEmptyLines: true });
        if (parsed.errors.length > 0) {
          setCsvError(`CSV format error: ${parsed.errors[0].message}`);
          return;
        }
        setCsvPreview({
          total: parsed.data.length,
          sample: parsed.data.slice(0, 5),
        });
      } catch (err) {
        setCsvError('Failed to parse CSV file.');
      }
    };
    reader.readAsText(file);

    if (csvFileInputRef.current) {
      csvFileInputRef.current.value = '';
    }
  };

  const confirmCsvImport = async () => {
    if (!csvFile) return;

    setIsProcessing(true);
    setCsvError(null);
    try {
      const result = await importWordsCsv(csvFile);
      setCsvResult(result);
      if (result.success) {
        toast.success(`Successfully imported ${result.imported} words. Skipped ${result.skipped} duplicates.`);
        setCsvFile(null);
        setCsvPreview(null);
      } else if (!result.errors || result.errors.length === 0) {
        setCsvError('CSV Import failed.');
      }
    } catch (err: any) {
      setCsvError(err.message || 'An error occurred during CSV import.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleCsvExport = async () => {
    try {
      setIsExportingCsv(true);

      const { blob, filename } = await apiExportWordsCsv(selectedFolderId);

      const result = await downloadFile({
        content: blob,
        filename,
        mimeType: 'text/csv;charset=utf-8;',
      });
      if (result.cancelled) {
        toast.info('CSV export cancelled.');
        return;
      }
      toast.success(`Successfully exported words to ${filename}.`);
    } catch (err: any) {
      toast.error(err.message || 'An error occurred during CSV export.');
    } finally {
      setIsExportingCsv(false);
    }
  };

  const peerClientForm = (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <label htmlFor="device-address" className="text-xs font-medium text-foreground">
          Device Address
        </label>
        <Input
          id="device-address"
          type="text"
          value={peerUrl}
          onChange={handlePeerUrlChange}
          placeholder="e.g. 192.168.1.100:3001"
          disabled={isLanSyncing || isTestingPeer || isProcessing}
        />
      </div>

      <div className="space-y-1.5">
        <label htmlFor="pairing-code" className="text-xs font-medium text-foreground">
          Pairing Code
        </label>
        <div className="flex gap-2">
          <Input
            id="pairing-code"
            type={showPeerToken ? 'text' : 'password'}
            value={peerToken}
            onChange={handlePeerTokenChange}
            placeholder={
              mobile
                ? 'Paste pairing code from your desktop'
                : 'Paste pairing code from your other device'
            }
            autoComplete="off"
            spellCheck={false}
            disabled={isLanSyncing || isTestingPeer || isProcessing}
            className="font-mono"
          />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setShowPeerToken((prev) => !prev)}
            disabled={isLanSyncing || isTestingPeer || isProcessing}
            className="shrink-0 px-3"
            aria-label={showPeerToken ? 'Hide pairing code' : 'Show pairing code'}
          >
            {showPeerToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </Button>
        </div>
      </div>

      <div className="flex items-center justify-between text-xs text-muted-foreground px-0.5 pt-0.5">
        <span>Last successful sync:</span>
        <span className="font-medium text-foreground tabular-nums">
          {lastSyncTime ? new Date(lastSyncTime).toLocaleString() : 'Never'}
        </span>
      </div>

      <div className="flex flex-col sm:flex-row-reverse gap-2.5 pt-0.5">
        <Button
          onClick={handleLanSync}
          disabled={isLanSyncing || isTestingPeer || isProcessing}
          className="w-full sm:flex-1 gap-2"
        >
          <RefreshCw className={`h-4 w-4 ${isLanSyncing ? 'animate-spin' : ''}`} />
          <span>{isLanSyncing ? 'Syncing...' : 'Sync Now'}</span>
        </Button>
        <Button
          type="button"
          variant="secondary"
          onClick={handleTestPeerConnection}
          disabled={isLanSyncing || isTestingPeer || isProcessing}
          className="w-full sm:w-44 gap-2"
        >
          <Wifi className="h-4 w-4" />
          <span>{isTestingPeer ? 'Testing...' : 'Test Connection'}</span>
        </Button>
      </div>
    </div>
  );

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="pb-4 border-b border-border">
        <h1 className="font-serif text-2xl sm:text-3xl font-medium tracking-tight text-foreground">
          Data &amp; Synchronization
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Sync across devices, import or export CSV word lists, and manage full JSON backups
        </p>
      </div>

      <Tabs defaultValue="sync" className="space-y-6">
        <TabsList className="grid w-full sm:w-[440px] grid-cols-3">
          <TabsTrigger value="sync" className="gap-1.5">
            <RefreshCw className="h-3.5 w-3.5 shrink-0" />
            <span>Sync</span>
          </TabsTrigger>
          <TabsTrigger value="csv" className="gap-1.5">
            <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" />
            <span>CSV</span>
          </TabsTrigger>
          <TabsTrigger value="backup" className="gap-1.5">
            <Database className="h-3.5 w-3.5 shrink-0" />
            <span>Backup</span>
          </TabsTrigger>
        </TabsList>

        {/* Sync Tab */}
        <TabsContent value="sync" className="space-y-6">
          {/* Direct Wi-Fi Sync Card (Primary) */}
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <Wifi className="h-5 w-5 text-primary" />
                <CardTitle className="text-base font-semibold">
                  Direct Wi-Fi Sync
                </CardTitle>
              </div>
              <CardDescription>
                Sync directly with another LearnWords device on the same Wi-Fi network.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {mobile ? (
                <>
                  {peerClientForm}
                  <p className="pt-3 border-t border-border/70 text-xs leading-relaxed text-muted-foreground">
                    Open <strong className="text-foreground">Data &amp; Synchronization</strong> on your desktop app to copy its Wi-Fi address and Pairing Code. Keep both devices on the same private Wi-Fi network.
                  </p>
                </>
              ) : (
                <>
                  <div className="p-4 rounded-xl bg-secondary/30 border border-border text-xs leading-relaxed text-muted-foreground space-y-2.5">
                    <p className="text-card-foreground/90">
                      Share this computer&apos;s Wi-Fi address and pairing code with your Android device on the same Wi-Fi network.
                    </p>
                    {desktopPeerUrl && (
                      <div className="pt-2 mt-2 border-t border-border/60 flex flex-wrap items-center justify-between gap-2">
                        <span>
                          <strong className="text-foreground">This Computer&apos;s Address:</strong>{' '}
                          <code className="text-primary font-mono font-semibold">{desktopPeerUrl}</code>
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="md:h-7 px-2.5 text-xs gap-1.5"
                          onClick={() => {
                            if (navigator?.clipboard?.writeText) {
                              navigator.clipboard.writeText(desktopPeerUrl).then(() => {
                                toast.success('Copied device address to clipboard!');
                              }).catch(() => {});
                            }
                          }}
                        >
                          <Copy className="h-3.5 w-3.5" />
                          <span>Copy</span>
                        </Button>
                      </div>
                    )}
                    {desktopPairingToken && (
                      <div className="pt-2 mt-2 border-t border-border/60 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5">
                            <KeyRound className="h-3.5 w-3.5 text-primary shrink-0" />
                            <strong className="text-foreground">Pairing Code:</strong>{' '}
                            <code className="text-primary font-mono font-semibold break-all">
                              {showDesktopToken
                                ? desktopPairingToken
                                : `${desktopPairingToken.slice(0, 8)}••••••••••••••••••••••••${desktopPairingToken.slice(-4)}`}
                            </code>
                          </span>
                          <div className="flex items-center gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="md:h-7 px-2 text-xs gap-1"
                              onClick={() => setShowDesktopToken((prev) => !prev)}
                            >
                              {showDesktopToken ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                              <span>{showDesktopToken ? 'Hide' : 'Show'}</span>
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="md:h-7 px-2 text-xs gap-1"
                              onClick={() => {
                                if (navigator?.clipboard?.writeText) {
                                  navigator.clipboard.writeText(desktopPairingToken).then(() => {
                                    toast.success('Copied pairing code to clipboard!');
                                  }).catch(() => {});
                                }
                              }}
                            >
                              <Copy className="h-3.5 w-3.5" />
                              <span>Copy</span>
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="md:h-7 px-2 text-xs gap-1 text-destructive hover:text-destructive"
                              onClick={handleRotatePairingToken}
                              disabled={isRotatingToken}
                            >
                              <RotateCcw className={`h-3.5 w-3.5 ${isRotatingToken ? 'animate-spin' : ''}`} />
                              <span>{isRotatingToken ? 'Updating...' : 'New Code'}</span>
                            </Button>
                          </div>
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          Enter this code once on your Android device to pair. Generating a new code immediately disconnects previously paired devices.
                        </p>
                      </div>
                    )}
                    <details className="group pt-2.5 border-t border-border/70">
                      <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors select-none">
                        <ChevronRight className="h-3.5 w-3.5 shrink-0 transition-transform duration-150 group-open:rotate-90" />
                        <span>Desktop setup &amp; network details</span>
                      </summary>
                      <div className="mt-2.5 pl-5 space-y-2.5 text-xs text-muted-foreground">
                        <p>
                          To accept Wi-Fi sync connections on desktop, start the app with{' '}
                          <code className="text-foreground font-mono">npm run dev:lan</code> and connect both devices to the same Wi-Fi network (for example,{' '}
                          <code className="text-primary font-mono font-medium">192.168.1.100:3001</code>).
                        </p>
                        <div className="flex items-start gap-2 rounded-lg border border-status-warning/30 bg-status-warning/10 p-2.5 text-status-warning">
                          <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                          <span>
                            <strong>Trusted networks only:</strong> Wi-Fi sync runs over local HTTP without TLS. Only enable LAN mode and share your pairing code on private, trusted Wi-Fi networks.
                          </span>
                        </div>
                      </div>
                    </details>
                  </div>

                  <details className="group rounded-xl border border-border bg-card/50 px-4 py-3">
                    <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors select-none">
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 transition-transform duration-150 group-open:rotate-90" />
                      <span>Connect to another device</span>
                    </summary>
                    <div className="mt-3 pt-3 border-t border-border/70">
                      {peerClientForm}
                    </div>
                  </details>
                </>
              )}
            </CardContent>
          </Card>

          {/* Sync via File Card (Secondary) */}
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <RefreshCw className="h-5 w-5 text-primary" />
                <CardTitle className="text-base font-semibold">
                  Sync via File (USB / Syncthing)
                </CardTitle>
              </div>
              <CardDescription>
                Sync your words and progress between Android, Windows, and Linux without an account or cloud server.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="p-4 rounded-xl bg-secondary/30 border border-border text-xs leading-relaxed text-muted-foreground">
                <p className="text-card-foreground/90">
                  Export a sync file on one device and import it on another. Newer word edits win automatically, and review history from both devices is combined without losing progress.
                </p>
                <details className="group mt-3 pt-2.5 border-t border-border/70">
                  <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors select-none">
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 transition-transform duration-150 group-open:rotate-90" />
                    <span>Technical details</span>
                  </summary>
                  <div className="mt-2.5 pl-5 space-y-2 text-xs text-muted-foreground">
                    <p>
                      The merge engine deterministically resolves edits via Last-Write-Wins (LWW), propagates soft-deletes, and losslessly combines review histories.
                    </p>
                    <p>
                      Place the exported sync file in a <strong className="text-foreground">Syncthing</strong>, USB, or local shared folder to keep your mobile and desktop devices synced 100% offline.
                    </p>
                  </div>
                </details>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                {/* Export Action */}
                <div className="p-4 sm:p-5 rounded-xl border border-border bg-card space-y-3 flex flex-col justify-between">
                  <div className="space-y-1.5">
                    <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                      <Download className="h-4 w-4 text-primary shrink-0" />
                      <span>Export Sync File</span>
                    </h3>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Save a sync file containing your vocabulary, folders, and review history.
                    </p>
                  </div>
                  <Button
                    onClick={handleExportSyncBundle}
                    disabled={isProcessing}
                    className="w-full gap-2"
                  >
                    <Download className="h-4 w-4" />
                    <span>Export Sync File</span>
                  </Button>
                </div>

                {/* Merge Action */}
                <div className="p-4 sm:p-5 rounded-xl border border-border bg-card space-y-3 flex flex-col justify-between">
                  <div className="space-y-1.5">
                    <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                      <Upload className="h-4 w-4 text-primary shrink-0" />
                      <span>Merge Sync File</span>
                    </h3>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Combine word updates, new reviews, and deleted items from another device.
                    </p>
                  </div>
                  <input
                    type="file"
                    accept=".json"
                    ref={syncFileInputRef}
                    className="hidden"
                    onChange={handleSyncFileSelect}
                  />
                  <Button
                    variant="secondary"
                    onClick={() => syncFileInputRef.current?.click()}
                    disabled={isProcessing}
                    className="w-full gap-2"
                  >
                    <Upload className="h-4 w-4" />
                    <span>{isProcessing ? 'Merging...' : 'Merge Sync File'}</span>
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* CSV Tab */}
        <TabsContent value="csv" className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Import CSV Card */}
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Upload className="h-5 w-5 text-primary" />
                  <CardTitle className="text-base font-semibold">Import Vocabulary</CardTitle>
                </div>
                <CardDescription>
                  Upload vocabulary in bulk from a CSV file
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Required columns: <strong className="text-foreground">word, meaning, level</strong>.
                  Optional: <em>part_of_speech, example_sentence, example_translation, notes</em>.
                </p>

                <input
                  type="file"
                  accept=".csv"
                  ref={csvFileInputRef}
                  className="hidden"
                  onChange={handleCsvSelect}
                />

                <Button
                  onClick={() => csvFileInputRef.current?.click()}
                  className="w-full gap-2"
                >
                  <Upload className="h-4 w-4" />
                  <span>Choose CSV File</span>
                </Button>

                {csvError && (
                  <div
                    role="alert"
                    className="p-3 pr-1.5 rounded-xl border border-destructive/30 bg-destructive/10 text-destructive text-xs flex items-start justify-between gap-2"
                  >
                    <div className="flex items-start gap-2 pt-2.5 pl-0.5 min-w-0">
                      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                      <div className="whitespace-pre-line">{csvError}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCsvError(null)}
                      aria-label="Dismiss CSV error"
                      className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] shrink-0 rounded-lg text-destructive/80 hover:text-destructive hover:bg-destructive/10 transition-colors cursor-pointer touch-manipulation focus:outline-none focus:ring-2 focus:ring-ring"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                )}

                {csvResult && !csvResult.success && csvResult.errors.length > 0 && (
                  <div
                    role="alert"
                    className="mt-4 p-3 pr-1.5 bg-destructive/10 border border-destructive/20 rounded-xl text-xs flex items-start justify-between gap-2"
                  >
                    <div className="space-y-1 pt-2 pl-0.5 min-w-0">
                      <p className="font-semibold text-destructive">Import Errors:</p>
                      <ul className="list-disc pl-4 space-y-0.5 text-destructive">
                        {csvResult.errors.map((e, i) => (
                          <li key={i}>{e}</li>
                        ))}
                      </ul>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCsvResult(null)}
                      aria-label="Dismiss import errors"
                      className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] shrink-0 rounded-lg text-destructive/80 hover:text-destructive hover:bg-destructive/10 transition-colors cursor-pointer touch-manipulation focus:outline-none focus:ring-2 focus:ring-ring"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Export CSV Card */}
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Download className="h-5 w-5 text-primary" />
                  <CardTitle className="text-base font-semibold">Export Vocabulary</CardTitle>
                </div>
                <CardDescription>
                  Download vocabulary as a formatted CSV spreadsheet
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Select whether to export all words, ungrouped words, or words belonging to a specific folder.
                </p>

                <div className="space-y-3">
                  <Select
                    aria-label="Folder to export as CSV"
                    value={selectedFolderId}
                    onChange={(e) => setSelectedFolderId(e.target.value)}
                    disabled={isExportingCsv}
                    options={[
                      { value: '', label: 'All Words' },
                      { value: 'ungrouped', label: `Ungrouped (${ungroupedCount} words)` },
                      ...folders.map((f) => ({
                        value: f.id,
                        label: `${f.name} (${f.wordCount} words)`,
                      })),
                    ]}
                  />

                  <Button
                    variant="secondary"
                    onClick={handleCsvExport}
                    disabled={isExportingCsv}
                    className="w-full gap-2"
                  >
                    <Download className="h-4 w-4" />
                    <span>{isExportingCsv ? 'Exporting...' : 'Export as CSV'}</span>
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* Full Backup JSON Tab */}
        <TabsContent value="backup" className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Export JSON Backup */}
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <FileJson className="h-5 w-5 text-primary" />
                  <CardTitle className="text-base font-semibold">Download Backup</CardTitle>
                </div>
                <CardDescription>
                  Create an offline snapshot of your complete vocabulary data
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Includes all words, learning history, spaced-repetition parameters, and custom folders.
                </p>

                <Button
                  onClick={handleExport}
                  disabled={isProcessing}
                  className="w-full gap-2"
                >
                  <Download className="h-4 w-4" />
                  <span>{isProcessing ? 'Exporting...' : 'Download Backup (JSON)'}</span>
                </Button>
              </CardContent>
            </Card>

            {/* Restore JSON Backup */}
            <Card className="border-destructive/30 bg-card">
              <CardHeader>
                <div className="flex items-center gap-2 text-destructive">
                  <AlertTriangle className="h-5 w-5" />
                  <CardTitle className="text-base font-semibold">Restore Backup</CardTitle>
                </div>
                <CardDescription>
                  Overwrite the local database from a previous JSON backup
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Warning: Restoring will overwrite existing words and review records.
                </p>

                <input
                  type="file"
                  accept=".json"
                  ref={jsonFileInputRef}
                  className="hidden"
                  onChange={handleJsonSelect}
                />

                <Button
                  variant="danger"
                  onClick={() => jsonFileInputRef.current?.click()}
                  className="w-full gap-2"
                >
                  <Upload className="h-4 w-4" />
                  <span>Select Backup File (JSON)</span>
                </Button>

                {backupError && (
                  <div
                    role="alert"
                    className="p-3 pr-1.5 rounded-xl border border-destructive/30 bg-destructive/10 text-destructive text-xs flex items-start justify-between gap-2"
                  >
                    <div className="flex items-start gap-2 pt-2.5 pl-0.5 min-w-0">
                      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                      <div className="whitespace-pre-line">{backupError}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setBackupError(null)}
                      aria-label="Dismiss backup error"
                      className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] shrink-0 rounded-lg text-destructive/80 hover:text-destructive hover:bg-destructive/10 transition-colors cursor-pointer touch-manipulation focus:outline-none focus:ring-2 focus:ring-ring"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>

      {/* CSV Preview Confirmation Modal */}
      <Modal
        isOpen={Boolean(csvPreview)}
        onClose={() => {
          setCsvPreview(null);
          setCsvFile(null);
        }}
        title="Confirm Vocabulary Import"
        description={`Found ${csvPreview?.total || 0} words in the CSV file. Existing words will be skipped.`}
      >
        <div className="space-y-5">
          {csvPreview && (
            <div className="rounded-lg border border-border overflow-hidden">
              <Table>
                <TableHeader className="bg-secondary/40">
                  <TableRow>
                    <TableHead className="text-xs font-semibold">Word</TableHead>
                    <TableHead className="text-xs font-semibold">Meaning</TableHead>
                    <TableHead className="text-xs font-semibold">Level</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {csvPreview.sample.map((row, i) => (
                    <TableRow key={i}>
                      <TableCell className="font-medium text-xs">{row.word || '-'}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">{row.meaning || '-'}</TableCell>
                      <TableCell className="text-xs">
                        <Badge variant={row.level as any}>{row.level || '-'}</Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {csvPreview.total > 5 && (
                <div className="p-2.5 text-center text-xs text-muted-foreground bg-muted/40 border-t border-border">
                  ...and {csvPreview.total - 5} more words
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2.5 pt-2">
            <Button
              variant="secondary"
              onClick={() => {
                setCsvPreview(null);
                setCsvFile(null);
              }}
              disabled={isProcessing}
            >
              Cancel
            </Button>
            <Button
              onClick={confirmCsvImport}
              disabled={isProcessing}
            >
              {isProcessing ? 'Importing...' : 'Confirm Import'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* JSON Restore Confirmation Modal */}
      <Modal
        isOpen={Boolean(importFileData)}
        onClose={() => setImportFileData(null)}
        title="Restore Backup Confirmation"
        description="This operation will replace your current vocabulary database with the uploaded backup file."
      >
        <div className="space-y-5">
          <div className="p-3.5 rounded-lg bg-destructive/10 border border-destructive/20 text-xs text-destructive space-y-1">
            <p className="font-semibold">Irreversible Action</p>
            <p>All existing local words, folders, and review records will be replaced.</p>
          </div>

          <div className="space-y-2">
            <label
              htmlFor="restore-confirm-replace"
              className="text-xs font-medium text-muted-foreground"
            >
              Type <strong className="text-foreground">REPLACE</strong> to confirm:
            </label>
            <Input
              id="restore-confirm-replace"
              value={confirmReplaceText}
              onChange={(e) => setConfirmReplaceText(e.target.value)}
              placeholder="REPLACE"
            />
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <Button
              variant="secondary"
              onClick={() => setImportFileData(null)}
              disabled={isProcessing}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={confirmJsonImport}
              disabled={isProcessing || confirmReplaceText !== 'REPLACE'}
            >
              {isProcessing ? 'Restoring...' : 'Confirm Restore'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
