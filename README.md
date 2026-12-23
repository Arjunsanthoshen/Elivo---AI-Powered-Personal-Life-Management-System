# Elivo

Elivo is an Android-first personal life management app built with Expo SDK 58, Expo Router, and TypeScript.

Run `npm ci` to install dependencies, then `npm run android` to start development on Android. Use `npm run ios` or `npm run web` for the other platforms.

Keep routes and layouts in `src/app`, shared UI in `src/components`, and reusable hooks in `src/hooks`. Use `src/constants/theme.ts` for shared colors, spacing, and fonts.

Run `npx tsc --noEmit` to check types.

## Supabase authentication

Copy `.env.example` to `.env` if needed. Set the project URL and publishable key, then restart Expo. Only use public client values in `EXPO_PUBLIC_*` variables.

1. Enable the Email provider and new user registration in Supabase Auth. With Confirm Email enabled, a new user must confirm before gaining access. Keep the standard confirmation and recovery links using `{{ .ConfirmationURL }}`.
2. Under Authentication → URL Configuration, add the exact callback for each environment to Redirect URLs. Installed builds use `elivo://auth-callback`. Expo Go uses `exp://<Metro-host>:<port>/--/auth-callback` for a local HTTP server. Use the host and port from the Expo Go QR link and update the entry if the host changes. Web uses `<web-origin>/auth-callback`.
3. Enable **Require current password when changing password** to enforce the current password field in My Account.
4. Ensure authenticated users can select, insert, and update their own rows in `public.profiles` (`auth.uid() = user_id`) and `public.profile_items` (`auth.uid() = owner_user_id`) under RLS. `profiles.user_id` is the primary key. Registration stores the name in Auth metadata as `full_name`; the app initializes missing profiles and loads personal details from Supabase. Account email comes from Supabase Auth. Detected-information reconciliation reads source `document_fields`, the owning document, trusted `profiles` and verified `profile_items` through the authenticated local backend. Accepting a proposal requires the existing owner-scoped UPDATE permission on document fields and INSERT/UPDATE permissions on profile records. Device preferences remain local. No database schema changes are required for these features.

Open the latest email link in the same app installation or browser that made the request. PKCE needs the locally saved verifier. Some mail clients block custom schemes. Test installed builds with the `elivo` scheme before release.

To check the flow, register a test user and confirm the email, restart the app, then log out and try opening `/dashboard`. Verify that login is required. Request a password reset, open the link, restart during recovery and confirm that the app still asks for a new password. After saving, log out and sign in with the new password. Verify that an existing profile remains unchanged on subsequent logins.

## Appearance and theme tokens

Open **Dashboard → Menu → Settings → Appearance**. System follows the device and falls back to light when no preference is available. Light and Dark override the device. The choice applies across login sessions on this installation.

Use `useTheme()` inside components to read the active palette. Keep layout in `StyleSheet.create` and apply colors during render so changes take effect immediately.

```tsx
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export function Summary() {
  const theme = useTheme();
  return (
    <ThemedView type="card" style={{ padding: Spacing.three, borderWidth: 1, borderColor: theme.divider }}>
      <ThemedText>Overview</ThemedText>
      <ThemedText themeColor="textSecondary">Updated today</ThemedText>
    </ThemedView>
  );
}
```

| Purpose | Tokens |
| --- | --- |
| Surfaces | `background`, `card`, `summary`, `tile`, `scrim`, `shadow` |
| Content | `text`, `textSecondary`, `icon`, `accent` |
| Edges and fields | `border`, `divider`, `input`, `inputBorder`, `placeholder` |
| Actions | `button`, `buttonGradient`, `onButton` |
| Navigation and feedback | `navigation`, `unread`, `success`, `warning`, `info`, `error` |

Reuse `Button` and `FormInput` for standard controls. Add new semantic tokens to both palettes in `src/constants/theme.ts`. Keep colors out of route files.

Use `useAppearance()` from `@/hooks/use-theme` for the resolved `scheme` (light or dark), the user's `preference`, and `setPreference('system' | 'light' | 'dark')`. Only `AppearanceProvider` reads the device scheme and stores the preference in AsyncStorage under `elivo.appearance`. It also themes Expo Router and the status bar. If persistence fails, the selected theme still applies for the session and Settings offers a retry.

## Document Vault

The Vault uses the existing private Supabase `documents` bucket and `public.documents` metadata table. Set the backend's `SUPABASE_HEALTH_BUCKET=documents` so the health module uses the same bucket. The app uses the publishable key with the signed-in user's JWT. New Vault uploads use `<user-id>/vault/<uuid>.<extension>` regardless of eventual category. New records start as `uploaded`, and the Vault starts document text extraction and local structured analysis. Existing Health storage paths remain accessible.

PDF and supported image files up to 10 MB can be picked on-device. Images are previewed with a short-lived signed URL; PDFs open in the system document viewer or browser. Native downloads and sharing use temporary cache files. Android needs a compatible installed PDF viewer to open a PDF directly.

Authenticated users require owner-scoped SELECT, INSERT, UPDATE and DELETE on `documents`, SELECT, INSERT and UPDATE on `document_fields`, SELECT, INSERT and UPDATE on `reminders`, and SELECT, INSERT and DELETE in their own storage path. The existing schema cascades document deletion to `document_fields`, `document_chunks` and `health_measurements`; `reminders` and `profile_items` keep their records and clear their document references. The Vault displays owner-scoped metadata only when its private storage object exists and is nonempty. If a reserved upload is interrupted, retry the same selected file to finish the existing reservation. The account-scoped cleanup journal tracks explicit deletions only. Retry pending deletion cleanup from the Vault; files with existing metadata references are retained.

Run `node tests/document-service.test.cjs` for automated service and recovery tests. The explicitly opt-in live integration command `node tests/document-service.live.cjs` uses the existing backend configuration, creates disposable confirmed users and synthetic files, verifies authenticated storage and database access, and deletes only its own fixtures afterward. No extraction services are called.

### Automatic Vault categories

Select one or more files when uploading. The Vault initially displays
**Uncategorised**. After extraction and the local Python classification stage (using extracted content and the original filename as supporting evidence),
the saved broad classification determines the Vault category:

| Classification | Vault category |
| --- | --- |
| Identity or personal document | Personal |
| Education certificate or mark sheet | Education |
| Invoice, receipt, bank statement, utility bill or tax document | Finance |
| Medical report | Health |
| Insurance policy | Insurance |
| Contract and travel tickets | Other |
| Unknown, ambiguous or low-confidence classification | Uncategorised |

Automatic assignment requires classifier confidence of at least 0.80 (a
heuristic score). A document without readable text remains Uncategorised and
can be retried. A confidently recognised subtype uses its parent category.
When uploading from Health, the family profile link is retained and documents
classified as Health appear in the Health module after processing.

To correct a category, open the document in the Vault and choose **Edit
Document**. Select the desired category, including Uncategorised, and save.
A title-only edit leaves the category assignment alone. Existing categories
and manual corrections take precedence over automatic processing. The
`documents.document_type` column stores a temporary `auto_pending` value for
new automatic uploads, which is displayed as Uncategorised. The backend uses
an owner-scoped compare-and-set update to resolve it once, allowing a manual
selection made during analysis to win. If the category write fails after
classification rows were saved, Retry Processing uses those saved rows.
Category filters and their counts are exclusive and reflect the current saved
category, including pending and uncategorised documents.

### Manually test document text extraction in Swagger

1. Sign in to Elivo with a test account. Upload a synthetic PDF or PNG to Document Vault. The existing health workflow is separate.
2. From the repository root, start the backend using its existing configuration.

   ```bash
   cd backend
   ../.venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
   ```

   If the virtual environment has yet to be created, install `backend/requirements.txt` first. PaddleOCR may download its models on the first scanned-document request.
3. In another terminal, from the repository root, run the following to sign in via Supabase with the same test account, obtain its access token, and list its document IDs. The password is entered privately and the token is printed only to your terminal.

   ```bash
   cd backend
   ../.venv/bin/python - <<'PY'
   from getpass import getpass
   from supabase import create_client
   from app.core.config import get_settings

   settings = get_settings()
   client = create_client(settings.supabase_url, settings.supabase_anon_key)
   session = client.auth.sign_in_with_password({
       "email": input("Test account email: "),
       "password": getpass("Password: "),
   }).session
   print("Access token:", session.access_token)
   from app.core.supabase import get_user_client
   rows = get_user_client(session.access_token).table("documents").select(
       "id,title,processing_status"
   ).eq("owner_user_id", str(session.user.id)).execute().data
   for row in rows:
       print(row)
   PY
   ```

4. Open [Swagger UI](http://127.0.0.1:8000/docs), click **Authorize**, paste the access token alone into the HTTPBearer value field, click **Authorize**, then close the authentication dialog. Swagger supplies the `Bearer` prefix. Keep the access token private and obtain a new one if it expires.
5. Under **Document Extraction**, expand `GET /api/documents/{document_id}/text`, click **Try it out**, enter the uploaded document UUID, and execute. Expect HTTP 200 with `processing_status: uploaded` and `pages: null`.
6. Expand `POST /api/documents/{document_id}/extract`, click **Try it out**, enter the same UUID, and execute. A successful response has HTTP 200, `processing_status: completed`, and a `pages` array with 1-based `page_number`, `text` and `method`. During a long OCR request, a second authenticated request returns HTTP 202 with `processing_status: processing`.
7. Run the GET endpoint again to retrieve the persisted pages. Repeating the POST on a completed document should return those same pages. The private JSON is stored at `<owner-id>/.elivo-extraction/<document-id>.json` in the documents bucket. An empty/unreadable document returns HTTP 422 and a `failed` status, and can be retried. Another account's UUID returns HTTP 404.
8. Delete the synthetic upload in the Vault. Its cleanup journal removes the extracted JSON when the document row disappears and retains a shared original until its final metadata reference is deleted. Retry pending cleanup in the Vault if needed.

The opt-in live extraction test uses disposable accounts and synthetic documents, calls the real Supabase service and authenticated FastAPI routes, and runs the same Vault deletion/recovery code. From the repository root:

```bash
cd backend
ELIVO_LIVE_EXTRACTION_TEST=1 PYTHONPATH=. ../.venv/bin/python tests/live_document_extraction.py
```

The test requires network access and the existing backend Supabase configuration. It cleans up its own fixtures.

### Structured document intelligence (Part 2)

The authenticated `POST /api/documents/{document_id}/analyze` endpoint is the
regular second processing stage. It uses the existing owner-scoped extracted
pages and the local rule engine. It works with personal documents and requires
only the existing Supabase configuration. No Gemini request or synthetic text
approval is involved in Vault document processing.

Results are stored as pending rows in the existing `document_fields` table,
including `document_classification` (specific type when recognised, otherwise the
broad category), optional `document_parent_classification` and `document_subtype`,
literal `field_value`, `normalized_value`,
`confidence_score` (0–1), and `page_number`. Subject and lab observations use
qualified field names such as `subject_marks:mathematics` and
`lab_result:hemoglobin`. Conflicting candidates are withheld from automatic
persistence. Ambiguous numeric dates retain the literal value and a null
normalized value, so they can be clarified in document review. A deterministic
ID per document and field prevents duplicate proposals. Reanalysis refreshes
machine-generated pending fields and upgrades matching generic identifiers in
place, retaining reviewed values, corrections, IDs and page references. Unmatched
reviewed values remain available. The profile continues to use the same shared
personal field keys. An internal version marker in the existing table enables
automatic upgrades of stale analyses and is excluded from review responses.

Subtype detection covers driving licences, Aadhaar, PAN cards, passports, voter
IDs, educational certificates and transcripts, GST invoices, fee receipts,
passbooks, laboratory reports, insurance policies, utility bills, Form 16,
agreements and personal certificates. The engine retains the broad category
when subtype evidence is insufficient or competing. For example, a driving
licence uses `driving_licence_number`, a PAN card uses `pan_number`, and an
electricity bill uses `electricity_bill_number`. The mobile review displays
readable names for both classifications and fields, including legacy keys.

The private diagnostic endpoint `POST /api/documents/{document_id}/analyze/rules`
returns the full classification, weighted scores, source excerpts, field
candidates, conflicts and engine version without writing fields. Use it to
inspect competing values and additional page citations. The database schema
stores one source page per field.

During normal analysis the document status temporarily changes to `processing`.
After success or an error it returns to `completed` for the text stage. The
processing endpoint distinguishes saved text, analysis in progress, failure,
and fully completed analysis. A stale analysis resumes from its existing text
artifact. Use **Reprocess Document** in document review to extract the original
file again and apply current rules. Manual Vault categories are preserved.

For backend callers, use `app.services.rule_intelligence.analyze_pages(pages)`
with the existing `ExtractedPage` list, or `analyze_file(file_bytes, mime_type)`
to reuse PyMuPDF and PaddleOCR directly. Add weighted parent and subtype indicators to
`rule_intelligence/catalog.py` and declare scoped field aliases there. The `normalization.py` module supplies validators, and
`engine.py` supplies layout, contextual, fuzzy-label, and conflict resolution
logic. Custom document and field rule tuples can also be passed to `analyze_pages`.

Run the synthetic benchmark and backend unit tests locally.

```bash
cd backend
../.venv/bin/python -m unittest discover -s tests -p 'test_*.py' -v
ELIVO_TEST_REAL_OCR=1 ../.venv/bin/python -m unittest discover -s tests -p 'test_*.py' -v
```

The second command uses installed PaddleOCR models for synthetic scanned images
and PDFs. The benchmark measures classification and exact normalized field
precision/recall, checks evidence against its source page, and exercises OCR
errors, alternate column layouts, duplicates, and conflicts.

Current limitations include English-centric aliases, loss of spatial detail in
flattened OCR, arbitrary unlabelled values, unusual date and number conventions,
and complex or nested tables. Confidence scores are deterministic heuristics.
Validation checks formats, ranges and selected checksums. Real-world identity
and clinical verification are outside the engine’s scope. The current synthetic
benchmark correctly classifies 49/49 documents at both category and subtype
levels (including fallback decisions) and matches 277/277 expected normalized
fields, with 100% precision and recall on these authored fixtures.
Real-world extraction accuracy remains unmeasured.

### Mobile document processing (Part 3)

Document Vault uploads start authenticated text extraction and local analysis
automatically. The existing review screen shows the two stages, retry actions,
and saved values with page references and extraction confidence. Unfinished
uploads and extracted text resume when checked in the Vault. After a failed
stage, use **Retry Processing**. The original file remains accessible. Personal Profile and Document Review compare extracted values with trusted
information. Personal Profile routes to the same document review so additions and replacements are saved together. Family
documents reconcile against the linked family member. Matching values and
historical facts require no repeated review.

#### Trusted extracted information and atomic review

The authenticated local `/api/reconciliation` endpoints compare document fields
with existing profile columns, verified profile items and prior accepted values.
Matching values are recognised without repeated verification. Conflicting values
require an explicit **Keep existing** or **Use edited value** choice. Historically
accepted values remain available; ambiguous fields require clarification or removal.

Document Review has compact editable inputs in **Needs Review** and **Matched**.
Only actual matches appear in the latter. The X beside a field removes it from the
pending review, and Undo restores it. **Save Changes** submits one complete batch
of eligible fields, removals, edited title, category and detected reminders. **Cancel** discards drafts
and leaves the uploaded document available. Low-value fields and citations are under
**Show All Extracted Details**. Previously dismissed fields can be restored there.

Personal details are saved to `profiles`, family name and birth date to
`family_profiles`, and additional durable facts and history to `profile_items`.
A present or permanent address maps to the main profile address when a generic
address is absent; distinct current, permanent and mailing addresses remain separate
trusted facts when appropriate. Family profile items retain their exact member-specific
category and verified ownership. The existing optional `source_document_id` is cleared
on source deletion, so accepted information remains available. No Gemini call is involved.

**One-time database setup.** Apply `backend/sql/document_vault_features.sql` before
`backend/sql/save_document_review.sql` in the
Supabase SQL Editor for the configured project. It installs an authenticated,
security-invoker PostgreSQL function using the existing tables and RLS policies.
The first migration adds scoped SHA-256 fingerprints and persisted reminder
decisions to documents. The unique index permits the same bytes in different
accounts or family profiles. A hash-scoped metadata reservation gives concurrent
uploads one private object path, and retries finish incomplete reservations. Legacy documents are compared locally by their
original bytes when a matching fingerprint is unavailable. The transaction
creates accepted deadlines (including future deadlines, travel journeys and unfamiliar document events) in the existing reminders table, using the
document's owner and family profile. Removed proposals are recorded without
creating reminders. Single uploads open the viewer when review is unnecessary;
manual review remains available from the viewer and the Needs Review action on Vault cards. Deadline candidates are evaluated in the device time zone at review and save time. Past events are excluded, expired documents show their expiry date on the Vault card, and reminder titles, dates and optional times remain editable until atomic approval. Ticket extraction supports bus, train and flight bookings, keeps passenger values out of routine profile suggestions, and uses the selected device time zone for journey reminders. The current transaction supplies the live schema’s required reminder type and confirmation flag.
The function checks the document, profile and
field snapshots, commits all changes in one transaction, and records a receipt for
idempotent retries. If validation or a database write fails, the entire transaction
rolls back. If the function is absent, the API explicitly blocks saving instead of
falling back to individual writes. Restart the backend and reload Expo after the update.

For a local Android device, use the computer's reachable LAN IP in
`EXPO_PUBLIC_API_URL` (port 8000). A `.local` hostname may not resolve on the device
or host. Verify `/health` and `/openapi.json` at the configured URL; the latter must
include `/api/reconciliation/documents/{document_id}/save`. Restart Metro after
changing the environment variable.

#### Test on Android

1. Configure `backend/.env` with the existing Supabase URL, publishable key,
   service-role key and `SUPABASE_HEALTH_BUCKET=documents`. Use the supplied
   `backend/.env.example`. Start the backend from `backend/`.

   ```bash
   ../.venv/bin/python -m uvicorn app.main:app --host 0.0.0.0 --port 8000
   ```

2. Connect the Android phone and computer to the same trusted Wi-Fi. Set the
   root `.env` variable `EXPO_PUBLIC_API_URL=http://<computer-LAN-IP>:8000`.
   For the Android emulator use `http://10.0.2.2:8000`. Open the backend's
   `/health` URL in the phone browser to confirm connectivity.
3. Start Expo from the project root with `npx expo start`, scan the QR code
   with Expo Go, and sign in. Reload the app after changing the API URL.
4. Upload a PDF or image through Document Vault → Add Document. To start with
   fictional data, create a PDF containing `NATIONAL ID`, `Full Name: Fictional
   Placeholder`, `City: Imaginary City`, and `Document Number: TEST-000`.
   Open Extracted Information and wait for both stages to complete. Check the assigned category and counts in the Vault.
5. For an existing document, reopen Extracted Information after restarting the
   backend and reloading the app. Stale analyses resume automatically. Use
   **Reprocess Document** to refresh the original file if needed. Confirm the
   specific document type, field labels, and previous review choices.
6. Edit an address and remove another field with X, then select **Cancel** and
   reopen review. Confirm neither change was saved. Repeat, selecting **Save Changes**.
   Reupload the same address in a different format and check **Matched**. Upload a
   conflicting value, explicitly choose **Keep existing** or **Use edited value**, and
   save. Delete the source document and confirm accepted information persists.
   Repeat with a remote family member and check personal and other-account isolation.
7. Stop the backend, upload a test file, restart the backend, and use
   **Retry Processing** from the review screen. Confirm only one set of rows
   is saved. Test a Vault Health-category file the same way.

Use HTTPS for a deployed backend. Store the Supabase service-role key and
Gemini API key only in `backend/.env`.

#### Gemini in other modules

`GEMINI_API_KEY` and `GEMINI_MODEL` continue to configure Food & Calories and
the existing Health measurement parser. Health-category Vault files use local processing, including retries. The legacy
Health parser retains its privacy gate, defaulting to `HEALTH_GEMINI_MODE=disabled`. For approved fictional
Health fixtures use `HEALTH_GEMINI_MODE=synthetic` and
`HEALTH_GEMINI_SYNTHETIC_SHA256` with the exact page digest produced by
`app.services.health_gemini_privacy.synthetic_digest(pages)`. Paid Health mode
requires verified paid-service eligibility and applicable data-processing terms.
For existing deployments the old `DOCUMENT_GEMINI_*` setting names are accepted
as Health-only compatibility aliases. Prefer the new names. See the
[Gemini API terms](https://ai.google.dev/gemini-api/terms).

Run the live mobile-service and local intelligence tests from `backend/`.
They create disposable Supabase users and fictional documents, then clean up
only their own fixtures.

```bash
ELIVO_LIVE_INTELLIGENCE_TEST=1 PYTHONPATH=. ../.venv/bin/python tests/live_document_intelligence.py
ELIVO_LIVE_MOBILE_PROCESSING_TEST=1 PYTHONPATH=. ../.venv/bin/python tests/live_mobile_document_processing.py
```

### Pipeline regression and limits (Part 4)

Use `node --test tests/*.test.cjs`, `npm run lint` and `npx tsc --noEmit` from
the project root for client tests and checks.

The pipeline retains extracted text if structured analysis fails. Files exceeding
1,000,000 extracted text characters require splitting into smaller documents
for local analysis. The extraction limits are 10 MiB per uploaded
file, 200 PDF pages, and 40 million image pixels. HEIC/HEIF needs an optional
decoder and is not currently supported by the backend OCR installation.

The live resilience suite uses disposable accounts and synthetic documents.
It exercises a real interrupted HTTP request, duplicate requests, a large JPG,
200-page and oversized PDFs, simulated storage, local analysis and database failures, and retry.
The live mobile-service suite also verifies review, Personal Profile suggestions,
and the deletion of the source file, extracted JSON, and fields. The legacy
Health privacy regression mocks Gemini and verifies the real database writes.

```bash
cd backend
ELIVO_LIVE_RESILIENCE_TEST=1 PYTHONPATH=. ../.venv/bin/python tests/live_pipeline_resilience.py
ELIVO_LIVE_HEALTH_PRIVACY_TEST=1 PYTHONPATH=. ../.venv/bin/python tests/live_health_privacy.py
```

A client disconnect does not cancel a running server request. Reopen the review
screen to check progress or retry. If the backend process is forcibly terminated
mid-job, its existing database status may remain `processing`. The server has
no durable queue or lease; an operator must confirm the original job has stopped
before resetting that record. Automatic time-based resets could cause duplicate
OCR or analysis work.

The opt-in reconciliation integration uses disposable accounts and fictional data:

```bash
cd backend
ELIVO_LIVE_RECONCILIATION_TEST=1 PYTHONPATH=. ../.venv/bin/python tests/live_profile_reconciliation.py
```

Batch integration and local transaction tests (the SQL function must be installed
for the live save to commit):

```bash
cd backend
ELIVO_LIVE_BATCH_TEST=1 PYTHONPATH=. ../.venv/bin/python tests/live_document_review_batch.py
```

From the project root, install the temporary embedded PostgreSQL test runtime outside
the repository and run the transaction regression:

```bash
npm install --prefix /tmp/elivo-review-postgres @electric-sql/pglite
ELIVO_PGLITE_PATH=/tmp/elivo-review-postgres/node_modules/@electric-sql/pglite node tests/document-review-transaction.test.cjs
```
