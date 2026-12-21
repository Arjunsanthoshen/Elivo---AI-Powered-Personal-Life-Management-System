import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type PropsWithChildren,
} from 'react';

import { useSession } from '@/auth/session';
import {
  SELF_PROFILE,
  type FamilyProfile,
  type HealthDocument,
  type HealthMeasurement,
  type ReviewStatus,
} from '@/components/health/data';
import { supabase } from '@/lib/supabase';

import { signedDocumentUrl } from '@/components/documents/service';
import { useVault } from '@/components/documents/vault';

type HealthRecordsContextValue = {
  profiles: FamilyProfile[];
  activeProfileId: string;
  activeProfile: FamilyProfile;
  setActiveProfileId: (id: string) => void;
  documents: HealthDocument[];
  measurements: HealthMeasurement[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  addProfile: (fullName: string, relationship: string) => Promise<void>;
  updateMeasurements: (
    updates: {
      id: string;
      numeric_value?: number | null;
      text_value?: string | null;
      review_status: ReviewStatus;
    }[],
  ) => Promise<void>;
  getSignedPreviewUrl: (storagePath: string) => Promise<string>;
};

const HealthRecordsContext = createContext<HealthRecordsContextValue | null>(null);

export function HealthRecordsProvider({ children }: PropsWithChildren) {
  const { session } = useSession();
  const userId = session?.user.id;
  const { version } = useVault();

  const [profiles, setProfiles] = useState<FamilyProfile[]>([SELF_PROFILE]);
  const [activeProfileId, setActiveProfileId] = useState<string>(SELF_PROFILE.id);
  const [documents, setDocuments] = useState<HealthDocument[]>([]);
  const [measurements, setMeasurements] = useState<HealthMeasurement[]>([]);
  const [loading, setLoading] = useState<boolean>(Boolean(userId));
  const [error, setError] = useState<string | null>(null);

  const loadProfiles = useCallback(async () => {
    if (!userId) return;
    const { data, error: profileErr } = await supabase
      .from('family_profiles')
      .select('id, full_name, relationship')
      .eq('owner_user_id', userId)
      .order('full_name', { ascending: true });

    if (profileErr) throw new Error(profileErr.message);

    const mapped: FamilyProfile[] = (data ?? []).map((row) => ({
      id: String(row.id),
      label: `${row.full_name} (${row.relationship || 'Family'})`,
      full_name: String(row.full_name),
      relationship: String(row.relationship || 'Family'),
    }));

    const allProfiles = [SELF_PROFILE, ...mapped];
    setProfiles(allProfiles);
    setActiveProfileId((prev) => (allProfiles.some((p) => p.id === prev) ? prev : SELF_PROFILE.id));
  }, [userId]);

  const fetchRecordsForProfile = useCallback(
    async (profileId: string) => {
      if (!userId) {
        setLoading(false);
        return;
      }

      try {
        await loadProfiles();

        let docQuery = supabase
          .from('documents')
          .select(
            'id, owner_user_id, family_profile_id, title, document_type, storage_path, mime_type, file_size_bytes, processing_status, uploaded_at, updated_at',
          )
          .eq('owner_user_id', userId)
          .or(`storage_path.like.${userId}/health/%,document_type.eq.Health`)
          .order('uploaded_at', { ascending: false });

        if (profileId === SELF_PROFILE.id) {
          docQuery = docQuery.is('family_profile_id', null);
        } else {
          docQuery = docQuery.eq('family_profile_id', profileId);
        }

        const { data: docRows, error: docErr } = await docQuery;
        if (docErr) throw new Error(docErr.message);

        const loadedDocs: HealthDocument[] = (docRows ?? []).map((row) => ({
          id: String(row.id),
          owner_user_id: String(row.owner_user_id),
          family_profile_id: row.family_profile_id ? String(row.family_profile_id) : null,
          title: String(row.title),
          document_type: String(row.document_type ?? 'health_report'),
          storage_path: String(row.storage_path ?? ''),
          mime_type: String(row.mime_type ?? ''),
          file_size_bytes: row.file_size_bytes == null ? null : Number(row.file_size_bytes),
          processing_status:
            row.processing_status === 'processing' ||
            row.processing_status === 'completed' ||
            row.processing_status === 'failed'
              ? row.processing_status
              : 'uploaded',
          uploaded_at: String(row.uploaded_at ?? ''),
          updated_at: row.updated_at ? String(row.updated_at) : null,
        }));

        setDocuments(loadedDocs);

        if (loadedDocs.length === 0) {
          setMeasurements([]);
          setError(null);
          return;
        }

        const docIds = loadedDocs.map((d) => d.id);
        const { data: measRows, error: measErr } = await supabase
          .from('health_measurements')
          .select(
            'id, owner_user_id, source_document_id, measurement_name, numeric_value, text_value, unit, measured_on, review_status, created_at',
          )
          .eq('owner_user_id', userId)
          .in('source_document_id', docIds)
          .order('measured_on', { ascending: true });

        if (measErr) throw new Error(measErr.message);

        const loadedMeas: HealthMeasurement[] = (measRows ?? []).map((row) => ({
          id: String(row.id),
          owner_user_id: String(row.owner_user_id),
          source_document_id: String(row.source_document_id),
          measurement_name: String(row.measurement_name),
          numeric_value: typeof row.numeric_value === 'number' ? row.numeric_value : null,
          text_value: row.text_value ? String(row.text_value) : null,
          unit: row.unit ? String(row.unit) : null,
          measured_on: row.measured_on ? String(row.measured_on) : null,
          review_status:
            row.review_status === 'verified' || row.review_status === 'dismissed'
              ? row.review_status
              : 'pending',
          created_at: row.created_at ? String(row.created_at) : null,
        }));

        setMeasurements(loadedMeas);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load health records.');
        setDocuments([]);
        setMeasurements([]);
      } finally {
        setLoading(false);
      }
    },
    [userId, loadProfiles],
  );

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      setLoading(true);
      setError(null);
      void fetchRecordsForProfile(activeProfileId);
    });
    return () => {
      active = false;
    };
  }, [activeProfileId, fetchRecordsForProfile, version]);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    await fetchRecordsForProfile(activeProfileId);
  }, [activeProfileId, fetchRecordsForProfile]);

  const activeProfile =
    profiles.find((p) => p.id === activeProfileId) ?? profiles[0] ?? SELF_PROFILE;

  async function addProfile(fullName: string, relationship: string) {
    if (!userId) throw new Error('You must be signed in to add a family profile.');
    const cleanName = fullName.trim();
    const cleanRelation = relationship.trim() || 'Family';
    if (!cleanName) return;

    const { data, error: insertErr } = await supabase
      .from('family_profiles')
      .insert({
        owner_user_id: userId,
        full_name: cleanName,
        relationship: cleanRelation,
      })
      .select('id, full_name, relationship')
      .single();

    if (insertErr || !data) {
      throw new Error(insertErr?.message ?? 'Failed to create family profile.');
    }

    const created: FamilyProfile = {
      id: String(data.id),
      label: `${data.full_name} (${data.relationship || 'Family'})`,
      full_name: String(data.full_name),
      relationship: String(data.relationship || 'Family'),
    };
    setProfiles((prev) => [...prev, created]);
    setActiveProfileId(created.id);
  }

  async function updateMeasurements(
    updates: {
      id: string;
      numeric_value?: number | null;
      text_value?: string | null;
      review_status: ReviewStatus;
    }[],
  ) {
    if (!userId) throw new Error('You must be signed in to verify measurements.');

    const updatedRows: HealthMeasurement[] = [];
    for (const item of updates) {
      const { data, error: updateErr } = await supabase
        .from('health_measurements')
        .update({
          numeric_value: item.numeric_value,
          text_value: item.text_value,
          review_status: item.review_status,
        })
        .eq('id', item.id)
        .eq('owner_user_id', userId)
        .select(
          'id, owner_user_id, source_document_id, measurement_name, numeric_value, text_value, unit, measured_on, review_status, created_at',
        )
        .single();

      if (updateErr || !data) {
        throw new Error(updateErr?.message ?? 'Failed to update measurement.');
      }

      updatedRows.push({
        id: String(data.id),
        owner_user_id: String(data.owner_user_id),
        source_document_id: String(data.source_document_id),
        measurement_name: String(data.measurement_name),
        numeric_value: typeof data.numeric_value === 'number' ? data.numeric_value : null,
        text_value: data.text_value ? String(data.text_value) : null,
        unit: data.unit ? String(data.unit) : null,
        measured_on: data.measured_on ? String(data.measured_on) : null,
        review_status:
          data.review_status === 'verified' || data.review_status === 'dismissed'
            ? data.review_status
            : 'pending',
        created_at: data.created_at ? String(data.created_at) : null,
      });
    }

    setMeasurements((prev) =>
      prev.map((m) => updatedRows.find((u) => u.id === m.id) ?? m),
    );
  }

  async function getSignedPreviewUrl(storagePath: string): Promise<string> {
    const document = documents.find(item => item.storage_path === storagePath);
    if (!document || !userId) throw new Error('Document unavailable.');
    return signedDocumentUrl(userId, document.id);
  }

  return (
    <HealthRecordsContext.Provider
      value={{
        profiles,
        activeProfileId,
        activeProfile,
        setActiveProfileId,
        documents,
        measurements,
        loading,
        error,
        refresh,
        addProfile,
        updateMeasurements,
        getSignedPreviewUrl,
      }}>
      {children}
    </HealthRecordsContext.Provider>
  );
}

export function useHealthRecords() {
  const ctx = useContext(HealthRecordsContext);
  if (!ctx) throw new Error('useHealthRecords requires a HealthRecordsProvider');
  return ctx;
}
