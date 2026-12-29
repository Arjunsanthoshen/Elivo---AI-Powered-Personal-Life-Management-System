import { File, Paths } from 'expo-file-system';
import {
  EncodingType,
  StorageAccessFramework,
  readAsStringAsync,
} from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react';
import { Platform } from 'react-native';

import { useSession } from '@/auth/session';
import {
  DEFAULT_SECTION_ORDER,
  type ExportFormat,
  type KeywordMatchResult,
  type ResumeContent,
  type ResumeSectionKey,
  type ResumeSourceData,
  type ResumeVersionOut,
  type SourceItem,
  type TemplateId,
} from '@/components/resume/types';
import { resumeRoles } from '@/constants/resume';
import { API_BASE_URL } from '@/lib/api-url';

type ResumeContextValue = {
  // Setup (Screen 1)
  targetRole: string;
  setTargetRole: (role: string) => void;
  jobDescription: string;
  setJobDescription: (jd: string) => void;
  templateId: TemplateId;
  setTemplateId: (template: TemplateId) => void;
  includePhoto: boolean;
  setIncludePhoto: (value: boolean) => void;

  // Source Data & Selection (Screen 2)
  sourceData: ResumeSourceData | null;
  loadingSource: boolean;
  sourceError: string | null;
  refreshSourceData: () => Promise<void>;
  selectedItemIds: string[];
  toggleItem: (itemId: string) => void;
  toggleSection: (section: ResumeSectionKey) => void;
  sectionOrder: ResumeSectionKey[];
  setSectionOrder: (order: ResumeSectionKey[]) => void;
  moveSection: (section: ResumeSectionKey, direction: 'up' | 'down') => void;
  addCustomCertification: (title: string, issuer?: string, dateRange?: string) => void;

  // JD Keyword Match (Screen 2)
  keywordMatch: KeywordMatchResult | null;
  matchingKeywords: boolean;
  matchError: string | null;
  runKeywordMatch: () => Promise<void>;

  // Generation & Preview (Screen 3)
  generating: boolean;
  generateError: string | null;
  generateResume: () => Promise<ResumeVersionOut | null>;
  currentVersion: ResumeVersionOut | null;
  setCurrentVersion: (version: ResumeVersionOut | null) => void;
  savingEdit: boolean;
  updateCurrentContent: (content: ResumeContent) => Promise<boolean>;
  exportingFormat: ExportFormat | null;
  exportResume: (
    format: ExportFormat,
  ) => Promise<{ ok: boolean; filename?: string; error?: string; cancelled?: boolean }>;
};

const ResumeContext = createContext<ResumeContextValue | null>(null);

const ALL_SECTIONS: ResumeSectionKey[] = [
  'education',
  'skills',
  'projects',
  'internships',
  'certifications_achievements',
];

function extractErrorMessage(bodyText: string, status: number): string {
  try {
    const parsed = JSON.parse(bodyText);
    if (typeof parsed?.detail === 'string') return parsed.detail;
  } catch {
    // ignore JSON parse error
  }
  return bodyText || `Request failed with status ${status}`;
}

export function ResumeProvider({ children }: PropsWithChildren) {
  const { session } = useSession();
  const accessToken = session?.access_token;

  const [targetRole, setTargetRole] = useState<string>(resumeRoles[0]);
  const [jobDescription, setJobDescription] = useState<string>('');
  const [templateId, setTemplateIdState] = useState<TemplateId>('ats_safe');
  const [includePhoto, setIncludePhoto] = useState<boolean>(false);

  const [sourceData, setSourceData] = useState<ResumeSourceData | null>(null);
  const [loadingSource, setLoadingSource] = useState<boolean>(false);
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [sectionOrder, setSectionOrder] = useState<ResumeSectionKey[]>(DEFAULT_SECTION_ORDER);

  const [keywordMatch, setKeywordMatch] = useState<KeywordMatchResult | null>(null);
  const [matchingKeywords, setMatchingKeywords] = useState<boolean>(false);
  const [matchError, setMatchError] = useState<string | null>(null);

  const [generating, setGenerating] = useState<boolean>(false);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [currentVersion, setCurrentVersionState] = useState<ResumeVersionOut | null>(null);
  const [savingEdit, setSavingEdit] = useState<boolean>(false);
  const [exportingFormat, setExportingFormat] = useState<ExportFormat | null>(null);

  const setCurrentVersion = useCallback((version: ResumeVersionOut | null) => {
    setCurrentVersionState(version);
    if (version?.section_order?.length) {
      setSectionOrder(version.section_order);
    } else if (!version) {
      setSectionOrder(DEFAULT_SECTION_ORDER);
    }
  }, []);

  const setTemplateId = useCallback((next: TemplateId) => {
    setTemplateIdState(next);
    if (next === 'ats_safe') {
      setIncludePhoto(false);
    }
  }, []);

  const refreshSourceData = useCallback(async () => {
    if (!accessToken) return;
    setLoadingSource(true);
    setSourceError(null);
    try {
      const response = await fetch(`${API_BASE_URL}/api/resume/source-data`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!response.ok) {
        throw new Error(extractErrorMessage(await response.text(), response.status));
      }
      const data = (await response.json()) as ResumeSourceData;
      setSourceData(data);

      // Default-select all available items when first loaded
      const defaultIds = ALL_SECTIONS.flatMap((section) =>
        (data[section] ?? []).map((item) => item.id),
      );
      setSelectedItemIds((prev) => (prev.length > 0 ? prev : defaultIds));
    } catch (err) {
      setSourceError(err instanceof Error ? err.message : 'Unable to load resume source data.');
    } finally {
      setLoadingSource(false);
    }
  }, [accessToken]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      if (accessToken) {
        void refreshSourceData();
      } else {
        setSourceData(null);
        setSelectedItemIds([]);
        setCurrentVersion(null);
        setKeywordMatch(null);
      }
    });
    return () => {
      active = false;
    };
  }, [accessToken, refreshSourceData, setCurrentVersion]);

  const toggleItem = useCallback((itemId: string) => {
    setSelectedItemIds((prev) =>
      prev.includes(itemId) ? prev.filter((id) => id !== itemId) : [...prev, itemId],
    );
  }, []);

  const toggleSection = useCallback(
    (section: ResumeSectionKey) => {
      if (!sourceData) return;
      const sectionIds = (sourceData[section] ?? []).map((item) => item.id);
      if (sectionIds.length === 0) return;

      setSelectedItemIds((prev) => {
        const prevSet = new Set(prev);
        const anySelected = sectionIds.some((id) => prevSet.has(id));
        if (anySelected) {
          const removeSet = new Set(sectionIds);
          return prev.filter((id) => !removeSet.has(id));
        }
        const merged = new Set([...prev, ...sectionIds]);
        return Array.from(merged);
      });
    },
    [sourceData],
  );

  const moveSection = useCallback((section: ResumeSectionKey, direction: 'up' | 'down') => {
    setSectionOrder((prev) => {
      const idx = prev.indexOf(section);
      if (idx === -1) return prev;
      const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(targetIdx, 0, moved);
      return next;
    });
  }, []);

  const addCustomCertification = useCallback(
    (title: string, issuer = '', dateRange = '') => {
      const trimmed = title.trim();
      if (!trimmed) return;
      const newId = `cert_custom_${Date.now()}`;
      const newItem: SourceItem = {
        id: newId,
        section: 'certifications_achievements',
        title: trimmed,
        subtitle: issuer.trim(),
        date_range: dateRange.trim(),
        details: [],
      };
      setSourceData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          certifications_achievements: [...prev.certifications_achievements, newItem],
        };
      });
      setSelectedItemIds((prev) => [...prev, newId]);
    },
    [],
  );

  const selectedTexts = useMemo(() => {
    if (!sourceData) return [];
    const selectedSet = new Set(selectedItemIds);
    const texts: string[] = [];
    for (const section of ALL_SECTIONS) {
      for (const item of sourceData[section] ?? []) {
        if (!selectedSet.has(item.id)) continue;
        const parts = [item.title, item.subtitle, item.date_range, ...(item.details ?? [])].filter(
          Boolean,
        );
        if (parts.length > 0) {
          texts.push(`[${section}] ${parts.join(' | ')}`);
        }
      }
    }
    return texts;
  }, [sourceData, selectedItemIds]);

  const runKeywordMatch = useCallback(async () => {
    if (!accessToken) return;
    if (!jobDescription.trim()) {
      setKeywordMatch({
        skipped: true,
        matched_keywords: [],
        missing_keywords: [],
        match_count: 0,
        total_keywords: 0,
      });
      setMatchError(null);
      return;
    }

    setMatchingKeywords(true);
    setMatchError(null);
    try {
      const response = await fetch(`${API_BASE_URL}/api/resume/match-keywords`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          target_role: targetRole,
          job_description: jobDescription,
          selected_item_ids: selectedItemIds,
          selected_texts: selectedTexts,
        }),
      });
      if (!response.ok) {
        throw new Error(extractErrorMessage(await response.text(), response.status));
      }
      const data = (await response.json()) as KeywordMatchResult;
      setKeywordMatch(data);
    } catch (err) {
      setMatchError(err instanceof Error ? err.message : 'Unable to check JD keyword match.');
    } finally {
      setMatchingKeywords(false);
    }
  }, [accessToken, jobDescription, targetRole, selectedItemIds, selectedTexts]);

  const generateResume = useCallback(async (): Promise<ResumeVersionOut | null> => {
    if (!accessToken) return null;
    setGenerating(true);
    setGenerateError(null);
    try {
      const response = await fetch(`${API_BASE_URL}/api/resume/generate`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          target_role: targetRole,
          job_description: jobDescription.trim() || null,
          template_id: templateId,
          include_photo: templateId === 'ats_safe' ? false : includePhoto,
          selected_item_ids: selectedItemIds,
          section_order: sectionOrder,
        }),
      });
      if (!response.ok) {
        throw new Error(extractErrorMessage(await response.text(), response.status));
      }
      const created = (await response.json()) as ResumeVersionOut;
      setCurrentVersion(created);
      if (created.jd_keyword_match) {
        setKeywordMatch(created.jd_keyword_match);
      }
      return created;
    } catch (err) {
      setGenerateError(err instanceof Error ? err.message : 'Resume generation failed.');
      return null;
    } finally {
      setGenerating(false);
    }
  }, [accessToken, targetRole, jobDescription, templateId, includePhoto, selectedItemIds, sectionOrder, setCurrentVersion]);

  const updateCurrentContent = useCallback(
    async (content: ResumeContent): Promise<boolean> => {
      if (!accessToken || !currentVersion) return false;
      setSavingEdit(true);
      try {
        const response = await fetch(
          `${API_BASE_URL}/api/resume/versions/${encodeURIComponent(currentVersion.id)}`,
          {
            method: 'PATCH',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              content,
              section_order: currentVersion.section_order ?? sectionOrder,
            }),
          },
        );
        if (!response.ok) {
          throw new Error(extractErrorMessage(await response.text(), response.status));
        }
        const updated = (await response.json()) as ResumeVersionOut;
        setCurrentVersion(updated);
        return true;
      } catch {
        return false;
      } finally {
        setSavingEdit(false);
      }
    },
    [accessToken, currentVersion, sectionOrder, setCurrentVersion],
  );

  const exportResume = useCallback(
    async (
      format: ExportFormat,
    ): Promise<{ ok: boolean; filename?: string; error?: string; cancelled?: boolean }> => {
      if (!accessToken || !currentVersion) {
        return { ok: false, error: 'No generated resume version available.' };
      }
      setExportingFormat(format);
      try {
        const url = `${API_BASE_URL}/api/resume/versions/${encodeURIComponent(
          currentVersion.id,
        )}/export?format=${format}`;

        const rawBase = [
          currentVersion.content.contact.full_name?.trim(),
          currentVersion.target_role?.trim() || currentVersion.version_label?.trim(),
        ]
          .filter(Boolean)
          .join('_');
        const safeName =
          rawBase.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^[_.-]+|[_.-]+$/g, '') || 'resume';
        const filename = `${safeName}.${format}`;
        const mimeType =
          format === 'docx'
            ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
            : 'application/pdf';

        if (Platform.OS === 'web') {
          const response = await fetch(url, {
            headers: { Authorization: `Bearer ${accessToken}` },
          });
          if (!response.ok) {
            throw new Error(extractErrorMessage(await response.text(), response.status));
          }
          const blob = await response.blob();
          const objectUrl = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = objectUrl;
          link.download = filename;
          document.body.appendChild(link);
          link.click();
          link.remove();
          URL.revokeObjectURL(objectUrl);
          return { ok: true, filename };
        }

        if (Platform.OS === 'android') {
          const cacheFile = new File(Paths.cache, filename);
          if (cacheFile.exists) {
            cacheFile.delete();
          }
          const downloaded = await File.downloadFileAsync(url, cacheFile, {
            headers: { Authorization: `Bearer ${accessToken}` },
          });

          const permissions =
            await StorageAccessFramework.requestDirectoryPermissionsAsync();
          if (!permissions.granted) {
            return {
              ok: false,
              cancelled: true,
              error: 'Save cancelled — no folder was selected.',
            };
          }

          const base64 = await readAsStringAsync(downloaded.uri, {
            encoding: EncodingType.Base64,
          });
          const safUri = await StorageAccessFramework.createFileAsync(
            permissions.directoryUri,
            filename,
            mimeType,
          );
          await StorageAccessFramework.writeAsStringAsync(safUri, base64, {
            encoding: EncodingType.Base64,
          });
          return { ok: true, filename };
        }

        const destFile = new File(Paths.document, filename);
        if (destFile.exists) {
          destFile.delete();
        }
        const downloaded = await File.downloadFileAsync(url, destFile, {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        const canShare = await Sharing.isAvailableAsync();
        if (canShare) {
          await Sharing.shareAsync(downloaded.uri, {
            mimeType,
            UTI:
              format === 'pdf'
                ? 'com.adobe.pdf'
                : 'org.openxmlformats.wordprocessingml.document',
            dialogTitle: `Save ${filename}`,
          });
        }
        return { ok: true, filename };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : `Unable to download ${format.toUpperCase()}.`,
        };
      } finally {
        setExportingFormat(null);
      }
    },
    [accessToken, currentVersion],
  );

  const value = useMemo<ResumeContextValue>(
    () => ({
      targetRole,
      setTargetRole,
      jobDescription,
      setJobDescription,
      templateId,
      setTemplateId,
      includePhoto,
      setIncludePhoto,
      sourceData,
      loadingSource,
      sourceError,
      refreshSourceData,
      selectedItemIds,
      toggleItem,
      toggleSection,
      sectionOrder,
      setSectionOrder,
      moveSection,
      addCustomCertification,
      keywordMatch,
      matchingKeywords,
      matchError,
      runKeywordMatch,
      generating,
      generateError,
      generateResume,
      currentVersion,
      setCurrentVersion,
      savingEdit,
      updateCurrentContent,
      exportingFormat,
      exportResume,
    }),
    [
      targetRole,
      jobDescription,
      templateId,
      setTemplateId,
      includePhoto,
      sourceData,
      loadingSource,
      sourceError,
      refreshSourceData,
      selectedItemIds,
      toggleItem,
      toggleSection,
      sectionOrder,
      moveSection,
      addCustomCertification,
      keywordMatch,
      matchingKeywords,
      matchError,
      runKeywordMatch,
      generating,
      generateError,
      generateResume,
      currentVersion,
      setCurrentVersion,
      savingEdit,
      updateCurrentContent,
      exportingFormat,
      exportResume,
    ],
  );

  return <ResumeContext.Provider value={value}>{children}</ResumeContext.Provider>;
}

export function useResume(): ResumeContextValue {
  const ctx = useContext(ResumeContext);
  if (!ctx) {
    throw new Error('useResume must be used within a ResumeProvider');
  }
  return ctx;
}
