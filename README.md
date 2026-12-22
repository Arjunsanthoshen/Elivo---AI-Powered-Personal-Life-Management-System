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
4. Ensure authenticated users can select, insert, and update their own rows in `public.profiles` (`auth.uid() = user_id`) and `public.profile_items` (`auth.uid() = owner_user_id`) under RLS. `profiles.user_id` is the primary key. Registration stores the name in Auth metadata as `full_name`; the app initializes missing profiles and loads personal details from Supabase. Account email comes from Supabase Auth. The detected-information review reads existing pending or verified `document_fields` and their own-user `documents` records; it requires SELECT permissions under RLS. Device preferences remain local. No database schema changes are required for these features.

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

The Vault uses the existing private Supabase `documents` bucket and `public.documents` metadata table. Set the backend's `SUPABASE_HEALTH_BUCKET=documents` so the health module uses the same bucket. The app uses the publishable key with the signed-in user's JWT. New uploads use `<user-id>/vault/<uuid>.<extension>` or `<user-id>/health/<uuid>.<extension>` for health reports. New records start as `uploaded`; the Vault does not invoke document extraction.

PDF and supported image files up to 10 MB can be picked on-device. Images are previewed with a short-lived signed URL; PDFs open in the system document viewer or browser. Native downloads and sharing use temporary cache files. Android needs a compatible installed PDF viewer to open a PDF directly.

Authenticated users require owner-scoped SELECT, INSERT, UPDATE and DELETE on `documents`, SELECT and UPDATE on `document_fields`, and SELECT, INSERT and DELETE in their own storage path. The existing schema cascades document deletion to `document_fields`, `document_chunks` and `health_measurements`; `reminders` and `profile_items` keep their records and clear their document references. The Vault displays owner-scoped metadata only when its private storage object exists and is nonempty. If uploading the file succeeds but saving its metadata fails, retry the same selected upload to verify the original bytes and complete the metadata write. The account-scoped cleanup journal tracks explicit deletions only. Retry pending deletion cleanup from the Vault; files with existing metadata references are retained.

Run `node tests/document-service.test.cjs` for automated service and recovery tests. The explicitly opt-in live integration command `node tests/document-service.live.cjs` uses the existing backend configuration, creates disposable confirmed users and synthetic files, verifies authenticated storage and database access, and deletes only its own fixtures afterward. No extraction services are called.

### Manually test document text extraction in Swagger

1. Sign in to Elivo with a test account. Upload a synthetic PDF or PNG to Document Vault under **Personal**. The existing health workflow is separate.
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

The authenticated `POST /api/documents/{document_id}/analyze` endpoint reads the
private page text from Part 1. It requires a completed document and uses the
configured `GEMINI_API_KEY` and `GEMINI_MODEL`. It saves a pending
`document_classification` field and supported, source-grounded values in
`document_fields`. Each row has a page number. The user's Vault category and
existing reviewed fields are preserved. Repeating a completed analysis returns
the existing fields. During analysis the document status is temporarily
`processing`; after success or an API failure it returns to `completed` so
the saved page text remains available. Retry the analysis endpoint after a
transient failure.

The new stage is disabled by default. Google restricts submission of sensitive,
confidential and personal information to its unpaid Gemini service. For
development using the free tier, set `DOCUMENT_GEMINI_MODE=synthetic` and
provide a comma-separated list of approved synthetic text SHA-256 digests in
`DOCUMENT_GEMINI_SYNTHETIC_SHA256`. The digest is computed by
`app.services.document_intelligence.synthetic_digest(pages)` from the exact
page-text payload, including page numbers. Use only fictional fixtures.
`DOCUMENT_GEMINI_MODE=paid` is reserved for deployments where the operator has
verified paid-service eligibility and the applicable data-processing terms.
See [Gemini API terms](https://ai.google.dev/gemini-api/terms).

Run the opt-in end-to-end test from the repository root. It creates only
fictional invoice and education certificate text, authorizes that exact text in memory, uses disposable
Supabase accounts, and removes the test records and storage artifacts.

```bash
cd backend
ELIVO_LIVE_INTELLIGENCE_TEST=1 PYTHONPATH=. ../.venv/bin/python tests/live_document_intelligence.py
```
