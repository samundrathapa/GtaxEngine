export interface ParsedVoiceAction {
  isAction: boolean;
  action: "add" | "set" | "update" | "save";
  input_value: string;
  field_name: string;
  handled?: boolean;
}

export interface ParsedVoiceNavigation {
  tab?:
    | "dashboard"
    | "new_taxpayer"
    | "taxpayer"
    | "calculation"
    | "rate"
    | "settings"
    | "masters"
    | "rbac"
    | "roles"
    | "users"
    | "security_logs"
    | "reports"
    | "jurisdictions"
    | "ai_agent"
    | "realtime_sync"
    | "architecture"
    | "privacy";
  rateTab?:
    | "land_rate"
    | "malpot_rate"
    | "construction_rate"
    | "depreciation"
    | "fine_rebate"
    | "property_range";
  settingsTab?:
    | "company"
    | "application_setting"
    | "fiscal_year"
    | "unit"
    | "construction_type"
    | "land_nature";
  rbacTab?: "user" | "role" | "right";
  calculationTab?: "calculator" | "multi_year" | "history" | "comparison";
  taxpayerSubView?: "overview" | "lands" | "houses" | "floors" | "assessment" | "multi_year_calc";
  modal?: "mobile_app" | "db_status" | "language_mapping";
  label: string;
}

/**
 * Normalizes user-spoken or typed field names to standard canonical field keys.
 */
export function normalizeVoiceFieldName(f: string): string {
  const clean = (f || "").toLowerCase().trim().replace(/[\s_-]/g, "");
  // Name checked FIRST so "taxpayer name" is not misidentified as "taxpayercode"
  if (clean.includes("name") || clean === "fullname" || clean === "fullanme") return "fullname";
  if (clean.includes("code") || clean === "taxpayercode" || clean === "taxpayerid") return "taxpayercode";
  if (clean.includes("mobile") || clean.includes("phone") || clean.includes("contact")) return "mobile";
  if (clean.includes("email") || clean.includes("mail")) return "email";
  if (clean.includes("ward") && !clean.includes("land")) return "ward";
  if (clean.includes("landward")) return "landward";
  if (clean.includes("pan") || clean.includes("vat")) return "pan";
  if (clean.includes("citizenship") || clean.includes("nagrikta")) return "citizenship";
  if (clean.includes("kitta")) return "kitta";
  if (clean.includes("moth")) return "moth";
  if (clean.includes("area") && !clean.includes("floor") && !clean.includes("plinth")) return "area";
  if (clean.includes("house")) return "houseno";
  if (clean.includes("plinth")) return "plinth";
  if (clean.includes("floorarea")) return "floorarea";
  if (clean.includes("floor")) return "floorno";
  return clean;
}

/**
 * Parses voice navigation commands across all app menus & submenus:
 * e.g. "open dashboard", "open taxpayer", "open taxpayers", "open calculation",
 *      "open rates", "open land rate", "open settings", "open company setting",
 *      "open application setting", "open fiscal year", "open rbac", "open users",
 *      "open roles", "open rights", "open logs", "open reports", "open jurisdictions", etc.
 */
export function parseVoiceNavigationCommand(
  rawCommand: string,
  options?: { allowBareMenuNames?: boolean }
): ParsedVoiceNavigation | null {
  if (!rawCommand) return null;
  const lower = rawCommand
    .toLowerCase()
    .trim()
    .replace(/[.!?]+$/, "")
    .replace(/\s+/g, " ");

  if (!lower) return null;

  // Strip optional navigation verbs ("open ", "go to ", "switch to ", "navigate to ", "show ", "view ")
  const prefixMatch = lower.match(
    /^(?:open|go\s+to|goto|switch\s+to|navigate\s+to|show|view)\s+(?:the\s+)?(.+?)(?:\s+(?:menu|tab|page|screen|window|module|panel|section))?$/i
  );

  const hasExplicitVerb = Boolean(prefixMatch);
  const target = (prefixMatch ? prefixMatch[1] : lower).trim();

  // Unambiguous Nepali menu commands
  if (
    lower === "नयाँ करदाता" ||
    lower === "करदाता खोल्नुहोस्" ||
    lower === "करदाता दर्ता"
  ) {
    return { tab: "new_taxpayer", label: "New TaxPayer Registration" };
  }
  if (lower === "करदाता सूची" || lower === "करदाता") {
    return { tab: "taxpayer", taxpayerSubView: "overview", label: "TaxPayers Directory" };
  }
  if (lower === "ड्यासबोर्ड") {
    return { tab: "dashboard", label: "Dashboard" };
  }
  if (lower === "कर गणना") {
    return { tab: "calculation", calculationTab: "calculator", label: "Tax Calculation" };
  }
  if (lower === "दररेट") {
    return { tab: "rate", rateTab: "land_rate", label: "Rates" };
  }

  // Always allow bare multi-word menu phrases or when allowBareMenuNames is true (no focused field)
  const allowBare = Boolean(options?.allowBareMenuNames);
  const unambiguousBarePhrases = new Set([
    "new taxpayer",
    "new tax payer",
    "taxpayer registration",
    "taxpayer list",
    "taxpayers list",
    "company setting",
    "company settings",
    "application setting",
    "application settings",
    "fiscal year",
    "measurement unit",
    "construction types",
    "land nature",
    "audit logs",
    "security logs",
    "user rights",
    "role matrix",
    "multi year calculation",
    "calculation history"
  ]);

  if (!hasExplicitVerb && !allowBare && !unambiguousBarePhrases.has(target)) {
    return null;
  }

  // Exact/normalized lookup table
  // 1. Dashboard
  if (["dashboard", "home", "municipal dashboard", "main dashboard"].includes(target)) {
    return { tab: "dashboard", label: "Dashboard" };
  }

  // 2. New TaxPayer (Registration Wizard)
  if (
    [
      "taxpayer",
      "tax payer",
      "new taxpayer",
      "new tax payer",
      "taxpayer form",
      "taxpayer registration",
      "one door",
      "onedoor",
      "registration"
    ].includes(target)
  ) {
    return { tab: "new_taxpayer", label: "New TaxPayer Registration" };
  }

  // 3. TaxPayers List & Subviews
  if (
    [
      "taxpayers",
      "tax payers",
      "taxpayer list",
      "taxpayers list",
      "taxpayer directory",
      "taxpayer overview",
      "taxpayers overview"
    ].includes(target)
  ) {
    return { tab: "taxpayer", taxpayerSubView: "overview", label: "TaxPayers" };
  }
  if (["taxpayer lands", "taxpayer land", "lands list", "land list"].includes(target)) {
    return { tab: "taxpayer", taxpayerSubView: "lands", label: "TaxPayers › Lands" };
  }
  if (["taxpayer houses", "taxpayer house", "houses list", "house list"].includes(target)) {
    return { tab: "taxpayer", taxpayerSubView: "houses", label: "TaxPayers › Houses" };
  }
  if (["taxpayer floors", "taxpayer floor", "floors list", "floor list"].includes(target)) {
    return { tab: "taxpayer", taxpayerSubView: "floors", label: "TaxPayers › Floors" };
  }
  if (["taxpayer assessment", "assessment"].includes(target)) {
    return { tab: "taxpayer", taxpayerSubView: "assessment", label: "TaxPayers › Assessment" };
  }

  // 4. Calculation & Subtabs
  if (["calculation", "calculations", "tax calculation", "calculator", "tax calculator", "calc"].includes(target)) {
    return { tab: "calculation", calculationTab: "calculator", label: "Calculation" };
  }
  if (["multi year", "multi-year", "multi year calculation", "multi-year calculation", "multi year tax"].includes(target)) {
    return { tab: "calculation", calculationTab: "multi_year", label: "Calculation › Multi-Year" };
  }
  if (["history", "calculation history", "tax history"].includes(target)) {
    return { tab: "calculation", calculationTab: "history", label: "Calculation › History" };
  }
  if (["comparison", "tax comparison", "compare"].includes(target)) {
    return { tab: "calculation", calculationTab: "comparison", label: "Calculation › Comparison" };
  }

  // 5. Rates & Subtabs
  if (["rate", "rates", "rate master", "rate masters", "rate matrix"].includes(target)) {
    return { tab: "rate", rateTab: "land_rate", label: "Rates" };
  }
  if (["land rate", "land rates", "landrate", "landrates"].includes(target)) {
    return { tab: "rate", rateTab: "land_rate", label: "Rates › Land Rate" };
  }
  if (["malpot", "malpot rate", "malpot rates"].includes(target)) {
    return { tab: "rate", rateTab: "malpot_rate", label: "Rates › Malpot Rate" };
  }
  if (["construction rate", "construction rates", "building rate", "structure rate"].includes(target)) {
    return { tab: "rate", rateTab: "construction_rate", label: "Rates › Construction Rate" };
  }
  if (["depreciation", "depreciations", "depreciation rate", "depreciation rates"].includes(target)) {
    return { tab: "rate", rateTab: "depreciation", label: "Rates › Depreciation" };
  }
  if (["fine", "rebate", "fine rebate", "fine and rebate", "fine & rebate", "penalty"].includes(target)) {
    return { tab: "rate", rateTab: "fine_rebate", label: "Rates › Fine & Rebate" };
  }
  if (["property range", "property ranges", "tax slab", "tax slabs", "slab", "slabs", "ipt slab"].includes(target)) {
    return { tab: "rate", rateTab: "property_range", label: "Rates › Property Range" };
  }

  // 6. Settings & Submenus
  if (["setting", "settings", "system settings", "configuration", "master", "masters"].includes(target)) {
    return { tab: "settings", settingsTab: "company", label: "Settings" };
  }
  if (["company", "company setting", "company settings", "company profile", "municipality profile"].includes(target)) {
    return { tab: "settings", settingsTab: "company", label: "Settings › Company Setting" };
  }
  if (
    [
      "application",
      "application setting",
      "application settings",
      "app setting",
      "app settings"
    ].includes(target)
  ) {
    return { tab: "settings", settingsTab: "application_setting", label: "Settings › Application Setting" };
  }
  if (["fiscal year", "fiscal years", "fy", "fiscal"].includes(target)) {
    return { tab: "settings", settingsTab: "fiscal_year", label: "Settings › Fiscal Year" };
  }
  if (["unit", "units", "measurement unit", "measurement units", "measuring unit", "measuring units"].includes(target)) {
    return { tab: "settings", settingsTab: "unit", label: "Settings › Measurement Unit" };
  }
  if (["construction type", "construction types", "structure type", "structure types"].includes(target)) {
    return { tab: "settings", settingsTab: "construction_type", label: "Settings › Construction Types" };
  }
  if (["land nature", "land natures"].includes(target)) {
    return { tab: "settings", settingsTab: "land_nature", label: "Settings › Land Nature" };
  }

  // 7. RBAC & Subtabs (User, Role, Right)
  if (["rbac", "access control", "permission", "permissions"].includes(target)) {
    return { tab: "rbac", rbacTab: "user", label: "RBAC" };
  }
  if (["user", "users", "user management", "users list", "user list"].includes(target)) {
    return { tab: "rbac", rbacTab: "user", label: "RBAC › Users" };
  }
  if (["role", "roles", "role management", "role matrix", "roles list"].includes(target)) {
    return { tab: "rbac", rbacTab: "role", label: "RBAC › Roles" };
  }
  if (["right", "rights", "user right", "user rights", "menu rights", "user-wise menu rights"].includes(target)) {
    return { tab: "rbac", rbacTab: "right", label: "RBAC › Rights" };
  }

  // 8. Logs
  if (["log", "logs", "audit log", "audit logs", "security log", "security logs"].includes(target)) {
    return { tab: "security_logs", label: "Audit & Security Logs" };
  }

  // 9. Secondary Modules & Pages
  if (["report", "reports"].includes(target)) {
    return { tab: "reports", label: "Reports" };
  }
  if (["jurisdiction", "jurisdictions"].includes(target)) {
    return { tab: "jurisdictions", label: "Jurisdictions" };
  }
  if (["ai agent", "agent", "ai workspace"].includes(target)) {
    return { tab: "ai_agent", label: "AI Agent" };
  }
  if (["sync", "realtime sync", "real time sync", "real-time sync"].includes(target)) {
    return { tab: "realtime_sync", label: "Realtime Sync" };
  }
  if (["architecture", "schema", "database schema"].includes(target)) {
    return { tab: "architecture", label: "Architecture Explorer" };
  }
  if (["privacy", "privacy policy", "terms", "terms of service"].includes(target)) {
    return { tab: "privacy", label: "Privacy Policy" };
  }

  // 10. Header Tools / Modals
  if (["mobile app", "flutter app", "mobile", "flutter"].includes(target)) {
    return { modal: "mobile_app", label: "Mobile App Hub" };
  }
  if (["db status", "database status", "database"].includes(target)) {
    return { modal: "db_status", label: "Database Status" };
  }
  if (["language mapping", "db language", "translations", "translation"].includes(target)) {
    return { modal: "language_mapping", label: "DB Column & Language Mapping" };
  }

  return null;
}

/**
 * Parses 3-parameter voice commands:
 * - "add <input_value> as <field_name>" (e.g. "add rajesh as fullname")
 * - "add <input_value> to <field_name>"
 * - "add <input_value> <field_name>"
 * - "set <field_name> to <input_value>"
 * - "save", "save form", "save record", "save taxpayer", "save land", "save house", "save floor"
 */
export function parseVoiceActionCommand(rawCommand: string): ParsedVoiceAction | null {
  if (!rawCommand) return null;
  const lower = rawCommand.toLowerCase().trim().replace(/[.!?]+$/, "");

  // 1. Save Intent ("save", "save record", "save form", "save changes", "submit", "save taxpayer", "save land", etc.)
  if (
    lower === "save" ||
    lower === "save record" ||
    lower === "save form" ||
    lower === "save changes" ||
    lower === "save data" ||
    lower === "save details" ||
    lower === "submit" ||
    lower === "submit form" ||
    lower === "save taxpayer" ||
    lower === "save tax payer" ||
    lower === "save land" ||
    lower === "save house" ||
    lower === "save floor" ||
    lower === "save and continue" ||
    lower.startsWith("save ") ||
    lower.includes("सुरक्षित") ||
    lower.includes("सेभ")
  ) {
    let target = "active";
    if (lower.includes("taxpayer") || lower.includes("tax payer")) target = "taxpayer";
    else if (lower.includes("land")) target = "land";
    else if (lower.includes("house")) target = "house";
    else if (lower.includes("floor")) target = "floor";
    return {
      isAction: true,
      action: "save",
      field_name: target,
      input_value: ""
    };
  }

  // Pattern 1: add/set/input/update <value> as/to/in/for <field>
  // e.g. "add rajesh as fullname", "add tp-009 as taxpayercode", "set 9841234567 to mobile"
  const match1 = lower.match(/^(?:add|set|input|enter|update|put)\s+(.+?)\s+(?:as|to|in|for)\s+([a-zA-Z0-9_\-\s]+)$/i);
  if (match1) {
    const val = match1[1].trim().replace(/^["']|["']$/g, "");
    const rawFld = match1[2].trim().replace(/^["']|["']$/g, "");
    return {
      isAction: true,
      action: "add",
      input_value: val,
      field_name: normalizeVoiceFieldName(rawFld)
    };
  }

  // Pattern 2: set/update/change <field> to/as/= <value>
  // e.g. "set fullname to rajesh", "set taxpayercode as tp-009"
  const match2 = lower.match(/^(?:set|update|change)\s+([a-zA-Z0-9_\-\s]+?)\s+(?:to|as|=)\s+(.+)$/i);
  if (match2) {
    const rawFld = match2[1].trim().replace(/^["']|["']$/g, "");
    const val = match2[2].trim().replace(/^["']|["']$/g, "");
    return {
      isAction: true,
      action: "add",
      input_value: val,
      field_name: normalizeVoiceFieldName(rawFld)
    };
  }

  // Pattern 3: Direct 3-parameter format: "add <value> <field_name>"
  // e.g. "add rajesh fullname", "add tp-009 taxpayercode"
  const knownFieldPhrases = [
    "taxpayercode", "taxpayer code", "taxpayer_code", "code",
    "fullname", "full name", "fullanme", "name",
    "mobile", "mobile no", "mobile_no", "phone",
    "email", "email address",
    "ward", "ward no", "ward_no",
    "pan", "pan vat", "pan_vat", "vat",
    "citizenship", "citizenship no", "citizenship_no",
    "kitta", "kitta no", "kitta_no",
    "moth", "moth no", "moth_no",
    "landward", "land ward",
    "area", "sqft",
    "houseno", "house no", "house_no", "house",
    "plinth", "plinth area",
    "floorno", "floor no", "floor",
    "floorarea", "floor area"
  ];
  for (const fld of knownFieldPhrases) {
    const regex = new RegExp(`^(?:add|input|enter)\\s+(.+?)\\s+${fld.replace(/\s+/g, "\\s+")}$`, "i");
    const m = lower.match(regex);
    if (m) {
      const val = m[1].trim().replace(/^["']|["']$/g, "");
      return {
        isAction: true,
        action: "add",
        input_value: val,
        field_name: normalizeVoiceFieldName(fld)
      };
    }
  }

  return null;
}

const isElementVisible = (el: Element | null): el is HTMLElement => {
  if (!el || !(el instanceof HTMLElement)) return false;
  if (!el.isConnected) return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 && window.getComputedStyle(el).visibility !== "hidden";
};

/**
 * Triggers save/submit on whichever form or dialog is currently active on screen.
 * Allows saying "save" on any screen/modal without needing entity-specific phrases.
 */
export function triggerActiveFormSave(activeEl?: Element | null): boolean {
  if (typeof document === "undefined") return false;

  // 1. If a MessageBox confirmation dialog is open, confirm it directly
  const confirmYesButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-voice-confirm-yes="true"]')).filter(
    (btn) => !btn.disabled && isElementVisible(btn)
  );
  if (confirmYesButtons.length > 0) {
    confirmYesButtons[confirmYesButtons.length - 1].click();
    return true;
  }

  // 2. Locate target form: focused field's form -> topmost visible modal form -> visible <main> form
  let targetForm: HTMLFormElement | null = null;

  if (activeEl) {
    const closest = activeEl.closest("form");
    if (closest instanceof HTMLFormElement && isElementVisible(closest)) {
      targetForm = closest;
    }
  }

  if (!targetForm) {
    const modalForms = Array.from(document.querySelectorAll<HTMLFormElement>(".fixed form")).filter((f) =>
      isElementVisible(f)
    );
    if (modalForms.length > 0) {
      targetForm = modalForms[modalForms.length - 1];
    }
  }

  if (!targetForm) {
    const mainForms = Array.from(document.querySelectorAll<HTMLFormElement>("main form")).filter((f) =>
      isElementVisible(f)
    );
    if (mainForms.length > 0) {
      targetForm = mainForms[mainForms.length - 1];
    }
  }

  if (targetForm) {
    (window as any).__gtaxVoiceDirectSave = true;
    try {
      if (typeof targetForm.requestSubmit === "function") {
        targetForm.requestSubmit();
      } else {
        const submitBtn = targetForm.querySelector<HTMLButtonElement>('button[type="submit"], input[type="submit"]');
        if (submitBtn && !submitBtn.disabled) submitBtn.click();
        else targetForm.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
      }
      return true;
    } finally {
      setTimeout(() => {
        (window as any).__gtaxVoiceDirectSave = false;
      }, 0);
    }
  }

  // 3. Fallback: visible explicit [data-voice-save="true"] button in modal or <main>
  const saveBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-voice-save="true"]')).filter(
    (btn) => !btn.disabled && isElementVisible(btn)
  );
  if (saveBtns.length > 0) {
    (window as any).__gtaxVoiceDirectSave = true;
    try {
      saveBtns[saveBtns.length - 1].click();
      return true;
    } finally {
      setTimeout(() => {
        (window as any).__gtaxVoiceDirectSave = false;
      }, 0);
    }
  }

  return false;
}

/**
 * Checks whether an element is an editable form input, textarea, or select.
 */
export function isEditableFormElement(
  el: Element | null
): el is HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) {
    return !el.disabled && !el.readOnly;
  }
  if (el instanceof HTMLSelectElement) {
    return !el.disabled;
  }
  if (el instanceof HTMLInputElement) {
    if (el.disabled || el.readOnly) return false;
    const ignoredTypes = ["checkbox", "radio", "button", "submit", "reset", "file", "image", "hidden"];
    return !ignoredTypes.includes((el.type || "text").toLowerCase());
  }
  return false;
}

/**
 * Extracts clean value for an active focused field (e.g. "add 899" -> "899", "rajan" -> "rajan", "clear" -> "").
 */
export function extractDirectFieldValue(rawCommand: string): string {
  const trimmed = (rawCommand || "").trim();
  const lower = trimmed.toLowerCase();
  if (lower === "clear" || lower === "clear field" || lower === "empty" || lower === "empty field") {
    return "";
  }
  return trimmed.replace(/^(?:add|set|input|enter|update|put|type|write)\s+/i, "").trim();
}

/**
 * Resolves a human-readable label for an active form element.
 */
export function getElementVoiceLabel(el: HTMLElement): string {
  const explicit =
    el.getAttribute("data-voice-label") ||
    el.getAttribute("data-voice-field") ||
    el.getAttribute("aria-label");
  if (explicit) return explicit;

  const id = el.getAttribute("id");
  if (id) {
    const label = document.querySelector(`label[for="${CSS.escape(id)}"]`);
    if (label?.textContent) return label.textContent.replace(/\*/g, "").trim();
  }

  const parentDiv = el.closest("div");
  const siblingLabel = parentDiv?.querySelector("label");
  if (siblingLabel?.textContent) {
    return siblingLabel.textContent.replace(/\*/g, "").trim();
  }

  return el.getAttribute("name") || el.getAttribute("placeholder") || "Active Field";
}

/**
 * Programmatically fills a React-controlled <input>, <textarea>, or <select> element
 * so React onChange handlers fire immediately.
 */
export function fillEditableElement(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  rawCommand: string
): { ok: boolean; appliedValue: string } {
  let value = extractDirectFieldValue(rawCommand);

  if (el instanceof HTMLSelectElement) {
    const vLower = value.toLowerCase();
    const numericOnly = value.replace(/[^0-9]/g, "");
    const options = Array.from(el.options);
    const matched =
      options.find((opt) => opt.value.toLowerCase() === vLower) ||
      options.find((opt) => opt.text.trim().toLowerCase() === vLower) ||
      (numericOnly ? options.find((opt) => opt.value === numericOnly) : undefined) ||
      options.find((opt) => opt.text.toLowerCase().includes(vLower));

    if (!matched) {
      return { ok: false, appliedValue: value };
    }

    const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, "value")?.set;
    if (setter) setter.call(el, matched.value);
    else el.value = matched.value;

    el.dispatchEvent(new Event("change", { bubbles: true }));
    try {
      el.animate(
        [
          { boxShadow: "0 0 0 3px rgba(16, 185, 129, 0.45)" },
          { boxShadow: "0 0 0 0px rgba(16, 185, 129, 0)" }
        ],
        { duration: 900, easing: "ease-out" }
      );
    } catch (_) {}
    return { ok: true, appliedValue: matched.text.trim() || matched.value };
  }

  if (el instanceof HTMLInputElement && el.type === "number" && value !== "") {
    const cleanedNum = value.replace(/,/g, "").replace(/[^0-9.-]/g, "");
    if (cleanedNum !== "" && !Number.isNaN(Number(cleanedNum))) {
      value = cleanedNum;
    } else {
      return { ok: false, appliedValue: value };
    }
  }

  const proto =
    el instanceof HTMLTextAreaElement
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
  const nativeSetter = Object.getOwnPropertyDescriptor(proto, "value")?.set;

  if (nativeSetter) {
    nativeSetter.call(el, value);
  } else {
    el.value = value;
  }

  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));

  try {
    el.animate(
      [
        { boxShadow: "0 0 0 3px rgba(16, 185, 129, 0.45)" },
        { boxShadow: "0 0 0 0px rgba(16, 185, 129, 0)" }
      ],
      { duration: 900, easing: "ease-out" }
    );
  } catch (_) {}

  return { ok: true, appliedValue: value };
}

