# Phase 4: Native Mobile Apps (`apps/mobile` — Expo React Native for Play Store & App Store)

> **Status:** Implemented (`feat/v2-restructure`)  
> **Directory:** [`apps/mobile`](../apps/mobile)  
> **Stores:** Google Play Store (`com.snapshare.app` `.aab`) & Apple App Store (`com.snapshare.app` `.ipa`)  
> **Guarantee:** Zero disturbance to [`apps/web`](../apps/web); Web and Mobile share [`apps/api`](../apps/api), [`packages/api-client`](../packages/api-client), and [`packages/shared`](../packages/shared).

---

## 1. Architecture & UI Parity with Web

`apps/mobile` mirrors SnapShare's warm minimalist Web design language (`#faf9f7` canvas, `#ffffff` 1px-bordered surface cards, `#171717` ink primary actions, `#c2410c` terracotta live indicators) while replacing browser DOM APIs with native iOS/Android capabilities:

| Web Route (`apps/web`) | Mobile Screen (`apps/mobile/app/`) | Native Enhancements |
| :--- | :--- | :--- |
| `/` (`HomePage`) | `/(tabs)/index` (`Explore`) + `/qr-scanner` | Native `expo-camera` QR scanner + gallery code entry + interactive face preview |
| `/dashboard` (`DashboardPage`) | `/(tabs)/studio` (`Studio`) | Collage strips, invite accept/decline, joined groups, venue map links |
| Notification bell dropdown | `/(tabs)/notifications` (`Alerts`) | Dedicated activity feed + mark read / mark all read |
| Account menu + Sign out | `/(tabs)/account` (`Account`) | Keychain/Keystore session info, privacy notice, and **Delete Account** (`DELETE /api/v1/auth/me`) |
| `/login` & `/register` | `/login` & `/register` | Hardware-backed `expo-secure-store` JWT persistence |
| `/occasions/new` | `/occasions/new` | `DurationPicker`, `"Near me"` via `expo-location`, Google Maps link paste resolver |
| `/occasions/[id]` | `/occasions/[id]` | Multi-photo R2 direct upload (`expo-image-picker` + `expo-file-system`), AI polling, Smart Albums, Group admin & chat, Branding, Team, Analytics |
| `/gallery/[code]` | `/gallery/[code]` | Selfie camera/library match (`FaceScanPanel`), native Photos save (`expo-media-library`), native Share sheet, email/WhatsApp packs |
| `/gallery/[code]/delivery/[deliveryId]` | `/gallery/[code]/delivery/[deliveryId]` | Personal pack viewer with Save All to Photos |
| `/join/[inviteCode]` & `/groups/[occasionId]` | `/join/[inviteCode]` & `/groups/[occasionId]` | Request-to-join flow, group gallery, mute toggle, selfie scan, emoji reactions, live group chat |

---

## 2. Backend & SDK Store-Compliance Updates

- **`DELETE /api/v1/auth/me`** ([`apps/api/app/domains/auth/router.py`](../apps/api/app/domains/auth/router.py)): Verifies current password and permanently deletes the user account, owned occasions, and stored media files (required by Apple App Store Review Guideline 5.1.1(v) and Google Play Data Deletion Policy).
- **Cross-Platform Multipart Uploads** ([`packages/api-client/src/client.ts`](../packages/api-client/src/client.ts)): Added `UploadableFile` union (`Blob | { uri, name, type }`) via `appendFormFile(...)` so `uploadLogo`, `uploadMultipart`, and `matchGuestSelfieImage` work identically in Web browsers and React Native without altering any Web caller.

---

## 3. Running Locally & Building for Stores (EAS)

```bash
cd apps/mobile
cp .env.example .env    # Point EXPO_PUBLIC_API_BASE_URL at Railway or local :8000
npm install
npx expo start          # Scan QR with Expo Go or press 'i' / 'a'
```

### App Store & Play Store Release via Expo EAS
1. Install EAS CLI & log in: `npm install -g eas-cli && eas login`
2. Initialize project ID: `cd apps/mobile && eas init`
3. Build Android Play Store bundle (`.aab`) & iOS App Store binary (`.ipa`):
   - `eas build --platform android --profile production`
   - `eas build --platform ios --profile production`
4. Submit to consoles:
   - `eas submit --platform android`
   - `eas submit --platform ios`

> [!NOTE]
> Remember to also host public `/privacy`, `/terms`, and `/.well-known/apple-app-site-association` / `/.well-known/assetlinks.json` manifests on your web domain before public store submission, and supply a demo Studio + Occasion code in App Review Notes.
