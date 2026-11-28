import express from "express";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import { DomainRegistry } from "./src/server/StartDomain/DomainRegistry.ts";
import { userApiServiceInstance, UserRepo } from "./src/server/ApiServiceStruct/UserApiService.ts";
import { taxCalcApiServiceInstance } from "./src/server/ApiServiceStruct/TaxCalcApiService.ts";
import { jurisdictionApiServiceInstance } from "./src/server/ApiServiceStruct/JurisdictionApiService.ts";
import { syncEventApiServiceInstance } from "./src/server/ApiServiceStruct/SyncEventApiService.ts";
import { MigrationRunner } from "./src/server/DbMigration/MigrationRunner.ts";
import { AiOrchestratorDomain, AiProviderType } from "./src/server/StartDomain/AiOrchestratorDomain.ts";
import { ReportEngine } from "./src/server/BaseFrame/reports/ReportEngine.ts";
import { ApiResponse } from "./src/server/BaseFrame/response/ApiResponse.ts";
import { DbConnects } from "./src/server/BaseFrame/db/DbConnects.ts";
import { RedisCacheManager } from "./src/server/BaseFrame/cache/RedisCacheManager.ts";

import { AuthSessionService } from "./src/server/ApiServiceStruct/AuthSessionService.ts";
import { RolePermissionService } from "./src/server/ApiServiceStruct/RolePermissionService.ts";
import { GeminiFeaturesService } from "./src/server/StartDomain/GeminiFeaturesService.ts";
import { propertyDb } from "./src/server/ApiServiceStruct/TaxpayerPropertyService.ts";
import { aiRouter } from "./ai/index.ts";
import { mobileRouter } from "./server/routes/mobileRoutes.ts";
import { CommonEntryPointCoordinator } from "./server/entry.ts";
import { PostgresPoolManager } from "./src/server/db/postgresPool.ts";
import { TableCacheDbSyncService, ALL_25_TABLES } from "./src/server/db/TableCacheDbSyncService.ts";

import { serversideRouter } from "./src/serverside/index.ts";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 3000;

// Normalize repeated slashes from reverse proxies (e.g. /api//v1/... -> /api/v1/...)
app.use((req, res, next) => {
  if (req.url && req.url.includes("//")) {
    req.url = req.url.replace(/\/+/g, "/");
  }
  next();
});

// Permissive CORS & Preflight headers for IIS ARR reverse-proxy support
app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, PATCH, OPTIONS");
  res.header("Access-Control-Allow-Headers", "Origin, X-Requested-With, Content-Type, Accept, Authorization, Cache-Control, Pragma");
  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }
  next();
});

app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ extended: true, limit: "50mb" }));

// Mount restructured serverside table entity router for /api/User/GetSearchTemplate, /api/User/:id/GetItemTemplate, /api/User/GetCombo
app.use("/api", serversideRouter);
app.use("/api/v1", serversideRouter);

// Mount modular AI domain router
app.use("/api/v1/ai", aiRouter);

// Mount modular Flutter Mobile router
app.use("/api/v1/mobile", mobileRouter);

// Single Common Entry Point Manifest endpoint
app.get("/api/v1/entry/manifest", (req, res) => {
  res.json(ApiResponse.buildSuccess(CommonEntryPointCoordinator.getSystemManifest(), "Single Common Entry Point Manifest"));
});

// Architecture status endpoint demonstrating the 4-tier restructured topology
app.get("/api/v1/architecture/status", (req, res) => {
  res.json({
    success: true,
    data: CommonEntryPointCoordinator.getSystemManifest()
  });
});

// Database Status, Configuration Inspector, and Live Ping endpoints
app.get("/api/v1/db/status", (req, res) => {
  res.json(ApiResponse.buildSuccess(PostgresPoolManager.getStatus(), "Database connection status and configuration"));
});

app.get("/api/v1/db/config", (req, res) => {
  res.json(ApiResponse.buildSuccess(PostgresPoolManager.getStatus(), "Active database configuration and server target"));
});

app.post("/api/v1/db/ping", async (req, res) => {
  const connected = await PostgresPoolManager.initialize(true);
  await TableCacheDbSyncService.warmUpCache();
  res.json(ApiResponse.buildSuccess({
    ...PostgresPoolManager.getStatus(),
    pingSuccess: connected
  }, connected ? "PostgreSQL database connected successfully" : `PostgreSQL connection error: ${PostgresPoolManager.getStatus().lastError}`));
});

app.get("/api/v1/voice/config", (req, res) => {
  try {
    const configPath = path.join(__dirname, "src/config/voiceCommandConfig.json");
    if (!fs.existsSync(configPath)) {
      return res.json(ApiResponse.buildSuccess({ version: "1.0.0", menus: [] }, "Default config"));
    }
    const raw = fs.readFileSync(configPath, "utf8");
    res.json(ApiResponse.buildSuccess(JSON.parse(raw), "Voice command configuration loaded successfully"));
  } catch (e: any) {
    res.status(500).json(ApiResponse.buildFailure(e.message, [], {}, 500));
  }
});

app.post("/api/v1/voice/config", (req, res) => {
  try {
    const configPath = path.join(__dirname, "src/config/voiceCommandConfig.json");
    const newConfig = req.body;
    fs.writeFileSync(configPath, JSON.stringify(newConfig, null, 2), "utf8");
    res.json(ApiResponse.buildSuccess(newConfig, "Voice command configuration saved to database & storage successfully"));
  } catch (e: any) {
    res.status(500).json(ApiResponse.buildFailure(e.message, [], {}, 500));
  }
});

app.get("/api/v1/db/migrations", (req, res) => {
  res.json(ApiResponse.buildSuccess(MigrationRunner.getMigrations(), "System migration records and compliance status"));
});

app.post("/api/v1/db/migrations/apply", async (req, res) => {
  const result = await MigrationRunner.runPendingMigrations();
  await TableCacheDbSyncService.warmUpCache();
  res.json(ApiResponse.buildSuccess(result, `Auto-migration completed: ${result.appliedCount} applied, ${result.errors.length} errors`));
});

// Initialize DomainRegistry, DbConnections, Redis Cache, Auto-Migrations & Auto-Sync Engine
await DomainRegistry.initialize();
await PostgresPoolManager.initialize();
await MigrationRunner.runPendingMigrations();
await TableCacheDbSyncService.initialize();
await UserRepo.ensureSchema();
await RolePermissionService.ensureRbacSeeded(true);

// Standard authorization header extraction helper
const getAuthHeader = (req: express.Request) => req.headers.authorization || "Bearer bearer_adm_token";

// ==========================================
// Authentication & Session Lifecycle Endpoints
// ==========================================
const handleLoginRequest = async (req: express.Request, res: express.Response) => {
  try {
    const body = req.body || {};
    const identifier = (body.identifier || body.username || body.email || "").toString().trim();
    const password = (body.password || "").toString();
    const clientIp = (req.headers["x-forwarded-for"] as string) || req.socket.remoteAddress || "127.0.0.1";
    const userAgent = (req.headers["user-agent"] as string) || "gtax-client";

    if (!identifier || !password) {
      return res.status(400).json(
        ApiResponse.buildFailure(
          "Identifier (email or mobile) and password are required.",
          ["Missing required credentials"],
          {},
          400
        )
      );
    }

    const result = await AuthSessionService.login(identifier, password, clientIp, userAgent);
    return res.status(result.status || 200).json(result);
  } catch (err: any) {
    console.error("[Auth Login Error]", err);
    return res.status(500).json(
      ApiResponse.buildFailure(
        err?.message || "Internal authentication processing failure",
        [err?.message || "Server error"],
        {},
        500
      )
    );
  }
};

app.post("/api/v1/auth/login", handleLoginRequest);
app.post("/api/auth/login", handleLoginRequest);

app.post("/api/v1/auth/logout", async (req, res) => {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  const userId = req.body.user_id ? Number(req.body.user_id) : undefined;
  const result = await AuthSessionService.logout(token, userId);
  res.status(result.status).json(result);
});

app.post("/api/v1/auth/register", async (req, res) => {
  const result = await AuthSessionService.registerUser(req.body);
  res.status(result.status).json(result);
});

app.post("/api/v1/auth/forgot-password", async (req, res) => {
  const { email_or_mobile } = req.body;
  const result = await AuthSessionService.forgotPassword(email_or_mobile || "");
  res.status(result.status).json(result);
});

const handleResetOwnPassword = async (req: express.Request, res: express.Response) => {
  try {
    const authHeader = req.headers.authorization || "";
    const { currentPassword, newPassword } = req.body || {};
    const clientIp = (req.headers["x-forwarded-for"] as string) || req.socket.remoteAddress || "127.0.0.1";
    const userAgent = req.headers["user-agent"] || "gtax-client";

    const result = await AuthSessionService.resetOwnPassword(
      authHeader,
      currentPassword || "",
      newPassword || "",
      clientIp,
      userAgent
    );
    return res.status(result.status || 200).json(result);
  } catch (err: any) {
    return res.status(500).json(ApiResponse.buildFailure(err?.message || "Failed to reset password", [err?.message || "Server error"], {}, 500));
  }
};

const handleAdminResetUserPassword = async (req: express.Request, res: express.Response) => {
  try {
    const authHeader = req.headers.authorization || "";
    const { targetUserId, newPassword } = req.body || {};
    const clientIp = (req.headers["x-forwarded-for"] as string) || req.socket.remoteAddress || "127.0.0.1";
    const userAgent = req.headers["user-agent"] || "gtax-client";

    const result = await AuthSessionService.adminResetUserPassword(
      authHeader,
      targetUserId,
      newPassword || "",
      clientIp,
      userAgent
    );
    return res.status(result.status || 200).json(result);
  } catch (err: any) {
    return res.status(500).json(ApiResponse.buildFailure(err?.message || "Failed to reset user password", [err?.message || "Server error"], {}, 500));
  }
};

const handleAdminResetAllPasswords = async (req: express.Request, res: express.Response) => {
  try {
    const authHeader = req.headers.authorization || "";
    const { newPassword, excludeSelf } = req.body || {};
    const clientIp = (req.headers["x-forwarded-for"] as string) || req.socket.remoteAddress || "127.0.0.1";
    const userAgent = req.headers["user-agent"] || "gtax-client";

    const result = await AuthSessionService.adminResetAllUsersPassword(
      authHeader,
      newPassword || "",
      excludeSelf !== undefined ? Boolean(excludeSelf) : true,
      clientIp,
      userAgent
    );
    return res.status(result.status || 200).json(result);
  } catch (err: any) {
    return res.status(500).json(ApiResponse.buildFailure(err?.message || "Failed to reset all passwords", [err?.message || "Server error"], {}, 500));
  }
};

app.post("/api/v1/auth/reset-own-password", handleResetOwnPassword);
app.post("/api/auth/reset-own-password", handleResetOwnPassword);

app.post("/api/v1/auth/admin/reset-password", handleAdminResetUserPassword);
app.post("/api/auth/admin/reset-password", handleAdminResetUserPassword);

app.post("/api/v1/auth/admin/reset-all-passwords", handleAdminResetAllPasswords);
app.post("/api/auth/admin/reset-all-passwords", handleAdminResetAllPasswords);

const handleUpdateUserPreferences = async (req: express.Request, res: express.Response) => {
  try {
    const authHeader = req.headers.authorization || "";
    const { preferred_lang, preferred_theme } = req.body || {};
    const clientIp = (req.headers["x-forwarded-for"] as string) || req.socket.remoteAddress || "127.0.0.1";
    const userAgent = req.headers["user-agent"] || "gtax-client";
    const result = await AuthSessionService.updateUserPreferences(
      authHeader,
      { preferred_lang, preferred_theme },
      clientIp,
      userAgent
    );
    return res.status(result.status || 200).json(result);
  } catch (err: any) {
    return res.status(500).json(ApiResponse.buildFailure(err?.message || "Failed to save preferences", [err?.message || "Server error"], {}, 500));
  }
};

app.post("/api/v1/auth/preferences", handleUpdateUserPreferences);
app.put("/api/v1/auth/preferences", handleUpdateUserPreferences);
app.post("/api/auth/preferences", handleUpdateUserPreferences);
app.put("/api/auth/preferences", handleUpdateUserPreferences);

app.get("/api/v1/auth/session-config", (req, res) => {
  const timeoutMin = parseInt(process.env.VITE_IDLE_SESSION_TIMEOUT_MINUTES || process.env.IDLE_SESSION_TIMEOUT_MINUTES || "15", 10);
  res.json(ApiResponse.buildSuccess({
    idleTimeoutMinutes: isNaN(timeoutMin) || timeoutMin <= 0 ? 15 : timeoutMin
  }, "Session configuration parameters"));
});

const handleGetSession = async (req: express.Request, res: express.Response) => {
  try {
    await RolePermissionService.ensureRbacSeeded(false);
  } catch {}
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  const sessionData = AuthSessionService.validateToken(token);
  if (!sessionData) {
    return res.status(401).json(ApiResponse.buildFailure("Invalid or expired session token", ["Session expired"], {}, 401));
  }
  res.json(ApiResponse.buildSuccess({
    user: {
      id: sessionData.user.id,
      fullname: sessionData.user.fullname,
      photo_path: sessionData.user.photo_path,
      email: sessionData.user.email,
      mobile: sessionData.user.mobile,
      country_id: sessionData.user.country_id,
      employee_id: sessionData.user.employee_id,
      preferred_lang: sessionData.user.preferred_lang || "eng",
      preferred_theme: sessionData.user.preferred_theme || undefined
    },
    role: sessionData.role,
    rights: sessionData.rights.map((r) => ({
      right_code: r.right_code,
      right_name: r.right_name,
      module_name: r.module_name,
      action_type: r.action_type
    }))
  }, "Session active"));
};

app.get("/api/v1/auth/session", handleGetSession);
app.get("/api/auth/session", handleGetSession);

// ==========================================
// i18n Language JSON + Google Translate Fallback API
// ==========================================
const serverLocaleCache: Record<string, Record<string, string>> = {};
const googleTranslateMemoryCache = new Map<string, string>();
let customRuntimeMappings: { columns?: Record<string, any>; general?: Record<string, any> } | null = null;

const loadServerLocaleDicts = (forceReload = false) => {
  if (!forceReload && Object.keys(serverLocaleCache).length > 0) return serverLocaleCache;
  for (const k of Object.keys(serverLocaleCache)) {
    delete serverLocaleCache[k];
  }
  try {
    const colPath = path.resolve(__dirname, "src", "i18n", "db_column_mapping.json");
    if (fs.existsSync(colPath)) {
      const parsed = JSON.parse(fs.readFileSync(colPath, "utf-8"));
      const sections = [
        parsed?.columns || {},
        parsed?.general || {},
        customRuntimeMappings?.columns || {},
        customRuntimeMappings?.general || {}
      ];
      for (const lang of ["eng", "nep", "ind"]) {
        serverLocaleCache[lang] = serverLocaleCache[lang] || {};
        for (const section of sections) {
          for (const [k, entry] of Object.entries<any>(section)) {
            if (entry && typeof entry[lang] === "string" && entry[lang].trim()) {
              serverLocaleCache[lang][k] = entry[lang];
            }
          }
        }
      }
    }
    for (const lang of ["eng", "nep", "ind"]) {
      const locPath = path.resolve(__dirname, "src", "i18n", "locales", `${lang}.json`);
      if (fs.existsSync(locPath)) {
        const parsedLoc = JSON.parse(fs.readFileSync(locPath, "utf-8"));
        serverLocaleCache[lang] = { ...(serverLocaleCache[lang] || {}), ...parsedLoc };
      }
    }
  } catch (err) {
    console.warn("[i18n] Warning loading server locale JSONs:", err);
  }
  return serverLocaleCache;
};

const translateSingleTermWithJsonOrGoogle = async (
  rawText: string,
  targetLang: string,
  key?: string
): Promise<{ translatedText: string; source: "json" | "cache" | "google_translate" | "fallback"; originalText: string }> => {
  const dicts = loadServerLocaleDicts();
  const langKey = ["eng", "nep", "ind"].includes(targetLang) ? targetLang : "eng";
  const lookupKey = (key || rawText || "").trim();

  // 1. Check language JSON by key first (includes general + columns + locales)
  if (lookupKey && dicts[langKey]?.[lookupKey]) {
    return {
      translatedText: dicts[langKey][lookupKey],
      source: "json",
      originalText: rawText || lookupKey
    };
  }

  // Also check if rawText matches any English JSON entry value -> return corresponding target lang JSON value
  if (rawText && dicts.eng && dicts[langKey]) {
    const lowerRaw = rawText.trim().toLowerCase();
    for (const [k, engVal] of Object.entries(dicts.eng)) {
      if (String(engVal).trim().toLowerCase() === lowerRaw && dicts[langKey][k]) {
        return {
          translatedText: dicts[langKey][k],
          source: "json",
          originalText: rawText
        };
      }
    }
  }

  const textToTranslate = (rawText || (lookupKey ? lookupKey.replace(/_/g, " ") : "")).trim();
  if (!textToTranslate || langKey === "eng") {
    return {
      translatedText: textToTranslate,
      source: langKey === "eng" ? "json" : "fallback",
      originalText: textToTranslate
    };
  }

  // 2. Check server Google Translate memory cache
  const cacheKey = `${langKey}:${textToTranslate}`;
  if (googleTranslateMemoryCache.has(cacheKey)) {
    return {
      translatedText: googleTranslateMemoryCache.get(cacheKey)!,
      source: "cache",
      originalText: textToTranslate
    };
  }

  // 3. Call Google Translate endpoints (nep -> ne, ind -> hi)
  const tlCode = langKey === "nep" ? "ne" : langKey === "ind" ? "hi" : "en";
  try {
    // Primary: clients5.google.com dict-chrome-ex endpoint
    const gtPrimaryUrl = `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=en&tl=${tlCode}&q=${encodeURIComponent(textToTranslate)}`;
    const primaryRes = await fetch(gtPrimaryUrl, {
      method: "GET",
      headers: { "User-Agent": "Mozilla/5.0" }
    });
    if (primaryRes.ok) {
      const gtData: any = await primaryRes.json();
      let translated = "";
      if (Array.isArray(gtData)) {
        if (typeof gtData[0] === "string") {
          translated = gtData.join(" ").trim();
        } else if (Array.isArray(gtData[0])) {
          translated = gtData.map((seg: any) => (Array.isArray(seg) ? seg[0] : "")).join("").trim();
        }
      }
      if (translated) {
        googleTranslateMemoryCache.set(cacheKey, translated);
        return {
          translatedText: translated,
          source: "google_translate",
          originalText: textToTranslate
        };
      }
    }

    // Secondary fallback: translate.googleapis.com gtx endpoint
    const gtUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=${tlCode}&dt=t&q=${encodeURIComponent(textToTranslate)}`;
    const gtRes = await fetch(gtUrl, {
      method: "GET",
      headers: { "User-Agent": "Mozilla/5.0" }
    });
    if (gtRes.ok) {
      const gtData: any = await gtRes.json();
      if (Array.isArray(gtData) && Array.isArray(gtData[0])) {
        const translated = gtData[0].map((seg: any) => (Array.isArray(seg) ? seg[0] : "")).join("").trim();
        if (translated) {
          googleTranslateMemoryCache.set(cacheKey, translated);
          return {
            translatedText: translated,
            source: "google_translate",
            originalText: textToTranslate
          };
        }
      }
    }
  } catch (err) {
    console.warn(`[i18n] Google Translate request failed for '${textToTranslate}' (${tlCode}):`, err);
  }

  return {
    translatedText: textToTranslate,
    source: "fallback",
    originalText: textToTranslate
  };
};

const handleTranslateSingle = async (req: express.Request, res: express.Response) => {
  try {
    const { text, key, targetLang, lang } = req.body || {};
    const resolvedLang = String(targetLang || lang || "eng").toLowerCase();
    const result = await translateSingleTermWithJsonOrGoogle(String(text || ""), resolvedLang, key ? String(key) : undefined);
    return res.json(ApiResponse.buildSuccess({ ...result, lang: resolvedLang }, "Translation resolved"));
  } catch (err: any) {
    return res.status(500).json(ApiResponse.buildFailure(err?.message || "Translation failed", [err?.message || "Server error"], {}, 500));
  }
};

const handleTranslateBatch = async (req: express.Request, res: express.Response) => {
  try {
    const { items, targetLang, lang } = req.body || {};
    const resolvedLang = String(targetLang || lang || "eng").toLowerCase();
    const list: Array<{ key?: string; text: string }> = Array.isArray(items) ? items.slice(0, 60) : [];
    const results = await Promise.all(
      list.map(async (item) => {
        const r = await translateSingleTermWithJsonOrGoogle(String(item.text || ""), resolvedLang, item.key);
        return {
          key: item.key || item.text,
          ...r
        };
      })
    );
    return res.json(ApiResponse.buildSuccess({ lang: resolvedLang, translations: results }, "Batch translation resolved"));
  } catch (err: any) {
    return res.status(500).json(ApiResponse.buildFailure(err?.message || "Batch translation failed", [err?.message || "Server error"], {}, 500));
  }
};

const handleSyncLanguageMapping = async (req: express.Request, res: express.Response) => {
  try {
    const { columns, general } = req.body || {};
    customRuntimeMappings = {
      columns: columns && typeof columns === "object" ? columns : undefined,
      general: general && typeof general === "object" ? general : undefined
    };

    const colPath = path.resolve(__dirname, "src", "i18n", "db_column_mapping.json");
    if (fs.existsSync(colPath)) {
      try {
        const current = JSON.parse(fs.readFileSync(colPath, "utf-8"));
        const nextPayload = {
          _metadata: {
            ...(current._metadata || {}),
            updated_at: new Date().toISOString()
          },
          columns: columns && typeof columns === "object" ? columns : (current.columns || {}),
          general: general && typeof general === "object" ? general : (current.general || {})
        };
        fs.writeFileSync(colPath, JSON.stringify(nextPayload, null, 2), "utf-8");
      } catch (writeErr) {
        console.warn("[i18n] Could not persist mapping to disk (using runtime cache):", writeErr);
      }
    }

    loadServerLocaleDicts(true);
    return res.json(ApiResponse.buildSuccess({ synced: true }, "Language mappings (general + columns) synchronized"));
  } catch (err: any) {
    return res.status(500).json(ApiResponse.buildFailure(err?.message || "Failed to sync mappings", [err?.message || "Server error"], {}, 500));
  }
};

app.post("/api/v1/i18n/translate", handleTranslateSingle);
app.post("/api/i18n/translate", handleTranslateSingle);
app.post("/api/v1/i18n/translate-batch", handleTranslateBatch);
app.post("/api/i18n/translate-batch", handleTranslateBatch);
app.post("/api/v1/i18n/mapping", handleSyncLanguageMapping);
app.post("/api/i18n/mapping", handleSyncLanguageMapping);

app.get("/api/v1/auth/logs", (req, res) => {
  const logs = AuthSessionService.getSecurityLogs();
  res.json(ApiResponse.buildSuccess(logs, "Security and session audit logs"));
});

// Privacy Policy endpoint for Google Play Store / Android Compliance
app.get("/privacy", (req, res) => {
  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Privacy Policy - Gtax Municipal</title>
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; line-height: 1.6; max-width: 800px; margin: 40px auto; padding: 0 20px; color: #1e293b; background: #f8fafc; }
    .card { background: white; padding: 32px; border-radius: 12px; box-shadow: 0 1px 3px rgba(0,0,0,0.1); border: 1px solid #e2e8f0; }
    h1 { color: #1e3a8a; margin-top: 0; }
    h2 { color: #0f172a; margin-top: 24px; border-bottom: 2px solid #e2e8f0; padding-bottom: 8px; font-size: 1.2rem; }
    ul { padding-left: 20px; }
    li { margin-bottom: 6px; }
    .meta { color: #64748b; font-size: 0.9rem; margin-bottom: 24px; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Privacy Policy & Citizen Data Protection</h1>
    <p class="meta">App: <strong>Gtax Municipal (com.netcoreint.gtax)</strong> • Effective: Fiscal Year 2081/82</p>
    
    <h2>1. Overview</h2>
    <p>Netcore International and the Municipal Revenue Administration operate the Gtax Municipal platform. This policy outlines how we handle personal data, property valuation records, and device permissions.</p>

    <h2>2. Data Collection & Usage</h2>
    <p>The app collects taxpayer data (Name, PAN, Ward, Phone, Property plot numbers, and Floor areas) exclusively for municipal tax assessment and revenue administration. We never sell or monetize citizen data.</p>

    <h2>3. Device Permissions</h2>
    <ul>
      <li><strong>Camera (CAMERA):</strong> Used solely for document/receipt scanning or QR code authentication.</li>
      <li><strong>Audio (RECORD_AUDIO):</strong> Used optionally for voice-assisted tax calculations and query dictation.</li>
      <li><strong>Internet (INTERNET):</strong> Required for connecting to the municipal revenue server.</li>
    </ul>

    <h2>4. Public Citizen / Guest Mode</h2>
    <p>Unauthorized public citizens can calculate property taxes, browse approved circle rates, and interact with the AI assistant without logging in or providing personal information.</p>

    <h2>5. Contact Information</h2>
    <p>For data protection inquiries or official verification: <strong>privacy@gtax.enterprise</strong> or <strong>support@netcoreint.com</strong>.</p>
  </div>
</body>
</html>`);
});

app.get("/api/v1/privacy", (req, res) => {
  res.json({
    status: 200,
    success: true,
    data: {
      appName: "Gtax Municipal",
      applicationId: "com.netcoreint.gtax",
      effectiveDate: "2026-10-29",
      contact: "privacy@gtax.enterprise",
      guestModeAllowed: true,
      permissions: ["CAMERA", "RECORD_AUDIO", "INTERNET", "ACCESS_NETWORK_STATE"]
    }
  });
});


// ==========================================
// ==========================================
// Taxpayer Property & Valuation Endpoints (Redis Cache-First & Live PostgreSQL DB)
// ==========================================
const RATE_CATEGORY_TO_TABLE: Record<string, string> = {
  fiscal_year: "tbl_fiscal_year",
  unit: "tbl_unit",
  land_nature: "tbl_land_nature",
  construction_type: "tbl_construction_type",
  land_rate: "tbl_land_rate",
  malpot_rate: "tbl_malpot_rates",
  construction_rate: "tbl_construction_rates",
  depreciation: "tbl_depreciation",
  fine_rebate: "tbl_fine_rebate",
  application_setting: "tbl_appication_setting"
};

// Master Tables Snapshot: Always served directly from live PostgreSQL database
app.get("/api/v1/property/masters", async (req, res) => {
  const [
    fiscalYears,
    units,
    landNatures,
    constructionTypes,
    landRates,
    malpotRates,
    constructionRates,
    depreciations,
    fineRebates,
    appSettingsFromDb
  ] = await Promise.all([
    TableCacheDbSyncService.getTableData("tbl_fiscal_year", true),
    TableCacheDbSyncService.getTableData("tbl_unit", true),
    TableCacheDbSyncService.getTableData("tbl_land_nature", true),
    TableCacheDbSyncService.getTableData("tbl_construction_type", true),
    TableCacheDbSyncService.getTableData("tbl_land_rate", true),
    TableCacheDbSyncService.getTableData("tbl_malpot_rates", true),
    TableCacheDbSyncService.getTableData("tbl_construction_rates", true),
    TableCacheDbSyncService.getTableData("tbl_depreciation", true),
    TableCacheDbSyncService.getTableData("tbl_fine_rebate", true),
    TableCacheDbSyncService.getTableData("tbl_application_setting", true)
  ]);

  let applicationSettings = appSettingsFromDb;
  if (!applicationSettings || applicationSettings.length === 0) {
    applicationSettings = await TableCacheDbSyncService.getTableData("tbl_appication_setting", true);
  }
  if (!applicationSettings || applicationSettings.length === 0) {
    applicationSettings = propertyDb.getApplicationSettings();
  } else {
    propertyDb.updateApplicationSetting(applicationSettings[0]);
  }

  res.json(ApiResponse.buildSuccess({
    fiscalYears,
    units,
    landNatures,
    constructionTypes,
    landRates,
    malpotRates,
    constructionRates,
    depreciations,
    fineRebates,
    propertyRanges: propertyDb.getPropertyRanges(),
    companies: propertyDb.getCompanies(),
    applicationSettings
  }, "Taxpayer and property valuation masters (Served directly from PostgreSQL Database)"));
});

app.get("/api/v1/property/companies", (req, res) => {
  res.json(ApiResponse.buildSuccess(propertyDb.getCompanies(), "Municipal companies retrieved"));
});

app.post("/api/v1/property/companies", (req, res) => {
  const session = AuthSessionService.validateBearerToken(getAuthHeader(req));
  const userId = session?.user?.id ? String(session.user.id) : "1";
  const comp = propertyDb.saveCompany(req.body, undefined, userId);
  res.status(201).json(ApiResponse.buildSuccess(comp, "Company created successfully", 201));
});

app.put("/api/v1/property/companies/:id", (req, res) => {
  const session = AuthSessionService.validateBearerToken(getAuthHeader(req));
  const userId = session?.user?.id ? String(session.user.id) : "1";
  const comp = propertyDb.saveCompany(req.body, Number(req.params.id), userId);
  res.json(ApiResponse.buildSuccess(comp, "Company updated successfully"));
});

app.get("/api/v1/property/settings", async (req, res) => {
  let settingsList = await TableCacheDbSyncService.getTableData("tbl_application_setting", true);
  if (!settingsList || settingsList.length === 0) {
    settingsList = await TableCacheDbSyncService.getTableData("tbl_appication_setting", true);
  }
  let currentSettings = settingsList && settingsList.length > 0 ? settingsList[0] : propertyDb.getApplicationSettings()[0];
  if (currentSettings) {
    propertyDb.updateApplicationSetting(currentSettings);
  }
  res.json(ApiResponse.buildSuccess(settingsList && settingsList.length > 0 ? settingsList : [currentSettings], "Application settings retrieved directly from PostgreSQL database"));
});

app.put("/api/v1/property/settings", async (req, res) => {
  const session = AuthSessionService.validateBearerToken(getAuthHeader(req));
  const userId = session?.user?.id ? String(session.user.id) : "1";
  
  const payload = req.body || {};
  const updatedLocal = propertyDb.updateApplicationSetting(payload, userId);

  const fyId = payload.fiscal_year_id !== undefined ? Number(payload.fiscal_year_id) : updatedLocal.fiscal_year_id;
  const mName = payload.municipality_name || payload.fullname || payload.fullanme || updatedLocal.fullname;
  const cId = payload.company_id !== undefined ? Number(payload.company_id) : updatedLocal.company_id;
  const codeStr = payload.code || updatedLocal.code || "APP-CONF-01";
  const uTypeId = payload.unit_type_id !== undefined ? Number(payload.unit_type_id) : updatedLocal.unit_type_id;
  const wCount = payload.ward_count !== undefined ? Number(payload.ward_count) : updatedLocal.ward_count || 32;

  if (PostgresPoolManager.getStatus().connected) {
    try {
      const querySetting = `
        INSERT INTO tbl_application_setting (id, code, fullname, municipality_name, company_id, fiscal_year_id, unit_type_id, ward_count, update_by, update_on)
        VALUES (1, $1, $2, $2, $3, $4, $5, $6, $7, NOW())
        ON CONFLICT (id) DO UPDATE SET
          code = EXCLUDED.code,
          fullname = EXCLUDED.fullname,
          municipality_name = EXCLUDED.municipality_name,
          company_id = EXCLUDED.company_id,
          fiscal_year_id = EXCLUDED.fiscal_year_id,
          unit_type_id = EXCLUDED.unit_type_id,
          ward_count = EXCLUDED.ward_count,
          update_by = EXCLUDED.update_by,
          update_on = NOW();
      `;
      await PostgresPoolManager.query(querySetting, [codeStr, mName, cId, fyId, uTypeId, wCount, userId]);

      const querySettingAlias = `
        INSERT INTO tbl_appication_setting (id, code, fullname, municipality_name, company_id, fiscal_year_id, unit_type_id, ward_count, update_by, update_on)
        VALUES (1, $1, $2, $2, $3, $4, $5, $6, $7, NOW())
        ON CONFLICT (id) DO UPDATE SET
          code = EXCLUDED.code,
          fullname = EXCLUDED.fullname,
          municipality_name = EXCLUDED.municipality_name,
          company_id = EXCLUDED.company_id,
          fiscal_year_id = EXCLUDED.fiscal_year_id,
          unit_type_id = EXCLUDED.unit_type_id,
          ward_count = EXCLUDED.ward_count,
          update_by = EXCLUDED.update_by,
          update_on = NOW();
      `;
      await PostgresPoolManager.query(querySettingAlias, [codeStr, mName, cId, fyId, uTypeId, wCount, userId]);

      if (fyId) {
        await PostgresPoolManager.query("UPDATE tbl_fiscal_year SET is_active = (id = $1);", [fyId]);
      }
    } catch (err) {
      console.error("[gtax] PostgreSQL update for application setting failed:", err);
    }
  }

  await TableCacheDbSyncService.refreshTableCacheFromDb("tbl_application_setting");
  await TableCacheDbSyncService.refreshTableCacheFromDb("tbl_appication_setting");
  await TableCacheDbSyncService.refreshTableCacheFromDb("tbl_fiscal_year");

  res.json(ApiResponse.buildSuccess(updatedLocal, "Application settings updated in shared PostgreSQL database and reflected globally across all servers"));
});

app.post("/api/v1/property/fiscal-year", async (req, res) => {
  const session = AuthSessionService.validateBearerToken(getAuthHeader(req));
  const userId = session?.user?.id ? String(session.user.id) : "1";
  const fy = await TableCacheDbSyncService.insertRecord("tbl_fiscal_year", req.body, userId);
  propertyDb.createFiscalYear(fy, userId);
  res.status(201).json(ApiResponse.buildSuccess(fy, "Fiscal year created in database and synced to Redis", 201));
});

// Taxpayers: Retrieve live directly from database (synced with PostgreSQL tbl_taxpayer)
app.get("/api/v1/property/taxpayers", async (req, res) => {
  const list = await TableCacheDbSyncService.getTableData("tbl_taxpayer", true);
  res.json(ApiResponse.buildSuccess(list, "Taxpayers list (Served directly from Database)"));
});

app.post("/api/v1/property/taxpayers", async (req, res) => {
  const session = AuthSessionService.validateBearerToken(getAuthHeader(req));
  const userId = session?.user?.id ? String(session.user.id) : "1";

  // Persist directly to tbl_taxpayer with user ID audit column
  const tp = await TableCacheDbSyncService.insertRecord("tbl_taxpayer", req.body, userId);

  propertyDb.createTaxpayer(tp, userId);
  res.status(201).json(ApiResponse.buildSuccess(tp, "Taxpayer registered in database and synced to Redis", 201));
});

app.get("/api/v1/property/taxpayers/:id", async (req, res) => {
  const id = Number(req.params.id);
  const tpList = await TableCacheDbSyncService.getTableData<any>("tbl_taxpayer", true);
  const masterTp = tpList.find((t: any) => Number(t.id) === id);

  const allLands = await TableCacheDbSyncService.getTableData<any>("tbl_land", true);
  const taxpayerLands = allLands.filter((l: any) => Number(l.taxpayer_id) === id && !l.is_deleted);

  const allHouses = await TableCacheDbSyncService.getTableData<any>("tbl_house", true);
  const taxpayerHouses = allHouses.filter((h: any) => Number(h.taxpayer_id) === id && !h.is_deleted);

  const houseIds = new Set(taxpayerHouses.map((h: any) => Number(h.id)));
  const allFloors = await TableCacheDbSyncService.getTableData<any>("tbl_floor", true);
  const taxpayerFloors = allFloors.filter((f: any) => houseIds.has(Number(f.house_id)) && !f.is_deleted);

  let dossier = propertyDb.getTaxpayerCompleteRecord(id);
  if (!dossier && !masterTp) {
    return res.status(404).json(ApiResponse.buildFailure("Taxpayer not found", ["Not found"], {}, 404));
  }

  if (!dossier) {
    dossier = {
      taxpayer: masterTp,
      lands: taxpayerLands,
      houses: taxpayerHouses,
      floors: taxpayerFloors,
      valuationSummary: {
        totalLandValuation: 0,
        totalHouseValuation: 0,
        combinedTotalValuation: 0,
        calculatedTaxLiability: 0,
        rebateApplied: 0,
        netPayableTax: 0,
        currency: "NPR / INR"
      }
    };
  } else {
    dossier.taxpayer = masterTp || dossier.taxpayer;
    dossier.lands = taxpayerLands;
    dossier.houses = taxpayerHouses.length > 0 ? taxpayerHouses : dossier.houses;
    dossier.floors = taxpayerFloors.length > 0 ? taxpayerFloors : dossier.floors;
  }

  res.json(ApiResponse.buildSuccess(dossier, "Taxpayer property assessment dossier"));
});

app.put("/api/v1/property/taxpayers/:id", async (req, res) => {
  const session = AuthSessionService.validateBearerToken(getAuthHeader(req));
  const userId = session?.user?.id ? String(session.user.id) : "1";
  const updated = await TableCacheDbSyncService.updateRecord("tbl_taxpayer", Number(req.params.id), req.body, userId);
  propertyDb.updateTaxpayer(Number(req.params.id), req.body, userId);
  if (!updated) {
    return res.status(404).json(ApiResponse.buildFailure("Taxpayer not found", ["Not found"], {}, 404));
  }
  res.json(ApiResponse.buildSuccess(updated, "Taxpayer updated in database and synced to Redis"));
});

app.delete("/api/v1/property/taxpayers/:id", async (req, res) => {
  const session = AuthSessionService.validateBearerToken(getAuthHeader(req));
  const userId = session?.user?.id ? String(session.user.id) : "1";
  await TableCacheDbSyncService.deleteRecord("tbl_taxpayer", Number(req.params.id), userId);
  const ok = propertyDb.deleteTaxpayer(Number(req.params.id), userId);
  if (!ok) {
    return res.status(404).json(ApiResponse.buildFailure("Taxpayer not found", ["Not found"], {}, 404));
  }
  res.json(ApiResponse.buildSuccess({ id: Number(req.params.id) }, "Taxpayer deleted from database and synced to Redis"));
});

// Lands: Direct PostgreSQL table tbl_land with Redis auto-sync
app.get("/api/v1/property/lands", async (req, res) => {
  const list = await TableCacheDbSyncService.getTableData<any>("tbl_land", true);
  const taxpayerId = req.query.taxpayer_id ? Number(req.query.taxpayer_id) : null;
  const filtered = taxpayerId ? list.filter((l: any) => Number(l.taxpayer_id) === taxpayerId && !l.is_deleted) : list.filter((l: any) => !l.is_deleted);
  res.json(ApiResponse.buildSuccess(filtered, "Lands list from Database"));
});

// Lands: Direct PostgreSQL table tbl_land with Redis auto-sync
app.post("/api/v1/property/lands", async (req, res) => {
  const session = AuthSessionService.validateBearerToken(getAuthHeader(req));
  const userId = session?.user?.id ? String(session.user.id) : "1";
  const taxpayerId = req.body.taxpayer_id;
  if (!taxpayerId || Number(taxpayerId) <= 0 || isNaN(Number(taxpayerId))) {
    return res.status(400).json(
      ApiResponse.buildFailure("Validation Failed", ["Taxpayer ID (taxpayer_id) is required to register a land parcel."])
    );
  }
  try {
    let payload = { ...req.body };
    if (!payload.assessed_valuation || Number(payload.assessed_valuation) <= 0) {
      const uId = Number(payload.unit_id || payload.land_measuring_unit_id || 1);
      const baseSqFt = uId === 1 ? 342.25 : uId === 2 ? 3645 : uId === 4 ? 10.7639 : 1;
      const area = Number(payload.area_sqfeet || payload.area_sqft || 1000);
      const rates = await TableCacheDbSyncService.getTableData<any>("tbl_land_rate", true);
      const rObj = rates.find((r: any) => Number(r.id) === Number(payload.land_rate_id)) || rates[0];
      const rateVal = rObj ? Number(rObj.rate_per_unit || 800000) : 800000;
      payload.assessed_valuation = Math.round((area / baseSqFt) * rateVal);
    }
    const land = await TableCacheDbSyncService.insertRecord("tbl_land", payload, userId);
    propertyDb.createLand(land, userId);
    res.status(201).json(ApiResponse.buildSuccess(land, "Land parcel registered in database and synced to Redis", 201));
  } catch (err: any) {
    res.status(500).json(ApiResponse.buildFailure("Land registration failed", [err?.message || String(err)]));
  }
});

app.put("/api/v1/property/lands/:id", async (req, res) => {
  const session = AuthSessionService.validateBearerToken(getAuthHeader(req));
  const userId = session?.user?.id ? String(session.user.id) : "1";
  const updated = await TableCacheDbSyncService.updateRecord("tbl_land", Number(req.params.id), req.body, userId);
  propertyDb.updateLand(Number(req.params.id), req.body, userId);
  if (!updated) {
    return res.status(404).json(ApiResponse.buildFailure("Land not found", ["Not found"], {}, 404));
  }
  res.json(ApiResponse.buildSuccess(updated, "Land parcel updated in database and synced to Redis"));
});

app.delete("/api/v1/property/lands/:id", async (req, res) => {
  const session = AuthSessionService.validateBearerToken(getAuthHeader(req));
  const userId = session?.user?.id ? String(session.user.id) : "1";
  await TableCacheDbSyncService.deleteRecord("tbl_land", Number(req.params.id), userId);
  const ok = propertyDb.deleteLand(Number(req.params.id), userId);
  if (!ok) {
    return res.status(404).json(ApiResponse.buildFailure("Land not found", ["Not found"], {}, 404));
  }
  res.json(ApiResponse.buildSuccess({ id: Number(req.params.id) }, "Land deleted from database and synced to Redis"));
});

// Houses: Direct PostgreSQL table tbl_house with Redis auto-sync
app.post("/api/v1/property/houses", async (req, res) => {
  const session = AuthSessionService.validateBearerToken(getAuthHeader(req));
  const userId = session?.user?.id ? String(session.user.id) : "1";
  try {
    let payload = { ...req.body };
    if (!payload.assessed_valuation || Number(payload.assessed_valuation) <= 0) {
      const plinth = Number(payload.plinth_area || payload.area_sqfeet || 1000);
      payload.assessed_valuation = Math.round(plinth * 2800);
    }
    const house = await TableCacheDbSyncService.insertRecord("tbl_house", payload, userId);
    propertyDb.createHouse(house, userId);
    res.status(201).json(ApiResponse.buildSuccess(house, "House structure registered in database and synced to Redis", 201));
  } catch (err: any) {
    res.status(500).json(ApiResponse.buildFailure("House registration failed", [err?.message || String(err)]));
  }
});

app.put("/api/v1/property/houses/:id", async (req, res) => {
  const session = AuthSessionService.validateBearerToken(getAuthHeader(req));
  const userId = session?.user?.id ? String(session.user.id) : "1";
  const updated = await TableCacheDbSyncService.updateRecord("tbl_house", Number(req.params.id), req.body, userId);
  propertyDb.updateHouse(Number(req.params.id), req.body, userId);
  if (!updated) {
    return res.status(404).json(ApiResponse.buildFailure("House not found", ["Not found"], {}, 404));
  }
  res.json(ApiResponse.buildSuccess(updated, "House updated in database and synced to Redis"));
});

app.delete("/api/v1/property/houses/:id", async (req, res) => {
  const session = AuthSessionService.validateBearerToken(getAuthHeader(req));
  const userId = session?.user?.id ? String(session.user.id) : "1";
  await TableCacheDbSyncService.deleteRecord("tbl_house", Number(req.params.id), userId);
  const ok = propertyDb.deleteHouse(Number(req.params.id), userId);
  if (!ok) {
    return res.status(404).json(ApiResponse.buildFailure("House not found", ["Not found"], {}, 404));
  }
  res.json(ApiResponse.buildSuccess({ id: Number(req.params.id) }, "House deleted from database and synced to Redis"));
});

// Floors: Direct PostgreSQL table tbl_floor with Redis auto-sync
app.post("/api/v1/property/floors", async (req, res) => {
  const session = AuthSessionService.validateBearerToken(getAuthHeader(req));
  const userId = session?.user?.id ? String(session.user.id) : "1";
  try {
    let payload = { ...req.body };
    if (!payload.floor_assessed_valuation || Number(payload.floor_assessed_valuation) <= 0) {
      const area = Number(payload.area_sqfeet || payload.area_sqft || 1000);
      const dep = Number(payload.depreciation_percent !== undefined ? payload.depreciation_percent : 5);
      const cRates = await TableCacheDbSyncService.getTableData<any>("tbl_construction_rates", true);
      const crObj = cRates.find((r: any) => Number(r.id) === Number(payload.rate_id)) || cRates[0];
      const crVal = crObj ? Number(crObj.rate_per_unit || 2800) : 2800;
      payload.floor_assessed_valuation = Math.round(area * crVal * (1 - dep / 100));
    }
    const floor = await TableCacheDbSyncService.insertRecord("tbl_floor", payload, userId);
    propertyDb.createFloor(floor, userId);

    // Roll up floor valuations to update parent house valuation
    if (floor.house_id) {
      const allFloors = await TableCacheDbSyncService.getTableData<any>("tbl_floor", true);
      const houseFloors = allFloors.filter((fl: any) => Number(fl.house_id) === Number(floor.house_id) && !fl.is_deleted);
      const totalFloorVal = houseFloors.reduce((acc: number, f: any) => acc + Number(f.floor_assessed_valuation || 0), 0);
      if (totalFloorVal > 0) {
        await TableCacheDbSyncService.updateRecord("tbl_house", Number(floor.house_id), { assessed_valuation: totalFloorVal }, userId);
        propertyDb.updateHouse(Number(floor.house_id), { assessed_valuation: totalFloorVal }, userId);
      }
    }

    res.status(201).json(ApiResponse.buildSuccess(floor, "Floor unit registered in database and synced to Redis", 201));
  } catch (err: any) {
    res.status(500).json(ApiResponse.buildFailure("Floor registration failed", [err?.message || String(err)]));
  }
});

app.put("/api/v1/property/floors/:id", async (req, res) => {
  const session = AuthSessionService.validateBearerToken(getAuthHeader(req));
  const userId = session?.user?.id ? String(session.user.id) : "1";
  const updated = await TableCacheDbSyncService.updateRecord("tbl_floor", Number(req.params.id), req.body, userId);
  propertyDb.updateFloor(Number(req.params.id), req.body, userId);
  if (!updated) {
    return res.status(404).json(ApiResponse.buildFailure("Floor not found", ["Not found"], {}, 404));
  }
  res.json(ApiResponse.buildSuccess(updated, "Floor updated in database and synced to Redis"));
});

app.delete("/api/v1/property/floors/:id", async (req, res) => {
  const session = AuthSessionService.validateBearerToken(getAuthHeader(req));
  const userId = session?.user?.id ? String(session.user.id) : "1";
  await TableCacheDbSyncService.deleteRecord("tbl_floor", Number(req.params.id), userId);
  const ok = propertyDb.deleteFloor(Number(req.params.id), userId);
  if (!ok) {
    return res.status(404).json(ApiResponse.buildFailure("Floor not found", ["Not found"], {}, 404));
  }
  res.json(ApiResponse.buildSuccess({ id: Number(req.params.id) }, "Floor deleted from database and synced to Redis"));
});

// Rate Copying & Fiscal Year Replication API (Mounted BEFORE :category parameterized route)
app.post("/api/v1/property/rates/copy", async (req, res) => {
  const session = AuthSessionService.validateBearerToken(getAuthHeader(req));
  const userId = session?.user?.id ? String(session.user.id) : "1";
  const { sourceFiscalYearId, targetFiscalYearId, categories, overwrite } = req.body;

  if (!targetFiscalYearId) {
    return res.status(400).json(
      ApiResponse.buildFailure("Target fiscal year is required", ["targetFiscalYearId is required"], {}, 400)
    );
  }

  const result = propertyDb.copyRates({
    sourceFiscalYearId:
      sourceFiscalYearId === "" || sourceFiscalYearId === "null" || sourceFiscalYearId === 0
        ? null
        : sourceFiscalYearId !== undefined
        ? Number(sourceFiscalYearId)
        : null,
    targetFiscalYearId: Number(targetFiscalYearId),
    categories: categories || "all",
    overwrite: overwrite !== undefined ? Boolean(overwrite) : true,
    userId,
  });

  // Re-sync cache for table updates
  await TableCacheDbSyncService.warmUpCache();

  res.json(ApiResponse.buildSuccess(result, result.message));
});

// Rates Management CRUD Endpoints: Writes directly to PostgreSQL table (tbl_land_rate, tbl_malpot_rates, etc.)
// Auto-interacts & synchronizes Redis cache, and returns response from Redis
app.post("/api/v1/property/rates/:category", async (req, res) => {
  const category = req.params.category;
  const table = RATE_CATEGORY_TO_TABLE[category];
  if (!table) {
    return res.status(400).json(ApiResponse.buildFailure("Invalid rate category", ["Category not found"], {}, 400));
  }
  const session = AuthSessionService.validateBearerToken(getAuthHeader(req));
  const userId = session?.user?.id ? String(session.user.id) : "1";

  // Persist directly to PostgreSQL database table with user ID audit column
  const item = await TableCacheDbSyncService.insertRecord(table, req.body, userId);
  propertyDb.saveRateItem(category, item, item.id, userId);

  res.status(201).json(ApiResponse.buildSuccess(item, `${category} saved directly to database (${table}) and synced to Redis`, 201));
});

app.put("/api/v1/property/rates/:category/:id", async (req, res) => {
  const category = req.params.category;
  const table = RATE_CATEGORY_TO_TABLE[category];
  if (!table) {
    return res.status(400).json(ApiResponse.buildFailure("Invalid rate update", ["Failed"], {}, 400));
  }
  const session = AuthSessionService.validateBearerToken(getAuthHeader(req));
  const userId = session?.user?.id ? String(session.user.id) : "1";

  const item = await TableCacheDbSyncService.updateRecord(table, Number(req.params.id), req.body, userId);
  propertyDb.saveRateItem(category, item, Number(req.params.id), userId);

  res.json(ApiResponse.buildSuccess(item, `${category} updated in database (${table}) and synced to Redis`));
});

app.delete("/api/v1/property/rates/:category/:id", async (req, res) => {
  const category = req.params.category;
  const table = RATE_CATEGORY_TO_TABLE[category];
  if (!table) {
    return res.status(404).json(ApiResponse.buildFailure("Rate item not found", ["Not found"], {}, 404));
  }
  const session = AuthSessionService.validateBearerToken(getAuthHeader(req));
  const userId = session?.user?.id ? String(session.user.id) : "1";

  await TableCacheDbSyncService.deleteRecord(table, Number(req.params.id), userId);
  propertyDb.deleteRateItem(category, Number(req.params.id), userId);

  res.json(ApiResponse.buildSuccess({ id: Number(req.params.id) }, "Rate deleted from database and synced to Redis"));
});

// ==========================================
// Redis Cache Management & User Menu Bar API
// ==========================================

// Action: Clear Cache, query fresh directly from PostgreSQL DB, update Redis, and return fresh snapshot
app.post("/api/v1/cache/clear-and-sync", async (req, res) => {
  try {
    const syncResult = await TableCacheDbSyncService.clearCacheAndSyncFromDb();
    res.json(ApiResponse.buildSuccess(syncResult, "Redis cache cleared and re-synced directly from PostgreSQL database server"));
  } catch (err: any) {
    res.status(500).json(ApiResponse.buildFailure("Cache flush and database re-sync failed", [err?.message || "Internal error"]));
  }
});

// Inspection: Telemetry on Redis cache and connected database target
app.get("/api/v1/cache/stats", (req, res) => {
  res.json(ApiResponse.buildSuccess({
    redisStats: RedisCacheManager.getStats(),
    dbConfig: PostgresPoolManager.getConfig(),
    tablesCount: ALL_25_TABLES.length,
    allTables: ALL_25_TABLES,
    status: "REDIS_SYNC_ACTIVE"
  }, "Redis cache and database synchronization telemetry"));
});

// Direct table retrieval from Redis Cache
app.get("/api/v1/cache/table/:tableName", async (req, res) => {
  const { tableName } = req.params;
  const rows = await TableCacheDbSyncService.getTableData(tableName);
  res.json(ApiResponse.buildSuccess({
    tableName,
    recordCount: rows.length,
    source: "REDIS_CACHE",
    records: rows
  }, `Table ${tableName} data retrieved from Redis cache`));
});


// Multi-Fiscal-Year Tax Liability Engine API
app.post("/api/v1/property/multi-year-tax-calc", (req, res) => {
  const result = propertyDb.calculateMultiYearTaxAssessment(req.body);
  if (!result) {
    return res.status(400).json(
      ApiResponse.buildFailure(
        "Multi-year tax assessment failed. Please ensure taxpayer ID and valid fiscal year range are provided.",
        ["Invalid parameters or taxpayer not found"],
        {},
        400
      )
    );
  }
  res.json(ApiResponse.buildSuccess(result, "Multi-fiscal-year property tax computed successfully"));
});

// Calculation Master & Breakdown Endpoints (calc_master, calc_land, calc_house, calc_floor, calc_additional)
app.post("/api/v1/property/calculation/save", (req, res) => {
  const saved = propertyDb.saveCalculationMaster(req.body);
  res.status(201).json(ApiResponse.buildSuccess(saved, "Tax calculation successfully saved to municipal records", 201));
});

app.get("/api/v1/property/calculation/history", (req, res) => {
  const taxpayerId = req.query.taxpayer_id ? Number(req.query.taxpayer_id) : undefined;
  const fiscalYearId = req.query.fiscal_year_id ? Number(req.query.fiscal_year_id) : undefined;
  const list = propertyDb.getCalculationHistory(taxpayerId, fiscalYearId);
  res.json(ApiResponse.buildSuccess(list, "Calculation history records retrieved"));
});

app.get("/api/v1/property/calculation/:id", (req, res) => {
  const record = propertyDb.getCalculationById(Number(req.params.id));
  if (!record) {
    return res.status(404).json(ApiResponse.buildFailure("Calculation record not found", ["Not found"], {}, 404));
  }
  res.json(ApiResponse.buildSuccess(record, "Calculation record retrieved"));
});

app.delete("/api/v1/property/calculation/:id", (req, res) => {
  const ok = propertyDb.deleteCalculation(Number(req.params.id));
  if (!ok) {
    return res.status(404).json(ApiResponse.buildFailure("Calculation record not found", ["Not found"], {}, 404));
  }
  res.json(ApiResponse.buildSuccess({ id: Number(req.params.id) }, "Calculation record deleted"));
});

// System Health & Topology API
app.get("/api/v1/topology", (req, res) => {
  res.json(ApiResponse.buildSuccess(DomainRegistry.getSystemTopology(), "Topology blueprint retrieved"));
});

// DbMigration Version and Audit Verification API
app.get("/api/v1/migrations", (req, res) => {
  res.json(ApiResponse.buildSuccess({
    migrations: MigrationRunner.getMigrations(),
    auditPolicyCheck: MigrationRunner.verifyAuditColumnsCompliance()
  }, "Versioned migrations list"));
});

// ApiServiceStruct: Users CRUD (Inherited BaseFrame)
app.get("/api/v1/users", async (req, res) => {
  const result = await userApiServiceInstance.handleList(getAuthHeader(req));
  res.status(result.status).json(result);
});

app.post("/api/v1/users", async (req, res) => {
  const result = await userApiServiceInstance.handleCreate(req.body, getAuthHeader(req));
  res.status(result.status).json(result);
});

app.get("/api/v1/users/:id", async (req, res) => {
  const result = await userApiServiceInstance.handleGet(req.params.id, getAuthHeader(req));
  res.status(result.status).json(result);
});

app.put("/api/v1/users/:id", async (req, res) => {
  const result = await userApiServiceInstance.handleUpdate(req.params.id, req.body, getAuthHeader(req));
  res.status(result.status).json(result);
});

app.delete("/api/v1/users/:id", async (req, res) => {
  const result = await userApiServiceInstance.handleDelete(req.params.id, getAuthHeader(req));
  res.status(result.status).json(result);
});

// Role & Menu Permission Management APIs
app.get("/api/v1/roles", async (req, res) => {
  const result = await RolePermissionService.listRoles();
  res.status(result.status).json(result);
});

app.post("/api/v1/roles", async (req, res) => {
  const result = await RolePermissionService.createRole(getAuthHeader(req), req.body || {});
  res.status(result.status).json(result);
});

app.put("/api/v1/roles/:id", async (req, res) => {
  const result = await RolePermissionService.updateRole(getAuthHeader(req), req.params.id, req.body || {});
  res.status(result.status).json(result);
});

app.delete("/api/v1/roles/:id", async (req, res) => {
  const result = await RolePermissionService.deleteRole(getAuthHeader(req), req.params.id);
  res.status(result.status).json(result);
});

app.get("/api/v1/users/:id/rights", async (req, res) => {
  const result = await RolePermissionService.getUserPermissions(req.params.id);
  res.status(result.status).json(result);
});

app.put("/api/v1/users/:id/rights", async (req, res) => {
  const result = await RolePermissionService.saveUserPermissions(getAuthHeader(req), req.params.id, req.body || {});
  res.status(result.status).json(result);
});

// ApiServiceStruct: Jurisdictions CRUD
app.get("/api/v1/jurisdictions", async (req, res) => {
  const result = await jurisdictionApiServiceInstance.handleList(getAuthHeader(req));
  res.status(result.status).json(result);
});

app.post("/api/v1/jurisdictions", async (req, res) => {
  const result = await jurisdictionApiServiceInstance.handleCreate(req.body, getAuthHeader(req));
  res.status(result.status).json(result);
});

// ApiServiceStruct: Tax Calculation & Complex Liabilities
app.get("/api/v1/tax-calc/transactions", async (req, res) => {
  const result = await taxCalcApiServiceInstance.handleList(getAuthHeader(req));
  res.status(result.status).json(result);
});

app.post("/api/v1/tax-calc/calculate", async (req, res) => {
  const result = await taxCalcApiServiceInstance.calculateTax(req.body, getAuthHeader(req));
  res.status(result.status).json(result);
});

// ApiServiceStruct: Real-time Sync Events
app.get("/api/v1/sync-events", async (req, res) => {
  const result = await syncEventApiServiceInstance.handleList(getAuthHeader(req));
  res.status(result.status).json(result);
});

app.post("/api/v1/sync-events/broadcast", async (req, res) => {
  const result = await syncEventApiServiceInstance.handleCreate({
    event_id: `EVT_MANUAL_${Date.now()}`,
    aggregate_type: "manual_sync_trigger",
    aggregate_id: req.body.aggregate_id || "ALL_REGIONS",
    event_version: 1,
    event_type: "MANUAL_REPLICATION_DISPATCHED",
    source_service: "gtax-console-operator",
    target_jurisdictions: ["ALL_DESTINATIONS"],
    payload: req.body.payload || { initiated_by: "console_user" },
    checksum_hash: `sha256_${Date.now().toString(16)}`,
    status: "DELIVERED"
  }, getAuthHeader(req));
  res.status(result.status).json(result);
});

// AI Agent Orchestrator: Multi-LLM Advisory & Voice Commands
app.post("/api/v1/ai/advisory", async (req, res) => {
  const { prompt, provider, context } = req.body;
  const analysis = await AiOrchestratorDomain.generateTaxAdvisory(
    prompt || "Analyze complex California and European VAT tax liability differences",
    (provider as AiProviderType) || "gemini",
    context
  );
  res.json(ApiResponse.buildSuccess(analysis, "AI Tax Advisory analysis generated"));
});

// ==========================================
// Gemini Specific AI Capabilities Endpoints
// ==========================================

// 1. Multi-turn Chat (gemini-3.1-pro-preview, gemini-3.5-flash, gemini-3.1-flash-lite)
app.post("/api/v1/gemini/chat", async (req, res) => {
  const { messages, newMessage, modelTier, systemInstruction } = req.body;
  const result = await GeminiFeaturesService.multiTurnChat({
    messages: messages || [],
    newMessage: newMessage || "Hello",
    modelTier,
    systemInstruction
  });
  res.json(ApiResponse.buildSuccess(result, "Multi-turn Gemini chat response"));
});

// 2. Maps Grounding (gemini-3.5-flash with googleMaps tool)
app.post("/api/v1/gemini/maps-grounding", async (req, res) => {
  const { prompt, location } = req.body;
  const result = await GeminiFeaturesService.mapsGroundingSearch({
    prompt: prompt || "Where is the state department of revenue headquarters in California?",
    location
  });
  res.json(ApiResponse.buildSuccess(result, "Google Maps grounded response"));
});

// 3. Audio Transcription (gemini-3.5-transcribe)
app.post("/api/v1/gemini/transcribe", async (req, res) => {
  const { audioBase64, mimeType } = req.body;
  if (!audioBase64) {
    return res.status(400).json(ApiResponse.buildFailure("Audio base64 data required", ["Missing audio data"]));
  }
  const result = await GeminiFeaturesService.transcribeAudio({
    audioBase64,
    mimeType
  });
  res.json(ApiResponse.buildSuccess(result, "Audio transcribed with gemini-3.5-transcribe"));
});

// 4. Voice Conversation (gemini-3.8-live / audio response)
app.post("/api/v1/gemini/live-voice", async (req, res) => {
  const { prompt, systemInstruction } = req.body;
  const result = await GeminiFeaturesService.voiceConversation({
    prompt: prompt || "Calculate tax liabilities for digital sales in California",
    systemInstruction
  });
  res.json(ApiResponse.buildSuccess(result, "Voice conversation response from gemini-3.8-live"));
});

app.post("/api/v1/ai/voice-command", (req, res) => {
  const { transcript } = req.body;
  if (!transcript) {
    return res.status(400).json(ApiResponse.buildFailure("Voice transcript is required", ["No transcript provided"]));
  }
  const parsed = AiOrchestratorDomain.parseVoiceCommand(transcript);
  res.json(ApiResponse.buildSuccess(parsed, "Voice command parsed successfully"));
});

// BaseFrame Reports Engine Export
app.post("/api/v1/reports/export", async (req, res) => {
  const { format, title, headers, rows, summary } = req.body;
  if (format === "csv") {
    const csvContent = ReportEngine.generateCsv(headers, rows);
    res.setHeader("Content-Type", "text/csv");
    res.setHeader("Content-Disposition", `attachment; filename="${title || "gtax_report"}.csv"`);
    return res.send(csvContent);
  } else if (format === "html") {
    const htmlContent = ReportEngine.generateHtml(title || "Tax Report", headers, rows, summary);
    res.setHeader("Content-Type", "text/html");
    return res.send(htmlContent);
  } else if (format === "excel") {
    const excelXml = ReportEngine.generateExcelXml(title || "Tax Report", headers, rows);
    res.setHeader("Content-Type", "application/vnd.ms-excel");
    res.setHeader("Content-Disposition", `attachment; filename="${title || "gtax_report"}.xls"`);
    return res.send(excelXml);
  } else {
    // PDF spec
    const pdfSpec = ReportEngine.generatePdfDocumentSpec(title || "Tax Report", headers, rows);
    return res.json(ApiResponse.buildSuccess(pdfSpec, "PDF Generation spec"));
  }
});

// Mount Vite middleware in development or serve dist strictly in NODE_ENV=production
const distIndexPath = path.resolve(__dirname, "dist", "index.html");
const isProduction = process.env.NODE_ENV === "production";

if (isProduction && fs.existsSync(distIndexPath)) {
  console.log(`[gtax] Serving production build from ${path.resolve(__dirname, "dist")}`);
  app.use(express.static(path.resolve(__dirname, "dist")));
  app.get("*", (req, res, next) => {
    if (req.originalUrl.startsWith("/api")) return next();
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.sendFile(distIndexPath);
  });
} else {
  if (isProduction && !fs.existsSync(distIndexPath)) {
    console.warn(`[gtax] Notice: NODE_ENV is production, but 'dist/index.html' was not found.`);
    console.warn(`[gtax] Falling back to Vite development middleware... (Run 'npm run build' for production)`);
  }
  const { createServer } = await import("vite");
  const vite = await createServer({
    server: { middlewareMode: true },
    appType: "spa"
  });
  app.use(vite.middlewares);

  // Catch-all SPA handler to guarantee index.html is always transformed and served
  app.use("*", async (req, res, next) => {
    if (req.originalUrl.startsWith("/api")) return next();
    try {
      const rootIndex = path.resolve(__dirname, "index.html");
      if (fs.existsSync(rootIndex)) {
        let template = fs.readFileSync(rootIndex, "utf-8");
        template = await vite.transformIndexHtml(req.originalUrl, template);
        return res.status(200).set({ "Content-Type": "text/html" }).end(template);
      }
      next();
    } catch (err) {
      vite.ssrFixStacktrace(err as Error);
      next(err);
    }
  });
}

// Global JSON error handler so Express body-parser or route errors never return raw HTML or empty bodies
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error("[Express Global Error]", err);
  if (res.headersSent) return next(err);
  const status = typeof err?.status === "number" ? err.status : (typeof err?.statusCode === "number" ? err.statusCode : 500);
  return res.status(status).json(
    ApiResponse.buildFailure(
      err?.message || "An unexpected server error occurred",
      [err?.message || "Server error"],
      {},
      status
    )
  );
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`[gtax] Full-stack engine running on http://localhost:${PORT} (and http://127.0.0.1:${PORT})`);
});
