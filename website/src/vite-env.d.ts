/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_ENABLE_MEDICAL_RECORDS?: string;
  readonly VITE_ADMIN_CONSOLE_URL?: string;
  readonly VITE_PILOT_UPI_ID?: string;
  readonly VITE_BACKEND_PROXY_TARGET?: string;
  readonly VITE_ANDROID_APK_DOWNLOAD_URL?: string;
  readonly VITE_ANDROID_APK_SHA256?: string;
  readonly VITE_ANDROID_APK_VERSION?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
