export interface ParsedVoiceAction {
  isAction: boolean;
  action: "add" | "set" | "update" | "save";
  input_value: string;
  field_name: string;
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
 * Parses 3-parameter voice commands:
 * - "add <input_value> as <field_name>" (e.g. "add rajesh as fullname")
 * - "add <input_value> to <field_name>"
 * - "add <input_value> <field_name>"
 * - "set <field_name> to <input_value>"
 * - "save taxpayer", "save land", "save house", "save floor"
 */
export function parseVoiceActionCommand(rawCommand: string): ParsedVoiceAction | null {
  if (!rawCommand) return null;
  const lower = rawCommand.toLowerCase().trim();

  // 1. Save Intent ("save taxpayer", "save record", "save land", "save house", "save floor", "save")
  if (
    lower === "save" ||
    lower === "save taxpayer" ||
    lower === "save tax payer" ||
    lower === "save land" ||
    lower === "save house" ||
    lower === "save floor" ||
    lower === "save record" ||
    lower === "save and continue" ||
    lower.startsWith("save ") ||
    lower.includes("सुरक्षित") ||
    lower.includes("सेभ")
  ) {
    let target = "taxpayer";
    if (lower.includes("land")) target = "land";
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
