import { createContext, useContext, useEffect, useState, type PropsWithChildren } from 'react';

import { useSession } from '@/auth/session';
import {
  sampleFamilyProfiles,
  sampleHealthDocuments,
  sampleHealthMeasurements,
  type FamilyProfile,
  type HealthDocument,
  type HealthMeasurement,
  type ReviewStatus,
} from '@/components/health/data';
import { supabase } from '@/lib/supabase';

type HealthRecordsContextValue = {
  profiles: FamilyProfile[];
  activeProfileId: string;
  activeProfile: FamilyProfile;
  setActiveProfileId: (id: string) => void;
  documents: HealthDocument[];
  measurements: HealthMeasurement[];
  addProfile: (label: string, relationship?: string) => void;
  updateMeasurement: (
    id: string,
    patch: { numeric_value?: number | null; text_value?: string | null; review_status?: ReviewStatus },
  ) => void;
  verifyDocumentMeasurements: (documentId: string) => void;
};

const HealthRecordsContext = createContext<HealthRecordsContextValue | null>(null);

export function HealthRecordsProvider({ children }: PropsWithChildren) {
  const { session } = useSession();
  const [profiles, setProfiles] = useState<FamilyProfile[]>(sampleFamilyProfiles);
  const [activeProfileId, setActiveProfileId] = useState<string>(sampleFamilyProfiles[0].id);
  const [documents, setDocuments] = useState<HealthDocument[]>(sampleHealthDocuments);
  const [measurements, setMeasurements] = useState<HealthMeasurement[]>(sampleHealthMeasurements);

  // Load real Supabase rows when available; keep sample data if tables are empty/unconfigured.
  useEffect(() => {
    if (!session?.user.id) return;
    let active = true;

    async function loadFromSupabase() {
      const [profilesRes, docsRes, measRes] = await Promise.all([
        supabase.from('family_profiles').select('id, name, relationship'),
        supabase
          .from('documents')
          .select('id, family_profile_id, title, record_date, file_name, file_size, review_status'),
        supabase
          .from('health_measurements')
          .select(
            'id, document_id, family_profile_id, metric_name, recorded_at, numeric_value, unit, text_value, review_status',
          ),
      ]);

      if (!active) return;

      if (!profilesRes.error && profilesRes.data && profilesRes.data.length > 0) {
        const mapped: FamilyProfile[] = profilesRes.data.map((row) => ({
          id: String(row.id),
          label: row.relationship === 'Self' ? 'Self (Me)' : `${row.name} (${row.relationship})`,
          name: String(row.name),
          relationship: String(row.relationship ?? 'Member'),
        }));
        setProfiles(mapped);
        setActiveProfileId((prev) => (mapped.some((p) => p.id === prev) ? prev : mapped[0].id));
      }

      if (!docsRes.error && docsRes.data && docsRes.data.length > 0) {
        const mappedDocs: HealthDocument[] = docsRes.data.map((row) => ({
          id: String(row.id),
          family_profile_id: String(row.family_profile_id),
          title: String(row.title),
          record_date: String(row.record_date),
          file_name: String(row.file_name ?? 'Report.pdf'),
          file_source: 'Uploaded Report',
          file_size: String(row.file_size ?? '1.0 MB'),
          review_status: row.review_status === 'verified' ? 'verified' : 'pending_review',
          icon: { ios: 'drop.fill', android: 'water_drop' },
          summary_notes: ['Synced from Supabase document vault'],
        }));
        setDocuments(mappedDocs);
      }

      if (!measRes.error && measRes.data && measRes.data.length > 0) {
        const mappedMeas: HealthMeasurement[] = measRes.data.map((row) => ({
          id: String(row.id),
          document_id: String(row.document_id),
          family_profile_id: String(row.family_profile_id),
          metric_name: String(row.metric_name),
          recorded_at: String(row.recorded_at),
          numeric_value: typeof row.numeric_value === 'number' ? row.numeric_value : null,
          unit: row.unit ? String(row.unit) : null,
          text_value: row.text_value ? String(row.text_value) : null,
          review_status: row.review_status === 'verified' ? 'verified' : 'pending_review',
          icon: { ios: 'flask.fill', android: 'science' },
        }));
        setMeasurements(mappedMeas);
      }
    }

    loadFromSupabase().catch(() => {});
    return () => {
      active = false;
    };
  }, [session?.user.id]);

  const activeProfile =
    profiles.find((p) => p.id === activeProfileId) ?? profiles[0] ?? sampleFamilyProfiles[0];

  function addProfile(name: string, relationship = 'Family') {
    const clean = name.trim();
    if (!clean) return;
    const id = `profile-${Date.now()}`;
    const created: FamilyProfile = {
      id,
      label: `${clean} (${relationship})`,
      name: clean,
      relationship,
    };
    setProfiles((prev) => [...prev, created]);
    setActiveProfileId(id);
  }

  function updateMeasurement(
    id: string,
    patch: { numeric_value?: number | null; text_value?: string | null; review_status?: ReviewStatus },
  ) {
    setMeasurements((prev) => prev.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  }

  function verifyDocumentMeasurements(documentId: string) {
    setMeasurements((prev) =>
      prev.map((m) => (m.document_id === documentId ? { ...m, review_status: 'verified' } : m)),
    );
    setDocuments((prev) =>
      prev.map((d) => (d.id === documentId ? { ...d, review_status: 'verified' } : d)),
    );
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
        addProfile,
        updateMeasurement,
        verifyDocumentMeasurements,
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
